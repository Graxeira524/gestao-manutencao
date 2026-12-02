// Testes das migrações, regras de negócio e políticas RLS usando PGlite
// (PostgreSQL em WebAssembly) com uma simulação mínima de auth/storage.
// Modelo atual: o engenheiro cria e encaminha; o funcionário executa.
// Uso: npm run test:db
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const db = new PGlite()

let passed = 0
let failed = 0
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log(`  ✔ ${name}`) }
  else { failed++; console.log(`  ✘ ${name} ${extra}`) }
}
async function expectError(fn, name, match) {
  try {
    await fn()
    ok(false, name, '(esperava erro)')
  } catch (e) {
    const msg = e.message ?? String(e)
    ok(!match || msg.includes(match), name, `(erro: ${msg})`)
  }
}

/** Executa SQL como usuário autenticado (simula o JWT do Supabase). */
async function as(uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ''])
    await tx.exec(uid ? 'set local role authenticated' : 'set local role anon')
    const r = await tx.query(sql, params)
    return r.rows
  })
}
const su = async (sql, params = []) => (await db.query(sql, params)).rows
const one = async (uid, sql, params) => (await as(uid, sql, params))[0]

async function signUp(email, meta, app = {}) {
  const rows = await su(
    `insert into auth.users (email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at)
     values ($1, $2, $3, now()) returning id`,
    [email, meta, app],
  )
  return rows[0].id
}

// ---------------------------------------------------------------------
console.log('Aplicando migrações...')
await db.exec(readFileSync(join(root, 'scripts/supabase-stubs.sql'), 'utf8'))
const migDir = join(root, 'supabase/migrations')
for (const f of readdirSync(migDir).sort()) {
  await db.exec(readFileSync(join(migDir, f), 'utf8'))
  console.log(`  ✔ ${f}`)
}

// ---------------------------------------------------------------------
console.log('\n1. Inicialização e cadastro')
ok((await one(null, 'select public.system_status() s')).s.initialized === false, 'sistema não inicializado (anon)')
await su(`select private.set_setup_token('codigo-secreto-de-teste-123', 1)`)
await expectError(() => signUp('eng@x.com', { full_name: 'Eng', account_type: 'engenheiro_setup', setup_token: 'errado' }), 'código incorreto é recusado', 'inválido')
const eng = await signUp('eng@x.com', { full_name: 'Engenheira Responsável', account_type: 'engenheiro_setup', setup_token: 'codigo-secreto-de-teste-123' })
ok((await su(`select role from public.user_roles where user_id=$1`, [eng]))[0].role === 'engenheiro', 'engenheiro criado com código válido')
await expectError(() => signUp('eng2@x.com', { full_name: 'Outro Eng', account_type: 'engenheiro_setup', setup_token: 'codigo-secreto-de-teste-123' }), 'segundo engenheiro é recusado', 'inicializado')
await expectError(() => signUp('publico@x.com', { full_name: 'Pessoa Qualquer', rg: '123456789', phone: '11988887777', department: 'X', workplace: 'Y' }), 'cadastro público é recusado', 'Cadastro público desativado')

async function createEmployee(email, name, reg) {
  // como no Supabase real: app_metadata personalizado ainda não existe na inserção
  await su(`insert into public.employee_provisioning(email, created_by) values ($1, $2)`, [email, eng])
  const id = await signUp(email, { full_name: name, phone: '11911112222' }, {})
  await su(`insert into public.user_roles(user_id, role) values ($1, 'funcionario')`, [id])
  await su(`insert into public.employees(id, registration, created_by) values ($1, $2, $3)`, [id, reg, eng])
  return id
}
const carlos = await createEmployee('carlos@x.com', 'Carlos Funcionário', 'M001')
const diego = await createEmployee('diego@x.com', 'Diego Funcionário', 'M002')
ok((await su(`select count(*)::int c from public.employee_provisioning`))[0].c === 0, 'marcação de provisionamento consumida')
await expectError(() => as(carlos, `insert into public.employee_provisioning(email) values ('hacker@x.com')`), 'funcionário não marca e-mails como funcionário', 'permission denied')
await expectError(() => as(carlos, `insert into public.employees(id, registration) values (gen_random_uuid(), 'X9')`), 'funcionário não cria funcionários', 'permission denied')
await expectError(() => as(carlos, `select public.update_employee($1,'Diego Editado',null,null,'M002',null,null)`, [diego]), 'funcionário não edita funcionários', 'engenheiro')
await expectError(() => as(carlos, `update public.user_roles set role='engenheiro' where user_id=auth.uid()`), 'funcionário não altera o próprio papel', 'permission denied')

