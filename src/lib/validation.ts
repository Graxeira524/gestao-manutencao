import { z } from 'zod'

export const strongPassword = z
  .string()
  .min(8, 'A senha deve ter pelo menos 8 caracteres.')
  .max(72, 'A senha deve ter no máximo 72 caracteres.')
  .regex(/[a-z]/, 'Inclua ao menos uma letra minúscula.')
  .regex(/[A-Z]/, 'Inclua ao menos uma letra maiúscula.')
  .regex(/\d/, 'Inclua ao menos um número.')
  .regex(/[^A-Za-z0-9]/, 'Inclua ao menos um símbolo.')

export function passwordScore(p: string) {
  let s = 0
  if (p.length >= 8) s++
  if (p.length >= 12) s++
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++
  if (/\d/.test(p)) s++
  if (/[^A-Za-z0-9]/.test(p)) s++
  return Math.min(s, 4)
}

const digits = (v: string) => v.replace(/\D/g, '')

export const email = z.string().trim().toLowerCase().pipe(z.email('Informe um e-mail válido.'))
export const phone = z
  .string()
  .transform(digits)
  .refine((v) => /^\d{10,11}$/.test(v), 'Telefone inválido. Use DDD + número.')
const optionalPhone = z
  .string()
  .transform(digits)
  .refine((v) => v === '' || /^\d{10,11}$/.test(v), 'Telefone inválido. Use DDD + número.')
export const rg = z
  .string()
  .trim()
  .refine((v) => /^[0-9A-Za-z]{5,14}$/.test(v.replace(/[^0-9A-Za-z]/g, '')), 'RG inválido.')

export const registerSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(3, 'Informe o nome completo.')
      .max(150)
      .refine((v) => v.includes(' '), 'Informe nome e sobrenome.'),
    email,
    rg,
    phone,
    department: z.string().trim().min(2, 'Informe o setor ou departamento.').max(120),
    workplace: z.string().trim().min(2, 'Informe o local de trabalho.').max(120),
    complement: z.string().trim().max(500),
    password: strongPassword,
    confirm: z.string(),
    accept: z.literal(true, 'Confirme que os dados informados são verdadeiros.'),
  })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: 'As senhas não conferem.' })

export const setupSchema = z
  .object({
    full_name: z.string().trim().min(3, 'Informe o nome completo.').max(150),
    email,
    phone: optionalPhone,
    setup_token: z.string().trim().min(16, 'Código de inicialização inválido.'),
    password: strongPassword,
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: 'As senhas não conferem.' })

export const passwordChangeSchema = z
  .object({ password: strongPassword, confirm: z.string() })
  .refine((d) => d.password === d.confirm, { path: ['confirm'], message: 'As senhas não conferem.' })

export const requestSchema = z.object({
  subject: z.string().trim().min(5, 'O assunto deve ter ao menos 5 caracteres.').max(150, 'Máximo de 150 caracteres.'),
  description: z.string().trim().min(10, 'Descreva o problema com ao menos 10 caracteres.').max(5000, 'Máximo de 5000 caracteres.'),
  location: z.string().trim().min(2, 'Informe o local do problema.').max(200),
  department: z.string().trim().min(2, 'Informe o setor ou departamento.').max(120),
  category: z.string().min(1, 'Selecione o tipo de manutenção.'),
  suggested_priority: z.enum(['baixa', 'media', 'alta', 'urgente']),
})

export const employeeSchema = z.object({
  full_name: z.string().trim().min(3, 'Informe o nome completo.').max(150),
  email,
  registration: z.string().trim().min(2, 'Informe a matrícula/prontuário.').max(30),
  phone: optionalPhone,
  department: z.string().trim().max(120),
  job_title: z.string().trim().max(100),
  specialty: z.string().trim().max(100),
  password: strongPassword,
})

export const employeeEditSchema = employeeSchema.omit({ email: true, password: true })

/** Converte o resultado do zod em { campo: mensagem } */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form')
    if (!out[key]) out[key] = issue.message
  }
  return out
}
