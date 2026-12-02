import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { KeyRound, Pencil, Power, UserCog, UserPlus } from 'lucide-react'
import { supabase, callAdmin } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { fmtDate, fmtPhone } from '@/lib/format'
import { employeeEditSchema, employeeSchema, strongPassword } from '@/lib/validation'
import { useForm } from '@/lib/useForm'
import type { Employee } from '@/lib/types'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Input, PasswordInput } from '@/components/ui/Field'
import { Alert, Avatar, Badge, Card, EmptyState, Modal, PageHeader, Spinner } from '@/components/ui/misc'

type Row = Employee & { profile: { full_name: string; email: string; phone: string | null; department: string | null } | null }

export function EmployeesPage() {
  const toast = useToast()
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<{ type: 'create' } | { type: 'edit' | 'password' | 'access'; row: Row } | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('employees')
      .select('*, profile:profiles!employees_id_fkey(full_name, email, phone, department)')
      .order('active', { ascending: false })
      .order('created_at', { ascending: false })
    if (error) setError(errorMessage(error))
    else setRows((data as Row[]) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const done = (msg: string) => {
    setModal(null)
    toast.success(msg)
    void load()
  }

  return (
    <div>
      <PageHeader
        title="Funcionários da manutenção"
        description="Somente o engenheiro responsável pode criar, editar ou desativar funcionários."
        actions={<Button icon={<UserPlus className="size-4" />} onClick={() => setModal({ type: 'create' })}>Novo funcionário</Button>}
      />
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      <Card bodyClassName="">
        {loading ? (
          <Spinner />
        ) : !rows.length ? (
          <EmptyState icon={UserCog} title="Nenhum funcionário cadastrado" description="Cadastre os funcionários para encaminhar serviços." />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => (
              <li key={r.id} className={`flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center ${!r.active ? 'opacity-60' : ''}`}>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={r.profile?.full_name} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {r.profile?.full_name}
                      <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Ativo' : 'Desativado'}</Badge>
                      {r.must_change_password && r.active && <Badge tone="warning">Senha provisória</Badge>}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      Matrícula {r.registration} · {r.profile?.email} · {fmtPhone(r.profile?.phone)}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {[r.job_title, r.specialty, r.profile?.department].filter(Boolean).join(' · ') || 'Sem cargo informado'} · desde {fmtDate(r.created_at)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={() => setModal({ type: 'edit', row: r })}>Editar</Button>
                  <Button size="sm" variant="secondary" icon={<KeyRound className="size-3.5" />} onClick={() => setModal({ type: 'password', row: r })} disabled={!r.active}>Senha</Button>
                  <Button size="sm" variant={r.active ? 'danger' : 'success'} icon={<Power className="size-3.5" />} onClick={() => setModal({ type: 'access', row: r })}>
                    {r.active ? 'Desativar' : 'Reativar'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {modal?.type === 'create' && <CreateModal onClose={() => setModal(null)} onDone={() => done('Funcionário cadastrado')} />}
      {modal?.type === 'edit' && <EditModal row={modal.row} onClose={() => setModal(null)} onDone={() => done('Dados atualizados')} />}
      {modal?.type === 'password' && <PasswordModal row={modal.row} onClose={() => setModal(null)} onDone={() => done('Senha redefinida')} />}
      {modal?.type === 'access' && <AccessModal row={modal.row} onClose={() => setModal(null)} onDone={() => done(modal.row.active ? 'Funcionário desativado' : 'Funcionário reativado')} />}
    </div>
  )
}

function CreateModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const f = useForm({ full_name: '', email: '', registration: '', phone: '', department: '', job_title: '', specialty: '', password: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const data = f.validate(employeeSchema)
    if (!data) return
    setSaving(true)
    try {
      await callAdmin('create_employee', data)
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Novo funcionário" size="lg">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Nome completo" required wrapperClassName="sm:col-span-2" {...f.bind('full_name')} />
          <Input label="E-mail (login)" type="email" required {...f.bind('email')} />
          <Input label="Matrícula / prontuário" required {...f.bind('registration')} />
          <Input label="Telefone" type="tel" {...f.bind('phone')} />
          <Input label="Setor" {...f.bind('department')} />
          <Input label="Cargo" {...f.bind('job_title')} />
          <Input label="Especialidade" placeholder="Ex.: Eletricista" {...f.bind('specialty')} />
          <PasswordInput label="Senha provisória" required showStrength wrapperClassName="sm:col-span-2" autoComplete="new-password" {...f.bind('password')} />
        </div>
        <Alert tone="info">O funcionário deverá trocar a senha provisória no primeiro acesso.</Alert>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={saving} icon={<UserPlus className="size-4" />}>Cadastrar</Button>
        </div>
      </form>
    </Modal>
  )
}

function EditModal({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const f = useForm({
    full_name: row.profile?.full_name ?? '',
    registration: row.registration,
    phone: row.profile?.phone ?? '',
    department: row.profile?.department ?? '',
    job_title: row.job_title ?? '',
    specialty: row.specialty ?? '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const data = f.validate(employeeEditSchema)
    if (!data) return
    setSaving(true)
    const { error } = await supabase.rpc('update_employee', {
      p_employee_id: row.id,
      p_full_name: data.full_name,
      p_phone: data.phone || null,
      p_department: data.department || null,
      p_registration: data.registration,
      p_job_title: data.job_title || null,
      p_specialty: data.specialty || null,
    })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    onDone()
  }

  return (
    <Modal open onClose={onClose} title="Editar funcionário" size="lg">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Nome completo" required wrapperClassName="sm:col-span-2" {...f.bind('full_name')} />
          <Input label="Matrícula / prontuário" required {...f.bind('registration')} />
          <Input label="Telefone" type="tel" {...f.bind('phone')} />
          <Input label="Setor" {...f.bind('department')} />
          <Input label="Cargo" {...f.bind('job_title')} />
          <Input label="Especialidade" {...f.bind('specialty')} />
        </div>
        <p className="text-xs text-slate-500">E-mail de login: {row.profile?.email}</p>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={saving}>Salvar</Button>
        </div>
      </form>
    </Modal>
  )
}

function PasswordModal({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    setError('')
    const r = strongPassword.safeParse(password)
    if (!r.success) return setError(r.error.issues[0]!.message)
    setSaving(true)
    try {
      await callAdmin('reset_password', { user_id: row.id, password })
      onDone()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Redefinir senha"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={saving} onClick={submit} icon={<KeyRound className="size-4" />}>Redefinir</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <p className="text-sm">Nova senha provisória para <strong>{row.profile?.full_name}</strong>. Ele deverá trocá-la no próximo acesso.</p>
        <PasswordInput label="Senha provisória" showStrength value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </div>
    </Modal>
  )
}

function AccessModal({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setError('')
    setSaving(true)
    try {
      await callAdmin('set_access', { user_id: row.id, active: !row.active })
      onDone()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={row.active ? 'Desativar funcionário' : 'Reativar funcionário'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button variant={row.active ? 'danger' : 'success'} loading={saving} onClick={submit}>Confirmar</Button>
        </>
      }
    >
      {error && <div className="mb-3"><Alert tone="danger">{error}</Alert></div>}
      <p className="text-sm">
        {row.active
          ? `${row.profile?.full_name} perderá o acesso ao sistema imediatamente. Os serviços atribuídos continuarão registrados e poderão ser reencaminhados.`
          : `${row.profile?.full_name} voltará a ter acesso ao sistema.`}
      </p>
    </Modal>
  )
}
