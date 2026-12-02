-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 01: esquema (tipos, tabelas, índices)
-- =====================================================================
-- Convenções:
--   * schema "public"  -> tabelas expostas via API (sempre com RLS)
--   * schema "private" -> tabelas internas e funções auxiliares (não expostas)
--   * Toda escrita relevante passa por funções SECURITY DEFINER que validam
--     papel, estado e regras de negócio (ver 02_functions.sql).
-- =====================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
create type public.app_role as enum ('engenheiro', 'funcionario', 'solicitante');

create type public.validation_status as enum ('aguardando', 'validado', 'rejeitado', 'bloqueado');

create type public.request_status as enum (
  'aguardando_analise',
  'informacoes_solicitadas',
  'aprovada',
  'aguardando_funcionario',
  'pendente',
  'em_andamento',
  'aguardando_material',
  'concluida',
  'rejeitada'
);

create type public.request_priority as enum ('baixa', 'media', 'alta', 'urgente');

create type public.request_category as enum (
  'eletrica', 'hidraulica', 'civil', 'pintura', 'marcenaria',
  'climatizacao', 'serralheria', 'jardinagem', 'limpeza', 'informatica', 'outros'
);

create type public.material_status as enum (
  'aguardando_resposta', 'autorizado', 'nao_autorizado',
  'disponivel_estoque', 'aguardando_aquisicao', 'informacoes_solicitadas'
);

create type public.material_response_type as enum (
  'autorizado', 'nao_autorizado', 'disponivel_estoque',
  'aguardando_aquisicao', 'solicitar_informacoes'
);

-- ---------------------------------------------------------------------
-- Função utilitária: updated_at
-- ---------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Tabelas internas (schema private)
-- ---------------------------------------------------------------------

-- Código de inicialização do primeiro engenheiro (armazenado como hash SHA-256)
create table private.system_setup (
  id               int primary key default 1 check (id = 1),
  token_hash       text,
  token_expires_at timestamptz,
  used_at          timestamptz,
  used_by          uuid
);

-- Contador de protocolo por ano (MAN-AAAA-NNNNNN)
create table private.protocol_counters (
  year       int primary key,
  last_value int not null default 0
);

-- ---------------------------------------------------------------------
-- profiles: dados básicos de qualquer usuário (sem RG)
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null check (char_length(full_name) between 3 and 150),
  email       text not null,
  phone       text check (phone is null or phone ~ '^[0-9]{10,11}$'),
  department  text check (department is null or char_length(department) <= 120),
  workplace   text check (workplace is null or char_length(workplace) <= 120),
  complement  text check (complement is null or char_length(complement) <= 500),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- user_roles: papel do usuário (um papel por usuário)
