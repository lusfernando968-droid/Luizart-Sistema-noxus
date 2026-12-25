-- Segurança Supabase 15/12/2026 — projeto Multi sistemas
-- Autorizado pelo Luiz 15/12/2026 13:13, condição: não quebrar Noxus nem Financeiro.
-- Etapa 1: public — tabelas nx_* (sem uso nos fronts) e activity_log (Financeiro usa)
alter table public.nx_financial_transactions enable row level security;
drop policy if exists "Anyone can view codes" on public.nx_access_codes;
drop policy if exists "Anyone can view admins" on public.nx_admin_users;
alter table public.activity_log enable row level security;
drop policy if exists "Allow all" on public.activity_log;
create policy "Allow all" on public.activity_log for all to public using (true) with check (true);

-- Etapa 2: luizart — front do Noxus usa anon key direto; RLS ligado com policy
-- equivalente ao acesso atual (não reduz exposição; ver plano de auth no relatório).
-- course_classes/course_students: só service role usa -> RLS sem policy.
do $$
declare t text;
begin
  foreach t in array array['agenda_blocks','agenda_config','anamnesis','appointments','clientes',
    'content_productions','course_modules','courses','financial_transactions','inventory_items',
    'inventory_movements','journeys','mentorship_meetings','mentorship_metrics','mentorship_profiles',
    'mentorship_tasks','motion_biblioteca','partners','strategic_workspace','team']
  loop
    execute format('alter table luizart.%I enable row level security', t);
    execute format('drop policy if exists "Allow all" on luizart.%I', t);
    execute format('create policy "Allow all" on luizart.%I for all to public using (true) with check (true)', t);
  end loop;
end $$;
alter table luizart.course_classes enable row level security;
alter table luizart.course_students enable row level security;

-- Etapa 3: schema noxus (MVP antigo, sem uso no Noxus/Financeiro; noxus_users tem
-- coluna password exposta) — fechar para anon/authenticated.
do $$
declare t text;
begin
  foreach t in array array['noxus_access_codes','noxus_anamnesis','noxus_appointments','noxus_clients',
    'noxus_financial_transactions','noxus_subscriptions','noxus_support_messages','noxus_users']
  loop
    execute format('alter table noxus.%I enable row level security', t);
    execute format('revoke all on noxus.%I from anon, authenticated', t);
  end loop;
end $$;
revoke execute on function noxus.noxus_login(text) from anon, authenticated;

-- Etapa 4: remover privilégios destrutivos que o PostgREST não usa
-- (TRUNCATE/REFERENCES/TRIGGER) de anon/authenticated em public e luizart.
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables where schemaname in ('public','luizart')
  loop
    execute format('revoke truncate, references, trigger on %I.%I from anon, authenticated', r.schemaname, r.tablename);
  end loop;
end $$;
