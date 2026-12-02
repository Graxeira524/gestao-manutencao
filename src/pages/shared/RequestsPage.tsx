import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, FilePlus2, Search } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { PRIORITY_OPTIONS, STATUS_OPTIONS, ACTIVE_SERVICE_STATUSES } from '@/lib/constants'
import { useRealtimeRefresh } from '@/lib/useRealtime'
import { useRole } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Field'
import { Alert, Card, PageHeader, Spinner } from '@/components/ui/misc'
import { RequestList, REQUEST_SELECT, normalizeRows, type RequestRow } from '@/components/requests/RequestList'

const PAGE = 20

/**
 * Lista de solicitações. O conteúdo depende do papel e é restringido pelo RLS:
 * engenheiro vê todas, solicitante só as próprias, funcionário só as atribuídas.
 */
export function RequestsPage() {
  const { isEngineer } = useRole()
  const [params, setParams] = useSearchParams()
  const [rows, setRows] = useState<RequestRow[]>([])
  const [count, setCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [departments, setDepartments] = useState<string[]>([])
  const [search, setSearch] = useState(params.get('q') ?? '')

  const status = params.get('status') ?? ''
  const priority = params.get('prioridade') ?? ''
  const department = params.get('setor') ?? ''
  const q = params.get('q') ?? ''
  const page = Math.max(0, Number(params.get('p') ?? 0))

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    if (k !== 'p') next.delete('p')
    setParams(next, { replace: true })
  }

  const load = useCallback(async () => {
    setError('')
    let query = supabase.from('maintenance_requests').select(REQUEST_SELECT, { count: 'exact' }).order('created_at', { ascending: false })
    if (status === 'ativos') query = query.in('status', ACTIVE_SERVICE_STATUSES)
    else if (status === 'atrasadas') query = query.lt('due_date', new Date().toLocaleDateString('sv-SE')).in('status', ['aprovada', ...ACTIVE_SERVICE_STATUSES])
    else if (status) query = query.eq('status', status)
    if (priority) query = query.or(`priority.eq.${priority},and(priority.is.null,suggested_priority.eq.${priority})`)
    if (department) query = query.eq('department', department)
    const term = q.replace(/[^\p{L}\p{N}\s-]/gu, '').trim()
    if (term) query = query.or(`protocol.ilike.%${term}%,subject.ilike.%${term}%,location.ilike.%${term}%`)
    const { data, error, count } = await query.range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) setError(errorMessage(error))
    else {
      setRows(normalizeRows(data))
      setCount(count ?? 0)
    }
    setLoading(false)
  }, [status, priority, department, q, page])

  useEffect(() => {
    void load()
  }, [load])
  useRealtimeRefresh(['maintenance_requests'], load)

  useEffect(() => {
    if (!isEngineer) return
    supabase
      .from('maintenance_requests')
      .select('department')
      .then(({ data }) => setDepartments([...new Set((data ?? []).map((d) => d.department as string))].sort()))
  }, [isEngineer])

  const title = isEngineer ? 'Solicitações' : 'Meus serviços'
  const description = isEngineer
    ? 'Todas as solicitações de manutenção.'
    : 'Serviços encaminhados a você pelo engenheiro.'

  const statusOptions = [
    { value: 'ativos', label: 'Em execução (todas)' },
    { value: 'atrasadas', label: 'Atrasadas (prazo vencido)' },
    ...STATUS_OPTIONS,
  ]
  const pages = Math.ceil(count / PAGE)

  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        actions={isEngineer && <Link to="/solicitacoes/nova"><Button icon={<FilePlus2 className="size-4" />}>Nova solicitação</Button></Link>}
      />
      <Card bodyClassName="">
        <form
          className="grid gap-3 border-b border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-800"
          onSubmit={(e) => {
            e.preventDefault()
            setParam('q', search.trim())
          }}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-slate-400" />
            <Input placeholder="Protocolo, assunto ou local" value={search} onChange={(e) => setSearch(e.target.value)} onBlur={() => setParam('q', search.trim())} className="pl-9" aria-label="Buscar" />
          </div>
          <Select aria-label="Situação" value={status} onChange={(e) => setParam('status', e.target.value)} options={statusOptions} placeholder="Todas as situações" />
          <Select aria-label="Prioridade" value={priority} onChange={(e) => setParam('prioridade', e.target.value)} options={PRIORITY_OPTIONS} placeholder="Todas as prioridades" />
          {isEngineer && <Select aria-label="Setor" value={department} onChange={(e) => setParam('setor', e.target.value)} options={departments.map((d) => ({ value: d, label: d }))} placeholder="Todos os setores" />}
        </form>
        {error && <div className="p-4"><Alert tone="danger">{error}</Alert></div>}
        {loading ? <Spinner /> : <RequestList rows={rows} showEmployee={isEngineer} />}
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800">
            <span className="text-slate-500">{count} registros · página {page + 1} de {pages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setParam('p', String(page - 1))} icon={<ChevronLeft className="size-4" />}>Anterior</Button>
              <Button size="sm" variant="secondary" disabled={page + 1 >= pages} onClick={() => setParam('p', String(page + 1))}>Próxima <ChevronRight className="size-4" /></Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
