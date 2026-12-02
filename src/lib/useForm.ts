import { useState, type ChangeEvent } from 'react'
import type { z } from 'zod'
import { fieldErrors } from './validation'

/** Estado de formulário simples com validação zod. */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const bind = (name: keyof T & string) => ({
    name,
    value: values[name] as string,
    error: errors[name],
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      const target = e.target as HTMLInputElement
      const v = target.type === 'checkbox' ? target.checked : target.value
      setValues((s) => ({ ...s, [name]: v }))
      if (errors[name]) setErrors(({ [name]: _removed, ...rest }) => rest)
    },
  })

  /** Valida com o schema; devolve os dados ou null (e preenche os erros). */
  function validate<S extends z.ZodType>(schema: S): z.infer<S> | null {
    const r = schema.safeParse(values)
    if (!r.success) {
      setErrors(fieldErrors(r.error))
      return null
    }
    setErrors({})
    return r.data
  }

  return { values, setValues, errors, setErrors, bind, validate, reset: () => setValues(initial) }
}
