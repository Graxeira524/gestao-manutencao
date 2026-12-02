import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { KeyRound, Mail } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { email as emailSchema, passwordChangeSchema } from '@/lib/validation'
import { useForm } from '@/lib/useForm'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/Button'
import { Input, PasswordInput } from '@/components/ui/Field'
import { Alert, Spinner } from '@/components/ui/misc'
import { AuthLayout } from './AuthLayout'

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const parsed = emailSchema.safeParse(email)
    if (!parsed.success) return setError('Informe um e-mail válido.')
    setLoading(true)
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, { redirectTo: `${window.location.origin}/redefinir-senha` })
    setLoading(false)
    if (error) return setError(errorMessage(error))
    // Mensagem neutra: não revela se o e-mail existe
    setSent(true)
  }

  return (
    <AuthLayout title="Recuperar senha" subtitle="Enviaremos um link para redefinir sua senha.">
      {sent ? (
        <div className="space-y-4">
          <Alert tone="success">Se houver uma conta com esse e-mail, você receberá o link de redefinição em instantes. Verifique também a caixa de spam.</Alert>
          <Link to="/login" className="text-sm font-semibold text-brand-600 hover:underline">Voltar ao login</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && <Alert tone="danger">{error}</Alert>}
          <Input label="E-mail" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Button type="submit" size="lg" className="w-full" loading={loading} icon={<Mail className="size-4" />}>Enviar link</Button>
          <p className="text-center text-sm">
            <Link to="/login" className="font-semibold text-brand-600 hover:underline">Voltar ao login</Link>
          </p>
        </form>
      )}
    </AuthLayout>
  )
}

/** Formulário de nova senha — reutilizado no perfil e na redefinição. */
export function PasswordChangeForm({ onDone, submitLabel = 'Alterar senha' }: { onDone: () => void | Promise<void>; submitLabel?: string }) {
  const f = useForm({ password: '', confirm: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const data = f.validate(passwordChangeSchema)
    if (!data) return
    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password: data.password })
    if (error) {
      setLoading(false)
      return setError(errorMessage(error))
    }
    await supabase.rpc('clear_password_change_flag')
    setLoading(false)
    f.reset()
    await onDone()
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && <Alert tone="danger">{error}</Alert>}
      <PasswordInput label="Nova senha" autoComplete="new-password" required showStrength {...f.bind('password')} />
      <PasswordInput label="Confirmar nova senha" autoComplete="new-password" required {...f.bind('confirm')} />
      <p className="text-xs text-slate-500">Mínimo de 8 caracteres, com letra maiúscula, minúscula, número e símbolo.</p>
      <Button type="submit" loading={loading} icon={<KeyRound className="size-4" />}>{submitLabel}</Button>
    </form>
  )
}

export function ResetPasswordPage() {
  const { session, loading, clearRecovery, signOut } = useAuth()
  const navigate = useNavigate()

  return (
    <AuthLayout title="Definir nova senha">
      {loading ? (
        <Spinner />
      ) : !session ? (
        <div className="space-y-4">
          <Alert tone="danger">O link de redefinição é inválido ou expirou. Solicite um novo.</Alert>
          <Link to="/recuperar-senha" className="text-sm font-semibold text-brand-600 hover:underline">Solicitar novo link</Link>
        </div>
      ) : (
        <PasswordChangeForm
          submitLabel="Salvar nova senha"
          onDone={async () => {
            clearRecovery()
            // encerra todas as sessões para que apenas a nova senha seja válida
            await signOut('global')
            navigate('/login?senha=alterada', { replace: true })
          }}
        />
      )}
    </AuthLayout>
  )
}
