import { useEffect, useState } from 'react'
import { FileDown, RotateCcw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { PRIORITY, PRIORITY_OPTIONS, STATUS, STATUS_OPTIONS } from '@/lib/constants'
import { fmtDay, todayISO } from '@/lib/format'
import type { Employee, MaintenanceRequest } from '@/lib/types'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Field'
import { Alert, Card, PageHeader } from '@/components/ui/misc'

const SELECT = '*, employee:employees!maintenance_requests_assigned_to_fkey(profile:profiles!employees_id_fkey(full_name))'
type Raw = MaintenanceRequest & { employee: { profile: { full_name: string } | null } | null }

function firstOfMonth() {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('sv-SE')
}

/** Busca todas as linhas em páginas de 1000 (limite padrão da API). */
async function fetchAll(build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const out: Raw[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await build(page * 1000, page * 1000 + 999)
    if (error) throw error
    out.push(...((data as Raw[]) ?? []))
    if (!data || data.length < 1000) return out
  }
}

export function ReportsPage() {
  const { profile } = useAuth()
  const toast = useToast()
  const [f, setF] = useState({ from: firstOfMonth(), to: todayISO(), employee: '', status: '', priority: '' })
  const [employees, setEmployees] = useState<{ value: string; label: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))

  useEffect(() => {
    supabase
      .from('employees')
      .select('id, registration, profile:profiles!employees_id_fkey(full_name)')
      .then(({ data }) =>
        setEmployees(((data as unknown as Employee[]) ?? []).map((e) => ({ value: e.id, label: e.profile?.full_name ?? e.registration })).sort((a, b) => a.label.localeCompare(b.label))),
      )
  }, [])

  async function generate() {
    setError('')
    if (f.from && f.to && f.from > f.to) return setError('A data inicial deve ser anterior à final.')
    setLoading(true)
    try {
      const fromTs = f.from ? new Date(`${f.from}T00:00:00`).toISOString() : null
      const toTs = f.to ? new Date(`${f.to}T23:59:59.999`).toISOString() : null

      // Requisições: criadas no período
      const requests = await fetchAll((a, b) => {
        let q = supabase.from('maintenance_requests').select(SELECT).order('created_at')
        if (fromTs) q = q.gte('created_at', fromTs)
        if (toTs) q = q.lte('created_at', toTs)
        if (f.employee) q = q.eq('assigned_to', f.employee)
        if (f.status) q = q.eq('status', f.status)
        if (f.priority) q = q.eq('priority', f.priority)
        return q.range(a, b)
      })
      // Entregas: encerradas pelo funcionário no período (concluídas ou não executadas)
      const deliveries = await fetchAll((a, b) => {
        let q = supabase.from('maintenance_requests').select(SELECT).in('status', ['concluida', 'nao_executada']).order('completed_at')
        if (fromTs) q = q.gte('completed_at', fromTs)
        if (toTs) q = q.lte('completed_at', toTs)
        if (f.employee) q = q.eq('assigned_to', f.employee)
        if (f.priority) q = q.eq('priority', f.priority)
        return q.range(a, b)
      })

      const flat = (r: Raw) => ({ ...r, employee: r.employee?.profile?.full_name ?? null })
      const filters = [
        f.employee && `funcionário: ${employees.find((e) => e.value === f.employee)?.label}`,
        f.status && `situação: ${STATUS[f.status as keyof typeof STATUS].label}`,
        f.priority && `prioridade: ${PRIORITY[f.priority as keyof typeof PRIORITY].label}`,
      ].filter(Boolean)

      // carregado só quando necessário (biblioteca de PDF é grande)
      const { buildReportPdf } = await import('@/lib/report')
      const doc = buildReportPdf(requests.map(flat), deliveries.map(flat), {
        periodLabel: `${f.from ? fmtDay(f.from) : 'início'} a ${f.to ? fmtDay(f.to) : 'hoje'}`,
        filtersLabel: filters.length ? filters.join(' · ') : 'nenhum',
        generatedBy: profile?.full_name ?? 'engenheiro',
      })
      doc.save(`relatorio-manutencao_${f.from || 'inicio'}_${f.to || todayISO()}.pdf`)
      toast.success('Relatório gerado', `${requests.length} requisições e ${deliveries.length} entregas.`)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Relatórios" description="Exporte em PDF as requisições criadas e as entregas (serviços encerrados) de um período." />
      <Card>
        <div className="space-y-5">
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="De" type="date" value={f.from} onChange={set('from')} />
            <Input label="Até" type="date" value={f.to} onChange={set('to')} />
            <Select label="Funcionário" value={f.employee} onChange={set('employee')} options={employees} placeholder="Todos" />
            <Select label="Prioridade" value={f.priority} onChange={set('priority')} options={PRIORITY_OPTIONS} placeholder="Todas" />
            <Select label="Situação (requisições)" value={f.status} onChange={set('status')} options={STATUS_OPTIONS} placeholder="Todas" wrapperClassName="sm:col-span-2" />
          </div>
          <Alert tone="info">
            <strong>Requisições:</strong> solicitações criadas no período, com prioridade, prazo, funcionário e situação.{' '}
            <strong>Entregas:</strong> serviços que o funcionário encerrou no período (concluídos ou não executados), com tempo de execução e a descrição informada.
          </Alert>
          <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end dark:border-slate-800">
            <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setF({ from: firstOfMonth(), to: todayISO(), employee: '', status: '', priority: '' })}>
              Limpar
            </Button>
            <Button loading={loading} icon={<FileDown className="size-4" />} onClick={generate}>Gerar PDF</Button>
          </div>
        </div>
      </Card>
    </div>
  )
}
