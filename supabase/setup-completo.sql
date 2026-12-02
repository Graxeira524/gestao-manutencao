-- GESTÃO DE MANUTENÇÃO — instalação completa (gerado a partir de supabase/migrations, em ordem)
-- Para um projeto NOVO. Rode a parte 1 (até a migração 20261202000100) e depois a parte 2 em outra query:
-- o Postgres só permite usar o novo status 'nao_executada' após a transação que o criou.


-- >>> supabase/migrations/20261201000100_schema.sql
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

-- >>> supabase/migrations/20261201000200_functions.sql
-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 02: funções auxiliares, gatilhos e RPCs
-- =====================================================================
-- Todas as funções SECURITY DEFINER usam search_path vazio e nomes
-- totalmente qualificados. Mensagens de erro em PT-BR são exibidas
-- diretamente pelo frontend (errcode P0001 = regra de negócio,
-- 42501 = sem permissão).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Auxiliares de papel (usados nas políticas RLS)
-- ---------------------------------------------------------------------
create or replace function private.is_engineer()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = 'engenheiro'
  );
$$;

create or replace function private.is_active_employee()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.employees e
    join public.user_roles r on r.user_id = e.id
    where e.id = auth.uid() and e.active and r.role = 'funcionario'
  );
$$;

create or replace function private.is_validated_requester()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.user_validation v
    join public.user_roles r on r.user_id = v.user_id
    where v.user_id = auth.uid() and v.status = 'validado' and r.role = 'solicitante'
  );
$$;

create or replace function private.can_view_request(p_request_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.maintenance_requests m
    where m.id = p_request_id
      and (
        m.requester_id = auth.uid()
        or private.is_engineer()
        or (m.assigned_to = auth.uid() and private.is_active_employee())
      )
  );
$$;

create or replace function private.can_view_profile(p_target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select
    p_target = auth.uid()
    or private.is_engineer()
    or (
      private.is_active_employee()
      and (
        exists (select 1 from public.user_roles where user_id = p_target and role = 'engenheiro')
        or exists (
          select 1 from public.maintenance_requests m
          where m.assigned_to = auth.uid() and m.requester_id = p_target
        )
      )
    );
$$;

create or replace function private.can_view_photo(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.request_photos p
    where p.storage_path = p_path and private.can_view_request(p.request_id)
  );
$$;

create or replace function private.photo_is_attached(p_path text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.request_photos where storage_path = p_path);
$$;

create or replace function private.is_conversation_participant(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.conversations c
    join public.employees e on e.id = c.employee_id
    where c.id = p_conversation_id
      and (
        (c.engineer_id = auth.uid() and private.is_engineer())
        or (c.employee_id = auth.uid() and e.active)
      )
  );
$$;

-- ---------------------------------------------------------------------
-- Auxiliares internos (não expostos)
-- ---------------------------------------------------------------------
create or replace function private.require_auth()
returns uuid language plpgsql stable set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sessão inválida. Faça login novamente.' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function private.require_engineer()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_auth();
begin
  if not private.is_engineer() then
    raise exception 'Operação permitida somente ao engenheiro responsável.' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function private.audit(
  p_actor uuid, p_action text, p_entity text, p_entity_id text, p_details jsonb default '{}'::jsonb
) returns void language sql security definer set search_path = '' as $$
  insert into public.audit_logs (actor_id, action, entity, entity_id, details)
  values (p_actor, p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

create or replace function private.notify(
  p_user uuid, p_type text, p_title text, p_body text,
  p_request uuid default null, p_link text default null
) returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, type, title, body, request_id, link)
  values (p_user, p_type, left(p_title, 200), left(p_body, 1000), p_request, p_link);
$$;

create or replace function private.notify_engineers(
  p_type text, p_title text, p_body text, p_request uuid default null, p_link text default null
) returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, type, title, body, request_id, link)
  select r.user_id, p_type, left(p_title, 200), left(p_body, 1000), p_request, p_link
  from public.user_roles r
  where r.role = 'engenheiro';
$$;

create or replace function private.request_link(p_id uuid)
returns text language sql immutable set search_path = '' as $$
  select '/solicitacoes/' || p_id::text;
$$;

create or replace function private.status_label(p_status public.request_status)
returns text language sql immutable set search_path = '' as $$
  select case p_status
    when 'aguardando_analise'      then 'Aguardando análise'
    when 'informacoes_solicitadas' then 'Aguardando informações'
    when 'aprovada'                then 'Aprovada'
    when 'aguardando_funcionario'  then 'Aguardando funcionário'
    when 'pendente'                then 'Pendente'
    when 'em_andamento'            then 'Em andamento'
    when 'aguardando_material'     then 'Aguardando material'
    when 'concluida'               then 'Concluída'
    when 'rejeitada'               then 'Rejeitada'
  end;
$$;

create or replace function private.log_update(
  p_request uuid, p_author uuid, p_role public.app_role,
  p_prev public.request_status, p_new public.request_status,
  p_note text, p_public_note text default null, p_impediment boolean default false
) returns void language sql security definer set search_path = '' as $$
  insert into public.maintenance_updates
    (request_id, author_id, author_role, previous_status, new_status, note, public_note, is_impediment)
  values (p_request, p_author, p_role, p_prev, p_new, p_note, p_public_note, p_impediment);
$$;

create or replace function private.next_protocol()
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_year int := extract(year from (now() at time zone 'America/Sao_Paulo'))::int;
  v_n int;
begin
  insert into private.protocol_counters (year, last_value) values (v_year, 1)
  on conflict (year) do update set last_value = private.protocol_counters.last_value + 1
  returning last_value into v_n;
  return format('MAN-%s-%s', v_year, lpad(v_n::text, 6, '0'));
end;
$$;

create or replace function private.normalize_rg(p_rg text)
returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(p_rg, ''), '[^0-9A-Za-z]', '', 'g'));
$$;

create or replace function private.clean_text(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(coalesce(p, '')), '');
$$;

-- ---------------------------------------------------------------------
-- Inicialização segura do primeiro engenheiro
-- Executar no SQL Editor (como postgres):
--   select private.set_setup_token('um-codigo-longo-e-secreto', 24);
-- ---------------------------------------------------------------------
create or replace function private.set_setup_token(p_token text, p_valid_hours int default 24)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if char_length(coalesce(p_token, '')) < 16 then
    raise exception 'O código de inicialização deve ter pelo menos 16 caracteres.';
  end if;
  if exists (select 1 from public.user_roles where role = 'engenheiro') then
    raise exception 'O sistema já possui um engenheiro responsável.';
  end if;
  insert into private.system_setup (id, token_hash, token_expires_at, used_at, used_by)
  values (1, encode(sha256(convert_to(p_token, 'UTF8')), 'hex'),
          now() + make_interval(hours => greatest(p_valid_hours, 1)), null, null)
  on conflict (id) do update
    set token_hash = excluded.token_hash,
        token_expires_at = excluded.token_expires_at,
        used_at = null, used_by = null;
end;
$$;

-- ---------------------------------------------------------------------
-- Gatilho: novo usuário em auth.users
-- ---------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_meta   jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_app    jsonb := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  v_name   text := private.clean_text(v_meta ->> 'full_name');
  v_phone  text := nullif(regexp_replace(coalesce(v_meta ->> 'phone', ''), '[^0-9]', '', 'g'), '');
  v_dept   text := private.clean_text(v_meta ->> 'department');
  v_work   text := private.clean_text(v_meta ->> 'workplace');
  v_rg     text;
  v_rg_n   text;
  v_setup  private.system_setup%rowtype;
begin
  if v_name is null or char_length(v_name) < 3 then
    raise exception 'Nome completo é obrigatório.';
  end if;

  insert into public.profiles (id, full_name, email, phone, department, workplace, complement)
  values (new.id, v_name, lower(new.email), v_phone, v_dept, v_work,
          private.clean_text(v_meta ->> 'complement'));

  -- Funcionários são criados pela Edge Function (service_role), que
  -- completa papel e cadastro. app_metadata só pode ser definido no servidor.
  if v_app ->> 'provisioned_role' = 'funcionario' then
    return new;
  end if;

  -- Primeiro engenheiro: exige código de inicialização válido e de uso único.
  if v_meta ->> 'account_type' = 'engenheiro_setup' then
    if exists (select 1 from public.user_roles where role = 'engenheiro') then
      raise exception 'O sistema já foi inicializado.';
    end if;
    select * into v_setup from private.system_setup where id = 1 for update;
    if not found
       or v_setup.token_hash is null
       or v_setup.used_at is not null
       or v_setup.token_expires_at < now()
       or v_setup.token_hash <> encode(sha256(convert_to(coalesce(v_meta ->> 'setup_token', ''), 'UTF8')), 'hex')
    then
      raise exception 'Código de inicialização inválido ou expirado.';
    end if;
    update private.system_setup set used_at = now(), used_by = new.id where id = 1;
    insert into public.user_roles (user_id, role) values (new.id, 'engenheiro');
    -- não manter o código nos metadados do usuário (já é de uso único; falha aqui não bloqueia)
    begin
      update auth.users set raw_user_meta_data = raw_user_meta_data - 'setup_token' where id = new.id;
    exception when insufficient_privilege then
      null;
    end;
    perform private.audit(new.id, 'sistema.inicializado', 'user_roles', new.id::text,
                          jsonb_build_object('email', lower(new.email)));
    return new;
  end if;

  -- Solicitante
  v_rg := private.clean_text(v_meta ->> 'rg');
  v_rg_n := private.normalize_rg(v_rg);
  if v_rg is null or v_rg_n !~ '^[0-9A-Z]{5,14}$' then
    raise exception 'RG inválido.';
  end if;
  if v_phone is null or v_phone !~ '^[0-9]{10,11}$' then
    raise exception 'Telefone inválido.';
  end if;
  if v_dept is null or v_work is null then
    raise exception 'Setor e local de trabalho são obrigatórios.';
  end if;
  if exists (select 1 from public.user_validation where rg_normalized = v_rg_n) then
    raise exception 'RG já cadastrado.';
  end if;

  insert into public.user_roles (user_id, role) values (new.id, 'solicitante');
  insert into public.user_validation (user_id, rg, rg_normalized, email_confirmed_at)
  values (new.id, v_rg, v_rg_n, new.email_confirmed_at);

  if new.email_confirmed_at is not null then
    perform private.notify_engineers('validacao_pendente', 'Novo cadastro aguardando validação',
      v_name || ' solicitou validação de cadastro.', null, '/usuarios?status=aguardando');
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Confirmação de e-mail -> registra na validação e avisa o engenheiro
create or replace function private.handle_user_email_confirmed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    update public.user_validation set email_confirmed_at = new.email_confirmed_at
    where user_id = new.id;
    if found then
      select full_name into v_name from public.profiles where id = new.id;
      perform private.notify_engineers('validacao_pendente', 'Novo cadastro aguardando validação',
        coalesce(v_name, new.email) || ' confirmou o e-mail e aguarda validação.',
        null, '/usuarios?status=aguardando');
    end if;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_email_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function private.handle_user_email_confirmed();

