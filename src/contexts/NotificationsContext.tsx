import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import type { AppNotification } from '@/lib/types'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

interface NotificationsState {
  items: AppNotification[]
  unread: number
  loading: boolean
  markRead: (ids?: string[]) => Promise<void>
  remove: (id: string) => Promise<void>
  reload: () => Promise<void>
  /** contador incrementado a cada notificação recebida em tempo real */
  tick: number
}

const Ctx = createContext<NotificationsState | null>(null)

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const toast = useToast()
  const uid = session?.user.id
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)

  const reload = useCallback(async () => {
    if (!uid) return
    const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100)
    setItems((data as AppNotification[]) ?? [])
    setLoading(false)
  }, [uid])

  useEffect(() => {
    if (!uid) {
      setItems([])
      return
    }
    void reload()
    const channel = supabase
      // nome único: o Supabase reaproveita canais de mesmo nome já inscritos
      .channel(`notifications:${uid}:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, (payload) => {
        const n = payload.new as AppNotification
        setItems((list) => [n, ...list.filter((x) => x.id !== n.id)].slice(0, 100))
        setTick((t) => t + 1)
        if (!window.location.pathname.startsWith('/chat') || n.type !== 'nova_mensagem') toast.info(n.title, n.body)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, (payload) => {
        const n = payload.new as AppNotification
        setItems((list) => list.map((x) => (x.id === n.id ? n : x)))
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [uid, reload, toast])

  const markRead = useCallback(async (ids?: string[]) => {
    const now = new Date().toISOString()
    setItems((list) => list.map((n) => (!n.read_at && (!ids || ids.includes(n.id)) ? { ...n, read_at: now } : n)))
    await supabase.rpc('mark_notifications_read', { p_ids: ids ?? null })
  }, [])

  const remove = useCallback(async (id: string) => {
    const { error } = await supabase.from('notifications').delete().eq('id', id)
    if (!error) setItems((list) => list.filter((n) => n.id !== id))
  }, [])

  const unread = items.filter((n) => !n.read_at).length
  return <Ctx.Provider value={{ items, unread, loading, markRead, remove, reload, tick }}>{children}</Ctx.Provider>
}

export function useNotifications() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useNotifications fora do NotificationsProvider')
  return c
}
