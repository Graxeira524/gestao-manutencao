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