// ---------------------------------------------------------------------
console.log('\n2. Criação de solicitação pelo engenheiro')
const obj = (owner, name, mime = 'image/jpeg', size = 1000) =>
  as(owner, `insert into storage.objects(bucket_id, name, metadata) values ('request-photos', $1, $2) returning name`, [name, { mimetype: mime, size }])
await obj(eng, `${eng}/a1.jpg`)
await obj(eng, `${eng}/a2.png`, 'image/png')
await expectError(() => obj(carlos, `${carlos}/x.jpg`), 'funcionário não envia fotos', 'row-level security')
const create = (uid, extra = {}) => {
  const p = { subject: 'Torneira vazando', desc: 'A torneira do banheiro está vazando muito', loc: 'Banheiro 2', dept: 'Financeiro', cat: 'hidraulica', pri: 'alta', due: null, emp: null, note: null, photos: [], ...extra }
  return one(uid, `select public.create_maintenance_request($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r`, [p.subject, p.desc, p.loc, p.dept, p.cat, p.pri, p.due, p.emp, p.note, p.photos])
}
await expectError(() => create(carlos), 'funcionário não cria solicitação', 'engenheiro')
await expectError(() => create(eng, { photos: ['a', 'b', 'c', 'd'] }), 'mais de 3 fotos é recusado', '3 fotografias')
await expectError(() => create(eng, { due: '2000-01-01' }), 'prazo no passado é recusado', 'prazo')
const r1 = (await create(eng, { emp: carlos, note: 'Verificar o registro geral', photos: [`${eng}/a1.jpg`, `${eng}/a2.png`], due: '2099-12-31' })).r
const year = new Date().getFullYear()
ok(r1.protocol === `MAN-${year}-000001`, `protocolo gerado (${r1.protocol})`)
const s1 = await one(eng, `select status, assigned_to, priority, due_date::text from public.maintenance_requests where id=$1`, [r1.id])
ok(s1.status === 'aguardando_funcionario' && s1.assigned_to === carlos && s1.priority === 'alta' && s1.due_date === '2099-12-31', 'criada e encaminhada com prioridade e prazo')
const r2 = (await create(eng, { subject: 'Lâmpada queimada', cat: 'eletrica', pri: 'baixa' })).r
ok((await one(eng, `select status from public.maintenance_requests where id=$1`, [r2.id])).status === 'aprovada', 'sem funcionário fica aguardando encaminhamento')

// ---------------------------------------------------------------------
console.log('\n3. Visibilidade entre funcionários')
ok((await one(carlos, `select count(*)::int c from public.maintenance_requests`)).c === 1, 'Carlos vê só o serviço atribuído')
ok((await one(carlos, `select count(*)::int c from storage.objects`)).c === 2, 'Carlos vê as fotos do serviço')
ok((await one(diego, `select count(*)::int c from public.maintenance_requests`)).c === 0, 'Diego não vê serviço de outro')
ok((await one(diego, `select count(*)::int c from storage.objects`)).c === 0, 'Diego não vê fotos de outro')
ok((await one(carlos, `select count(*)::int c from public.notifications where type='servico_encaminhado'`)).c === 1, 'Carlos notificado do encaminhamento')
await expectError(() => as(carlos, `select public.assign_request($1,$2)`, [r2.id, carlos]), 'funcionário não encaminha', 'engenheiro')
await expectError(() => as(carlos, `select public.cancel_request($1,'Motivo qualquer')`, [r1.id]), 'funcionário não cancela', 'engenheiro')