-- ---------------------------------------------------------------------
-- Gatilho: mensagens do chat
-- ---------------------------------------------------------------------
create or replace function private.handle_new_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_conv      public.conversations%rowtype;
  v_recipient uuid;
  v_sender    text;
  v_link      text;
begin
  select * into v_conv from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;

  v_recipient := case when new.sender_id = v_conv.engineer_id then v_conv.employee_id else v_conv.engineer_id end;
  v_link := '/chat?c=' || new.conversation_id::text;
  select full_name into v_sender from public.profiles where id = new.sender_id;

  -- evita acumular notificações: uma não lida por conversa
  if not exists (
    select 1 from public.notifications
    where user_id = v_recipient and type = 'nova_mensagem' and link = v_link and read_at is null
  ) then
    perform private.notify(v_recipient, 'nova_mensagem', 'Nova mensagem de ' || coalesce(v_sender, 'usuário'),
      left(new.body, 140), null, v_link);
  end if;
  return new;
end;
$$;

create trigger on_message_created
  after insert on public.messages
  for each row execute function private.handle_new_message();

-- Garante remetente e campos controlados no INSERT de mensagens
create or replace function private.enforce_message_fields()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then
    new.sender_id := auth.uid();
  end if;
  new.body := btrim(new.body);
  new.read_at := null;
  new.created_at := now();
  return new;
end;
$$;

create trigger messages_enforce_fields
  before insert on public.messages
  for each row execute function private.enforce_message_fields();

-- =====================================================================
-- RPCs públicas
-- =====================================================================

-- Estado do sistema (acessível sem login: tela inicial decide se mostra a configuração)
create or replace function public.system_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'initialized', exists (select 1 from public.user_roles where role = 'engenheiro')
  );
$$;

-- Contexto do usuário logado (papel, validação, funcionário)
create or replace function public.my_context()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'role', (select role from public.user_roles where user_id = auth.uid()),
    'validation_status', (select status from public.user_validation where user_id = auth.uid()),
    'employee_active', (select active from public.employees where id = auth.uid()),
    'must_change_password', (select must_change_password from public.employees where id = auth.uid())
  );
$$;

-- ---------------------------------------------------------------------
-- Validação de solicitantes
-- ---------------------------------------------------------------------
create or replace function public.get_my_validation()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status', v.status, 'rg', v.rg, 'review_notes', v.review_notes,
    'reviewed_at', v.reviewed_at, 'submitted_at', v.submitted_at,
    'email_confirmed_at', v.email_confirmed_at
  )
  from public.user_validation v
  where v.user_id = auth.uid();
$$;

