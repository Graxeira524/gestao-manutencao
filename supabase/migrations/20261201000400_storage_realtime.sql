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
