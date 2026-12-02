import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { fmtDateTime } from '@/lib/format'
import type { AuditLog } from '@/lib/types'
import { Button } from '@/components/ui/Button'
import { Alert, Card, EmptyState, PageHeader, Spinner } from '@/components/ui/misc'

type Row = AuditLog & { actor: { full_name: string } | null }
const PAGE = 50

const ACTION_LABEL: Record<string, string> = {
  'sistema.inicializado': 'Sistema inicializado',
  'solicitacao.criada': 'Solicitação criada',
  'solicitacao.aprovar': 'Solicitação aprovada',
  'solicitacao.rejeitar': 'Solicitação rejeitada',
  'solicitacao.solicitar_informacoes': 'Informações solicitadas',
  'solicitacao.encaminhada': 'Serviço encaminhado',
  'solicitacao.cancelada': 'Solicitação cancelada',
  'validacao.validado': 'Cadastro validado',
  'validacao.rejeitado': 'Cadastro rejeitado',
  'validacao.bloqueado': 'Cadastro bloqueado',
  'validacao.aguardando': 'Cadastro reaberto',
  'validacao.reenviada': 'Cadastro reenviado',
  'rg.visualizado': 'RG visualizado',
  'funcionario.criado': 'Funcionário criado',
  'funcionario.editado': 'Funcionário editado',
  'funcionario.senha_redefinida': 'Senha de funcionário redefinida',
  'usuario.desativado': 'Usuário desativado',
  'usuario.reativado': 'Usuário reativado',
}

export function AuditPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')

  async function load(offset: number) {
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*, actor:profiles!audit_logs_actor_id_fkey(full_name)')
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE - 1)
    if (error) setError(errorMessage(error))
    else {
      setRows((r) => (offset ? [...r, ...(data as Row[])] : (data as Row[])))
      setMore((data ?? []).length === PAGE)
    }
    setLoading(false)
  }

  useEffect(() => {
    void load(0)
  }, [])

  return (
    <div>
      <PageHeader title="Auditoria" description="Registro das operações administrativas e alterações importantes." />
      {error && <div className="mb-4"><Alert tone="danger">{error}</Alert></div>}
      <Card bodyClassName="">
        {loading ? (
          <Spinner />
        ) : !rows.length ? (
          <EmptyState icon={History} title="Nenhum registro" />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => {
              const details = Object.entries(r.details ?? {}).filter(([, v]) => v !== null && v !== '')
              return (
                <li key={r.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium">{ACTION_LABEL[r.action] ?? r.action}</p>
                    <p className="text-xs text-slate-500">{fmtDateTime(r.created_at)}</p>
                  </div>
                  <p className="text-xs text-slate-500">por {r.actor?.full_name ?? 'sistema'} · {r.entity}{r.entity_id ? ` · ${r.entity_id.slice(0, 8)}` : ''}</p>
                  {details.length > 0 && (
                    <p className="mt-1 text-xs break-words text-slate-600 dark:text-slate-400">
                      {details.map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ')}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {more && (
          <div className="border-t border-slate-200 p-3 text-center dark:border-slate-800">
            <Button variant="secondary" size="sm" onClick={() => load(rows.length)}>Carregar mais</Button>
          </div>
        )}
      </Card>
    </div>
  )
}
