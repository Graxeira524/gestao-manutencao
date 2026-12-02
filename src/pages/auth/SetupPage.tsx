import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, MailCheck, ShieldCheck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { setupSchema } from '@/lib/validation'
import { useForm } from '@/lib/useForm'
import { Button } from '@/components/ui/Button'
import { Input, PasswordInput } from '@/components/ui/Field'
import { Alert, Spinner } from '@/components/ui/misc'
import { AuthLayout } from './AuthLayout'

/**
 * Criação do primeiro engenheiro. Exige o código de inicialização gerado no
 * SQL Editor do Supabase (private.set_setup_token), validado pelo banco.
 */
export function SetupPage() {
  const f = useForm({ full_name: '', email: '', phone: '', setup_token: '', password: '', confirm: '' })
  const [initialized, setInitialized] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<string | null>(null)

  useEffect(() => {
    supabase.rpc('system_status').then(({ data, error }) => {
      if (error) setError(errorMessage(error))
      setInitialized((data as { initialized: boolean } | null)?.initialized ?? false)
    })
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const data = f.validate(setupSchema)
    if (!data) return
    setLoading(true)
    const { error } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        emailRedirectTo: `${window.location.origin}/login?confirmado=1`,
        data: { full_name: data.full_name, phone: data.phone || null, account_type: 'engenheiro_setup', setup_token: data.setup_token },
      },
    })
    setLoading(false)
    if (error) return setError(errorMessage(error))
    setDone(data.email)
  }

  if (initialized === null) return <AuthLayout title="Configuração inicial"><Spinner /></AuthLayout>

  if (initialized && !done)
    return (
      <AuthLayout title="Configuração inicial">
        <Alert tone="info" title="Sistema já configurado">
          O engenheiro responsável já foi cadastrado.{' '}
          <Link to="/login" className="font-semibold underline">Ir para o login</Link>
        </Alert>
      </AuthLayout>
    )

  if (done)
    return (
      <AuthLayout title="Confirme seu e-mail">
        <div className="card space-y-4 p-6 text-center">
          <MailCheck className="mx-auto size-12 text-brand-600" />
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Conta administrativa criada. Confirme o e-mail enviado para <strong>{done}</strong> e depois faça login.
          </p>
          <Link to="/login" className="inline-block text-sm font-semibold text-brand-600 hover:underline">Ir para o login</Link>
        </div>
      </AuthLayout>
    )

  return (
    <AuthLayout title="Configuração inicial" subtitle="Cadastro do engenheiro responsável (administrador).">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Alert tone="info" title="Procedimento seguro">
          Informe o código de inicialização gerado no SQL Editor do Supabase. Ele expira e só pode ser usado uma vez.
        </Alert>
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label="Código de inicialização" required autoComplete="off" {...f.bind('setup_token')} />
        <Input label="Nome completo" required autoComplete="name" {...f.bind('full_name')} />
        <Input label="E-mail" type="email" required autoComplete="email" {...f.bind('email')} />
        <Input label="Telefone" type="tel" {...f.bind('phone')} />
        <PasswordInput label="Senha" required autoComplete="new-password" showStrength {...f.bind('password')} />
        <PasswordInput label="Confirmar senha" required autoComplete="new-password" {...f.bind('confirm')} />
        <Button type="submit" size="lg" className="w-full" loading={loading} icon={<ShieldCheck className="size-4" />}>
          Criar engenheiro responsável
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
          <KeyRound className="size-3.5" /> O código não fica armazenado na sua conta.
        </p>
      </form>
    </AuthLayout>
  )
}
