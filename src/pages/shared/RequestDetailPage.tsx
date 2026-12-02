import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Ban, ClipboardX, MessageSquarePlus, Package, RefreshCw, UserCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { ACTIVE_SERVICE_STATUSES, CATEGORY, EMPLOYEE_STATUSES, PRIORITY_OPTIONS, ROLE_LABEL, STATUS } from '@/lib/constants'
import { fmtDateTime, fmtDay, isOverdue } from '@/lib/format'
import { useRealtimeRefresh } from '@/lib/useRealtime'
import type { Employee, MaintenanceRequest, MaintenanceUpdate, Priority, RequestPhoto, RequestStatus } from '@/lib/types'
import { useAuth, useRole } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Checkbox, Select, Textarea } from '@/components/ui/Field'
import { Alert, Card, Detail, EmptyState, Modal, Spinner } from '@/components/ui/misc'
import { PriorityBadge, StatusBadge } from '@/components/requests/badges'
import { PhotoGallery } from '@/components/requests/Photos'
import { MATERIAL_SELECT, MaterialCard, MaterialRequestModal, sortResponses, type MaterialRow } from '@/components/requests/Materials'

type Req = MaintenanceRequest & {
  creator: { full_name: string } | null
  employee: { profile: { full_name: string } | null } | null
}
type Update = MaintenanceUpdate & { author: { full_name: string } | null }

