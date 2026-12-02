// Edge Function: admin-users
// Operações que exigem a chave service_role (criar contas no Auth, bloquear
// login). Executa SOMENTE no servidor do Supabase; o chamador precisa ser o
// engenheiro responsável, verificado a partir do JWT da requisição.
//
// Ações:
//   create_employee  { email, password, full_name, phone?, department?, registration, job_title?, specialty? }
//   set_access       { user_id, active, reason? }   -> funcionário ou solicitante
//   reset_password   { user_id, password }          -> somente funcionários
import { createClient } from 'npm:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*'

const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,72}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const digits = (v: unknown) => (typeof v === 'string' ? v.replace(/\D/g, '') : '')

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function requireEngineer(req: Request): Promise<string> {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader) throw new HttpError(401, 'Sessão inválida. Faça login novamente.')
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data, error } = await userClient.auth.getUser()
  if (error || !data.user) throw new HttpError(401, 'Sessão inválida. Faça login novamente.')
  const { data: role } = await admin.from('user_roles').select('role').eq('user_id', data.user.id).maybeSingle()
  if (role?.role !== 'engenheiro') throw new HttpError(403, 'Operação permitida somente ao engenheiro responsável.')
  return data.user.id
}

async function audit(actor: string, action: string, entity: string, entityId: string, details: Record<string, unknown> = {}) {
  await admin.from('audit_logs').insert({ actor_id: actor, action, entity, entity_id: entityId, details })
}

async function createEmployee(actor: string, body: Record<string, unknown>) {
  const email = str(body.email, 254).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''
  const fullName = str(body.full_name, 150)
  const registration = str(body.registration, 30)
  const phone = digits(body.phone)

  if (!EMAIL.test(email)) throw new HttpError(400, 'E-mail inválido.')
  if (!STRONG_PASSWORD.test(password))
    throw new HttpError(400, 'A senha deve ter 8+ caracteres, com maiúscula, minúscula, número e símbolo.')
  if (fullName.length < 3) throw new HttpError(400, 'Informe o nome completo.')
  if (registration.length < 2) throw new HttpError(400, 'Informe a matrícula/prontuário.')
  if (phone && !/^\d{10,11}$/.test(phone)) throw new HttpError(400, 'Telefone inválido.')

  const { data: dup } = await admin.from('employees').select('id').ilike('registration', registration.replace(/[%_\\]/g, '\\$&'))
    .maybeSingle()
  if (dup) throw new HttpError(409, 'Matrícula já utilizada por outro funcionário.')

  // Marca o e-mail como funcionário ANTES de criar a conta: o gatilho do banco
  // consulta esta tabela (o app_metadata só é gravado depois da inserção).
  const { error: provErr } = await admin
    .from('employee_provisioning')
    .upsert({ email, created_by: actor, created_at: new Date().toISOString() })
  if (provErr) {
    console.error('employee_provisioning', provErr)
    throw new HttpError(500, 'Banco desatualizado: aplique a migração 20261201000500_employee_provisioning.sql.')
  }

  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, phone, department: str(body.department, 120) },
    app_metadata: { provisioned_role: 'funcionario' },
  })
  if (error || !created.user) {
    await admin.from('employee_provisioning').delete().eq('email', email)
    console.error('createUser', error)
    const raw = error?.message ?? ''
    const msg = /already|registered|exists/i.test(raw)
      ? 'Já existe uma conta com este e-mail.'
      : /password/i.test(raw)
        ? 'A senha não atende à política de senhas do projeto.'
        : `Não foi possível criar a conta do funcionário (${raw || 'erro desconhecido'}).`
    throw new HttpError(409, msg)
  }

  const id = created.user.id
  const { error: roleErr } = await admin.from('user_roles').insert({ user_id: id, role: 'funcionario' })
  const { error: empErr } = roleErr
    ? { error: roleErr }
    : await admin.from('employees').insert({
        id,
        registration,
        job_title: str(body.job_title, 100) || null,
        specialty: str(body.specialty, 100) || null,
        created_by: actor,
      })
  if (roleErr || empErr) {
    // desfaz a criação para não deixar conta órfã
    await admin.auth.admin.deleteUser(id)
    throw new HttpError(500, 'Falha ao registrar o funcionário. Nenhuma conta foi criada.')
  }

  await audit(actor, 'funcionario.criado', 'employees', id, { email, matricula: registration })
  return { id }
}

