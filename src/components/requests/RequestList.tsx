import { Link } from 'react-router-dom'
import { ChevronRight, ClipboardList, MapPin } from 'lucide-react'
import type { MaintenanceRequest } from '@/lib/types'
import { CATEGORY } from '@/lib/constants'
import { fmtDateTime, fmtDay, isOverdue } from '@/lib/format'
import { EmptyState } from '@/components/ui/misc'
import { PriorityBadge, StatusBadge } from './badges'

export type RequestRow = MaintenanceRequest & {
  requester?: { full_name: string } | null
  employee?: { full_name: string } | null
}

/** Lista responsiva: tabela no desktop, cartões no celular. */
export function RequestList({ rows, showRequester, showEmployee, emptyText = 'Nenhuma solicitação encontrada.' }: { rows: RequestRow[]; showRequester?: boolean; showEmployee?: boolean; emptyText?: string }) {
  if (!rows.length) return <EmptyState icon={ClipboardList} title={emptyText} />

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
          <thead className="bg-slate-50 dark:bg-slate-900/60">
            <tr>
              <th className="table-th">Protocolo</th>
              <th className="table-th">Assunto</th>
              {showRequester && <th className="table-th">Solicitante</th>}
              {showEmployee && <th className="table-th">Funcionário</th>}
              <th className="table-th">Prioridade</th>
              <th className="table-th">Situação</th>
              <th className="table-th">Abertura</th>
              <th className="table-th">Prazo</th>
              <th className="table-th"><span className="sr-only">Abrir</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="table-td font-mono text-xs font-medium whitespace-nowrap">{r.protocol}</td>
                <td className="table-td max-w-xs">
                  <Link to={`/solicitacoes/${r.id}`} className="block truncate font-medium hover:text-brand-600">{r.subject}</Link>
                  <p className="truncate text-xs text-slate-500">{CATEGORY[r.category]} · {r.location}</p>
                </td>
                {showRequester && <td className="table-td whitespace-nowrap">{r.requester?.full_name ?? '—'}</td>}
                {showEmployee && <td className="table-td whitespace-nowrap">{r.employee?.full_name ?? '—'}</td>}
                <td className="table-td"><PriorityBadge priority={r.priority ?? r.suggested_priority} /></td>
                <td className="table-td"><StatusBadge status={r.status} /></td>
                <td className="table-td text-xs whitespace-nowrap text-slate-500">{fmtDateTime(r.created_at)}</td>
                <td className={`table-td text-xs whitespace-nowrap ${isOverdue(r) ? 'font-semibold text-red-600' : 'text-slate-500'}`}>{fmtDay(r.due_date)}{isOverdue(r) ? ' · atrasada' : ''}</td>
                <td className="table-td text-right">
                  <Link to={`/solicitacoes/${r.id}`} className="inline-flex rounded p-1 text-slate-400 hover:text-brand-600" aria-label={`Abrir ${r.protocol}`}>
                    <ChevronRight className="size-4" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
        {rows.map((r) => (
          <li key={r.id}>
            <Link to={`/solicitacoes/${r.id}`} className="block space-y-2 px-4 py-3 active:bg-slate-50 dark:active:bg-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium text-slate-500">{r.protocol}</span>
                <StatusBadge status={r.status} />
              </div>
              <p className="font-medium">{r.subject}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{r.location}</span>
                <PriorityBadge priority={r.priority ?? r.suggested_priority} />
                {showRequester && r.requester && <span>{r.requester.full_name}</span>}
                {showEmployee && r.employee && <span>→ {r.employee.full_name}</span>}
                <span>{fmtDateTime(r.created_at)}</span>
                {r.due_date && <span className={isOverdue(r) ? 'font-semibold text-red-600' : ''}>Prazo {fmtDay(r.due_date)}{isOverdue(r) ? ' (atrasada)' : ''}</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Seleção padrão com nomes do solicitante e do funcionário (RLS limita o que cada um vê). */
export const REQUEST_SELECT =
  '*, requester:profiles!maintenance_requests_requester_id_fkey(full_name), employee:employees!maintenance_requests_assigned_to_fkey(profile:profiles!employees_id_fkey(full_name))'

/** Achata o join de funcionário -> perfil retornado pelo PostgREST. */
export function normalizeRows(data: unknown[] | null): RequestRow[] {
  return ((data ?? []) as (MaintenanceRequest & { requester: { full_name: string } | null; employee: { profile: { full_name: string } | null } | null })[]).map((r) => ({
    ...r,
    employee: r.employee?.profile ?? null,
  }))
}
