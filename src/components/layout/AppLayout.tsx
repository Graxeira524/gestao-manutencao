import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bell, ClipboardList, FilePlus2, Gauge, History, LogOut, Menu, MessageSquare, Moon, Package,
  FileText, ShieldCheck, Sun, User, UserCog, Wrench, X, type LucideIcon,
} from 'lucide-react'
import { useAuth, useRole } from '@/contexts/AuthContext'
import { useNotifications } from '@/contexts/NotificationsContext'
import { useTheme } from '@/contexts/ThemeContext'
import { ROLE_LABEL } from '@/lib/constants'
import { fmtRelative } from '@/lib/format'
import { Avatar } from '@/components/ui/misc'
import type { AppRole } from '@/lib/types'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  badge?: 'chat' | 'notifications'
}

const NAV: Record<AppRole, NavItem[]> = {
  engenheiro: [
    { to: '/', label: 'Painel', icon: Gauge },
    { to: '/solicitacoes/nova', label: 'Nova solicitação', icon: FilePlus2 },
    { to: '/solicitacoes', label: 'Solicitações', icon: ClipboardList },
    { to: '/relatorios', label: 'Relatórios (PDF)', icon: FileText },
    { to: '/funcionarios', label: 'Funcionários', icon: UserCog },
    { to: '/materiais', label: 'Materiais', icon: Package },
    { to: '/chat', label: 'Mensagens', icon: MessageSquare, badge: 'chat' },
    { to: '/notificacoes', label: 'Notificações', icon: Bell, badge: 'notifications' },
    { to: '/auditoria', label: 'Auditoria', icon: History },
  ],
  funcionario: [
    { to: '/', label: 'Painel', icon: Gauge },
    { to: '/servicos', label: 'Meus serviços', icon: Wrench },
    { to: '/materiais', label: 'Materiais', icon: Package },
    { to: '/chat', label: 'Mensagens', icon: MessageSquare, badge: 'chat' },
    { to: '/notificacoes', label: 'Notificações', icon: Bell, badge: 'notifications' },
  ],
  // perfil antigo, sem acesso no fluxo atual
  solicitante: [],
}

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <div className="flex size-9 items-center justify-center rounded-lg bg-brand-700 text-white shadow-sm">
        <Wrench className="size-5" />
      </div>
      <div className="leading-tight">
        <p className="text-sm font-bold tracking-tight">GESTÃO DE</p>
        <p className="text-xs font-semibold tracking-widest text-brand-600 dark:text-brand-200">MANUTENÇÃO</p>
      </div>
    </Link>
  )
}

function NotificationBell() {
  const { items, unread, markRead } = useNotifications()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        aria-label={`Notificações (${unread} não lidas)`}
      >
        <Bell className="size-5" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-4 font-bold text-white">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="card absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] animate-slide-up overflow-hidden shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <p className="text-sm font-semibold">Notificações</p>
            {unread > 0 && (
              <button onClick={() => markRead()} className="text-xs font-medium text-brand-600 hover:underline">
                Marcar todas como lidas
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {items.slice(0, 8).map((n) => (
              <li key={n.id}>
                <button
                  className={`w-full px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 ${!n.read_at ? 'bg-brand-50/60 dark:bg-brand-800/10' : ''}`}
                  onClick={() => {
                    void markRead([n.id])
                    setOpen(false)
                    if (n.link) navigate(n.link)
                  }}
                >
                  <div className="flex items-start gap-2">
                    {!n.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-brand-600" aria-label="Não lida" />}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{n.title}</p>
                      <p className="line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{n.body}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{fmtRelative(n.created_at)}</p>
                    </div>
                  </div>
                </button>
              </li>
            ))}
            {items.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">Nenhuma notificação.</li>}
          </ul>
          <Link to="/notificacoes" onClick={() => setOpen(false)} className="block border-t border-slate-200 px-4 py-2.5 text-center text-xs font-medium text-brand-600 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800">
            Ver todas
          </Link>
        </div>
      )}
    </div>
  )
}

export function AppLayout() {
  const { profile, signOut } = useAuth()
  const { role } = useRole()
  const { theme, toggle } = useTheme()
  const { items, unread } = useNotifications()
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => setMobileOpen(false), [location.pathname])

  const chatUnread = items.filter((n) => n.type === 'nova_mensagem' && !n.read_at).length
  const nav = role ? NAV[role] : []

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between px-5">
        <Brand />
        <button className="rounded p-1 text-slate-400 lg:hidden" onClick={() => setMobileOpen(false)} aria-label="Fechar menu">
          <X className="size-5" />
        </button>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Menu principal">
        {nav.map((item) => {
          const count = item.badge === 'chat' ? chatUnread : item.badge === 'notifications' ? unread : 0
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/' || item.to === '/solicitacoes'}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-800/30 dark:text-brand-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`
              }
            >
              <item.icon className="size-[18px] shrink-0" />
              <span className="flex-1 truncate">{item.label}</span>
              {count > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{count}</span>}
            </NavLink>
          )
        })}
      </nav>
      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        <NavLink to="/perfil" className="flex items-center gap-3 rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800">
          <Avatar name={profile?.full_name} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{profile?.full_name}</p>
            <p className="truncate text-xs text-slate-500">{role ? ROLE_LABEL[role] : ''}</p>
          </div>
          <User className="size-4 text-slate-400" />
        </NavLink>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Sidebar desktop */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">{sidebar}</aside>

      {/* Sidebar mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-slate-950/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-up bg-white shadow-xl dark:bg-slate-900">{sidebar}</aside>
        </div>
      )}

      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur sm:px-6 dark:border-slate-800 dark:bg-slate-900/85">
        <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800" onClick={() => setMobileOpen(true)} aria-label="Abrir menu">
          <Menu className="size-5" />
        </button>
        <div className="lg:hidden">
          <Brand />
        </div>
        <div className="flex-1" />
        {role === 'engenheiro' && (
          <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 sm:inline-flex dark:bg-emerald-500/10 dark:text-emerald-300">
            <ShieldCheck className="size-3.5" /> Administrador
          </span>
        )}
        <button onClick={toggle} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800" aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}>
          {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </button>
        <NotificationBell />
        <button
          onClick={async () => {
            await signOut()
            navigate('/login')
          }}
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          aria-label="Sair"
          title="Sair"
        >
          <LogOut className="size-5" />
        </button>
      </header>

      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <Outlet />
      </main>
    </div>
  )
}
