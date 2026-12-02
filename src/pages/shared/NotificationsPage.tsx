import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, Trash2 } from 'lucide-react'
import { fmtDateTime } from '@/lib/format'
import { useNotifications } from '@/contexts/NotificationsContext'
import { Button } from '@/components/ui/Button'
import { Card, EmptyState, PageHeader, Spinner } from '@/components/ui/misc'

export function NotificationsPage() {
  const { items, unread, loading, markRead, remove } = useNotifications()
  const [onlyUnread, setOnlyUnread] = useState(false)
  const navigate = useNavigate()
  const list = onlyUnread ? items.filter((n) => !n.read_at) : items

  return (
    <div>
      <PageHeader
        title="Notificações"
        description={`${unread} não lida(s)`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setOnlyUnread((v) => !v)}>{onlyUnread ? 'Mostrar todas' : 'Somente não lidas'}</Button>
            <Button size="sm" icon={<CheckCheck className="size-4" />} disabled={!unread} onClick={() => markRead()}>Marcar todas como lidas</Button>
          </>
        }
      />
      <Card bodyClassName="">
        {loading ? (
          <Spinner />
        ) : !list.length ? (
          <EmptyState icon={Bell} title="Nenhuma notificação" />
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((n) => (
              <li key={n.id} className={`flex items-start gap-3 px-4 py-3 ${!n.read_at ? 'bg-brand-50/50 dark:bg-brand-800/10' : ''}`}>
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-brand-600'}`} aria-label={n.read_at ? 'Lida' : 'Não lida'} />
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => {
                    void markRead([n.id])
                    if (n.link) navigate(n.link)
                  }}
                >
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{n.body}</p>
                  <p className="mt-1 text-xs text-slate-400">{fmtDateTime(n.created_at)}{n.link ? ' · clique para abrir' : ''}</p>
                </button>
                <button onClick={() => void remove(n.id)} className="rounded p-1 text-slate-400 hover:text-red-600" aria-label="Excluir notificação">
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
