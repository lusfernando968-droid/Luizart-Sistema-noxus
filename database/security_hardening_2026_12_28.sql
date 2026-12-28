-- Hardening seguro (aplicar depois do front novo + Edge Function noxus-secure):
-- codigos da equipe e fotos deixam de ser acessiveis pela anon key.
drop policy if exists "Allow all" on luizart.team;
revoke all on table luizart.team from anon, authenticated;
grant select, insert, update, delete on table luizart.team to service_role;

drop policy if exists "avatars_select" on storage.objects;
drop policy if exists "avatars_insert" on storage.objects;
drop policy if exists "avatars_update" on storage.objects;
drop policy if exists "avatars_delete" on storage.objects;
-- Bucket avatars continua privado; upload/signed URL somente via noxus-secure.
-- Signed URLs ja emitidas continuam funcionando ate expirarem.

revoke truncate, trigger, references on table luizart.inventory_items from anon, authenticated;

-- Saude/CPF: tabelas da anamnese ja fechadas em anamnese_digital_schema.sql.
-- Restante conhecido: clientes/agenda/financeiro do Noxus, Finance e Metrificador
-- ainda usam anon key + policies permissivas por arquitetura single-user/sem
-- Supabase Auth. Fechar exige migracao completa para API servidor/Auth, com
-- testes app a app; nao revogar aqui para nao quebrar producao.
