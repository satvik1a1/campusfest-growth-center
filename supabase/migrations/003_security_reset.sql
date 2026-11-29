-- =====================================================================
-- Security model (demo): the web app uses the publishable (anon) key.
--  * everyone can READ all tables
--  * the app can WRITE the operational tables (that is the point of the
--    management tool); load_stats / change_log are read-only
--  * the copilot's free-form SQL runs only in a READ-ONLY transaction
-- =====================================================================

do $$
declare t text;
begin
  foreach t in array array['event','targets','team','campaigns','daily_marketing','people','interactions',
                           'registrations','registration_history','checkins','tasks','decisions','settings',
                           'chat_messages','change_log','load_stats'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "read_all" on public.%I for select to anon, authenticated using (true)', t);
  end loop;
  foreach t in array array['targets','campaigns','daily_marketing','people','interactions','registrations',
                           'registration_history','checkins','tasks','decisions','settings','chat_messages'] loop
    execute format('create policy "demo_insert" on public.%I for insert to anon, authenticated with check (true)', t);
    execute format('create policy "demo_update" on public.%I for update to anon, authenticated using (true) with check (true)', t);
    execute format('create policy "demo_delete" on public.%I for delete to anon, authenticated using (true)', t);
  end loop;
end $$;

-- Free-form analytical SQL for the copilot. Refuses to run unless the
-- surrounding transaction is read-only (PostgREST GET => read-only).
create or replace function public.copilot_sql(q text) returns jsonb
language plpgsql stable set search_path = public set statement_timeout = '8s' as $$
declare r jsonb; qq text := regexp_replace(btrim(q), ';\s*$', '');
begin
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'copilot_sql must run in a read-only transaction';
  end if;
  if qq ~ ';' then raise exception 'Only one statement is allowed'; end if;
  if qq !~* '^\s*(select|with)\s' then raise exception 'Only SELECT / WITH queries are allowed'; end if;
  execute format('select coalesce(jsonb_agg(t), ''[]''::jsonb) from (select * from (%s) s limit 300) t', qq) into r;
  return r;
end $$;
revoke all on function public.copilot_sql(text) from public, anon, authenticated;
grant execute on function public.copilot_sql(text) to service_role;

-- Restore the original dataset (and seeded plan/tasks) from src.*
create or replace function public.reset_demo() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.resetting', 'on', true);
  truncate public.checkins, public.registration_history, public.registrations, public.interactions,
           public.people, public.daily_marketing, public.tasks, public.decisions, public.change_log;
  delete from public.campaigns; delete from public.targets; delete from public.settings;
  insert into public.targets select * from src.targets;
  insert into public.campaigns select * from src.campaigns;
  insert into public.settings select * from src.settings;
  insert into public.daily_marketing select * from src.daily_marketing;
  insert into public.people select * from src.people;
  insert into public.interactions select * from src.interactions;
  insert into public.registrations select * from src.registrations;
  insert into public.registration_history select * from src.registration_history;
  insert into public.checkins select * from src.checkins;
  insert into public.tasks overriding system value select * from src.tasks;
  insert into public.decisions overriding system value select * from src.decisions;
  perform setval(pg_get_serial_sequence('public.tasks','id'), greatest(1,(select max(id) from public.tasks)));
  perform setval(pg_get_serial_sequence('public.decisions','id'), greatest(1,(select max(id) from public.decisions)));
  return public.kpi_summary(null);
end $$;
revoke all on function public.reset_demo() from public;
grant execute on function public.reset_demo() to anon, authenticated, service_role;

-- Snapshot current public data into src.* (run once after loading)
create or replace function public.snapshot_src() returns void
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  foreach t in array array['targets','campaigns','settings','daily_marketing','people','interactions',
                           'registrations','registration_history','checkins','tasks','decisions'] loop
    execute format('drop table if exists src.%I', t);
    execute format('create table src.%I as table public.%I', t, t);
  end loop;
end $$;
revoke all on function public.snapshot_src() from public, anon, authenticated;
