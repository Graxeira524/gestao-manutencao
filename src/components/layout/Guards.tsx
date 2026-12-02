import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { FullPageSpinner, EmptyState } from '@/components/ui/misc'
import { Button } from '@/components/ui/Button'
import type { AppRole } from '@/lib/types'

/** Exige sessão. A segurança real está nas políticas RLS; isto só organiza a navegação. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, ctx, loading, loadError, signOut } = useAuth()
  const location = useLocation()

  if (loading) return <FullPageSpinner />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (loadError)
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <EmptyState icon={ShieldAlert} title="Erro ao carregar" description={loadError} action={<Button onClick={() => window.location.reload()}>Recarregar</Button>} />
      </div>
    )
  if (!ctx?.role || ctx.role === 'solicitante' || (ctx.role === 'funcionario' && ctx.employee_active === false))
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <EmptyState
          icon={ShieldAlert}
          title="Acesso indisponível"
          description={ctx?.role === 'funcionario' ? 'Sua conta de funcionário está desativada. Procure o engenheiro responsável.' : 'Sua conta ainda não possui um perfil de acesso configurado.'}
          action={<Button variant="secondary" onClick={() => signOut()}>Sair</Button>}
        />
      </div>
    )
  // Funcionário com senha provisória deve trocá-la antes de continuar
  if (ctx.must_change_password && location.pathname !== '/perfil') return <Navigate to="/perfil?trocar-senha=1" replace />
  return <>{children}</>
}

export function RequireRole({ roles, children }: { roles: AppRole[]; children: ReactNode }) {
  const { ctx } = useAuth()
  if (!ctx?.role || !roles.includes(ctx.role)) return <Navigate to="/" replace />
  return <>{children}</>
}