create or replace function public.update_my_validation(p_rg text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_auth();
  v_row public.user_validation%rowtype;
  v_rg  text := private.clean_text(p_rg);
  v_rgn text := private.normalize_rg(p_rg);
begin
  select * into v_row from public.user_validation where user_id = v_uid for update;
  if not found then
    raise exception 'Cadastro de validação não encontrado.' using errcode = 'P0001';
  end if;
  if v_row.status not in ('aguardando', 'rejeitado') then
    raise exception 'Seu cadastro não pode ser alterado no estado atual.' using errcode = 'P0001';
  end if;
  if v_rg is null or v_rgn !~ '^[0-9A-Z]{5,14}$' then
    raise exception 'RG inválido.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.user_validation where rg_normalized = v_rgn and user_id <> v_uid) then
    raise exception 'Este RG já está vinculado a outro cadastro.' using errcode = 'P0001';
  end if;
  update public.user_validation
     set rg = v_rg, rg_normalized = v_rgn, status = 'aguardando',
         submitted_at = now(), review_notes = null, reviewed_at = null, reviewed_by = null
   where user_id = v_uid;
  perform private.notify_engineers('validacao_pendente', 'Cadastro reenviado para validação',
    (select full_name from public.profiles where id = v_uid) || ' atualizou os dados e aguarda validação.',
    null, '/usuarios?status=aguardando');
  perform private.audit(v_uid, 'validacao.reenviada', 'user_validation', v_uid::text);
end;
$$;

create or replace function public.review_user(
  p_user_id uuid, p_status public.validation_status, p_notes text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_engineer();
  v_prev  public.validation_status;
  v_notes text := private.clean_text(p_notes);
begin
  if p_user_id = v_uid then
    raise exception 'Você não pode alterar a própria validação.' using errcode = '42501';
  end if;
  select status into v_prev from public.user_validation where user_id = p_user_id for update;
  if not found then
    raise exception 'Usuário solicitante não encontrado.' using errcode = 'P0001';
  end if;
  if p_status in ('rejeitado', 'bloqueado') and (v_notes is null or char_length(v_notes) < 5) then
    raise exception 'Informe o motivo (mínimo de 5 caracteres).' using errcode = 'P0001';
  end if;

  update public.user_validation
     set status = p_status, review_notes = v_notes, reviewed_by = v_uid, reviewed_at = now()
   where user_id = p_user_id;

  perform private.notify(p_user_id,
    case p_status when 'validado' then 'conta_validada' when 'aguardando' then 'conta_em_analise' else 'conta_rejeitada' end,
    case p_status
      when 'validado'   then 'Cadastro validado'
      when 'rejeitado'  then 'Cadastro não aprovado'
      when 'bloqueado'  then 'Cadastro bloqueado'
      else 'Cadastro em análise'
    end,
    case p_status
      when 'validado' then 'Seu cadastro foi validado. Você já pode abrir solicitações de manutenção.'
      else coalesce(v_notes, 'Seu cadastro voltou para análise.')
    end,
    null, '/perfil');

  perform private.audit(v_uid, 'validacao.' || p_status::text, 'user_validation', p_user_id::text,
    jsonb_build_object('anterior', v_prev, 'novo', p_status, 'observacao', v_notes));
end;
$$;

-- Acesso restrito ao RG: somente engenheiro, sempre auditado
create or replace function public.reveal_rg(p_user_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_engineer();
  v_rg  text;
begin
  select rg into v_rg from public.user_validation where user_id = p_user_id;
  if not found then
    raise exception 'Usuário não encontrado.' using errcode = 'P0001';
  end if;
  perform private.audit(v_uid, 'rg.visualizado', 'user_validation', p_user_id::text);
  return v_rg;
end;
$$;

-- ---------------------------------------------------------------------
-- Solicitações de manutenção
-- ---------------------------------------------------------------------
create or replace function public.create_maintenance_request(
  p_subject text,
  p_description text,
  p_location text,
  p_department text,
  p_category public.request_category,
  p_suggested_priority public.request_priority,
  p_photo_paths text[] default '{}'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := private.require_auth();
  v_subject  text := private.clean_text(p_subject);
  v_desc     text := private.clean_text(p_description);
  v_loc      text := private.clean_text(p_location);
  v_dept     text := private.clean_text(p_department);
  v_paths    text[] := coalesce(p_photo_paths, '{}');
  v_count    int;
  v_id       uuid;
  v_protocol text;
  v_path     text;
  v_mime     text;
  v_size     bigint;
  v_name     text;
begin
  if not private.is_validated_requester() then
    raise exception 'Seu cadastro precisa estar validado pelo engenheiro para enviar solicitações.' using errcode = '42501';
  end if;
  if v_subject is null or char_length(v_subject) not between 5 and 150 then
    raise exception 'O assunto deve ter entre 5 e 150 caracteres.' using errcode = 'P0001';
  end if;
  if v_desc is null or char_length(v_desc) not between 10 and 5000 then
    raise exception 'A descrição deve ter entre 10 e 5000 caracteres.' using errcode = 'P0001';
  end if;
  if v_loc is null or char_length(v_loc) not between 2 and 200 then
    raise exception 'Informe o local do problema.' using errcode = 'P0001';
  end if;
  if v_dept is null or char_length(v_dept) not between 2 and 120 then
    raise exception 'Informe o setor ou departamento.' using errcode = 'P0001';
  end if;
  if coalesce(array_length(v_paths, 1), 0) > 3 then
    raise exception 'São permitidas no máximo 3 fotografias por solicitação.' using errcode = 'P0001';
  end if;

  -- proteção contra envio excessivo
  select count(*) into v_count from public.maintenance_requests
   where requester_id = v_uid and created_at > now() - interval '1 hour';
  if v_count >= 5 then
    raise exception 'Limite de 5 solicitações por hora atingido. Tente novamente mais tarde.' using errcode = 'P0001';
  end if;
  select count(*) into v_count from public.maintenance_requests
   where requester_id = v_uid and created_at > now() - interval '24 hours';
  if v_count >= 20 then
    raise exception 'Limite diário de solicitações atingido.' using errcode = 'P0001';
  end if;

  v_protocol := private.next_protocol();
  insert into public.maintenance_requests
    (protocol, requester_id, subject, description, location, department, category, suggested_priority)
  values (v_protocol, v_uid, v_subject, v_desc, v_loc, v_dept,
          coalesce(p_category, 'outros'), coalesce(p_suggested_priority, 'media'))
  returning id into v_id;

  foreach v_path in array v_paths loop
    if split_part(v_path, '/', 1) <> v_uid::text or v_path like '%..%' then
      raise exception 'Caminho de imagem inválido.' using errcode = '42501';
    end if;
    select o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint
      into v_mime, v_size
      from storage.objects o
     where o.bucket_id = 'request-photos' and o.name = v_path;
    if not found then
      raise exception 'Imagem não encontrada no armazenamento. Envie novamente.' using errcode = 'P0001';
    end if;
    if v_mime not in ('image/jpeg', 'image/png', 'image/webp') then
      raise exception 'Formato de imagem não permitido. Use JPG, PNG ou WEBP.' using errcode = 'P0001';
    end if;
    if v_size is null or v_size <= 0 or v_size > 5242880 then
      raise exception 'Cada imagem deve ter no máximo 5 MB.' using errcode = 'P0001';
    end if;
    insert into public.request_photos (request_id, storage_path, mime_type, size_bytes, uploaded_by)
    values (v_id, v_path, v_mime, v_size, v_uid);
  end loop;

  perform private.log_update(v_id, v_uid, 'solicitante', null, 'aguardando_analise',
    'Solicitação registrada.', 'Solicitação registrada e aguardando análise do engenheiro.');

  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify_engineers('nova_solicitacao', 'Nova solicitação ' || v_protocol,
    coalesce(v_name, 'Solicitante') || ': ' || v_subject, v_id, private.request_link(v_id));
  perform private.audit(v_uid, 'solicitacao.criada', 'maintenance_requests', v_id::text,
    jsonb_build_object('protocolo', v_protocol, 'fotos', coalesce(array_length(v_paths, 1), 0)));

  return jsonb_build_object('id', v_id, 'protocol', v_protocol);
end;
$$;

-- Solicitante responde a um pedido de informações adicionais
create or replace function public.answer_info_request(p_request_id uuid, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_auth();
  v_req public.maintenance_requests%rowtype;
  v_msg text := private.clean_text(p_message);
begin
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found or v_req.requester_id <> v_uid then
    raise exception 'Solicitação não encontrada.' using errcode = '42501';
  end if;
  if v_req.status <> 'informacoes_solicitadas' then
    raise exception 'Esta solicitação não está aguardando informações.' using errcode = 'P0001';
  end if;
  if v_msg is null or char_length(v_msg) not between 5 and 4000 then
    raise exception 'A resposta deve ter entre 5 e 4000 caracteres.' using errcode = 'P0001';
  end if;
  update public.maintenance_requests set status = 'aguardando_analise' where id = p_request_id;
  perform private.log_update(p_request_id, v_uid, 'solicitante', v_req.status, 'aguardando_analise',
    v_msg, 'Resposta do solicitante: ' || v_msg);
  perform private.notify_engineers('nova_solicitacao', 'Informações enviadas — ' || v_req.protocol,
    'O solicitante respondeu ao pedido de informações.', p_request_id, private.request_link(p_request_id));
end;
$$;

-- Engenheiro: aprovar, rejeitar ou solicitar informações
create or replace function public.review_request(
  p_request_id uuid, p_decision text, p_message text default null,
  p_priority public.request_priority default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := private.require_engineer();
  v_req  public.maintenance_requests%rowtype;
  v_msg  text := private.clean_text(p_message);
  v_new  public.request_status;
begin
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if v_req.requester_id = v_uid then
    raise exception 'Você não pode analisar a própria solicitação.' using errcode = '42501';
  end if;
  if v_req.status not in ('aguardando_analise', 'informacoes_solicitadas') then
    raise exception 'A solicitação já foi analisada (situação: %).', private.status_label(v_req.status) using errcode = 'P0001';
  end if;

  if p_decision = 'aprovar' then
    v_new := 'aprovada';
    update public.maintenance_requests
       set status = v_new, priority = coalesce(p_priority, v_req.suggested_priority),
           reviewed_by = v_uid, reviewed_at = now(), rejection_reason = null
     where id = p_request_id;
    perform private.notify(v_req.requester_id, 'pedido_aprovado', 'Solicitação aprovada — ' || v_req.protocol,
      coalesce(v_msg, 'Sua solicitação foi aprovada e será encaminhada à equipe de manutenção.'),
      p_request_id, private.request_link(p_request_id));
  elsif p_decision = 'rejeitar' then
    if v_msg is null or char_length(v_msg) < 5 then
      raise exception 'Informe o motivo da rejeição (mínimo de 5 caracteres).' using errcode = 'P0001';
    end if;
    v_new := 'rejeitada';
    update public.maintenance_requests
       set status = v_new, rejection_reason = v_msg, reviewed_by = v_uid, reviewed_at = now()
     where id = p_request_id;
    perform private.notify(v_req.requester_id, 'pedido_rejeitado', 'Solicitação rejeitada — ' || v_req.protocol,
      v_msg, p_request_id, private.request_link(p_request_id));
  elsif p_decision = 'solicitar_informacoes' then
    if v_msg is null or char_length(v_msg) < 5 then
      raise exception 'Descreva quais informações são necessárias (mínimo de 5 caracteres).' using errcode = 'P0001';
    end if;
    v_new := 'informacoes_solicitadas';
    update public.maintenance_requests
       set status = v_new, info_request_message = v_msg
     where id = p_request_id;
    perform private.notify(v_req.requester_id, 'informacoes_solicitadas',
      'Informações adicionais solicitadas — ' || v_req.protocol, v_msg, p_request_id, private.request_link(p_request_id));
  else
    raise exception 'Decisão inválida.' using errcode = 'P0001';
  end if;

  perform private.log_update(p_request_id, v_uid, 'engenheiro', v_req.status, v_new,
    coalesce(v_msg, private.status_label(v_new)),
    case v_new
      when 'aprovada' then coalesce(v_msg, 'Solicitação aprovada pelo engenheiro.')
      when 'rejeitada' then 'Solicitação rejeitada. Motivo: ' || v_msg
      else 'Informações adicionais solicitadas: ' || v_msg
    end);
  perform private.audit(v_uid, 'solicitacao.' || p_decision, 'maintenance_requests', p_request_id::text,
    jsonb_build_object('protocolo', v_req.protocol, 'mensagem', v_msg));
end;
$$;

-- Engenheiro: encaminhar (ou reencaminhar) para um funcionário.
-- Se ainda não aprovada, aprova e encaminha na mesma transação.
create or replace function public.assign_request(
  p_request_id uuid, p_employee_id uuid, p_note text default null,
  p_priority public.request_priority default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_engineer();
  v_req   public.maintenance_requests%rowtype;
  v_note  text := private.clean_text(p_note);
  v_emp   text;
begin
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if v_req.requester_id = v_uid then
    raise exception 'Você não pode aprovar a própria solicitação.' using errcode = '42501';
  end if;
  if v_req.status in ('concluida', 'rejeitada') then
    raise exception 'Solicitações concluídas ou rejeitadas não podem ser encaminhadas.' using errcode = 'P0001';
  end if;
  if v_req.assigned_to = p_employee_id then
    raise exception 'O serviço já está atribuído a este funcionário.' using errcode = 'P0001';
  end if;
  select p.full_name into v_emp
    from public.employees e
    join public.profiles p on p.id = e.id
    join public.user_roles r on r.user_id = e.id and r.role = 'funcionario'
   where e.id = p_employee_id and e.active;
  if not found then
    raise exception 'Funcionário inválido ou desativado.' using errcode = 'P0001';
  end if;

  if v_req.status in ('aguardando_analise', 'informacoes_solicitadas') then
    perform private.log_update(p_request_id, v_uid, 'engenheiro', v_req.status, 'aprovada',
      'Solicitação aprovada.', 'Solicitação aprovada pelo engenheiro.');
    perform private.notify(v_req.requester_id, 'pedido_aprovado', 'Solicitação aprovada — ' || v_req.protocol,
      'Sua solicitação foi aprovada.', p_request_id, private.request_link(p_request_id));
    v_req.reviewed_by := v_uid;
    v_req.reviewed_at := now();
  end if;

  -- encerra atribuição anterior
  if v_req.assigned_to is not null then
    update public.request_assignments set active = false, unassigned_at = now()
     where request_id = p_request_id and active;
    perform private.notify(v_req.assigned_to, 'status_alterado', 'Serviço reatribuído — ' || v_req.protocol,
      'Este serviço foi encaminhado para outro funcionário.', null, '/servicos');
  end if;

  insert into public.request_assignments (request_id, employee_id, assigned_by, note)
  values (p_request_id, p_employee_id, v_uid, v_note);

  update public.maintenance_requests
     set assigned_to = p_employee_id, assigned_at = now(), status = 'aguardando_funcionario',
         priority = coalesce(p_priority, v_req.priority, v_req.suggested_priority),
         reviewed_by = coalesce(v_req.reviewed_by, v_uid), reviewed_at = coalesce(v_req.reviewed_at, now())
   where id = p_request_id;

  perform private.log_update(p_request_id, v_uid, 'engenheiro',
    case when v_req.status in ('aguardando_analise', 'informacoes_solicitadas') then 'aprovada'::public.request_status else v_req.status end,
    'aguardando_funcionario',
    'Encaminhado para ' || v_emp || coalesce('. ' || v_note, ''),
    'Serviço encaminhado à equipe de manutenção.');

  perform private.notify(p_employee_id, 'servico_encaminhado', 'Novo serviço — ' || v_req.protocol,
    v_req.subject || coalesce(' — ' || v_note, ''), p_request_id, private.request_link(p_request_id));
  perform private.notify(v_req.requester_id, 'servico_encaminhado', 'Serviço encaminhado — ' || v_req.protocol,
    'Sua solicitação foi encaminhada à equipe de manutenção.', p_request_id, private.request_link(p_request_id));
  perform private.audit(v_uid, 'solicitacao.encaminhada', 'maintenance_requests', p_request_id::text,
    jsonb_build_object('protocolo', v_req.protocol, 'funcionario', p_employee_id, 'anterior', v_req.assigned_to));
end;
$$;

-- Funcionário: atualização de andamento (observação obrigatória)
create or replace function public.update_service_status(
  p_request_id uuid, p_status public.request_status, p_note text, p_is_impediment boolean default false
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_auth();
  v_req   public.maintenance_requests%rowtype;
  v_note  text := private.clean_text(p_note);
  v_name  text;
  v_pub   text;
begin
  if not private.is_active_employee() then
    raise exception 'Operação permitida somente a funcionários ativos.' using errcode = '42501';
  end if;
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found or v_req.assigned_to is distinct from v_uid then
    raise exception 'Serviço não encontrado ou não atribuído a você.' using errcode = '42501';
  end if;
  if v_req.status not in ('aguardando_funcionario', 'pendente', 'em_andamento', 'aguardando_material') then
    raise exception 'Este serviço não pode mais ser atualizado.' using errcode = 'P0001';
  end if;
  if p_status not in ('pendente', 'em_andamento', 'aguardando_material', 'concluida') then
    raise exception 'Situação inválida para atualização.' using errcode = 'P0001';
  end if;
  if v_note is null or char_length(v_note) < 5 then
    raise exception 'Informe uma observação sobre o andamento (mínimo de 5 caracteres).' using errcode = 'P0001';
  end if;

  update public.maintenance_requests
     set status = p_status,
         started_at = case when p_status in ('em_andamento', 'concluida') then coalesce(started_at, now()) else started_at end,
         completed_at = case when p_status = 'concluida' then now() else null end,
         completion_notes = case when p_status = 'concluida' then v_note else null end
   where id = p_request_id;

  v_pub := case p_status
    when 'pendente'            then 'Serviço pendente.'
    when 'em_andamento'        then 'Serviço em andamento.'
    when 'aguardando_material' then 'Serviço aguardando material.'
    when 'concluida'           then 'Serviço concluído: ' || v_note
  end;
  perform private.log_update(p_request_id, v_uid, 'funcionario', v_req.status, p_status, v_note, v_pub,
    coalesce(p_is_impediment, false));

  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify_engineers(
    case when coalesce(p_is_impediment, false) then 'impedimento' else 'atualizacao_servico' end,
    case when coalesce(p_is_impediment, false) then 'Impedimento informado — ' else 'Serviço atualizado — ' end
      || v_req.protocol,
    coalesce(v_name, 'Funcionário') || ' — ' || private.status_label(p_status) || ': ' || v_note,
    p_request_id, private.request_link(p_request_id));

  if p_status = 'em_andamento' and v_req.status <> 'em_andamento' then
    perform private.notify(v_req.requester_id, 'servico_em_andamento', 'Serviço em andamento — ' || v_req.protocol,
      'A equipe de manutenção iniciou o atendimento da sua solicitação.', p_request_id, private.request_link(p_request_id));
  elsif p_status = 'concluida' then
    perform private.notify(v_req.requester_id, 'servico_concluido', 'Serviço concluído — ' || v_req.protocol,
      v_note, p_request_id, private.request_link(p_request_id));
  end if;
end;
$$;

-- Observação sem mudança de situação (engenheiro ou funcionário atribuído)
create or replace function public.add_request_note(
  p_request_id uuid, p_note text, p_visible_to_requester boolean default false
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_auth();
  v_req   public.maintenance_requests%rowtype;
  v_note  text := private.clean_text(p_note);
  v_eng   boolean := private.is_engineer();
  v_name  text;
begin
  select * into v_req from public.maintenance_requests where id = p_request_id;
  if not found then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if not v_eng and not (v_req.assigned_to = v_uid and private.is_active_employee()) then
    raise exception 'Você não tem permissão para comentar nesta solicitação.' using errcode = '42501';
  end if;
  if v_note is null or char_length(v_note) not between 3 and 4000 then
    raise exception 'A observação deve ter entre 3 e 4000 caracteres.' using errcode = 'P0001';
  end if;

  perform private.log_update(p_request_id, v_uid,
    case when v_eng then 'engenheiro'::public.app_role else 'funcionario'::public.app_role end,
    v_req.status, v_req.status, v_note,
    case when v_eng and coalesce(p_visible_to_requester, false) then v_note else null end);

  if v_eng then
    if v_req.assigned_to is not null then
      perform private.notify(v_req.assigned_to, 'observacao_engenheiro', 'Observação do engenheiro — ' || v_req.protocol,
        v_note, p_request_id, private.request_link(p_request_id));
    end if;
    if coalesce(p_visible_to_requester, false) then
      perform private.notify(v_req.requester_id, 'observacao_engenheiro', 'Atualização da solicitação — ' || v_req.protocol,
        v_note, p_request_id, private.request_link(p_request_id));
    end if;
  else
    select full_name into v_name from public.profiles where id = v_uid;
    perform private.notify_engineers('atualizacao_servico', 'Observação no serviço — ' || v_req.protocol,
      coalesce(v_name, 'Funcionário') || ': ' || v_note, p_request_id, private.request_link(p_request_id));
  end if;
end;
$$;

-- Linha do tempo pública (o que o solicitante pode ver)
create or replace function public.get_request_timeline(p_request_id uuid)
returns table (created_at timestamptz, previous_status public.request_status,
               new_status public.request_status, public_note text, author_role public.app_role)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_view_request(p_request_id) then
    raise exception 'Solicitação não encontrada.' using errcode = '42501';
  end if;
  return query
    select u.created_at, u.previous_status, u.new_status, u.public_note, u.author_role
      from public.maintenance_updates u
     where u.request_id = p_request_id
       and (u.public_note is not null or u.previous_status is distinct from u.new_status)
     order by u.created_at;
end;
$$;

-- ---------------------------------------------------------------------
-- Materiais
-- ---------------------------------------------------------------------
create or replace function public.create_material_request(
  p_request_id uuid, p_material_name text, p_quantity numeric, p_unit text,
  p_purpose text, p_unavailable boolean default false, p_notes text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := private.require_auth();
  v_req  public.maintenance_requests%rowtype;
  v_id   uuid;
  v_name text;
  v_mat  text := private.clean_text(p_material_name);
begin
  if not private.is_active_employee() then
    raise exception 'Operação permitida somente a funcionários ativos.' using errcode = '42501';
  end if;
  select * into v_req from public.maintenance_requests where id = p_request_id;
  if not found or v_req.assigned_to is distinct from v_uid then
    raise exception 'Serviço não encontrado ou não atribuído a você.' using errcode = '42501';
  end if;
  if v_req.status in ('concluida', 'rejeitada') then
    raise exception 'Não é possível solicitar material para um serviço encerrado.' using errcode = 'P0001';
  end if;
  if v_mat is null or char_length(v_mat) not between 2 and 150 then
    raise exception 'Informe o nome do material.' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'A quantidade deve ser maior que zero.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(private.clean_text(p_purpose), '')) < 5 then
    raise exception 'Explique a finalidade do material (mínimo de 5 caracteres).' using errcode = 'P0001';
  end if;

  insert into public.material_requests
    (request_id, employee_id, material_name, quantity, unit, purpose, unavailable, notes)
  values (p_request_id, v_uid, v_mat, p_quantity, coalesce(private.clean_text(p_unit), 'un'),
          private.clean_text(p_purpose), coalesce(p_unavailable, false), private.clean_text(p_notes))
  returning id into v_id;

  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify_engineers('solicitacao_material', 'Solicitação de material — ' || v_req.protocol,
    coalesce(v_name, 'Funcionário') || ' solicitou ' || trim(to_char(p_quantity, 'FM999999990.##')) || ' '
      || coalesce(private.clean_text(p_unit), 'un') || ' de ' || v_mat
      || case when coalesce(p_unavailable, false) then ' (material indisponível)' else '' end,
    p_request_id, '/materiais?id=' || v_id::text);
  perform private.log_update(p_request_id, v_uid, 'funcionario', v_req.status, v_req.status,
    'Material solicitado: ' || v_mat || ' (' || trim(to_char(p_quantity, 'FM999999990.##')) || ' '
      || coalesce(private.clean_text(p_unit), 'un') || ')', null, coalesce(p_unavailable, false));
  return v_id;
end;
$$;

create or replace function public.respond_material_request(
  p_material_request_id uuid, p_response public.material_response_type, p_message text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_engineer();
  v_mr  public.material_requests%rowtype;
  v_msg text := private.clean_text(p_message);
  v_status public.material_status;
  v_label  text;
  v_protocol text;
begin
  select * into v_mr from public.material_requests where id = p_material_request_id for update;
  if not found then
    raise exception 'Solicitação de material não encontrada.' using errcode = 'P0001';
  end if;
  if p_response in ('nao_autorizado', 'solicitar_informacoes') and (v_msg is null or char_length(v_msg) < 5) then
    raise exception 'Informe uma mensagem explicativa (mínimo de 5 caracteres).' using errcode = 'P0001';
  end if;

  v_status := case p_response
    when 'solicitar_informacoes' then 'informacoes_solicitadas'
    else p_response::text::public.material_status
  end;
  v_label := case p_response
    when 'autorizado' then 'Material autorizado'
    when 'nao_autorizado' then 'Material não autorizado'
    when 'disponivel_estoque' then 'Material disponível no estoque'
    when 'aguardando_aquisicao' then 'Aguardando aquisição'
    when 'solicitar_informacoes' then 'Mais informações solicitadas'
  end;

  update public.material_requests set status = v_status where id = p_material_request_id;
  insert into public.material_responses (material_request_id, responder_id, responder_role, response, message)
  values (p_material_request_id, v_uid, 'engenheiro', p_response, v_msg);

  select protocol into v_protocol from public.maintenance_requests where id = v_mr.request_id;
  perform private.notify(v_mr.employee_id, 'resposta_material', v_label || ' — ' || v_protocol,
    v_mr.material_name || coalesce(': ' || v_msg, ''), v_mr.request_id, private.request_link(v_mr.request_id));
  perform private.log_update(v_mr.request_id, v_uid, 'engenheiro',
    (select status from public.maintenance_requests where id = v_mr.request_id),
    (select status from public.maintenance_requests where id = v_mr.request_id),
    v_label || ' (' || v_mr.material_name || ')' || coalesce(': ' || v_msg, ''));
  perform private.audit(v_uid, 'material.' || p_response::text, 'material_requests', p_material_request_id::text,
    jsonb_build_object('material', v_mr.material_name, 'mensagem', v_msg));
end;
$$;

-- Funcionário complementa uma solicitação de material (ex.: após pedido de mais informações)
create or replace function public.complement_material_request(p_material_request_id uuid, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_auth();
  v_mr  public.material_requests%rowtype;
  v_msg text := private.clean_text(p_message);
begin
  select * into v_mr from public.material_requests where id = p_material_request_id for update;
  if not found or v_mr.employee_id <> v_uid or not private.is_active_employee() then
    raise exception 'Solicitação de material não encontrada.' using errcode = '42501';
  end if;
  if v_msg is null or char_length(v_msg) < 5 then
    raise exception 'Escreva um complemento (mínimo de 5 caracteres).' using errcode = 'P0001';
  end if;
  update public.material_requests set status = 'aguardando_resposta' where id = p_material_request_id;
  insert into public.material_responses (material_request_id, responder_id, responder_role, response, message)
  values (p_material_request_id, v_uid, 'funcionario', null, v_msg);
  perform private.notify_engineers('solicitacao_material', 'Complemento em solicitação de material',
    v_mr.material_name || ': ' || v_msg, v_mr.request_id, '/materiais?id=' || v_mr.id::text);
end;
$$;

-- ---------------------------------------------------------------------
-- Funcionários (criação/desativação via Edge Function admin-users)
-- ---------------------------------------------------------------------
create or replace function public.update_employee(
  p_employee_id uuid, p_full_name text, p_phone text, p_department text,
  p_registration text, p_job_title text, p_specialty text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_engineer();
  v_name  text := private.clean_text(p_full_name);
  v_reg   text := private.clean_text(p_registration);
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '');
begin
  if not exists (select 1 from public.employees where id = p_employee_id) then
    raise exception 'Funcionário não encontrado.' using errcode = 'P0001';
  end if;
  if v_name is null or char_length(v_name) < 3 then
    raise exception 'Informe o nome completo.' using errcode = 'P0001';
  end if;
  if v_reg is null or char_length(v_reg) < 2 then
    raise exception 'Informe a matrícula/prontuário.' using errcode = 'P0001';
  end if;
  if v_phone is not null and v_phone !~ '^[0-9]{10,11}$' then
    raise exception 'Telefone inválido.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.employees where upper(registration) = upper(v_reg) and id <> p_employee_id) then
    raise exception 'Matrícula já utilizada por outro funcionário.' using errcode = 'P0001';
  end if;
  update public.profiles set full_name = v_name, phone = v_phone, department = private.clean_text(p_department)
   where id = p_employee_id;
  update public.employees
     set registration = v_reg, job_title = private.clean_text(p_job_title), specialty = private.clean_text(p_specialty)
   where id = p_employee_id;
  perform private.audit(v_uid, 'funcionario.editado', 'employees', p_employee_id::text,
    jsonb_build_object('nome', v_name, 'matricula', v_reg));
end;
$$;

create or replace function public.clear_password_change_flag()
returns void language sql security definer set search_path = '' as $$
  update public.employees set must_change_password = false where id = auth.uid();
$$;

-- ---------------------------------------------------------------------
-- Chat
-- ---------------------------------------------------------------------
create or replace function public.get_or_create_conversation(p_employee_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_auth();
  v_eng uuid;
  v_emp uuid;
  v_id  uuid;
begin
  if private.is_engineer() then
    v_eng := v_uid;
    v_emp := p_employee_id;
    if v_emp is null or not exists (select 1 from public.employees where id = v_emp and active) then
      raise exception 'Funcionário inválido ou desativado.' using errcode = 'P0001';
    end if;
  elsif private.is_active_employee() then
    v_emp := v_uid;
    select r.user_id into v_eng from public.user_roles r
     where r.role = 'engenheiro' order by r.created_at limit 1;
    if v_eng is null then
      raise exception 'Nenhum engenheiro responsável cadastrado.' using errcode = 'P0001';
    end if;
  else
    raise exception 'O chat é exclusivo para o engenheiro e os funcionários.' using errcode = '42501';
  end if;

  insert into public.conversations (engineer_id, employee_id) values (v_eng, v_emp)
  on conflict (engineer_id, employee_id) do nothing;
  select id into v_id from public.conversations where engineer_id = v_eng and employee_id = v_emp;
  return v_id;
end;
$$;

create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_auth();
begin
  if not private.is_conversation_participant(p_conversation_id) then
    raise exception 'Conversa não encontrada.' using errcode = '42501';
  end if;
  update public.messages set read_at = now()
   where conversation_id = p_conversation_id and sender_id <> v_uid and read_at is null;
  update public.notifications set read_at = now()
   where user_id = v_uid and type = 'nova_mensagem'
     and link = '/chat?c=' || p_conversation_id::text and read_at is null;
end;
$$;

-- ---------------------------------------------------------------------
-- Notificações
-- ---------------------------------------------------------------------
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null
     and (p_ids is null or id = any (p_ids));
$$;

-- ---------------------------------------------------------------------
-- Dashboard do engenheiro (estatísticas com filtros)
-- ---------------------------------------------------------------------
create or replace function public.engineer_dashboard(
  p_from date default null, p_to date default null, p_employee uuid default null,
  p_department text default null, p_status public.request_status default null,
  p_priority public.request_priority default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.require_engineer();

  with f as (
    select m.*
      from public.maintenance_requests m
     where (p_from is null or m.created_at >= p_from::timestamptz)
       and (p_to is null or m.created_at < (p_to + 1)::timestamptz)
       and (p_employee is null or m.assigned_to = p_employee)
       and (p_department is null or m.department = p_department)
       and (p_status is null or m.status = p_status)
       and (p_priority is null or coalesce(m.priority, m.suggested_priority) = p_priority)
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'total', count(*),
        'aguardando_analise', count(*) filter (where status in ('aguardando_analise', 'informacoes_solicitadas')),
        'aprovada', count(*) filter (where status in ('aprovada', 'aguardando_funcionario')),
        'pendente', count(*) filter (where status = 'pendente'),
        'em_andamento', count(*) filter (where status = 'em_andamento'),
        'aguardando_material', count(*) filter (where status = 'aguardando_material'),
        'concluida', count(*) filter (where status = 'concluida'),
        'rejeitada', count(*) filter (where status = 'rejeitada')
      ) from f
    ),
    'employees_active', (select count(*) from public.employees where active),
    'users_pending_validation', (select count(*) from public.user_validation where status = 'aguardando'),
    'materials_pending', (select count(*) from public.material_requests where status = 'aguardando_resposta'),
    'by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', month, 'created', created, 'completed', completed) order by month)
      from (
        select to_char(d, 'YYYY-MM') as month,
               (select count(*) from f where date_trunc('month', f.created_at) = d) as created,
               (select count(*) from f where f.completed_at is not null and date_trunc('month', f.completed_at) = d) as completed
          from generate_series(
                 date_trunc('month', coalesce(p_from::timestamptz, now() - interval '11 months')),
                 date_trunc('month', coalesce(p_to::timestamptz, now())),
                 interval '1 month') as d
      ) s
    ), '[]'::jsonb),
    'by_department', coalesce((
      select jsonb_agg(jsonb_build_object('department', department, 'total', total) order by total desc)
      from (select department, count(*) as total from f group by department) s
    ), '[]'::jsonb),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'total', total) order by total desc)
      from (select category, count(*) as total from f group by category) s
    ), '[]'::jsonb),
    'by_employee', coalesce((
      select jsonb_agg(jsonb_build_object(
               'employee_id', e.id, 'name', p.full_name, 'active', e.active,
               'total', coalesce(s.total, 0), 'completed', coalesce(s.completed, 0),
               'in_progress', coalesce(s.in_progress, 0), 'avg_hours', s.avg_hours)
             order by coalesce(s.total, 0) desc, p.full_name)
        from public.employees e
        join public.profiles p on p.id = e.id
        left join (
          select assigned_to,
                 count(*) as total,
                 count(*) filter (where status = 'concluida') as completed,
                 count(*) filter (where status in ('aguardando_funcionario', 'pendente', 'em_andamento', 'aguardando_material')) as in_progress,
                 round((avg(extract(epoch from (completed_at - assigned_at)) / 3600)
                        filter (where completed_at is not null and assigned_at is not null))::numeric, 1) as avg_hours
            from f where assigned_to is not null group by assigned_to
        ) s on s.assigned_to = e.id
       where p_employee is null or e.id = p_employee
    ), '[]'::jsonb),
    'departments', coalesce((
      select jsonb_agg(distinct department) from public.maintenance_requests
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- >>> supabase/migrations/20261201000300_rls.sql
-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 03: privilégios e Row Level Security
-- =====================================================================
-- Estratégia em duas camadas:
--   1. GRANTs mínimos por coluna/operação (ex.: ninguém faz INSERT direto
--      em maintenance_requests; RG não pode ser lido via SELECT).
--   2. Políticas RLS restringindo as linhas visíveis a cada papel.
-- Escritas de negócio só acontecem pelas funções de 02_functions.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Privilégios de tabela
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all tables in schema private from anon, authenticated;

grant select on
  public.profiles, public.user_roles, public.employees, public.maintenance_requests,
  public.request_photos, public.request_assignments, public.maintenance_updates,
  public.material_requests, public.material_responses, public.notifications,
  public.conversations, public.messages, public.audit_logs
to authenticated;

-- RG fora da lista: só via get_my_validation() / reveal_rg()
grant select (user_id, status, email_confirmed_at, reviewed_by, reviewed_at,
              review_notes, submitted_at, created_at, updated_at)
  on public.user_validation to authenticated;

-- Usuário pode editar apenas os próprios dados de contato (e-mail e papel não)
grant update (full_name, phone, department, workplace, complement) on public.profiles to authenticated;

-- Notificações: marcar como lida e excluir as próprias
grant update (read_at) on public.notifications to authenticated;
grant delete on public.notifications to authenticated;

-- Chat: só conversa e texto; remetente é forçado por gatilho
grant insert (conversation_id, body) on public.messages to authenticated;

grant all on all tables in schema public to service_role;
grant all on all tables in schema private to service_role;

-- ---------------------------------------------------------------------
-- Privilégios de função
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema private from public, anon, authenticated;

grant execute on all functions in schema public to authenticated, service_role;
grant execute on function public.system_status() to anon;

-- auxiliares usados nas políticas
grant execute on function
  private.is_engineer(), private.is_active_employee(), private.is_validated_requester(),
  private.can_view_request(uuid), private.can_view_profile(uuid), private.can_view_photo(text),
  private.photo_is_attached(text), private.is_conversation_participant(uuid)
to authenticated;
grant execute on all functions in schema private to service_role;

-- ---------------------------------------------------------------------
-- RLS habilitado em todas as tabelas
-- ---------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.user_roles           enable row level security;
alter table public.user_validation      enable row level security;
alter table public.employees            enable row level security;
alter table public.maintenance_requests enable row level security;
alter table public.request_photos       enable row level security;
alter table public.request_assignments  enable row level security;
alter table public.maintenance_updates  enable row level security;
alter table public.material_requests    enable row level security;
alter table public.material_responses   enable row level security;
alter table public.notifications        enable row level security;
alter table public.conversations        enable row level security;
alter table public.messages             enable row level security;
alter table public.audit_logs           enable row level security;
alter table private.system_setup        enable row level security;
alter table private.protocol_counters   enable row level security;

-- profiles
create policy "profiles: leitura autorizada" on public.profiles
  for select to authenticated
  using ((select private.can_view_profile(id)));

create policy "profiles: editar o próprio" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- user_roles (somente leitura; ninguém altera o próprio papel)
create policy "user_roles: próprio ou engenheiro" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_engineer()));

-- user_validation
create policy "user_validation: próprio ou engenheiro" on public.user_validation
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_engineer()));

-- employees
create policy "employees: próprio ou engenheiro" on public.employees
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_engineer()));

-- maintenance_requests
create policy "requests: solicitante, engenheiro ou funcionário atribuído" on public.maintenance_requests
  for select to authenticated
  using (
    requester_id = (select auth.uid())
    or (select private.is_engineer())
    or (assigned_to = (select auth.uid()) and (select private.is_active_employee()))
  );

-- request_photos
create policy "photos: quem pode ver a solicitação" on public.request_photos
  for select to authenticated
  using ((select private.can_view_request(request_id)));

-- request_assignments
create policy "assignments: engenheiro ou o funcionário" on public.request_assignments
  for select to authenticated
  using ((select private.is_engineer())
         or (employee_id = (select auth.uid()) and (select private.is_active_employee())));

-- maintenance_updates (solicitante usa get_request_timeline, sem notas internas)
create policy "updates: engenheiro ou funcionário atribuído" on public.maintenance_updates
  for select to authenticated
  using (
    (select private.is_engineer())
    or exists (
      select 1 from public.maintenance_requests m
      where m.id = request_id and m.assigned_to = (select auth.uid())
    ) and (select private.is_active_employee())
  );

-- material_requests / material_responses
create policy "materials: engenheiro ou o funcionário" on public.material_requests
  for select to authenticated
  using ((select private.is_engineer())
         or (employee_id = (select auth.uid()) and (select private.is_active_employee())));

create policy "material_responses: engenheiro ou o funcionário" on public.material_responses
  for select to authenticated
  using (
    (select private.is_engineer())
    or exists (
      select 1 from public.material_requests mr
      where mr.id = material_request_id and mr.employee_id = (select auth.uid())
    ) and (select private.is_active_employee())
  );

-- notifications
create policy "notifications: ler as próprias" on public.notifications
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy "notifications: marcar as próprias" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "notifications: excluir as próprias" on public.notifications
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- conversations
create policy "conversations: participantes" on public.conversations
  for select to authenticated
  using ((select private.is_conversation_participant(id)));

-- messages
create policy "messages: participantes leem" on public.messages
  for select to authenticated
  using ((select private.is_conversation_participant(conversation_id)));
create policy "messages: participantes enviam" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (select private.is_conversation_participant(conversation_id))
  );

