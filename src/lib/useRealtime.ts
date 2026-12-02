import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

/**
 * Executa `onChange` quando houver alteração nas tabelas indicadas.
 * O Realtime respeita RLS: só chegam eventos de linhas que o usuário pode ver.
 */
export function useRealtimeRefresh(tables: string[], onChange: () => void, filter?: string) {
  const cb = useRef(onChange)
  cb.current = onChange
  const key = tables.join(',') + (filter ?? '')

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // nome único: o Supabase reaproveita canais de mesmo nome já inscritos
    const channel = supabase.channel(`rt:${key}:${crypto.randomUUID()}`)
    for (const table of tables) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, () => {
        clearTimeout(timer)
        timer = setTimeout(() => cb.current(), 300)
      })
    }
    channel.subscribe()
    return () => {
      clearTimeout(timer)
      void supabase.removeChannel(channel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