// ---------------------------------------------------------------------
console.log('\n4. Andamento pelo funcionário')
await expectError(() => as(carlos, `select public.update_service_status($1,'em_andamento','')`, [r1.id]), 'observação obrigatória', 'observação')
await expectError(() => as(diego, `select public.update_service_status($1,'em_andamento','Tentando atualizar')`, [r1.id]), 'funcionário não atribuído não atualiza', 'não atribuído')
await as(carlos, `select public.update_service_status($1,'em_andamento','Iniciando o reparo da torneira')`, [r1.id])
await as(carlos, `select public.update_service_status($1,'pendente','Necessário adquirir uma torneira nova.', true)`, [r1.id])
ok((await su(`select count(*)::int c from public.notifications where user_id=$1 and type='impedimento'`, [eng]))[0].c === 1, 'engenheiro notificado do impedimento')
await as(carlos, `select public.update_service_status($1,'nao_executada','Registro geral travado, precisa de encanador externo.')`, [r1.id])
const ne = await one(eng, `select status, completion_notes from public.maintenance_requests where id=$1`, [r1.id])
ok(ne.status === 'nao_executada' && ne.completion_notes.includes('encanador'), 'não executada registra o motivo')
ok((await su(`select count(*)::int c from public.notifications where user_id=$1 and title like 'Serviço não executado%'`, [eng]))[0].c === 1, 'engenheiro notificado: não executado')
await expectError(() => as(carlos, `select public.update_service_status($1,'em_andamento','Tentando de novo')`, [r1.id]), 'não executada não volta sem reencaminhar', 'não pode mais')
const hist = await as(eng, `select previous_status, new_status, author_role from public.maintenance_updates where request_id=$1 order by created_at`, [r1.id])
ok(hist.some((h) => h.previous_status === 'em_andamento' && h.new_status === 'pendente' && h.author_role === 'funcionario'), 'histórico registra status anterior e novo')

// ---------------------------------------------------------------------
console.log('\n5. Reencaminhamento e conclusão')
await as(eng, `select public.assign_request($1,$2,'Tentar novamente com a peça nova')`, [r1.id, carlos])
ok((await one(eng, `select status from public.maintenance_requests where id=$1`, [r1.id])).status === 'aguardando_funcionario', 'mesmo funcionário pode receber de volta após não execução')
await as(eng, `select public.assign_request($1,$2)`, [r1.id, diego])
ok((await one(carlos, `select count(*)::int c from public.maintenance_requests`)).c === 0, 'Carlos perde acesso após reencaminhamento')
ok((await one(diego, `select count(*)::int c from public.maintenance_requests`)).c === 1, 'Diego recebe o serviço')
ok((await su(`select count(*)::int c from public.request_assignments where request_id=$1`, [r1.id]))[0].c === 3, 'histórico de encaminhamentos preservado')
await as(diego, `select public.update_service_status($1,'concluida','Torneira substituída e testada.')`, [r1.id])
ok((await su(`select count(*)::int c from public.notifications where user_id=$1 and type='servico_concluido'`, [eng]))[0].c === 1, 'engenheiro notificado da conclusão')
await expectError(() => as(diego, `select public.update_service_status($1,'em_andamento','Reabrindo serviço')`, [r1.id]), 'concluído não volta a ser atualizado', 'não pode mais')
await expectError(() => as(eng, `select public.assign_request($1,$2)`, [r1.id, carlos]), 'concluído não é reencaminhado', 'concluídas')

// ---------------------------------------------------------------------
console.log('\n6. Cancelamento')
await expectError(() => as(eng, `select public.cancel_request($1,'')`, [r2.id]), 'cancelamento exige motivo', 'motivo')
await as(eng, `select public.assign_request($1,$2)`, [r2.id, carlos])
await as(eng, `select public.cancel_request($1,'Lâmpada já trocada pelo setor')`, [r2.id])
ok((await one(eng, `select status from public.maintenance_requests where id=$1`, [r2.id])).status === 'rejeitada', 'solicitação cancelada')
ok((await su(`select count(*)::int c from public.notifications where user_id=$1 and title like 'Serviço cancelado%'`, [carlos]))[0].c === 1, 'funcionário notificado do cancelamento')

