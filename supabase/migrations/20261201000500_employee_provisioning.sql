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
