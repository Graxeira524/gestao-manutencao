import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bell, CheckCircle2, Clock, Inbox, MessageSquare, Package, PlayCircle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { ACTIVE_SERVICE_STATUSES } from '@/lib/constants'
import { fmtRelative } from '@/lib/format'
import { useRealtimeRefresh } from '@/lib/useRealtime'
import type { MaintenanceRequest } from '@/lib/types'
import { useAuth } from '@/contexts/AuthContext'
import { useNotifications } from '@/contexts/NotificationsContext'
import { Button } from '@/components/ui/Button'
import { Card, PageHeader, Spinner, StatCard } from '@/components/ui/misc'
import { RequestList, REQUEST_SELECT, normalizeRows, type RequestRow } from '@/components/requests/RequestList'

export function EmployeeDashboard() {
  const { profile, session } = useAuth()
  const { items } = useNotifications()
  const navigate = useNavigate()
  const [rows, setRows] = useState<RequestRow[]>([])
  const [loading, setLoading] = useState(true)

  // RLS já limita aos serviços atribuídos a este funcionário
  const load = useCallback(async () => {
    const { data } = await supabase.from('maintenance_requests').select(REQUEST_SELECT).order('updated_at', { ascending: false }).limit(300)
    setRows(normalizeRows(data))
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])
  useRealtimeRefresh(['maintenance_requests'], load, session ? `assigned_to=eq.${session.user.id}` : undefined)

  const count = (s: MaintenanceRequest['status']) => rows.filter((r) => r.status === s).length
  const active = rows.filter((r) => ACTIVE_SERVICE_STATUSES.includes(r.status))
  const messages = items.filter((n) => n.type === 'nova_mensagem' && !n.read_at).length

  if (loading) return <Spinner />
  return (
    <div className="space-y-6">
      <PageHeader title={`Olá, ${profile?.full_name?.split(' ')[0] ?? ''}`} description="Seus serviços de manutenção." />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <StatCard label="Novos recebidos" value={count('aguardando_funcionario')} icon={Inbox} tone="info" onClick={() => navigate('/servicos?status=aguardando_funcionario')} />
        <StatCard label="Pendentes" value={count('pendente')} icon={Clock} tone="warning" onClick={() => navigate('/servicos?status=pendente')} />
        <StatCard label="Em andamento" value={count('em_andamento')} icon={PlayCircle} tone="info" onClick={() => navigate('/servicos?status=em_andamento')} />
        <StatCard label="Aguardando material" value={count('aguardando_material')} icon={Package} tone="violet" onClick={() => navigate('/servicos?status=aguardando_material')} />
        <StatCard label="Concluídos" value={count('concluida')} icon={CheckCircle2} tone="success" onClick={() => navigate('/servicos?status=concluida')} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Serviços em aberto" bodyClassName="" className="lg:col-span-2" actions={<Link to="/servicos"><Button size="sm" variant="ghost">Ver todos</Button></Link>}>
          <RequestList rows={active} emptyText="Nenhum serviço em aberto." />
        </Card>
        <div className="space-y-6">
          <Card title="Mensagens do engenheiro" actions={<Link to="/chat"><Button size="sm" variant="ghost">Abrir chat</Button></Link>}>
            <div className="flex items-center gap-3">
              <MessageSquare className="size-8 text-brand-600" />
              <p className="text-sm">{messages ? `${messages} conversa(s) com mensagens não lidas.` : 'Nenhuma mensagem nova.'}</p>
            </div>
          </Card>
          <Card title="Notificações recentes" actions={<Link to="/notificacoes"><Button size="sm" variant="ghost">Ver todas</Button></Link>}>
            <ul className="space-y-3">
              {items.slice(0, 5).map((n) => (
                <li key={n.id} className="flex gap-2">
                  <Bell className={`mt-0.5 size-4 shrink-0 ${n.read_at ? 'text-slate-300' : 'text-brand-600'}`} />
                  <div className="min-w-0">
                    <Link to={n.link ?? '/notificacoes'} className="block truncate text-sm font-medium hover:text-brand-600">{n.title}</Link>
                    <p className="text-xs text-slate-500">{fmtRelative(n.created_at)}</p>
                  </div>
                </li>
              ))}
              {!items.length && <li className="text-sm text-slate-500">Nenhuma notificação.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
