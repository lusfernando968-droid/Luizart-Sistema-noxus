-- Rollback completo da migration 15/12/2026 (restaura estado anterior)
alter table public.nx_financial_transactions disable row level security;
create policy "Anyone can view codes" on public.nx_access_codes for select to public using (true);
create policy "Anyone can view admins" on public.nx_admin_users for select to public using (true);
drop policy if exists "Allow all" on public.activity_log;
alter table public.activity_log disable row level security;
do $$
declare t text;
begin
  foreach t in array array['agenda_blocks','agenda_config','anamnesis','appointments','clientes',
    'content_productions','course_modules','courses','financial_transactions','inventory_items',
    'inventory_movements','journeys','mentorship_meetings','mentorship_metrics','mentorship_profiles',
    'mentorship_tasks','motion_biblioteca','partners','strategic_workspace','team']
  loop
    execute format('drop policy if exists "Allow all" on luizart.%I', t);
    execute format('alter table luizart.%I disable row level security', t);
  end loop;
  foreach t in array array['noxus_access_codes','noxus_anamnesis','noxus_appointments','noxus_clients',
    'noxus_financial_transactions','noxus_subscriptions','noxus_support_messages','noxus_users']
  loop
    execute format('grant all on noxus.%I to anon, authenticated', t);
    execute format('alter table noxus.%I disable row level security', t);
  end loop;
end $$;
alter table luizart.course_classes disable row level security;
alter table luizart.course_students disable row level security;
grant execute on function noxus.noxus_login(text) to anon, authenticated;
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables where schemaname in ('public','luizart')
  loop
    execute format('grant truncate, references, trigger on %I.%I to anon, authenticated', r.schemaname, r.tablename);
  end loop;
end $$;