async function setAccess(actor: string, body: Record<string, unknown>) {
  const userId = str(body.user_id, 36)
  const active = body.active === true
  const reason = str(body.reason, 1000)
  if (userId === actor) throw new HttpError(400, 'Você não pode alterar o próprio acesso.')

  const { data: role } = await admin.from('user_roles').select('role').eq('user_id', userId).maybeSingle()
  if (!role) throw new HttpError(404, 'Usuário não encontrado.')
  if (role.role === 'engenheiro') throw new HttpError(403, 'Não é permitido bloquear o engenheiro responsável.')

  if (role.role === 'funcionario') {
    const { error } = await admin
      .from('employees')
      .update({ active, deactivated_at: active ? null : new Date().toISOString() })
      .eq('id', userId)
    if (error) throw new HttpError(500, 'Falha ao atualizar o funcionário.')
  } else {
    if (!active && reason.length < 5) throw new HttpError(400, 'Informe o motivo do bloqueio (mínimo de 5 caracteres).')
    const { error } = await admin
      .from('user_validation')
      .update({
        status: active ? 'aguardando' : 'bloqueado',
        review_notes: active ? 'Acesso reativado; aguardando nova validação.' : reason,
        reviewed_by: actor,
        reviewed_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
    if (error) throw new HttpError(500, 'Falha ao atualizar o solicitante.')
  }

  // Bloqueio no Auth impede novos logins e renovação de sessão
  const { error: banErr } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: active ? 'none' : '876000h',
  })
  if (banErr) throw new HttpError(500, 'Dados atualizados, mas falhou o bloqueio de login. Tente novamente.')

  await admin.from('notifications').insert({
    user_id: userId,
    type: 'sistema',
    title: active ? 'Acesso reativado' : 'Acesso desativado',
    body: active ? 'Seu acesso ao sistema foi reativado.' : reason || 'Seu acesso foi desativado pelo engenheiro.',
    link: '/perfil',
  })
  await audit(actor, active ? 'usuario.reativado' : 'usuario.desativado', 'auth.users', userId, { papel: role.role, motivo: reason })
  return { ok: true }
}

async function resetPassword(actor: string, body: Record<string, unknown>) {
  const userId = str(body.user_id, 36)
  const password = typeof body.password === 'string' ? body.password : ''
  if (!STRONG_PASSWORD.test(password))
    throw new HttpError(400, 'A senha deve ter 8+ caracteres, com maiúscula, minúscula, número e símbolo.')
  const { data: emp } = await admin.from('employees').select('id').eq('id', userId).maybeSingle()
  if (!emp) throw new HttpError(404, 'Funcionário não encontrado.')
  const { error } = await admin.auth.admin.updateUserById(userId, { password })
  if (error) throw new HttpError(500, 'Não foi possível redefinir a senha.')
  await admin.from('employees').update({ must_change_password: true }).eq('id', userId)
  await audit(actor, 'funcionario.senha_redefinida', 'employees', userId)
  return { ok: true }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Método não permitido.' })
  try {
    const actor = await requireEngineer(req)
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    switch (body.action) {
      case 'create_employee':
        return json(200, await createEmployee(actor, body))
      case 'set_access':
        return json(200, await setAccess(actor, body))
      case 'reset_password':
        return json(200, await resetPassword(actor, body))
      default:
        return json(400, { error: 'Ação inválida.' })
    }
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message })
    console.error(e)
    return json(500, { error: 'Erro interno. Tente novamente.' })
  }
})
