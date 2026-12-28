-- Fotos de perfil comprimidas (alunos primeiro, clientes depois).
-- Bucket privado "avatars" (free tier), thumbnail 256px WebP/JPEG
-- gerado no cliente (src/lib/avatar.ts). avatar_url guarda signed
-- URL de longa duração para os ícones existentes exibirem direto.
-- Aplicado em produção em 28/12/2026.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 524288, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = 524288,
      allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

drop policy if exists "avatars_select" on storage.objects;
drop policy if exists "avatars_insert" on storage.objects;
drop policy if exists "avatars_update" on storage.objects;
drop policy if exists "avatars_delete" on storage.objects;

create policy "avatars_select" on storage.objects
  for select to anon, authenticated using (bucket_id = 'avatars');
create policy "avatars_insert" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'avatars');
create policy "avatars_update" on storage.objects
  for update to anon, authenticated
  using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
create policy "avatars_delete" on storage.objects
  for delete to anon, authenticated using (bucket_id = 'avatars');
