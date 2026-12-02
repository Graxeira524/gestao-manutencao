import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { passwordScore } from '@/lib/validation'

interface WrapProps {
  label?: string
  error?: string
  hint?: ReactNode
  required?: boolean
  children: (id: string, describedBy?: string) => ReactNode
  className?: string
}

function Wrap({ label, error, hint, required, children, className = '' }: WrapProps) {
  const id = useId()
  const descId = error || hint ? `${id}-desc` : undefined
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="label">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      {children(id, descId)}
      {error ? (
        <p id={descId} className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

type Common = { label?: string; error?: string; hint?: ReactNode; wrapperClassName?: string }

export function Input({ label, error, hint, wrapperClassName, className = '', required, ...rest }: Common & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <Wrap label={label} error={error} hint={hint} required={required} className={wrapperClassName}>
      {(id, d) => (
        <input id={id} aria-invalid={!!error} aria-describedby={d} required={required} className={`input ${error ? 'input-error' : ''} ${className}`} {...rest} />
      )}
    </Wrap>
  )
}

export function Textarea({ label, error, hint, wrapperClassName, className = '', required, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Wrap label={label} error={error} hint={hint} required={required} className={wrapperClassName}>
      {(id, d) => (
        <textarea id={id} aria-invalid={!!error} aria-describedby={d} required={required} rows={4} className={`input resize-y ${error ? 'input-error' : ''} ${className}`} {...rest} />
      )}
    </Wrap>
  )
}

export function Select({
  label,
  error,
  hint,
  wrapperClassName,
  className = '',
  options,
  placeholder,
  required,
  ...rest
}: Common & SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <Wrap label={label} error={error} hint={hint} required={required} className={wrapperClassName}>
      {(id, d) => (
        <select id={id} aria-invalid={!!error} aria-describedby={d} required={required} className={`input ${error ? 'input-error' : ''} ${className}`} {...rest}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Wrap>
  )
}

export function PasswordInput({ showStrength, ...props }: Common & InputHTMLAttributes<HTMLInputElement> & { showStrength?: boolean }) {
  const [visible, setVisible] = useState(false)
  const value = String(props.value ?? '')
  const score = passwordScore(value)
  const labels = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte']
  const colors = ['bg-red-500', 'bg-red-500', 'bg-amber-500', 'bg-emerald-500', 'bg-emerald-600']
  return (
    <div className={props.wrapperClassName}>
      <div className="relative">
        <Input {...props} wrapperClassName="" type={visible ? 'text' : 'password'} className="pr-10" />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className={`absolute right-2 ${props.label ? 'top-[30px]' : 'top-1.5'} rounded p-1 text-slate-400 hover:text-slate-600`}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {showStrength && value && (
        <div className="mt-2">
          <div className="flex gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-1 flex-1 rounded-full ${i < score ? colors[score] : 'bg-slate-200 dark:bg-slate-700'}`} />
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">Força da senha: {labels[score]}</p>
        </div>
      )}
    </div>
  )
}

export function Checkbox({ label, error, ...rest }: { label: ReactNode; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
        <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300 text-brand-700 focus:ring-brand-500" {...rest} />
        <span>{label}</span>
      </label>
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