// ---------------------------------------------------------------------
console.log('\n7. Materiais')
const r3 = (await create(eng, { subject: 'Pintura da sala 10', cat: 'pintura', pri: 'media', emp: carlos })).r
const mat = (await one(carlos, `select public.create_material_request($1,'Tinta branca',2,'galão','Pintar a sala 10',true,'Sem estoque') id`, [r3.id])).id
ok((await su(`select count(*)::int c from public.notifications where user_id=$1 and type='solicitacao_material'`, [eng]))[0].c === 1, 'engenheiro notificado do material')
await expectError(() => as(diego, `select public.create_material_request($1,'Rolo',1,'un','Finalidade qualquer')`, [r3.id]), 'outro funcionário não pede material', 'não atribuído')
await expectError(() => as(carlos, `select public.respond_material_request($1,'autorizado')`, [mat]), 'funcionário não responde material', 'engenheiro')
await as(eng, `select public.respond_material_request($1,'aguardando_aquisicao','Compra prevista para sexta')`, [mat])
ok((await one(carlos, `select status from public.material_requests where id=$1`, [mat])).status === 'aguardando_aquisicao', 'status do material atualizado')
ok((await one(diego, `select count(*)::int c from public.material_requests`)).c === 0, 'outro funcionário não vê o material')

// ---------------------------------------------------------------------
console.log('\n8. Chat e notificações')
const conv = (await one(eng, `select public.get_or_create_conversation($1) id`, [carlos])).id
ok((await one(carlos, `select public.get_or_create_conversation() id`)).id === conv, 'mesma conversa para engenheiro e funcionário')
await as(carlos, `insert into public.messages(conversation_id, body) values ($1, 'Bom dia, engenheira')`, [conv])
ok((await one(carlos, `select sender_id from public.messages where conversation_id=$1`, [conv])).sender_id === carlos, 'remetente registrado')
ok((await one(diego, `select count(*)::int c from public.messages`)).c === 0, 'Diego não lê mensagens do Carlos')
await expectError(() => as(diego, `insert into public.messages(conversation_id, body) values ($1, 'intrusão')`, [conv]), 'Diego não envia na conversa do Carlos', 'row-level security')
await expectError(() => as(diego, `insert into public.messages(conversation_id, sender_id, body) values ($1, $2, 'falsificado')`, [conv, carlos]), 'remetente não pode ser falsificado', 'permission denied')
await as(eng, `select public.mark_conversation_read($1)`, [conv])
ok((await one(eng, `select count(*)::int c from public.messages where read_at is null`)).c === 0, 'mensagens marcadas como lidas')
const n = await as(carlos, `select id from public.notifications`)
ok((await as(diego, `update public.notifications set read_at=now() where id=$1 returning id`, [n[0].id])).length === 0, 'não marca notificação alheia')
await expectError(() => as(carlos, `update public.notifications set title='x' where id=$1`, [n[0].id]), 'não altera conteúdo da notificação', 'permission denied')

// ---------------------------------------------------------------------
console.log('\n9. Dashboard, auditoria e desativação')
const dash = (await one(eng, `select public.engineer_dashboard() d`)).d
ok(dash.totals.total === 3 && dash.totals.concluida === 1 && dash.totals.cancelada === 1 && dash.totals.aguardando_funcionario === 1, 'dashboard com totais corretos')
ok(dash.by_employee.find((e) => e.employee_id === diego)?.completed === 1, 'desempenho por funcionário')
await expectError(() => as(carlos, `select public.engineer_dashboard()`), 'funcionário não acessa dashboard', 'engenheiro')
ok((await one(carlos, `select count(*)::int c from public.audit_logs`)).c === 0, 'funcionário não lê auditoria')
ok((await one(eng, `select count(*)::int c from public.audit_logs`)).c > 3, 'engenheiro lê auditoria')
await su(`update public.employees set active=false where id=$1`, [carlos])
ok((await one(carlos, `select count(*)::int c from public.maintenance_requests`)).c === 0, 'desativado perde acesso aos serviços')
ok((await one(carlos, `select count(*)::int c from public.messages`)).c === 0, 'desativado perde acesso ao chat')
await expectError(() => as(eng, `select public.assign_request($1,$2)`, [r3.id, carlos]), 'não encaminha a desativado', 'desativado')
await expectError(() => as(null, `select count(*) from public.profiles`), 'anon não lê tabelas', 'permission denied')

console.log(`\nResultado: ${passed} aprovados, ${failed} falharam`)
process.exit(failed ? 1 : 0)
