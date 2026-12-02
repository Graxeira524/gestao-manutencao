export type AppRole = 'engenheiro' | 'funcionario' | 'solicitante'
export type ValidationStatus = 'aguardando' | 'validado' | 'rejeitado' | 'bloqueado'
export type RequestStatus =
  | 'aguardando_analise'
  | 'informacoes_solicitadas'
  | 'aprovada'
  | 'aguardando_funcionario'
  | 'pendente'
  | 'em_andamento'
  | 'aguardando_material'
  | 'nao_executada'
  | 'concluida'
  | 'rejeitada'
export type Priority = 'baixa' | 'media' | 'alta' | 'urgente'
export type Category =
  | 'eletrica' | 'hidraulica' | 'civil' | 'pintura' | 'marcenaria' | 'climatizacao'
  | 'serralheria' | 'jardinagem' | 'limpeza' | 'informatica' | 'outros'
export type MaterialStatus =
  | 'aguardando_resposta' | 'autorizado' | 'nao_autorizado'
  | 'disponivel_estoque' | 'aguardando_aquisicao' | 'informacoes_solicitadas'
export type MaterialResponseType =
  | 'autorizado' | 'nao_autorizado' | 'disponivel_estoque' | 'aguardando_aquisicao' | 'solicitar_informacoes'

export interface Profile {
  id: string
  full_name: string
  email: string
  phone: string | null
  department: string | null
  workplace: string | null
  complement: string | null
  created_at: string
}

export interface UserContext {
  user_id: string
  role: AppRole | null
  validation_status: ValidationStatus | null
  employee_active: boolean | null
  must_change_password: boolean | null
}

export interface Employee {
  id: string
  registration: string
  job_title: string | null
  specialty: string | null
  active: boolean
  must_change_password: boolean
  created_at: string
  deactivated_at: string | null
  profile?: Pick<Profile, 'full_name' | 'email' | 'phone' | 'department'> | null
}

export interface MaintenanceRequest {
  id: string
  protocol: string
  requester_id: string
  subject: string
  description: string
  location: string
  department: string
  category: Category
  suggested_priority: Priority
  priority: Priority | null
  status: RequestStatus
  assigned_to: string | null
  rejection_reason: string | null
  info_request_message: string | null
  reviewed_at: string | null
  assigned_at: string | null
  started_at: string | null
  completed_at: string | null
  completion_notes: string | null
  due_date: string | null
  created_at: string
  updated_at: string
}

export interface RequestPhoto {
  id: string
  request_id: string
  storage_path: string
  mime_type: string
  size_bytes: number
}

export interface MaintenanceUpdate {
  id: string
  request_id: string
  author_id: string | null
  author_role: AppRole
  previous_status: RequestStatus | null
  new_status: RequestStatus
  note: string
  public_note: string | null
  is_impediment: boolean
  created_at: string
}

export interface TimelineEntry {
  created_at: string
  previous_status: RequestStatus | null
  new_status: RequestStatus
  public_note: string | null
  author_role: AppRole
}

export interface MaterialRequest {
  id: string
  request_id: string
  employee_id: string
  material_name: string
  quantity: number
  unit: string
  purpose: string
  unavailable: boolean
  notes: string | null
  status: MaterialStatus
  created_at: string
  updated_at: string
}

export interface MaterialResponse {
  id: string
  material_request_id: string
  responder_id: string | null
  responder_role: AppRole
  response: MaterialResponseType | null
  message: string | null
  created_at: string
}

export interface AppNotification {
  id: string
  user_id: string
  type: string
  title: string
  body: string
  request_id: string | null
  link: string | null
  read_at: string | null
  created_at: string
}

export interface Conversation {
  id: string
  engineer_id: string
  employee_id: string
  last_message_at: string | null
  created_at: string
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string
  body: string
  read_at: string | null
  created_at: string
}

export interface AuditLog {
  id: number
  actor_id: string | null
  action: string
  entity: string
  entity_id: string | null
  details: Record<string, unknown>
  created_at: string
}

export interface DashboardData {
  totals: Record<
    | 'total' | 'aguardando_encaminhamento' | 'aguardando_funcionario' | 'pendente' | 'em_andamento'
    | 'aguardando_material' | 'nao_executada' | 'concluida' | 'cancelada' | 'atrasadas',
    number
  >
  employees_active: number
  materials_pending: number
  by_month: { month: string; created: number; completed: number }[]
  by_department: { department: string; total: number }[]
  by_category: { category: Category; total: number }[]
  by_employee: {
    employee_id: string
    name: string
    active: boolean
    total: number
    completed: number
    in_progress: number
    not_done: number
    avg_hours: number | null
  }[]
  departments: string[]
}
