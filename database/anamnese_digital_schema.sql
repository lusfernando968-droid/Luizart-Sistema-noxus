-- Anamnese digital v2: link unico, trilha de assinatura, versoes imutaveis e PDF privado.
-- Saude e dado pessoal sensivel (LGPD): anon/authenticated nao acessam as tabelas.
-- Leitura/escrita somente pela Edge Function `anamnese` (service_role), que valida
-- token publico ou codigo da equipe e restringe detalhes ao proprietario.

alter table luizart.anamnesis
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists current_kind text,
  add column if not exists current_submission_id uuid,
  add column if not exists last_full_at timestamptz,
  add column if not exists last_intermediate_at timestamptz,
  add column if not exists last_quick_at timestamptz;

-- Sem predicado: necessario para ON CONFLICT (client_id); NULLs seguem permitidos.
drop index if exists luizart.anamnesis_client_id_unique;
create unique index anamnesis_client_id_unique
  on luizart.anamnesis (client_id);

create table if not exists luizart.anamnesis_links (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references luizart.clientes(id) on delete cascade,
  journey_id uuid references luizart.journeys(id) on delete set null,
  appointment_id uuid references luizart.appointments(id) on delete set null,
  project_label text,
  project_location text,
  requested_kind text check (requested_kind in ('full','intermediate','quick')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  attempts integer not null default 0,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists luizart.anamnesis_submissions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references luizart.clientes(id) on delete restrict,
  journey_id uuid references luizart.journeys(id) on delete set null,
  appointment_id uuid references luizart.appointments(id) on delete set null,
  link_id uuid references luizart.anamnesis_links(id) on delete set null,
  kind text not null check (kind in ('full','intermediate','quick')),
  version_number integer not null,
  project_label text,
  project_location text,
  payload jsonb not null,
  terms_version text not null,
  terms_hash text not null,
  content_hash text not null,
  signed_name text not null,
  cpf text not null,
  birth_date date not null,
  signature_data_url text not null,
  ip_address text,
  user_agent text,
  timezone text,
  language text,
  device jsonb,
  geo_approx jsonb,
  pdf_path text,
  created_at timestamptz not null default now(),
  unique (client_id, version_number)
);

create index if not exists anamnesis_submissions_client_created_idx
  on luizart.anamnesis_submissions (client_id, created_at desc);
create index if not exists anamnesis_submissions_journey_idx
  on luizart.anamnesis_submissions (journey_id, created_at desc);
create index if not exists anamnesis_links_client_idx
  on luizart.anamnesis_links (client_id, created_at desc);

alter table luizart.anamnesis enable row level security;
alter table luizart.anamnesis_links enable row level security;
alter table luizart.anamnesis_submissions enable row level security;

drop policy if exists "Allow all" on luizart.anamnesis;
-- Sem policies para anon/authenticated de proposito.

revoke all on table luizart.anamnesis from anon, authenticated;
revoke all on table luizart.anamnesis_links from anon, authenticated;
revoke all on table luizart.anamnesis_submissions from anon, authenticated;

grant select, insert, update on table luizart.anamnesis to service_role;
grant select, insert, update on table luizart.anamnesis_links to service_role;
-- Versoes sao imutaveis: service_role da funcao nao recebe update/delete aqui.
grant select, insert on table luizart.anamnesis_submissions to service_role;
-- PDF e gravado depois da insercao da versao; esta coluna e preenchida por RPC restrita.
create or replace function luizart.set_anamnesis_pdf_path(p_submission_id uuid, p_pdf_path text)
returns void
language sql
security definer
set search_path = luizart, public
as $$
  update luizart.anamnesis_submissions
     set pdf_path = p_pdf_path
   where id = p_submission_id and pdf_path is null;
$$;
revoke all on function luizart.set_anamnesis_pdf_path(uuid, text) from public, anon, authenticated;
grant execute on function luizart.set_anamnesis_pdf_path(uuid, text) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('anamnesis-documents', 'anamnesis-documents', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

comment on table luizart.anamnesis_submissions is
  'Versoes imutaveis da anamnese/termo. Acesso somente via Edge Function; detalhes de saude restritos ao proprietario.';
comment on table luizart.anamnesis_links is
  'Links unicos de anamnese: somente hash do token, expiracao e uso unico.';
