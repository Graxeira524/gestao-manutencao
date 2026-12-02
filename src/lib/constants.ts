import type { AppRole, Category, MaterialResponseType, MaterialStatus, Priority, RequestStatus, ValidationStatus } from './types'

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger' | 'violet'

export const STATUS: Record<RequestStatus, { label: string; tone: Tone }> = {
  aguardando_analise: { label: 'Aguardando análise', tone: 'warning' },
  informacoes_solicitadas: { label: 'Aguardando informações', tone: 'violet' },
  aprovada: { label: 'Aguardando encaminhamento', tone: 'warning' },
  aguardando_funcionario: { label: 'Aguardando funcionário', tone: 'info' },
  pendente: { label: 'Pendente', tone: 'warning' },
  em_andamento: { label: 'Em andamento', tone: 'info' },
  aguardando_material: { label: 'Aguardando material', tone: 'violet' },
  nao_executada: { label: 'Não executada', tone: 'danger' },
  concluida: { label: 'Concluída', tone: 'success' },
  rejeitada: { label: 'Cancelada', tone: 'neutral' },
}
/** Situações usadas no fluxo engenheiro -> funcionário (as de análise de solicitante ficaram sem uso) */
export const STATUS_OPTIONS = (Object.keys(STATUS) as RequestStatus[])
  .filter((s) => s !== 'aguardando_analise' && s !== 'informacoes_solicitadas')
  .map((value) => ({ value, label: STATUS[value].label }))

/** Situações que o funcionário pode definir */
export const EMPLOYEE_STATUSES: RequestStatus[] = ['pendente', 'em_andamento', 'aguardando_material', 'nao_executada', 'concluida']
export const ACTIVE_SERVICE_STATUSES: RequestStatus[] = ['aguardando_funcionario', 'pendente', 'em_andamento', 'aguardando_material']

export const PRIORITY: Record<Priority, { label: string; tone: Tone }> = {
  baixa: { label: 'Baixa', tone: 'neutral' },
  media: { label: 'Média', tone: 'info' },
  alta: { label: 'Alta', tone: 'warning' },
  urgente: { label: 'Urgente', tone: 'danger' },
}
export const PRIORITY_OPTIONS = Object.entries(PRIORITY).map(([value, p]) => ({ value: value as Priority, label: p.label }))

export const CATEGORY: Record<Category, string> = {
  eletrica: 'Elétrica',
  hidraulica: 'Hidráulica',
  civil: 'Civil / Alvenaria',
  pintura: 'Pintura',
  marcenaria: 'Marcenaria',
  climatizacao: 'Climatização',
  serralheria: 'Serralheria',
  jardinagem: 'Jardinagem',
  limpeza: 'Limpeza',
  informatica: 'Informática / Rede',
  outros: 'Outros',
}
export const CATEGORY_OPTIONS = Object.entries(CATEGORY).map(([value, label]) => ({ value: value as Category, label }))

export const VALIDATION: Record<ValidationStatus, { label: string; tone: Tone }> = {
  aguardando: { label: 'Aguardando validação', tone: 'warning' },
  validado: { label: 'Validado', tone: 'success' },
  rejeitado: { label: 'Rejeitado', tone: 'danger' },
  bloqueado: { label: 'Bloqueado', tone: 'danger' },
}

export const MATERIAL_STATUS: Record<MaterialStatus, { label: string; tone: Tone }> = {
  aguardando_resposta: { label: 'Aguardando resposta', tone: 'warning' },
  autorizado: { label: 'Autorizado', tone: 'success' },
  nao_autorizado: { label: 'Não autorizado', tone: 'danger' },
  disponivel_estoque: { label: 'Disponível no estoque', tone: 'success' },
  aguardando_aquisicao: { label: 'Aguardando aquisição', tone: 'info' },
  informacoes_solicitadas: { label: 'Mais informações solicitadas', tone: 'violet' },
}

export const MATERIAL_RESPONSE_OPTIONS: { value: MaterialResponseType; label: string }[] = [
  { value: 'autorizado', label: 'Material autorizado' },
  { value: 'nao_autorizado', label: 'Material não autorizado' },
  { value: 'disponivel_estoque', label: 'Material disponível no estoque' },
  { value: 'aguardando_aquisicao', label: 'Aguardando aquisição' },
  { value: 'solicitar_informacoes', label: 'Solicitar mais informações' },
]

export const ROLE_LABEL: Record<AppRole, string> = {
  engenheiro: 'Engenheiro responsável',
  funcionario: 'Funcionário da manutenção',
  solicitante: 'Solicitante',
}

export const PHOTO_LIMITS = {
  max: 3,
  maxBytes: 5 * 1024 * 1024,
  types: ['image/jpeg', 'image/png', 'image/webp'],
  accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
}
