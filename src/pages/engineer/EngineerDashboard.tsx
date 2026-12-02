import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CalendarClock, CheckCircle2, ClipboardList, Clock, FilePlus2, Hourglass, Loader, Package, RotateCcw, UserCog, XCircle, PlayCircle,
} from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { CATEGORY, PRIORITY_OPTIONS, STATUS_OPTIONS } from '@/lib/constants'
import { fmtMonth } from '@/lib/format'
import { useRealtimeRefresh } from '@/lib/useRealtime'
import type { DashboardData, Employee } from '@/lib/types'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Field'
import { Alert, Card, PageHeader, Spinner, StatCard } from '@/components/ui/misc'
import { ColumnChart, RankChart } from '@/components/charts/Charts'
import { RequestList, REQUEST_SELECT, normalizeRows, type RequestRow } from '@/components/requests/RequestList'

const EMPTY = { from: '', to: '', employee: '', department: '', status: '', priority: '' }

export function EngineerDashboard() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [filters, setFilters] = useState(EMPTY)
  const [data, setData] = useState<DashboardData | null>(null)
  const [pending, setPending] = useState<RequestRow[]>([])
  const [employees, setEmployees] = useState<{ value: string; label: string }[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setError('')
    const [dash, list] = await Promise.all([
      supabase.rpc('engineer_dashboard', {
        p_from: filters.from || null,
        p_to: filters.to || null,
        p_employee: filters.employee || null,
        p_department: filters.department || null,
        p_status: filters.status || null,
        p_priority: filters.priority || null,
      }),
      supabase.from('maintenance_requests').select(REQUEST_SELECT).in('status', ['aprovada', 'nao_executada']).order('created_at').limit(10),
    ])
    if (dash.error) setError(errorMessage(dash.error))
    else setData(dash.data as DashboardData)
    setPending(normalizeRows(list.data))
    setLoading(false)
  }, [filters])

  useEffect(() => {
    void load()
  }, [load])
  useRealtimeRefresh(['maintenance_requests', 'material_requests'], load)

  useEffect(() => {
    supabase
      .from('employees')
      .select('id, registration, profile:profiles!employees_id_fkey(full_name)')
      .then(({ data }) =>
        setEmployees(((data as unknown as Employee[]) ?? []).map((e) => ({ value: e.id, label: e.profile?.full_name ?? e.registration })).sort((a, b) => a.label.localeCompare(b.label))),
      )
  }, [])

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const hasFilters = Object.values(filters).some(Boolean)

  if (loading && !data) return <Spinner />
  const t = data?.totals

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Olá, ${profile?.full_name?.split(' ')[0] ?? ''}`}
        description="Visão geral da manutenção."
        actions={<Button icon={<FilePlus2 className="size-4" />} onClick={() => navigate('/solicitacoes/nova')}>Nova solicitação</Button>}
      />

      <Card bodyClassName="p-4">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Input label="De" type="date" value={filters.from} onChange={set('from')} />
          <Input label="Até" type="date" value={filters.to} onChange={set('to')} />
          <Select label="Funcionário" value={filters.employee} onChange={set('employee')} options={employees} placeholder="Todos" />
          <Select label="Setor" value={filters.department} onChange={set('department')} options={(data?.departments ?? []).map((d) => ({ value: d, label: d }))} placeholder="Todos" />
          <Select label="Situação" value={filters.status} onChange={set('status')} options={STATUS_OPTIONS} placeholder="Todas" />
          <Select label="Prioridade" value={filters.priority} onChange={set('priority')} options={PRIORITY_OPTIONS} placeholder="Todas" />
        </div>
        {hasFilters && (
          <div className="mt-3 flex justify-end">
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setFilters(EMPTY)}>Limpar filtros</Button>
          </div>
        )}
      </Card>

      {error && <Alert tone="danger">{error}</Alert>}

      {t && data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
            <StatCard label="Total de solicitações" value={t.total} icon={ClipboardList} tone="info" onClick={() => navigate('/solicitacoes')} />
            <StatCard label="Aguardando encaminhamento" value={t.aguardando_encaminhamento} icon={Hourglass} tone="warning" onClick={() => navigate('/solicitacoes?status=aprovada')} />
            <StatCard label="Aguardando funcionário" value={t.aguardando_funcionario} icon={Loader} tone="neutral" onClick={() => navigate('/solicitacoes?status=aguardando_funcionario')} />
            <StatCard label="Pendentes" value={t.pendente} icon={Clock} tone="warning" onClick={() => navigate('/solicitacoes?status=pendente')} />
            <StatCard label="Em andamento" value={t.em_andamento} icon={PlayCircle} tone="info" onClick={() => navigate('/solicitacoes?status=em_andamento')} />
            <StatCard label="Aguardando material" value={t.aguardando_material} icon={Package} tone="violet" onClick={() => navigate('/solicitacoes?status=aguardando_material')} />
            <StatCard label="Não executadas" value={t.nao_executada} icon={XCircle} tone="danger" onClick={() => navigate('/solicitacoes?status=nao_executada')} />
            <StatCard label="Concluídas" value={t.concluida} icon={CheckCircle2} tone="success" onClick={() => navigate('/solicitacoes?status=concluida')} />
            <StatCard label="Atrasadas" value={t.atrasadas} icon={CalendarClock} tone="danger" onClick={() => navigate('/solicitacoes?status=atrasadas')} />
            <StatCard label="Funcionários ativos" value={data.employees_active} icon={UserCog} tone="neutral" onClick={() => navigate('/funcionarios')} />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Solicitações criadas e concluídas por mês">
              <ColumnChart
                data={data.by_month.map((m) => ({ ...m, label: fmtMonth(m.month) }))}
                xKey="label"
                series={[
                  { key: 'created', label: 'Criadas' },
                  { key: 'completed', label: 'Concluídas' },
                ]}
              />
            </Card>
            <Card title="Desempenho por funcionário">
              {data.by_employee.some((e) => e.total > 0) ? (
                <RankChart
                  data={data.by_employee.filter((e) => e.total > 0).slice(0, 10)}
                  labelKey="name"
                  stacked
                  series={[
                    { key: 'completed', label: 'Concluídos' },
                    { key: 'in_progress', label: 'Em execução' },
                  ]}
                />
              ) : (
                <p className="py-10 text-center text-sm text-slate-500">Nenhum serviço atribuído no período.</p>
              )}
            </Card>
            <Card title="Serviços por setor">
              {data.by_department.length ? (
                <RankChart data={data.by_department.slice(0, 10)} labelKey="department" series={[{ key: 'total', label: 'Solicitações' }]} />
              ) : (
                <p className="py-10 text-center text-sm text-slate-500">Sem dados no período.</p>
              )}
            </Card>
            <Card title="Tipos de manutenção mais solicitados">
              {data.by_category.length ? (
                <RankChart data={data.by_category.map((c) => ({ ...c, label: CATEGORY[c.category] }))} labelKey="label" series={[{ key: 'total', label: 'Solicitações' }]} />
              ) : (
                <p className="py-10 text-center text-sm text-slate-500">Sem dados no período.</p>
              )}
            </Card>
          </div>

          <Card title="Quantidade de serviços por funcionário" bodyClassName="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
              <thead>
                <tr>
                  <th className="table-th">Funcionário</th>
                  <th className="table-th text-right">Total</th>
                  <th className="table-th text-right">Concluídos</th>
                  <th className="table-th text-right">Em execução</th>
                  <th className="table-th text-right">Não executados</th>
                  <th className="table-th text-right">Tempo médio (h)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.by_employee.map((e) => (
                  <tr key={e.employee_id}>
                    <td className="table-td">{e.name}{!e.active && <span className="ml-2 text-xs text-slate-400">(desativado)</span>}</td>
                    <td className="table-td text-right tabular-nums">{e.total}</td>
                    <td className="table-td text-right tabular-nums">{e.completed}</td>
                    <td className="table-td text-right tabular-nums">{e.in_progress}</td>
                    <td className="table-td text-right tabular-nums">{e.not_done}</td>
                    <td className="table-td text-right tabular-nums">{e.avg_hours ?? '—'}</td>
                  </tr>
                ))}
                {!data.by_employee.length && (
                  <tr><td className="table-td text-center text-slate-500" colSpan={6}>Nenhum funcionário cadastrado.</td></tr>
                )}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <Card title="Precisam de ação: sem funcionário ou não executadas" bodyClassName="" actions={<Button size="sm" variant="ghost" onClick={() => navigate('/solicitacoes')}>Ver todas</Button>}>
        <RequestList rows={pending} showEmployee emptyText="Nada pendente de ação do engenheiro." />
      </Card>
    </div>
  )
}
