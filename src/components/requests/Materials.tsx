import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, MessageSquareReply, Package, Send } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { MATERIAL_RESPONSE_OPTIONS } from '@/lib/constants'
import { fmtDateTime } from '@/lib/format'
import type { MaterialRequest, MaterialResponse, MaterialResponseType } from '@/lib/types'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Checkbox, Input, Select, Textarea } from '@/components/ui/Field'
import { Alert, Modal } from '@/components/ui/misc'
import { MaterialBadge } from './badges'

export type MaterialRow = MaterialRequest & {
  responses: MaterialResponse[]
  request?: { protocol: string; subject: string } | null
  employee?: { profile: { full_name: string } | null } | null
}

export const MATERIAL_SELECT =
  '*, responses:material_responses(*), request:maintenance_requests(protocol, subject), employee:employees(profile:profiles!employees_id_fkey(full_name))'

export function sortResponses(rows: MaterialRow[]) {
  return rows.map((r) => ({ ...r, responses: [...(r.responses ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)) }))
}

/** Cartão de uma solicitação de material, com histórico e ações por papel. */
export function MaterialCard({ m, canRespond, canComplement, showRequest, onChanged }: { m: MaterialRow; canRespond: boolean; canComplement: boolean; showRequest?: boolean; onChanged: () => void }) {
  const toast = useToast()
  const [mode, setMode] = useState<'' | 'respond' | 'complement'>('')
  const [response, setResponse] = useState<MaterialResponseType | ''>('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    setError('')
    setSaving(true)
    const { error } =
      mode === 'respond'
        ? await supabase.rpc('respond_material_request', { p_material_request_id: m.id, p_response: response, p_message: message || null })
        : await supabase.rpc('complement_material_request', { p_material_request_id: m.id, p_message: message })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast.success(mode === 'respond' ? 'Resposta enviada ao funcionário' : 'Complemento enviado ao engenheiro')
    setMode('')
    setMessage('')
    setResponse('')
    onChanged()
  }

  return (
    <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {m.material_name} <span className="text-slate-500">— {Number(m.quantity).toLocaleString('pt-BR')} {m.unit}</span>
          </p>
          {showRequest && m.request && (
            <Link to={`/solicitacoes/${m.request_id}`} className="text-xs text-brand-600 hover:underline">
              {m.request.protocol} · {m.request.subject}
            </Link>
          )}
          <p className="text-xs text-slate-500">
            {m.employee?.profile?.full_name ? `${m.employee.profile.full_name} · ` : ''}
            {fmtDateTime(m.created_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {m.unavailable && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
              <AlertTriangle className="size-3" /> Indisponível
            </span>
          )}
          <MaterialBadge status={m.status} />
        </div>
      </div>
      <p className="mt-2 text-sm"><span className="text-slate-500">Finalidade:</span> {m.purpose}</p>
      {m.notes && <p className="mt-1 text-sm"><span className="text-slate-500">Observação:</span> {m.notes}</p>}

      {m.responses.length > 0 && (
        <ul className="mt-3 space-y-2 border-l-2 border-slate-200 pl-3 dark:border-slate-700">
          {m.responses.map((r) => (
            <li key={r.id} className="text-sm">
              <p className="text-xs text-slate-500">
                {r.responder_role === 'engenheiro' ? 'Engenheiro' : 'Funcionário'} · {fmtDateTime(r.created_at)}
              </p>
              <p>
                {r.response && <strong>{MATERIAL_RESPONSE_OPTIONS.find((o) => o.value === r.response)?.label}</strong>}
                {r.response && r.message ? ': ' : ''}
                {r.message}
              </p>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {canRespond && (
          <Button size="sm" variant="secondary" icon={<MessageSquareReply className="size-3.5" />} onClick={() => setMode('respond')}>
            Responder
          </Button>
        )}
        {canComplement && m.status === 'informacoes_solicitadas' && (
          <Button size="sm" variant="secondary" icon={<MessageSquareReply className="size-3.5" />} onClick={() => setMode('complement')}>
            Enviar informações
          </Button>
        )}
      </div>

      <Modal
        open={mode !== ''}
        onClose={() => setMode('')}
        title={mode === 'respond' ? 'Responder solicitação de material' : 'Complementar solicitação'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMode('')}>Cancelar</Button>
            <Button loading={saving} disabled={mode === 'respond' && !response} onClick={submit} icon={<Send className="size-4" />}>Enviar</Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <p className="text-sm"><strong>{m.material_name}</strong> — {Number(m.quantity).toLocaleString('pt-BR')} {m.unit}</p>
          {mode === 'respond' && (
            <Select label="Resposta" required value={response} onChange={(e) => setResponse(e.target.value as MaterialResponseType)} options={MATERIAL_RESPONSE_OPTIONS} placeholder="Selecione" />
          )}
          <Textarea
            label="Mensagem"
            required={mode === 'complement' || response === 'nao_autorizado' || response === 'solicitar_informacoes'}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={2000}
          />
        </div>
      </Modal>
    </div>
  )
}

/** Formulário de solicitação de material (funcionário). */
export function MaterialRequestModal({ requestId, open, onClose, onCreated }: { requestId: string; open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast()
  const [v, setV] = useState({ name: '', quantity: '1', unit: 'un', purpose: '', unavailable: false, notes: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const qty = Number(v.quantity.replace(',', '.'))
    if (v.name.trim().length < 2) return setError('Informe o nome do material.')
    if (!(qty > 0)) return setError('A quantidade deve ser maior que zero.')
    if (v.purpose.trim().length < 5) return setError('Explique a finalidade (mínimo de 5 caracteres).')
    setSaving(true)
    const { error } = await supabase.rpc('create_material_request', {
      p_request_id: requestId,
      p_material_name: v.name,
      p_quantity: qty,
      p_unit: v.unit,
      p_purpose: v.purpose,
      p_unavailable: v.unavailable,
      p_notes: v.notes || null,
    })
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast.success('Material solicitado', 'O engenheiro foi notificado.')
    setV({ name: '', quantity: '1', unit: 'un', purpose: '', unavailable: false, notes: '' })
    onCreated()
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title="Solicitar material">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label="Nome do material" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={150} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Quantidade" required inputMode="decimal" value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} />
          <Input label="Unidade" required value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value })} maxLength={20} placeholder="un, m, kg, L..." />
        </div>
        <Textarea label="Finalidade" required rows={3} value={v.purpose} onChange={(e) => setV({ ...v, purpose: e.target.value })} maxLength={1000} />
        <Checkbox label="O material está indisponível no estoque" checked={v.unavailable} onChange={(e) => setV({ ...v, unavailable: e.target.checked })} />
        <Textarea label="Observação" rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} maxLength={1000} />
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={saving} icon={<Package className="size-4" />}>Solicitar</Button>
        </div>
      </form>
    </Modal>
  )
}
