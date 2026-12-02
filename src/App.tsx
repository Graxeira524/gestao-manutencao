import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { Settings } from 'lucide-react'
import { isSupabaseConfigured } from '@/lib/supabase'
import { AuthProvider, useAuth, useRole } from '@/contexts/AuthContext'
import { NotificationsProvider } from '@/contexts/NotificationsContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { ToastProvider } from '@/contexts/ToastContext'
import { AppLayout } from '@/components/layout/AppLayout'
import { RequireAuth, RequireRole } from '@/components/layout/Guards'
import { EmptyState, Spinner } from '@/components/ui/misc'
import { LoginPage } from '@/pages/auth/LoginPage'
import { SetupPage } from '@/pages/auth/SetupPage'
import { ForgotPasswordPage, ResetPasswordPage } from '@/pages/auth/PasswordPages'
import { EmployeesPage } from '@/pages/engineer/EmployeesPage'
import { AuditPage } from '@/pages/engineer/AuditPage'
import { EmployeeDashboard } from '@/pages/employee/EmployeeDashboard'
import { NewRequestPage } from '@/pages/engineer/NewRequestPage'
import { ReportsPage } from '@/pages/engineer/ReportsPage'
import { RequestsPage } from '@/pages/shared/RequestsPage'
import { RequestDetailPage } from '@/pages/shared/RequestDetailPage'
import { MaterialsPage } from '@/pages/shared/MaterialsPage'
import { ChatPage } from '@/pages/shared/ChatPage'
import { NotificationsPage } from '@/pages/shared/NotificationsPage'
import { ProfilePage } from '@/pages/shared/ProfilePage'

// gráficos (recharts) carregados só para o engenheiro
const EngineerDashboard = lazy(() => import('@/pages/engineer/EngineerDashboard').then((m) => ({ default: m.EngineerDashboard })))

function Dashboard() {
  const { role } = useRole()
  if (role === 'engenheiro')
    return (
      <Suspense fallback={<Spinner />}>
        <EngineerDashboard />
      </Suspense>
    )
  return <EmployeeDashboard />
}

/** Leva à tela de nova senha quando o usuário chega pelo link de recuperação. */
function RecoveryRedirect() {
  const { recovery } = useAuth()
  const navigate = useNavigate()
  useEffect(() => {
    if (recovery && window.location.pathname !== '/redefinir-senha') navigate('/redefinir-senha', { replace: true })
  }, [recovery, navigate])
  return null
}

function NotConfigured() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <EmptyState
        icon={Settings}
        title="Supabase não configurado"
        description="Defina VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.local (veja .env.example) e reinicie o servidor."
      />
    </div>
  )
}

export default function App() {
  if (!isSupabaseConfigured) return <NotConfigured />
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <RecoveryRedirect />
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/cadastro" element={<Navigate to="/login" replace />} />
              <Route path="/configuracao-inicial" element={<SetupPage />} />
              <Route path="/recuperar-senha" element={<ForgotPasswordPage />} />
              <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
              <Route
                element={
                  <RequireAuth>
                    <NotificationsProvider>
                      <AppLayout />
                    </NotificationsProvider>
                  </RequireAuth>
                }
              >
                <Route index element={<Dashboard />} />
                <Route path="solicitacoes" element={<RequireRole roles={['engenheiro']}><RequestsPage /></RequireRole>} />
                <Route path="solicitacoes/nova" element={<RequireRole roles={['engenheiro']}><NewRequestPage /></RequireRole>} />
                <Route path="solicitacoes/:id" element={<RequestDetailPage />} />
                <Route path="servicos" element={<RequireRole roles={['funcionario']}><RequestsPage /></RequireRole>} />
                <Route path="materiais" element={<RequireRole roles={['engenheiro', 'funcionario']}><MaterialsPage /></RequireRole>} />
                <Route path="chat" element={<RequireRole roles={['engenheiro', 'funcionario']}><ChatPage /></RequireRole>} />
                <Route path="relatorios" element={<RequireRole roles={['engenheiro']}><ReportsPage /></RequireRole>} />
                <Route path="funcionarios" element={<RequireRole roles={['engenheiro']}><EmployeesPage /></RequireRole>} />
                <Route path="auditoria" element={<RequireRole roles={['engenheiro']}><AuditPage /></RequireRole>} />
                <Route path="notificacoes" element={<NotificationsPage />} />
                <Route path="perfil" element={<ProfilePage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  )
}
