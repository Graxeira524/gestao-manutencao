import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import type { Profile, UserContext } from '@/lib/types'

interface AuthState {
  session: Session | null
  profile: Profile | null
  ctx: UserContext | null
  loading: boolean
  /** true quando o usuário chegou pelo link de redefinição de senha */
  recovery: boolean
  loadError: string | null
  refresh: () => Promise<void>
  signOut: (scope?: 'local' | 'global') => Promise<void>
  clearRecovery: () => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [ctx, setCtx] = useState<UserContext | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const loadUser = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null)
      setCtx(null)
      setLoading(false)
      return
    }
    const [ctxRes, profRes] = await Promise.all([
      supabase.rpc('my_context'),
      supabase.from('profiles').select('id, full_name, email, phone, department, workplace, complement, created_at').eq('id', s.user.id).maybeSingle(),
    ])
    if (ctxRes.error || profRes.error) {
      setLoadError('Não foi possível carregar seus dados. Verifique a conexão e recarregue a página.')
    } else {
      setLoadError(null)
      setCtx(ctxRes.data as UserContext)
      setProfile(profRes.data as Profile | null)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      void loadUser(data.session)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // fora do callback para não bloquear o cliente de autenticação
        setTimeout(() => void loadUser(s), 0)
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [loadUser])

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    await loadUser(data.session)
  }, [loadUser])

  const signOut = useCallback(async (scope: 'local' | 'global' = 'local') => {
    await supabase.auth.signOut({ scope })
    setSession(null)
    setProfile(null)
    setCtx(null)
  }, [])

  return (
    <AuthContext.Provider value={{ session, profile, ctx, loading, recovery, loadError, refresh, signOut, clearRecovery: () => setRecovery(false) }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const c = useContext(AuthContext)
  if (!c) throw new Error('useAuth fora do AuthProvider')
  return c
}

/** Atalhos de papel para a interface (as permissões reais estão no banco). */
export function useRole() {
  const { ctx } = useAuth()
  return {
    role: ctx?.role ?? null,
    isEngineer: ctx?.role === 'engenheiro',
    isEmployee: ctx?.role === 'funcionario',
    isRequester: ctx?.role === 'solicitante',
    isValidated: ctx?.validation_status === 'validado',
  }
}