-- ---------------------------------------------------------------------
create table public.user_roles (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  role       public.app_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index user_roles_role_idx on public.user_roles (role);
create trigger user_roles_updated_at before update on public.user_roles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- user_validation: validação administrativa dos solicitantes (contém RG)
-- ---------------------------------------------------------------------
create table public.user_validation (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  rg                 text not null check (char_length(rg) between 5 and 20),
  rg_normalized      text not null unique check (rg_normalized ~ '^[0-9A-Z]{5,14}$'),
  status             public.validation_status not null default 'aguardando',
  email_confirmed_at timestamptz,
  reviewed_by        uuid references public.profiles (id) on delete set null,
  reviewed_at        timestamptz,
  review_notes       text check (review_notes is null or char_length(review_notes) <= 1000),
  submitted_at       timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index user_validation_status_idx on public.user_validation (status);
create trigger user_validation_updated_at before update on public.user_validation
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- employees: funcionários da manutenção
-- ---------------------------------------------------------------------
create table public.employees (
  id                    uuid primary key references public.profiles (id) on delete cascade,
  registration          text not null check (char_length(registration) between 2 and 30),
  job_title             text check (job_title is null or char_length(job_title) <= 100),
  specialty             text check (specialty is null or char_length(specialty) <= 100),
  active                boolean not null default true,
  must_change_password  boolean not null default true,
  created_by            uuid references public.profiles (id) on delete set null,
  deactivated_at        timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index employees_registration_key on public.employees (upper(registration));
create index employees_active_idx on public.employees (active);
create trigger employees_updated_at before update on public.employees
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- maintenance_requests: solicitações de manutenção
-- ---------------------------------------------------------------------
create table public.maintenance_requests (
  id                    uuid primary key default gen_random_uuid(),
  protocol              text not null unique check (protocol ~ '^MAN-[0-9]{4}-[0-9]{6}$'),
  requester_id          uuid not null references public.profiles (id) on delete restrict,
  subject               text not null check (char_length(subject) between 5 and 150),
  description           text not null check (char_length(description) between 10 and 5000),
  location              text not null check (char_length(location) between 2 and 200),
  department            text not null check (char_length(department) between 2 and 120),
  category              public.request_category not null default 'outros',
  suggested_priority    public.request_priority not null default 'media',
  priority              public.request_priority,
  status                public.request_status not null default 'aguardando_analise',
  assigned_to           uuid references public.employees (id) on delete set null,
  rejection_reason      text,
  info_request_message  text,
  reviewed_by           uuid references public.profiles (id) on delete set null,
  reviewed_at           timestamptz,
  assigned_at           timestamptz,
  started_at            timestamptz,
  completed_at          timestamptz,
  completion_notes      text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index maintenance_requests_requester_idx on public.maintenance_requests (requester_id, created_at desc);
create index maintenance_requests_assigned_idx  on public.maintenance_requests (assigned_to, status);
create index maintenance_requests_status_idx    on public.maintenance_requests (status);
create index maintenance_requests_created_idx   on public.maintenance_requests (created_at desc);
create index maintenance_requests_department_idx on public.maintenance_requests (department);
create index maintenance_requests_category_idx  on public.maintenance_requests (category);
create trigger maintenance_requests_updated_at before update on public.maintenance_requests
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------
-- request_photos: até 3 fotos por solicitação (arquivos no Storage)
-- ---------------------------------------------------------------------
create table public.request_photos (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references public.maintenance_requests (id) on delete cascade,
  storage_path text not null unique,
  mime_type    text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes   int not null check (size_bytes > 0 and size_bytes <= 5242880),
  uploaded_by  uuid not null references public.profiles (id) on delete restrict,
  created_at   timestamptz not null default now()
);
create index request_photos_request_idx on public.request_photos (request_id);

-- ---------------------------------------------------------------------
-- request_assignments: histórico de encaminhamentos
-- ---------------------------------------------------------------------
create table public.request_assignments (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references public.maintenance_requests (id) on delete cascade,
  employee_id   uuid not null references public.employees (id) on delete restrict,
  assigned_by   uuid references public.profiles (id) on delete set null,
  note          text check (note is null or char_length(note) <= 2000),
  active        boolean not null default true,
  assigned_at   timestamptz not null default now(),
  unassigned_at timestamptz
);
create unique index request_assignments_one_active on public.request_assignments (request_id) where active;
create index request_assignments_employee_idx on public.request_assignments (employee_id, assigned_at desc);

-- ---------------------------------------------------------------------
-- maintenance_updates: histórico completo de alterações e observações
-- ---------------------------------------------------------------------
create table public.maintenance_updates (
  id               uuid primary key default gen_random_uuid(),
  request_id       uuid not null references public.maintenance_requests (id) on delete cascade,
  author_id        uuid references public.profiles (id) on delete set null,
  author_role      public.app_role not null,
  previous_status  public.request_status,
  new_status       public.request_status not null,
  note             text not null check (char_length(note) between 1 and 4000),
  public_note      text check (public_note is null or char_length(public_note) <= 4000),
  is_impediment    boolean not null default false,
  created_at       timestamptz not null default now()
);
create index maintenance_updates_request_idx on public.maintenance_updates (request_id, created_at);

-- ---------------------------------------------------------------------
-- material_requests / material_responses
-- ---------------------------------------------------------------------
create table public.material_requests (
  id             uuid primary key default gen_random_uuid(),
  request_id     uuid not null references public.maintenance_requests (id) on delete cascade,
  employee_id    uuid not null references public.employees (id) on delete restrict,
  material_name  text not null check (char_length(material_name) between 2 and 150),
  quantity       numeric(12, 2) not null check (quantity > 0),
  unit           text not null default 'un' check (char_length(unit) between 1 and 20),
  purpose        text not null check (char_length(purpose) between 5 and 1000),
  unavailable    boolean not null default false,
  notes          text check (notes is null or char_length(notes) <= 1000),
  status         public.material_status not null default 'aguardando_resposta',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index material_requests_request_idx  on public.material_requests (request_id);
create index material_requests_employee_idx on public.material_requests (employee_id, created_at desc);
create index material_requests_status_idx   on public.material_requests (status);
create trigger material_requests_updated_at before update on public.material_requests
  for each row execute function private.set_updated_at();

create table public.material_responses (
  id                  uuid primary key default gen_random_uuid(),
  material_request_id uuid not null references public.material_requests (id) on delete cascade,
  responder_id        uuid references public.profiles (id) on delete set null,
  responder_role      public.app_role not null,
  response            public.material_response_type,  -- nulo = complemento do funcionário
  message             text check (message is null or char_length(message) <= 2000),
  created_at          timestamptz not null default now()
);
create index material_responses_material_idx on public.material_responses (material_request_id, created_at);

-- ---------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  type        text not null,
  title       text not null check (char_length(title) <= 200),
  body        text not null check (char_length(body) <= 1000),
  request_id  uuid references public.maintenance_requests (id) on delete cascade,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- ---------------------------------------------------------------------
-- conversations / messages (chat engenheiro <-> funcionário)
-- ---------------------------------------------------------------------
create table public.conversations (
  id               uuid primary key default gen_random_uuid(),
  engineer_id      uuid not null references public.profiles (id) on delete cascade,
  employee_id      uuid not null references public.employees (id) on delete cascade,
  last_message_at  timestamptz,
  created_at       timestamptz not null default now(),
  unique (engineer_id, employee_id)
);
create index conversations_employee_idx on public.conversations (employee_id);

create table public.messages (
  id               uuid primary key default gen_random_uuid(),
  conversation_id  uuid not null references public.conversations (id) on delete cascade,
  sender_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body             text not null check (char_length(btrim(body)) between 1 and 4000),
  read_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);
create index messages_unread_idx on public.messages (conversation_id) where read_at is null;

-- ---------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null,
  entity      text not null,
  entity_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id);