-- audit_logs
create policy "audit_logs: engenheiro" on public.audit_logs
  for select to authenticated
  using ((select private.is_engineer()));

-- >>> supabase/migrations/20261201000400_storage_realtime.sql
-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 04: Storage (fotos) e Realtime
-- =====================================================================

-- Bucket privado: tamanho e formato validados também pelo servidor
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('request-photos', 'request-photos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Upload: somente solicitante validado, na própria pasta ({uid}/arquivo)
create policy "fotos: upload pelo solicitante validado" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'request-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (select private.is_validated_requester())
  );

-- Leitura: dono da pasta ou quem pode ver a solicitação vinculada
create policy "fotos: leitura controlada" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'request-photos'
    and (
      (storage.foldername(name))[1] = (select auth.uid()::text)
      or (select private.can_view_photo(name))
    )
  );

-- Exclusão: somente arquivos próprios ainda não vinculados (limpeza de falhas)
create policy "fotos: excluir envio não vinculado" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'request-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and not (select private.photo_is_attached(name))
  );

-- Realtime (respeita RLS para cada assinante)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.notifications, public.messages, public.maintenance_requests, public.material_requests;
  end if;
end;
$$;

-- >>> supabase/migrations/20261201000500_employee_provisioning.sql
-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 05: provisionamento seguro de funcionários
-- =====================================================================
-- O Auth do Supabase grava o app_metadata personalizado só DEPOIS de
-- inserir o usuário, então o gatilho não o enxergava e tratava o
-- funcionário como solicitante (exigindo RG). Agora a Edge Function
-- registra o e-mail aqui antes de criar a conta; só a service_role grava.
-- =====================================================================

