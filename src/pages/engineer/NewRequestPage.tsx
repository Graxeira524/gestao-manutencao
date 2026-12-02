import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Send } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { CATEGORY_OPTIONS, PRIORITY_OPTIONS } from '@/lib/constants'
import { requestSchema } from '@/lib/validation'
import { useForm } from '@/lib/useForm'
import { removeUnattached, uploadPhotos } from '@/lib/photos'
import { todayISO as today } from '@/lib/format'
import type { Employee } from '@/lib/types'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { Button } from '@/components/ui/Button'
import { Input, Select, Textarea } from '@/components/ui/Field'
import { Alert, Card, PageHeader } from '@/components/ui/misc'
import { PhotoPicker } from '@/components/requests/Photos'

/** Engenheiro cria a solicitação e, opcionalmente, já encaminha ao funcionário. */
export function NewRequestPage() {
  const { session } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const f = useForm({
    subject: '', description: '', location: '', department: '', category: '',
    suggested_priority: 'media', due_date: '', employee_id: '', note: '',
  })
  const [employees, setEmployees] = useState<{ value: string; label: string }[]>([])
  const [photos, setPhotos] = useState<File[]>([])
  const [step, setStep] = useState<'' | 'upload' | 'save'>('')
  const [error, setError] = useState('')

  useEffect(() => {
    supabase
      .from('employees')
      .select('id, registration, specialty, profile:profiles!employees_id_fkey(full_name)')
      .eq('active', true)
      .then(({ data }) =>
        setEmployees(
          ((data as unknown as Employee[]) ?? [])
            .map((e) => ({ value: e.id, label: `${e.profile?.full_name ?? e.registration}${e.specialty ? ` (${e.specialty})` : ''}` }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        ),
      )
  }, [])

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const data = f.validate(requestSchema)
    if (!data || !session) return
    if (f.values.due_date && f.values.due_date < today()) return f.setErrors({ due_date: 'O prazo não pode ser uma data passada.' })
    let paths: string[] = []
    try {
      setStep('upload')
      paths = await uploadPhotos(session.user.id, photos)
      setStep('save')
      const { data: res, error } = await supabase.rpc('create_maintenance_request', {
        p_subject: data.subject,
        p_description: data.description,
        p_location: data.location,
        p_department: data.department,
        p_category: data.category,
        p_priority: data.suggested_priority,
        p_due_date: f.values.due_date || null,
        p_employee_id: f.values.employee_id || null,
        p_note: f.values.note.trim() || null,
        p_photo_paths: paths,
      })
      if (error) throw error
      const r = res as { id: string; protocol: string }
      toast.success('Solicitação criada', f.values.employee_id ? `Protocolo ${r.protocol} — funcionário notificado.` : `Protocolo ${r.protocol}`)
      navigate(`/solicitacoes/${r.id}`, { replace: true })
    } catch (err) {
      await removeUnattached(paths).catch(() => undefined)
      setError(errorMessage(err))
      setStep('')
    }
  }

  const busy = step !== ''
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Nova solicitação de serviço" description="Descreva o serviço, defina a prioridade e encaminhe a um funcionário da manutenção." />
      <form onSubmit={onSubmit} noValidate>
        <Card>
          <div className="space-y-5">
            {error && <Alert tone="danger">{error}</Alert>}
            <Input label="Assunto" required maxLength={150} placeholder="Ex.: Trocar torneira do banheiro" {...f.bind('subject')} />
            <Textarea label="Descrição do serviço" required rows={5} maxLength={5000} hint={`${f.values.description.length}/5000`} {...f.bind('description')} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Local" required placeholder="Ex.: Bloco B, sala 204" {...f.bind('location')} />
              <Input label="Setor ou departamento" required {...f.bind('department')} />
              <Select label="Tipo de manutenção" required options={CATEGORY_OPTIONS} placeholder="Selecione" {...f.bind('category')} />
              <Select label="Grau de importância (prioridade)" required options={PRIORITY_OPTIONS} {...f.bind('suggested_priority')} />
              <Input label="Prazo" type="date" min={today()} hint="Opcional." {...f.bind('due_date')} />
              <Select
                label="Encaminhar para"
                options={employees}
                placeholder={employees.length ? 'Decidir depois' : 'Nenhum funcionário ativo'}
                hint="O funcionário é notificado na hora."
                {...f.bind('employee_id')}
              />
            </div>
            {f.values.employee_id && <Textarea label="Instruções ao funcionário" rows={2} maxLength={2000} {...f.bind('note')} />}
            <div>
              <p className="label">Fotografias (opcional)</p>
              <PhotoPicker files={photos} onChange={setPhotos} onError={(m) => toast.error('Imagem inválida', m)} disabled={busy} />
            </div>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-2 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end dark:border-slate-800">
            <Link to="/solicitacoes"><Button type="button" variant="secondary" className="w-full sm:w-auto" disabled={busy}>Cancelar</Button></Link>
            <Button type="submit" loading={busy} icon={<Send className="size-4" />}>
              {step === 'upload' ? 'Enviando fotos...' : step === 'save' ? 'Registrando...' : f.values.employee_id ? 'Criar e encaminhar' : 'Criar solicitação'}
            </Button>
          </div>
        </Card>
      </form>
    </div>
  )
}
