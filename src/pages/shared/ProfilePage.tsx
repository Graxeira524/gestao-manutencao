import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { LogOut, Save, ShieldAlert } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { ROLE_LABEL } from '@/lib/constants'
import { fmtDateTime } from '@/lib/format'
import type { ValidationStatus } from '@/lib/types'
import { useAuth, useRole } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Field'
import { Alert, Card, Detail, PageHeader } from '@/components/ui/misc'
import { ValidationBadge } from '@/components/requests/badges'
import { PasswordChangeForm } from '@/pages/auth/PasswordPages'

interface MyValidation {
  status: ValidationStatus
  rg: string
  review_notes: string | null
  reviewed_at: string | null
  submitted_at: string
  email_confirmed_at: string | null
}

export function ProfilePage() {
  const { profile, ctx, refresh, signOut } = useAuth()
  const { role, isRequester } = useRole()
  const toast = useToast()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const forceChange = ctx?.must_change_password || params.has('trocar-senha')
  const [form, setForm] = useState({ full_name: '', phone: '', department: '', workplace: '', complement: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [validation, setValidation] = useState<MyValidation | null>(null)
  const [rg, setRg] = useState('')

  useEffect(() => {
    if (profile)
      setForm({
        full_name: profile.full_name,
        phone: profile.phone ?? '',
        department: profile.department ?? '',
        workplace: profile.workplace ?? '',
        complement: profile.complement ?? '',
      })
  }, [profile])

  useEffect(() => {
    if (!isRequester) return
    supabase.rpc('get_my_validation').then(({ data }) => {
      setValidation(data as MyValidation | null)
      setRg((data as MyValidation | null)?.rg ?? '')
    })
  }, [isRequester, ctx?.validation_status])

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    setError('')
    const phone = form.phone.replace(/\D/g, '')
    if (form.full_name.trim().length < 3) return setError('Informe o nome completo.')
    if (phone && !/^\d{10,11}$/.test(phone)) return setError('Telefone inválido. Use DDD + número.')
    setSaving(true)
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: form.full_name.trim(),
        phone: phone || null,
        department: form.department.trim() || null,
        workplace: form.workplace.trim() || null,
        complement: form.complement.trim() || null,
      })
      .eq('id', profile!.id)
    setSaving(false)
    if (error) return setError(errorMessage(error))
    toast.success('Dados atualizados')
    await refresh()
  }

  async function resubmit() {
    const { error } = await supabase.rpc('update_my_validation', { p_rg: rg })
    if (error) return toast.error('Não foi possível reenviar', errorMessage(error))
    toast.success('Cadastro reenviado para validação')
    await refresh()
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Meu perfil" description={role ? ROLE_LABEL[role] : undefined} />

      {forceChange && (
        <Alert tone="warning" title="Troque sua senha provisória">Por segurança, defina uma nova senha antes de usar o sistema.</Alert>
      )}

      <Card title="Alterar senha">
        <PasswordChangeForm
          onDone={async () => {
            toast.success('Senha alterada com sucesso')
            await refresh()
            if (forceChange) navigate('/', { replace: true })
          }}
        />
      </Card>

      {!forceChange && (
        <>
          <Card title="Dados pessoais">
            <form onSubmit={saveProfile} className="space-y-4" noValidate>
              {error && <Alert tone="danger">{error}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Nome completo" required wrapperClassName="sm:col-span-2" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
                <Input label="E-mail" value={profile?.email ?? ''} disabled hint="O e-mail não pode ser alterado aqui." />
                <Input label="Telefone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                <Input label="Setor ou departamento" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
                <Input label="Local de trabalho" value={form.workplace} onChange={(e) => setForm({ ...form, workplace: e.target.value })} />
                <Textarea label="Informações complementares" rows={2} wrapperClassName="sm:col-span-2" value={form.complement} onChange={(e) => setForm({ ...form, complement: e.target.value })} />
              </div>
              <Button type="submit" loading={saving} icon={<Save className="size-4" />}>Salvar</Button>
            </form>
          </Card>

          {isRequester && validation && (
            <Card title="Validação do cadastro">
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label="Situação"><ValidationBadge status={validation.status} /></Detail>
                <Detail label="E-mail confirmado">{validation.email_confirmed_at ? fmtDateTime(validation.email_confirmed_at) : 'Não'}</Detail>
                <Detail label="Enviado em">{fmtDateTime(validation.submitted_at)}</Detail>
                <Detail label="Analisado em">{fmtDateTime(validation.reviewed_at)}</Detail>
                {validation.review_notes && <Detail label="Observação do engenheiro">{validation.review_notes}</Detail>}
              </dl>
              {(validation.status === 'aguardando' || validation.status === 'rejeitado') && (
                <div className="mt-5 flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-end dark:border-slate-800">
                  <Input label="RG" value={rg} onChange={(e) => setRg(e.target.value)} wrapperClassName="flex-1" />
                  <Button variant="secondary" onClick={resubmit}>{validation.status === 'rejeitado' ? 'Corrigir e reenviar' : 'Atualizar RG'}</Button>
                </div>
              )}
              <p className="mt-4 text-xs text-slate-500">O RG é visível somente para você e para o engenheiro responsável; cada visualização é registrada.</p>
            </Card>
          )}
        </>
      )}

      <Card title="Sessões">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-400">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" /> Encerra o acesso em todos os dispositivos, inclusive neste.
          </p>
          <Button
            variant="danger"
            icon={<LogOut className="size-4" />}
            onClick={async () => {
              await signOut('global')
              navigate('/login', { replace: true })
            }}
          >
            Encerrar todas as sessões
          </Button>
        </div>
      </Card>
    </div>
  )
}
