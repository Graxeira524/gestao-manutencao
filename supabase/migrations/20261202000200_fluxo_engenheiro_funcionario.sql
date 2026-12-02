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