create table public.employee_provisioning (
  email       text primary key,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table public.employee_provisioning enable row level security;
revoke all on public.employee_provisioning from anon, authenticated;
grant all on public.employee_provisioning to service_role;

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_meta   jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_app    jsonb := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  v_name   text := private.clean_text(v_meta ->> 'full_name');
  v_phone  text := nullif(regexp_replace(coalesce(v_meta ->> 'phone', ''), '[^0-9]', '', 'g'), '');
  v_dept   text := private.clean_text(v_meta ->> 'department');
  v_work   text := private.clean_text(v_meta ->> 'workplace');
  v_rg     text;
  v_rg_n   text;
  v_setup  private.system_setup%rowtype;
begin
  if v_name is null or char_length(v_name) < 3 then
    raise exception 'Nome completo é obrigatório.';
  end if;

  insert into public.profiles (id, full_name, email, phone, department, workplace, complement)
  values (new.id, v_name, lower(new.email), v_phone, v_dept, v_work,
          private.clean_text(v_meta ->> 'complement'));

  -- Funcionários são criados pela Edge Function (service_role), que registra
  -- o e-mail em employee_provisioning e depois completa papel e cadastro.
  delete from public.employee_provisioning
   where email = lower(new.email) and created_at > now() - interval '10 minutes';
  if found or v_app ->> 'provisioned_role' = 'funcionario' then
    return new;
  end if;

  -- Primeiro engenheiro: exige código de inicialização válido e de uso único.
  if v_meta ->> 'account_type' = 'engenheiro_setup' then
    if exists (select 1 from public.user_roles where role = 'engenheiro') then
      raise exception 'O sistema já foi inicializado.';
    end if;
    select * into v_setup from private.system_setup where id = 1 for update;
    if not found
       or v_setup.token_hash is null
       or v_setup.used_at is not null
       or v_setup.token_expires_at < now()
       or v_setup.token_hash <> encode(sha256(convert_to(coalesce(v_meta ->> 'setup_token', ''), 'UTF8')), 'hex')
    then
      raise exception 'Código de inicialização inválido ou expirado.';
    end if;
    update private.system_setup set used_at = now(), used_by = new.id where id = 1;
    insert into public.user_roles (user_id, role) values (new.id, 'engenheiro');
    -- não manter o código nos metadados do usuário (já é de uso único; falha aqui não bloqueia)
    begin
      update auth.users set raw_user_meta_data = raw_user_meta_data - 'setup_token' where id = new.id;
    exception when insufficient_privilege then
      null;
    end;
    perform private.audit(new.id, 'sistema.inicializado', 'user_roles', new.id::text,
                          jsonb_build_object('email', lower(new.email)));
    return new;
  end if;

  -- Solicitante
  v_rg := private.clean_text(v_meta ->> 'rg');
  v_rg_n := private.normalize_rg(v_rg);
  if v_rg is null or v_rg_n !~ '^[0-9A-Z]{5,14}$' then
    raise exception 'RG inválido.';
  end if;
  if v_phone is null or v_phone !~ '^[0-9]{10,11}$' then
    raise exception 'Telefone inválido.';
  end if;
  if v_dept is null or v_work is null then
    raise exception 'Setor e local de trabalho são obrigatórios.';
  end if;
  if exists (select 1 from public.user_validation where rg_normalized = v_rg_n) then
    raise exception 'RG já cadastrado.';
  end if;

  insert into public.user_roles (user_id, role) values (new.id, 'solicitante');
  insert into public.user_validation (user_id, rg, rg_normalized, email_confirmed_at)
  values (new.id, v_rg, v_rg_n, new.email_confirmed_at);

  if new.email_confirmed_at is not null then
    perform private.notify_engineers('validacao_pendente', 'Novo cadastro aguardando validação',
      v_name || ' solicitou validação de cadastro.', null, '/usuarios?status=aguardando');
  end if;
  return new;
end;
$$;

-- >>> supabase/migrations/20261202000100_status_nao_executada.sql
-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 06a: novo status "não executada"
-- =====================================================================
-- Executar SEPARADAMENTE e antes de 20261202000200: o Postgres só permite
-- usar um novo valor de enum depois que a transação que o criou termina.
alter type public.request_status add value if not exists 'nao_executada' before 'concluida';

-- >>> supabase/migrations/20261202000200_fluxo_engenheiro_funcionario.sql
-- =====================================================================
-- GESTÃO DE MANUTENÇÃO — 06b: fluxo engenheiro -> funcionário
-- =====================================================================
-- Mudança de modelo: não há mais solicitantes externos.
--   * O engenheiro cria as solicitações (prioridade, prazo, fotos) e as
--     encaminha a um funcionário.
--   * O funcionário responde: pendente, em andamento, aguardando material,
--     não executada (motivo obrigatório) ou concluída.
--   * Cadastro público desativado: contas só pelo engenheiro (Edge Function).
-- As tabelas de validação de solicitante permanecem, sem uso, para não
-- perder histórico.
-- =====================================================================

alter table public.maintenance_requests add column if not exists due_date date;
create index if not exists maintenance_requests_due_idx on public.maintenance_requests (due_date);

-- ---------------------------------------------------------------------
-- Rótulos (plpgsql: o valor novo do enum só é resolvido em execução)
-- ---------------------------------------------------------------------
create or replace function private.status_label(p_status public.request_status)
returns text language plpgsql immutable set search_path = '' as $$
begin
  return case p_status::text
    when 'aguardando_analise'      then 'Aguardando análise'
    when 'informacoes_solicitadas' then 'Aguardando informações'
    when 'aprovada'                then 'Aguardando encaminhamento'
    when 'aguardando_funcionario'  then 'Aguardando funcionário'
    when 'pendente'                then 'Pendente'
    when 'em_andamento'            then 'Em andamento'
    when 'aguardando_material'     then 'Aguardando material'
    when 'nao_executada'           then 'Não executada'
    when 'concluida'               then 'Concluída'
    when 'rejeitada'               then 'Cancelada'
  end;
end;
$$;

-- ---------------------------------------------------------------------
-- Cadastro: somente engenheiro inicial (código) ou funcionário provisionado
-- ---------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_meta   jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_app    jsonb := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  v_name   text := private.clean_text(v_meta ->> 'full_name');
  v_phone  text := nullif(regexp_replace(coalesce(v_meta ->> 'phone', ''), '[^0-9]', '', 'g'), '');
  v_setup  private.system_setup%rowtype;
  v_employee boolean;
begin
  delete from public.employee_provisioning
   where email = lower(new.email) and created_at > now() - interval '10 minutes';
  v_employee := found or coalesce(v_app ->> 'provisioned_role', '') = 'funcionario';

  if not v_employee and coalesce(v_meta ->> 'account_type', '') <> 'engenheiro_setup' then
    raise exception 'Cadastro público desativado. As contas são criadas pelo engenheiro responsável.';
  end if;
  if v_name is null or char_length(v_name) < 3 then
    raise exception 'Nome completo é obrigatório.';
  end if;

  insert into public.profiles (id, full_name, email, phone, department, workplace, complement)
  values (new.id, v_name, lower(new.email), v_phone, private.clean_text(v_meta ->> 'department'),
          private.clean_text(v_meta ->> 'workplace'), private.clean_text(v_meta ->> 'complement'));

  -- Funcionário: a Edge Function completa papel e cadastro
  if v_employee then
    return new;
  end if;

  -- Primeiro engenheiro: código de inicialização válido e de uso único
  if exists (select 1 from public.user_roles where role = 'engenheiro') then
    raise exception 'O sistema já foi inicializado.';
  end if;
  select * into v_setup from private.system_setup where id = 1 for update;
  if not found
     or v_setup.token_hash is null
     or v_setup.used_at is not null
     or v_setup.token_expires_at < now()
     or v_setup.token_hash <> encode(sha256(convert_to(coalesce(v_meta ->> 'setup_token', ''), 'UTF8')), 'hex')
  then
    raise exception 'Código de inicialização inválido ou expirado.';
  end if;
  update private.system_setup set used_at = now(), used_by = new.id where id = 1;
  insert into public.user_roles (user_id, role) values (new.id, 'engenheiro');
  begin
    update auth.users set raw_user_meta_data = raw_user_meta_data - 'setup_token' where id = new.id;
  exception when insufficient_privilege then
    null;
  end;
  perform private.audit(new.id, 'sistema.inicializado', 'user_roles', new.id::text,
                        jsonb_build_object('email', lower(new.email)));
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Encaminhar / reencaminhar (engenheiro)
-- ---------------------------------------------------------------------
create or replace function public.assign_request(
  p_request_id uuid, p_employee_id uuid, p_note text default null,
  p_priority public.request_priority default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_engineer();
  v_req   public.maintenance_requests%rowtype;
  v_note  text := private.clean_text(p_note);
  v_emp   text;
begin
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if v_req.status::text in ('concluida', 'rejeitada') then
    raise exception 'Solicitações concluídas ou canceladas não podem ser encaminhadas.' using errcode = 'P0001';
  end if;
  select p.full_name into v_emp
    from public.employees e
    join public.profiles p on p.id = e.id
    join public.user_roles r on r.user_id = e.id and r.role = 'funcionario'
   where e.id = p_employee_id and e.active;
  if not found then
    raise exception 'Funcionário inválido ou desativado.' using errcode = 'P0001';
  end if;
  if v_req.assigned_to = p_employee_id and v_req.status::text <> 'nao_executada' then
    raise exception 'O serviço já está atribuído a este funcionário.' using errcode = 'P0001';
  end if;

  if v_req.assigned_to is not null then
    update public.request_assignments set active = false, unassigned_at = now()
     where request_id = p_request_id and active;
    if v_req.assigned_to <> p_employee_id then
      perform private.notify(v_req.assigned_to, 'status_alterado', 'Serviço reatribuído — ' || v_req.protocol,
        'Este serviço foi encaminhado para outro funcionário.', null, '/servicos');
    end if;
  end if;

  insert into public.request_assignments (request_id, employee_id, assigned_by, note)
  values (p_request_id, p_employee_id, v_uid, v_note);

  update public.maintenance_requests
     set assigned_to = p_employee_id, assigned_at = now(), status = 'aguardando_funcionario',
         priority = coalesce(p_priority, v_req.priority, v_req.suggested_priority),
         completed_at = null, completion_notes = null
   where id = p_request_id;

  perform private.log_update(p_request_id, v_uid, 'engenheiro', v_req.status, 'aguardando_funcionario',
    'Encaminhado para ' || v_emp || coalesce('. ' || v_note, ''));
  perform private.notify(p_employee_id, 'servico_encaminhado', 'Novo serviço — ' || v_req.protocol,
    v_req.subject || coalesce(' — ' || v_note, ''), p_request_id, private.request_link(p_request_id));
  perform private.audit(v_uid, 'solicitacao.encaminhada', 'maintenance_requests', p_request_id::text,
    jsonb_build_object('protocolo', v_req.protocol, 'funcionario', p_employee_id, 'anterior', v_req.assigned_to));
end;
$$;

-- ---------------------------------------------------------------------
-- Criar solicitação (engenheiro), opcionalmente já encaminhando
-- ---------------------------------------------------------------------
drop function if exists public.create_maintenance_request(text, text, text, text, public.request_category, public.request_priority, text[]);

create or replace function public.create_maintenance_request(
  p_subject text,
  p_description text,
  p_location text,
  p_department text,
  p_category public.request_category,
  p_priority public.request_priority,
  p_due_date date default null,
  p_employee_id uuid default null,
  p_note text default null,
  p_photo_paths text[] default '{}'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid      uuid := private.require_engineer();
  v_subject  text := private.clean_text(p_subject);
  v_desc     text := private.clean_text(p_description);
  v_loc      text := private.clean_text(p_location);
  v_dept     text := private.clean_text(p_department);
  v_paths    text[] := coalesce(p_photo_paths, '{}');
  v_id       uuid;
  v_protocol text;
  v_path     text;
  v_mime     text;
  v_size     bigint;
begin
  if v_subject is null or char_length(v_subject) not between 5 and 150 then
    raise exception 'O assunto deve ter entre 5 e 150 caracteres.' using errcode = 'P0001';
  end if;
  if v_desc is null or char_length(v_desc) not between 10 and 5000 then
    raise exception 'A descrição deve ter entre 10 e 5000 caracteres.' using errcode = 'P0001';
  end if;
  if v_loc is null or char_length(v_loc) not between 2 and 200 then
    raise exception 'Informe o local do serviço.' using errcode = 'P0001';
  end if;
  if v_dept is null or char_length(v_dept) not between 2 and 120 then
    raise exception 'Informe o setor ou departamento.' using errcode = 'P0001';
  end if;
  if p_due_date is not null and p_due_date < current_date then
    raise exception 'O prazo não pode ser uma data passada.' using errcode = 'P0001';
  end if;
  if coalesce(array_length(v_paths, 1), 0) > 3 then
    raise exception 'São permitidas no máximo 3 fotografias por solicitação.' using errcode = 'P0001';
  end if;

  v_protocol := private.next_protocol();
  insert into public.maintenance_requests
    (protocol, requester_id, subject, description, location, department, category,
     suggested_priority, priority, status, due_date, reviewed_by, reviewed_at)
  values (v_protocol, v_uid, v_subject, v_desc, v_loc, v_dept, coalesce(p_category, 'outros'),
          coalesce(p_priority, 'media'), coalesce(p_priority, 'media'), 'aprovada', p_due_date, v_uid, now())
  returning id into v_id;

  foreach v_path in array v_paths loop
    if split_part(v_path, '/', 1) <> v_uid::text or v_path like '%..%' then
      raise exception 'Caminho de imagem inválido.' using errcode = '42501';
    end if;
    select o.metadata ->> 'mimetype', (o.metadata ->> 'size')::bigint
      into v_mime, v_size
      from storage.objects o
     where o.bucket_id = 'request-photos' and o.name = v_path;
    if not found then
      raise exception 'Imagem não encontrada no armazenamento. Envie novamente.' using errcode = 'P0001';
    end if;
    if v_mime not in ('image/jpeg', 'image/png', 'image/webp') then
      raise exception 'Formato de imagem não permitido. Use JPG, PNG ou WEBP.' using errcode = 'P0001';
    end if;
    if v_size is null or v_size <= 0 or v_size > 5242880 then
      raise exception 'Cada imagem deve ter no máximo 5 MB.' using errcode = 'P0001';
    end if;
    insert into public.request_photos (request_id, storage_path, mime_type, size_bytes, uploaded_by)
    values (v_id, v_path, v_mime, v_size, v_uid);
  end loop;

  perform private.log_update(v_id, v_uid, 'engenheiro', null, 'aprovada', 'Solicitação criada.');
  perform private.audit(v_uid, 'solicitacao.criada', 'maintenance_requests', v_id::text,
    jsonb_build_object('protocolo', v_protocol, 'fotos', coalesce(array_length(v_paths, 1), 0)));

  if p_employee_id is not null then
    perform public.assign_request(v_id, p_employee_id, p_note, p_priority);
  end if;

  return jsonb_build_object('id', v_id, 'protocol', v_protocol);
end;
$$;

-- ---------------------------------------------------------------------
-- Funcionário: atualizar andamento (inclui "não executada")
-- ---------------------------------------------------------------------
create or replace function public.update_service_status(
  p_request_id uuid, p_status public.request_status, p_note text, p_is_impediment boolean default false
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_auth();
  v_req   public.maintenance_requests%rowtype;
  v_note  text := private.clean_text(p_note);
  v_name  text;
  v_imp   boolean := coalesce(p_is_impediment, false) or p_status::text = 'nao_executada';
begin
  if not private.is_active_employee() then
    raise exception 'Operação permitida somente a funcionários ativos.' using errcode = '42501';
  end if;
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found or v_req.assigned_to is distinct from v_uid then
    raise exception 'Serviço não encontrado ou não atribuído a você.' using errcode = '42501';
  end if;
  if v_req.status::text not in ('aguardando_funcionario', 'pendente', 'em_andamento', 'aguardando_material') then
    raise exception 'Este serviço não pode mais ser atualizado.' using errcode = 'P0001';
  end if;
  if p_status::text not in ('pendente', 'em_andamento', 'aguardando_material', 'nao_executada', 'concluida') then
    raise exception 'Situação inválida para atualização.' using errcode = 'P0001';
  end if;
  if v_note is null or char_length(v_note) < 5 then
    raise exception 'Informe uma observação sobre o andamento (mínimo de 5 caracteres).' using errcode = 'P0001';
  end if;

  update public.maintenance_requests
     set status = p_status,
         started_at = case when p_status::text in ('em_andamento', 'concluida') then coalesce(started_at, now()) else started_at end,
         completed_at = case when p_status::text in ('concluida', 'nao_executada') then now() else null end,
         completion_notes = case when p_status::text in ('concluida', 'nao_executada') then v_note else null end
   where id = p_request_id;

  perform private.log_update(p_request_id, v_uid, 'funcionario', v_req.status, p_status, v_note, null, v_imp);

  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify_engineers(
    case when p_status::text = 'concluida' then 'servico_concluido' when v_imp then 'impedimento' else 'atualizacao_servico' end,
    case
      when p_status::text = 'concluida' then 'Serviço concluído — '
      when p_status::text = 'nao_executada' then 'Serviço não executado — '
      when v_imp then 'Impedimento informado — '
      else 'Serviço atualizado — '
    end || v_req.protocol,
    coalesce(v_name, 'Funcionário') || ' — ' || private.status_label(p_status) || ': ' || v_note,
    p_request_id, private.request_link(p_request_id));
end;
$$;

-- ---------------------------------------------------------------------
-- Engenheiro: cancelar solicitação
-- ---------------------------------------------------------------------
create or replace function public.cancel_request(p_request_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := private.require_engineer();
  v_req    public.maintenance_requests%rowtype;
  v_reason text := private.clean_text(p_reason);
begin
  select * into v_req from public.maintenance_requests where id = p_request_id for update;
  if not found then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if v_req.status::text in ('concluida', 'rejeitada') then
    raise exception 'Esta solicitação já está encerrada.' using errcode = 'P0001';
  end if;
  if v_reason is null or char_length(v_reason) < 5 then
    raise exception 'Informe o motivo do cancelamento (mínimo de 5 caracteres).' using errcode = 'P0001';
  end if;
  update public.request_assignments set active = false, unassigned_at = now()
   where request_id = p_request_id and active;
  update public.maintenance_requests
     set status = 'rejeitada', rejection_reason = v_reason
   where id = p_request_id;
  perform private.log_update(p_request_id, v_uid, 'engenheiro', v_req.status, 'rejeitada', 'Cancelada: ' || v_reason);
  if v_req.assigned_to is not null then
    perform private.notify(v_req.assigned_to, 'status_alterado', 'Serviço cancelado — ' || v_req.protocol,
      v_reason, p_request_id, private.request_link(p_request_id));
  end if;
  perform private.audit(v_uid, 'solicitacao.cancelada', 'maintenance_requests', p_request_id::text,
    jsonb_build_object('protocolo', v_req.protocol, 'motivo', v_reason));
end;
$$;

-- ---------------------------------------------------------------------
-- Dashboard do engenheiro
-- ---------------------------------------------------------------------
create or replace function public.engineer_dashboard(
  p_from date default null, p_to date default null, p_employee uuid default null,
  p_department text default null, p_status public.request_status default null,
  p_priority public.request_priority default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  perform private.require_engineer();

  with f as (
    select m.*, m.status::text as st
      from public.maintenance_requests m
     where (p_from is null or m.created_at >= p_from::timestamptz)
       and (p_to is null or m.created_at < (p_to + 1)::timestamptz)
       and (p_employee is null or m.assigned_to = p_employee)
       and (p_department is null or m.department = p_department)
       and (p_status is null or m.status = p_status)
       and (p_priority is null or coalesce(m.priority, m.suggested_priority) = p_priority)
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'total', count(*),
        'aguardando_encaminhamento', count(*) filter (where st = 'aprovada'),
        'aguardando_funcionario', count(*) filter (where st = 'aguardando_funcionario'),
        'pendente', count(*) filter (where st = 'pendente'),
        'em_andamento', count(*) filter (where st = 'em_andamento'),
        'aguardando_material', count(*) filter (where st = 'aguardando_material'),
        'nao_executada', count(*) filter (where st = 'nao_executada'),
        'concluida', count(*) filter (where st = 'concluida'),
        'cancelada', count(*) filter (where st = 'rejeitada'),
        'atrasadas', count(*) filter (where due_date < current_date
                                     and st not in ('concluida', 'rejeitada', 'nao_executada'))
      ) from f
    ),
    'employees_active', (select count(*) from public.employees where active),
    'materials_pending', (select count(*) from public.material_requests where status = 'aguardando_resposta'),
    'by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', month, 'created', created, 'completed', completed) order by month)
      from (
        select to_char(d, 'YYYY-MM') as month,
               (select count(*) from f where date_trunc('month', f.created_at) = d) as created,
               (select count(*) from f where f.st = 'concluida' and date_trunc('month', f.completed_at) = d) as completed
          from generate_series(
                 date_trunc('month', coalesce(p_from::timestamptz, now() - interval '11 months')),
                 date_trunc('month', coalesce(p_to::timestamptz, now())),
                 interval '1 month') as d
      ) s
    ), '[]'::jsonb),
    'by_department', coalesce((
      select jsonb_agg(jsonb_build_object('department', department, 'total', total) order by total desc)
      from (select department, count(*) as total from f group by department) s
    ), '[]'::jsonb),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'total', total) order by total desc)
      from (select category, count(*) as total from f group by category) s
    ), '[]'::jsonb),
    'by_employee', coalesce((
      select jsonb_agg(jsonb_build_object(
               'employee_id', e.id, 'name', p.full_name, 'active', e.active,
               'total', coalesce(s.total, 0), 'completed', coalesce(s.completed, 0),
               'in_progress', coalesce(s.in_progress, 0), 'not_done', coalesce(s.not_done, 0),
               'avg_hours', s.avg_hours)
             order by coalesce(s.total, 0) desc, p.full_name)
        from public.employees e
        join public.profiles p on p.id = e.id
        left join (
          select assigned_to,
                 count(*) as total,
                 count(*) filter (where st = 'concluida') as completed,
                 count(*) filter (where st in ('aguardando_funcionario', 'pendente', 'em_andamento', 'aguardando_material')) as in_progress,
                 count(*) filter (where st = 'nao_executada') as not_done,
                 round((avg(extract(epoch from (completed_at - assigned_at)) / 3600)
                        filter (where st = 'concluida' and assigned_at is not null))::numeric, 1) as avg_hours
            from f where assigned_to is not null group by assigned_to
        ) s on s.assigned_to = e.id
       where p_employee is null or e.id = p_employee
    ), '[]'::jsonb),
    'departments', coalesce((
      select jsonb_agg(distinct department) from public.maintenance_requests
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- Permissões das funções novas/recriadas
-- ---------------------------------------------------------------------
revoke execute on function public.create_maintenance_request(text, text, text, text, public.request_category, public.request_priority, date, uuid, text, text[]) from public, anon;
revoke execute on function public.cancel_request(uuid, text) from public, anon;
grant execute on function public.create_maintenance_request(text, text, text, text, public.request_category, public.request_priority, date, uuid, text, text[]) to authenticated, service_role;
grant execute on function public.cancel_request(uuid, text) to authenticated, service_role;
revoke execute on function private.status_label(public.request_status) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Storage: agora quem envia fotos é o engenheiro
-- ---------------------------------------------------------------------
drop policy if exists "fotos: upload pelo solicitante validado" on storage.objects;
create policy "fotos: upload pelo engenheiro" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'request-photos'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (select private.is_engineer())
  );
