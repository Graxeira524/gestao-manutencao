const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const dateOnly = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' })
const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit' })

export const fmtDateTime = (v?: string | null) => (v ? dateTime.format(new Date(v)) : '—')
export const fmtDate = (v?: string | null) => (v ? dateOnly.format(new Date(v)) : '—')

/** "2026-03" -> "mar. de 26" */
export const fmtMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return monthFmt.format(new Date(y!, m! - 1, 1))
}

export function fmtRelative(v: string) {
  const diff = (Date.now() - new Date(v).getTime()) / 1000
  if (diff < 60) return 'agora'
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`
  if (diff < 7 * 86400) return `há ${Math.floor(diff / 86400)} d`
  return fmtDate(v)
}

export function fmtPhone(v?: string | null) {
  if (!v) return '—'
  const d = v.replace(/\D/g, '')
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return v
}

/** Data de hoje no fuso local, no formato AAAA-MM-DD */
export const todayISO = () => new Date().toLocaleDateString('sv-SE')

/** Prazo vencido e serviço ainda em aberto */
export const isOverdue = (r: { due_date: string | null; status: string }) =>
  !!r.due_date && r.due_date < todayISO() && !['concluida', 'rejeitada', 'nao_executada'].includes(r.status)

/** Formata uma coluna `date` (AAAA-MM-DD) sem deslocamento de fuso */
export const fmtDay = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '—')

export const fmtBytes = (n: number) => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

export const initials = (name?: string | null) =>
  (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('')