export function RequestDetailPage() {
  const { id = '' } = useParams()
  const { session } = useAuth()
  const { isEngineer, isEmployee } = useRole()
  const [req, setReq] = useState<Req | null>(null)
  const [photos, setPhotos] = useState<RequestPhoto[]>([])
  const [updates, setUpdates] = useState<Update[]>([])
  const [materials, setMaterials] = useState<MaterialRow[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('maintenance_requests')
      .select('*, creator:profiles!maintenance_requests_requester_id_fkey(full_name), employee:employees!maintenance_requests_assigned_to_fkey(profile:profiles!employees_id_fkey(full_name))')
      .eq('id', id)
      .maybeSingle()
    if (error || !data) {
      setNotFound(true)
      setLoading(false)
      return
    }
    setReq(data as Req)
    await Promise.all([
      supabase.from('request_photos').select('*').eq('request_id', id).order('created_at').then(({ data }) => setPhotos((data as RequestPhoto[]) ?? [])),
      supabase
        .from('maintenance_updates')
        .select('*, author:profiles!maintenance_updates_author_id_fkey(full_name)')
        .eq('request_id', id)
        .order('created_at', { ascending: false })
        .then(({ data }) => setUpdates((data as Update[]) ?? [])),
      supabase
        .from('material_requests')
        .select(MATERIAL_SELECT)
        .eq('request_id', id)
        .order('created_at', { ascending: false })
        .then(({ data }) => setMaterials(sortResponses((data as MaterialRow[]) ?? []))),
    ])
    setLoading(false)
  }, [id])

  useEffect(() => {
    void load()
  }, [load])
  useRealtimeRefresh(['maintenance_requests', 'material_requests'], load)

  if (loading) return <Spinner />
  if (notFound || !req)
    return (
      <Card>
        <EmptyState icon={ClipboardX} title="Solicitação não encontrada" description="Ela não existe ou você não tem permissão para visualizá-la." action={<Link to="/"><Button variant="secondary">Voltar ao painel</Button></Link>} />
      </Card>
    )

  const isAssignedToMe = isEmployee && req.assigned_to === session?.user.id
  const canEmployeeAct = isAssignedToMe && ACTIVE_SERVICE_STATUSES.includes(req.status)
  const overdue = isOverdue(req)

  return (
    <div className="space-y-6">
      <div>
        <Link to={isEmployee ? '/servicos' : '/solicitacoes'} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
          <ArrowLeft className="size-4" /> Voltar
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="font-mono text-sm font-medium text-brand-600 dark:text-brand-200">{req.protocol}</p>
            <h1 className="text-xl font-semibold tracking-tight break-words sm:text-2xl">{req.subject}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge status={req.status} />
              <PriorityBadge priority={req.priority ?? req.suggested_priority} />
              {req.due_date && (
                <span className={`text-xs ${overdue ? 'font-semibold text-red-600' : 'text-slate-500'}`}>
                  Prazo: {fmtDay(req.due_date)}{overdue ? ' (atrasada)' : ''}
                </span>
              )}
            </div>
          </div>
          {isEngineer && <EngineerActions req={req} onDone={load} />}
          {canEmployeeAct && <EmployeeActions req={req} onDone={load} />}
        </div>
      </div>

      {req.status === 'rejeitada' && req.rejection_reason && <Alert tone="info" title="Solicitação cancelada">{req.rejection_reason}</Alert>}
      {req.status === 'nao_executada' && (
        <Alert tone="danger" title={`Não foi possível executar — ${fmtDateTime(req.completed_at)}`}>
          {req.completion_notes}
          {isEngineer && <p className="mt-1 text-xs">Reencaminhe para o mesmo ou outro funcionário, ou cancele a solicitação.</p>}
        </Alert>
      )}
      {req.status === 'concluida' && (
        <Alert tone="success" title={`Serviço concluído em ${fmtDateTime(req.completed_at)}`}>{req.completion_notes}</Alert>
      )}
      {req.status === 'aprovada' && isEngineer && <Alert tone="warning">Esta solicitação ainda não foi encaminhada a nenhum funcionário.</Alert>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Detalhes">
            <p className="text-sm whitespace-pre-wrap">{req.description}</p>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              <Detail label="Local">{req.location}</Detail>
              <Detail label="Setor">{req.department}</Detail>
              <Detail label="Tipo de manutenção">{CATEGORY[req.category]}</Detail>
              <Detail label="Criada por">{req.creator?.full_name ?? '—'} em {fmtDateTime(req.created_at)}</Detail>
              <Detail label="Funcionário responsável">{req.employee?.profile?.full_name ?? 'Não encaminhada'}</Detail>
              {req.assigned_at && <Detail label="Encaminhada em">{fmtDateTime(req.assigned_at)}</Detail>}
              {req.started_at && <Detail label="Início do serviço">{fmtDateTime(req.started_at)}</Detail>}
              {req.completed_at && <Detail label="Encerramento">{fmtDateTime(req.completed_at)}</Detail>}
            </dl>
          </Card>

          <Card title={`Fotografias (${photos.length})`}>
            <PhotoGallery paths={photos.map((p) => p.storage_path)} />
          </Card>

          <Card title={`Materiais (${materials.length})`} actions={canEmployeeAct && <MaterialButton requestId={req.id} onCreated={load} />}>
            {materials.length ? (
              <div className="space-y-3">
                {materials.map((m) => (
                  <MaterialCard key={m.id} m={m} canRespond={isEngineer} canComplement={isAssignedToMe} onChanged={load} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">Nenhuma solicitação de material.</p>
            )}
          </Card>
        </div>

        <Card title="Histórico" className="h-fit">
          <Timeline updates={updates} />
        </Card>
      </div>
    </div>
  )
}

function Timeline({ updates }: { updates: Update[] }) {
  if (!updates.length) return <p className="text-sm text-slate-500">Sem registros.</p>
  return (
    <ol className="relative space-y-5 border-l border-slate-200 pl-5 dark:border-slate-700">
      {updates.map((u) => (
        <li key={u.id} className="relative">
          <span className={`absolute top-1 -left-[25px] size-2.5 rounded-full ring-4 ring-white dark:ring-slate-900 ${u.is_impediment ? 'bg-red-500' : 'bg-brand-500'}`} />
          <p className="text-xs text-slate-500">{fmtDateTime(u.created_at)}</p>
          <p className="text-sm font-medium">
            {u.previous_status && u.previous_status !== u.new_status ? (
              <>{STATUS[u.previous_status].label} → {STATUS[u.new_status].label}</>
            ) : u.previous_status ? (
              'Observação'
            ) : (
              'Solicitação criada'
            )}
          </p>
          <p className="text-xs text-slate-500">{u.author?.full_name ?? '—'} · {ROLE_LABEL[u.author_role]}</p>
          <p className="mt-1 text-sm whitespace-pre-wrap">{u.note}</p>
          {u.is_impediment && <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-red-600"><AlertTriangle className="size-3" /> Impedimento informado</p>}
        </li>
      ))}
    </ol>
  )
}

function MaterialButton({ requestId, onCreated }: { requestId: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" variant="secondary" icon={<Package className="size-3.5" />} onClick={() => setOpen(true)}>Solicitar material</Button>
      <MaterialRequestModal requestId={requestId} open={open} onClose={() => setOpen(false)} onCreated={onCreated} />
    </>
  )
}

// ---------------------------------------------------------------------
// Ações do engenheiro
// ---------------------------------------------------------------------
function EngineerActions({ req, onDone }: { req: Req; onDone: () => void }) {
  const toast = useToast()
  const [modal, setModal] = useState<'' | 'assign' | 'note' | 'cancel'>('')
  const [message, setMessage] = useState('')
  const [priority, setPriority] = useState<Priority>(req.priority ?? req.suggested_priority)
  const [employeeId, setEmployeeId] = useState('')
  const [employees, setEmployees] = useState<Employee[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const closed = req.status === 'concluida' || req.status === 'rejeitada'
  // após "não executada" o mesmo funcionário pode receber o serviço de volta
  const canPickSame = req.status === 'nao_executada'

  useEffect(() => {
    if (modal !== 'assign') return
    supabase
      .from('employees')
      .select('*, profile:profiles!employees_id_fkey(full_name, email, phone, department)')
      .eq('active', true)
      .then(({ data }) => setEmployees(((data as Employee[]) ?? []).sort((a, b) => (a.profile?.full_name ?? '').localeCompare(b.profile?.full_name ?? ''))))
  }, [modal])

  const open = (m: typeof modal) => {
    setError('')
    setMessage('')
    setEmployeeId('')
    setModal(m)
  }

  async function submit() {
    setError('')
    if (modal === 'assign' && !employeeId) return setError('Selecione um funcionário.')
    setSaving(true)
    const res =
      modal === 'assign'
        ? await supabase.rpc('assign_request', { p_request_id: req.id, p_employee_id: employeeId, p_note: message || null, p_priority: priority })
        : modal === 'note'
          ? await supabase.rpc('add_request_note', { p_request_id: req.id, p_note: message, p_visible_to_requester: false })
          : await supabase.rpc('cancel_request', { p_request_id: req.id, p_reason: message })
    setSaving(false)
    if (res.error) return setError(errorMessage(res.error))
    toast.success(modal === 'assign' ? 'Serviço encaminhado' : modal === 'note' ? 'Observação registrada' : 'Solicitação cancelada')
    setModal('')
    onDone()
  }

  const titles = { assign: req.assigned_to ? 'Reencaminhar serviço' : 'Encaminhar para funcionário', note: 'Adicionar observação', cancel: 'Cancelar solicitação', '': '' }

  return (
    <div className="flex flex-wrap gap-2">
      {!closed && (
        <Button size="sm" icon={req.assigned_to ? <RefreshCw className="size-4" /> : <UserCheck className="size-4" />} onClick={() => open('assign')}>
          {req.assigned_to ? 'Reencaminhar' : 'Encaminhar'}
        </Button>
      )}
      <Button variant="secondary" size="sm" icon={<MessageSquarePlus className="size-4" />} onClick={() => open('note')}>Observação</Button>
      {!closed && <Button variant="danger" size="sm" icon={<Ban className="size-4" />} onClick={() => open('cancel')}>Cancelar</Button>}

      <Modal
        open={modal !== ''}
        onClose={() => setModal('')}
        title={titles[modal]}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal('')}>Voltar</Button>
            <Button variant={modal === 'cancel' ? 'danger' : 'primary'} loading={saving} onClick={submit}>Confirmar</Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <p className="text-sm text-slate-500">{req.protocol} · {req.subject}</p>
          {modal === 'assign' && (
            <>
              <Select
                label="Funcionário"
                required
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                placeholder={employees.length ? 'Selecione' : 'Nenhum funcionário ativo'}
                options={employees
                  .filter((e) => canPickSame || e.id !== req.assigned_to)
                  .map((e) => ({ value: e.id, label: `${e.profile?.full_name ?? ''} — ${e.registration}${e.specialty ? ` (${e.specialty})` : ''}` }))}
              />
              <Select label="Grau de importância" value={priority} onChange={(e) => setPriority(e.target.value as Priority)} options={PRIORITY_OPTIONS} />
            </>
          )}
          <Textarea
            label={modal === 'cancel' ? 'Motivo do cancelamento' : modal === 'note' ? 'Observação' : 'Instruções ao funcionário (opcional)'}
            required={modal !== 'assign'}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={4000}
          />
          {modal === 'note' && req.assigned_to && <p className="text-xs text-slate-500">O funcionário responsável será notificado.</p>}
          {modal === 'cancel' && req.assigned_to && <p className="text-xs text-slate-500">O funcionário responsável será notificado e perderá o acesso ao serviço.</p>}
        </div>
      </Modal>
    </div>
  )
}

// ---------------------------------------------------------------------
// Ações do funcionário
// ---------------------------------------------------------------------
function EmployeeActions({ req, onDone }: { req: Req; onDone: () => void }) {
  const toast = useToast()
  const [modal, setModal] = useState<'' | 'status' | 'note'>('')
  const [status, setStatus] = useState<RequestStatus | ''>('')
  const [note, setNote] = useState('')
  const [impediment, setImpediment] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const open = (m: typeof modal) => {
    setError('')
    setNote('')
    setImpediment(false)
    setStatus('')
    setModal(m)
  }

  async function submit() {
    setError('')
    setSaving(true)
    const { error } =
      modal === 'status'
        ? await supabase.rpc('update_service_status', { p_request_id: req.id, p_status: status, p_note: note, p_is_impediment: impediment })
        : await supabase.rpc('add_request_note', { p_request_id: req.id, p_note: note, p_visible_to_requester: false })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast.success(modal === 'status' ? 'Andamento atualizado' : 'Observação registrada', 'O engenheiro foi notificado.')
    setModal('')
    onDone()
  }

  const noteLabel =
    status === 'concluida' ? 'O que foi feito' : status === 'nao_executada' ? 'Por que não foi possível executar' : 'Observação sobre o andamento'

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" icon={<RefreshCw className="size-4" />} onClick={() => open('status')}>Atualizar andamento</Button>
      <Button size="sm" variant="secondary" icon={<MessageSquarePlus className="size-4" />} onClick={() => open('note')}>Observação</Button>
      <Modal
        open={modal !== ''}
        onClose={() => setModal('')}
        title={modal === 'status' ? 'Atualizar andamento do serviço' : 'Adicionar observação'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal('')}>Voltar</Button>
            <Button loading={saving} disabled={modal === 'status' && !status} onClick={submit}>Salvar</Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          {modal === 'status' && (
            <Select
              label="Nova situação"
              required
              value={status}
              onChange={(e) => setStatus(e.target.value as RequestStatus)}
              placeholder="Selecione"
              options={EMPLOYEE_STATUSES.map((s) => ({ value: s, label: s === 'nao_executada' ? 'Não foi possível executar' : STATUS[s].label }))}
            />
          )}
          <Textarea
            label={noteLabel}
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={4000}
            placeholder={status === 'pendente' ? 'Ex.: Serviço pendente. Necessário adquirir uma torneira nova para concluir o reparo.' : ''}
          />
          {modal === 'status' && status !== 'concluida' && status !== 'nao_executada' && (
            <Checkbox label="Há um impedimento para executar o serviço" checked={impediment} onChange={(e) => setImpediment(e.target.checked)} />
          )}
          {(status === 'concluida' || status === 'nao_executada') && (
            <p className="text-xs text-slate-500">Depois de confirmar, o serviço sai da sua lista de pendências. Só o engenheiro pode reabri-lo.</p>
          )}
        </div>
      </Modal>
    </div>
  )
}
