import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { LogIn, Settings } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/Button'
import { Input, PasswordInput } from '@/components/ui/Field'
import { Alert } from '@/components/ui/misc'
import { AuthLayout } from './AuthLayout'

// Controle local de tentativas (o Supabase Auth também limita no servidor)
const LOCK_KEY = 'gm-login-attempts'
const MAX_ATTEMPTS = 5
const LOCK_MS = 2 * 60 * 1000

function readAttempts(): { count: number; until: number } {
  try {
    return JSON.parse(localStorage.getItem(LOCK_KEY) ?? '') as { count: number; until: number }
  } catch {
    return { count: 0, until: 0 }
  }
}
function writeAttempts(v: { count: number; until: number }) {
  try {
    localStorage.setItem(LOCK_KEY, JSON.stringify(v))
  } catch {
    /* sem armazenamento local: o limite do servidor continua valendo */
  }
}

export function LoginPage() {
  const { session, loading: authLoading } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [initialized, setInitialized] = useState<boolean | null>(null)
  const [lockedFor, setLockedFor] = useState(0)

  useEffect(() => {
    supabase.rpc('system_status').then(({ data }) => setInitialized((data as { initialized: boolean } | null)?.initialized ?? null))
  }, [])

  useEffect(() => {
    const tick = () => setLockedFor(Math.max(0, readAttempts().until - Date.now()))
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [])

  if (!authLoading && session) return <Navigate to={(location.state as { from?: string } | null)?.from ?? '/'} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (lockedFor > 0) return
    if (!email || !password) return setError('Informe e-mail e senha.')
    setLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    setLoading(false)
    if (error) {
      const a = readAttempts()
      const count = a.count + 1
      writeAttempts(count >= MAX_ATTEMPTS ? { count: 0, until: Date.now() + LOCK_MS } : { count, until: 0 })
      setLockedFor(count >= MAX_ATTEMPTS ? LOCK_MS : 0)
      setError(errorMessage(error))
      return
    }
    writeAttempts({ count: 0, until: 0 })
    navigate('/', { replace: true })
  }

  return (
    <AuthLayout title="Acessar o sistema" subtitle="Entre com seu e-mail e senha.">
      <div className="space-y-4">
        {params.get('confirmado') && <Alert tone="success">E-mail confirmado. Você já pode entrar.</Alert>}
        {params.get('senha') === 'alterada' && <Alert tone="success">Senha alterada com sucesso. Entre com a nova senha.</Alert>}
        {initialized === false && (
          <Alert tone="warning" title="Sistema ainda não configurado">
            Nenhum engenheiro responsável foi cadastrado.{' '}
            <Link to="/configuracao-inicial" className="font-semibold underline">
              Fazer a configuração inicial
            </Link>
          </Alert>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        {lockedFor > 0 && <Alert tone="warning">Muitas tentativas. Aguarde {Math.ceil(lockedFor / 1000)} s para tentar novamente.</Alert>}

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Input label="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <PasswordInput label="Senha" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <div className="flex justify-end">
            <Link to="/recuperar-senha" className="text-sm font-medium text-brand-600 hover:underline">
              Esqueci minha senha
            </Link>
          </div>
          <Button type="submit" className="w-full" size="lg" loading={loading} disabled={lockedFor > 0} icon={<LogIn className="size-4" />}>
            Entrar
          </Button>
        </form>

        <p className="pt-2 text-center text-sm text-slate-500">Não tem acesso? Solicite ao engenheiro responsável.</p>
        {initialized === false && (
          <Link to="/configuracao-inicial" className="flex items-center justify-center gap-1.5 text-xs text-slate-400 hover:text-slate-600">
            <Settings className="size-3.5" /> Configuração inicial
          </Link>
        )}
      </div>
    </AuthLayout>
  )
}
