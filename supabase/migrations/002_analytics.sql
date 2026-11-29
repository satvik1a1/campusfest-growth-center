-- =====================================================================
-- Analytics layer. Every metric is computed live from the tables, as of
-- the END of a selected day in Asia/Kolkata. Nothing is cached, so any
-- edit to the data is reflected immediately in the dashboard + copilot.
-- Definitions follow the dataset's source guidance:
--  * identified people  = distinct EXTERNAL person_id first seen by cutoff
--  * registrants        = distinct EXTERNAL people with a registration
--  * status             = latest registration_history version by cutoff
--  * verified visitors  = distinct EXTERNAL people with >=1 admitted AND
--                         verified check-in by cutoff (scanner or manual)
--  * spend              = net posted ledger (credits are negative)
--  * attribution        = registration's recorded acquisition campaign
-- =====================================================================

create or replace function public.default_as_of() returns date
language sql stable as $$
  select greatest(
    (select max(history_end) from public.event),
    coalesce((select max(activity_date) from public.daily_marketing), date '2025-04-20'),
    coalesce((select max((occurred_at at time zone 'Asia/Kolkata')::date) from public.checkins), date '2025-04-20'),
    coalesce((select max((registered_at at time zone 'Asia/Kolkata')::date) from public.registrations), date '2025-04-20'));
$$;

create or replace function public.cutoff_ts(p_as_of date) returns timestamptz
language sql immutable as $$
  select ((p_as_of + 1)::timestamp at time zone 'Asia/Kolkata');
$$;

create or replace function public.setting(p_key text, p_default numeric) returns numeric
language sql stable as $$
  select coalesce((select value from public.settings where key = p_key), p_default);
$$;

-- active target version for a date
create or replace function public.targets_as_of(p_as_of date default null)
returns setof public.targets language sql stable as $$
  with d as (select public.cutoff_ts(coalesce(p_as_of, public.default_as_of())) c)
  select t.* from public.targets t, d
  order by (t.effective_at < d.c) desc, case when t.effective_at < d.c then t.effective_at end desc nulls last,
           t.effective_at asc
  limit 1;
$$;

-- latest registration status per registration as of a date
create or replace function public.registration_status_as_of(p_as_of date default null)
returns table (registration_id text, person_id text, campaign_id text, registered_at timestamptz, status text)
language sql stable as $$
  with d as (select public.cutoff_ts(coalesce(p_as_of, public.default_as_of())) c),
  regs as (
    select r.* from public.registrations r
    join public.people p on p.person_id = r.person_id and p.person_type = 'external', d
    where r.registered_at < d.c),
  st as (
    select distinct on (h.registration_id) h.registration_id, h.status
    from public.registration_history h, d
    where h.effective_at < d.c
    order by h.registration_id, h.effective_at desc, h.history_id desc)
  select regs.registration_id, regs.person_id, regs.campaign_id, regs.registered_at,
         coalesce(st.status, 'interested') as status
  from regs left join st using (registration_id);
$$;

-- verified external visitors as of a date (one row per person)
create or replace function public.visitors_as_of(p_as_of date default null)
returns table (person_id text, campaign_id text, registration_id text, first_admitted_at timestamptz, admissions int, walk_in boolean)
language sql stable as $$
  with d as (select public.cutoff_ts(coalesce(p_as_of, public.default_as_of())) c)
  select ch.person_id,
         (array_agg(coalesce(r.campaign_id, ch.campaign_id) order by ch.occurred_at)
            filter (where coalesce(r.campaign_id, ch.campaign_id) is not null))[1],
         (array_agg(ch.registration_id order by ch.occurred_at) filter (where ch.registration_id is not null))[1],
         min(ch.occurred_at), count(*)::int,
         bool_and(ch.registration_id is null)
  from public.checkins ch
  join public.people p on p.person_id = ch.person_id and p.person_type = 'external'
  left join public.registrations r on r.registration_id = ch.registration_id
  cross join d
  where ch.result = 'admitted' and ch.verification = 'verified' and ch.occurred_at < d.c
  group by ch.person_id;
$$;

-- ---------------------------------------------------------------------
-- Per-campaign funnel + efficiency
-- ---------------------------------------------------------------------
create or replace function public.campaign_metrics(p_as_of date default null)
returns table (
  campaign_id text, campaign_name text, channel text, owner_id text, owner_name text,
  status text, planned_budget_inr int,
  impressions bigint, clicks bigint, reported_reach_sum bigint, landing_page_sessions bigint, form_starts bigint,
  spend_inr bigint,
  identified_people bigint, registrants bigint, confirmed bigint, cancelled bigint, waitlisted bigint, interested bigint,
  verified_visitors bigint, opt_outs bigint, emails_sent bigint, emails_opened bigint, emails_clicked bigint,
  ctr numeric, click_to_session numeric, session_to_identified numeric, identified_to_registrant numeric,
  registrant_to_confirmed numeric, show_up_rate numeric, confirmed_to_visitor numeric,
  cost_per_identified numeric, cost_per_registrant numeric, cost_per_visitor numeric,
  share_of_spend numeric, share_of_visitors numeric)
language sql stable as $$
  with a as (select coalesce(p_as_of, public.default_as_of()) as_of),
  d as (select a.as_of, public.cutoff_ts(a.as_of) c from a),
  dm as (
    select m.campaign_id, sum(impressions) impressions, sum(clicks) clicks, sum(reported_reach) reach,
           sum(landing_page_sessions) sessions, sum(registration_starts) form_starts, sum(marketing_spend_inr) spend
    from public.daily_marketing m, d where m.activity_date <= d.as_of group by 1),
  pp as (
    select p.first_campaign_id campaign_id, count(*) n from public.people p, d
    where p.person_type = 'external' and p.first_seen_at < d.c and p.first_campaign_id is not null group by 1),
  rs as (
    select s.campaign_id, count(distinct s.person_id) regs,
           count(distinct s.person_id) filter (where s.status = 'confirmed') conf,
           count(distinct s.person_id) filter (where s.status = 'cancelled') canc,
           count(distinct s.person_id) filter (where s.status = 'waitlisted') wait,
           count(distinct s.person_id) filter (where s.status = 'interested') intr
    from public.registration_status_as_of((select as_of from a)) s group by 1),
  vs as (select v.campaign_id, count(*) n from public.visitors_as_of((select as_of from a)) v where v.campaign_id is not null group by 1),
  ix as (
    select i.campaign_id,
           count(distinct i.person_id) filter (where event_type = 'opted_out') opt,
           count(*) filter (where event_type = 'nurture_email_sent') es,
           count(*) filter (where event_type = 'nurture_email_opened') eo,
           count(*) filter (where event_type = 'nurture_email_clicked') ec
    from public.interactions i join public.people p on p.person_id = i.person_id and p.person_type = 'external', d
    where i.occurred_at < d.c group by 1),
  base as (
    select c.campaign_id, c.campaign_name, c.channel, c.owner_id, t.owner_name, c.status, c.planned_budget_inr,
      coalesce(dm.impressions,0)::bigint impressions, coalesce(dm.clicks,0)::bigint clicks, coalesce(dm.reach,0)::bigint reach,
      coalesce(dm.sessions,0)::bigint sessions, coalesce(dm.form_starts,0)::bigint form_starts, coalesce(dm.spend,0)::bigint spend,
      coalesce(pp.n,0)::bigint people, coalesce(rs.regs,0)::bigint regs, coalesce(rs.conf,0)::bigint conf,
      coalesce(rs.canc,0)::bigint canc, coalesce(rs.wait,0)::bigint wait, coalesce(rs.intr,0)::bigint intr,
      coalesce(vs.n,0)::bigint visitors, coalesce(ix.opt,0)::bigint opt, coalesce(ix.es,0)::bigint es,
      coalesce(ix.eo,0)::bigint eo, coalesce(ix.ec,0)::bigint ec
    from public.campaigns c
    left join public.team t on t.owner_id = c.owner_id
    left join dm using (campaign_id) left join pp using (campaign_id) left join rs using (campaign_id)
    left join vs using (campaign_id) left join ix using (campaign_id))
  select campaign_id, campaign_name, channel, owner_id, owner_name, status, planned_budget_inr,
    impressions, clicks, reach, sessions, form_starts, spend,
    people, regs, conf, canc, wait, intr, visitors, opt, es, eo, ec,
    round(clicks::numeric / nullif(impressions,0), 4),
    round(sessions::numeric / nullif(clicks,0), 4),
    round(people::numeric / nullif(sessions,0), 4),
    round(regs::numeric / nullif(people,0), 4),
    round(conf::numeric / nullif(regs,0), 4),
    round(visitors::numeric / nullif(regs,0), 4),
    round(visitors::numeric / nullif(conf,0), 4),
    round(spend::numeric / nullif(people,0), 1),
    round(spend::numeric / nullif(regs,0), 1),
    round(spend::numeric / nullif(visitors,0), 1),
    round(spend::numeric / nullif(sum(spend) over (),0), 4),
    round(visitors::numeric / nullif(sum(visitors) over (),0), 4)
  from base order by campaign_id;
$$;

-- ---------------------------------------------------------------------
-- Headline KPIs, targets, pacing and projection
-- ---------------------------------------------------------------------
create or replace function public.kpi_summary(p_as_of date default null)
returns jsonb language plpgsql stable as $$
declare
  v_as_of date := coalesce(p_as_of, public.default_as_of());
  v_c timestamptz := public.cutoff_ts(v_as_of);
  e public.event; t public.targets;
  v_people int; v_regs int; v_conf int; v_canc int; v_wait int; v_intr int;
  v_vis int; v_vis_reg int; v_walk int; v_spend bigint; v_impr bigint; v_clicks bigint; v_sess bigint; v_fs bigint;
  v_regs14 int; v_spend14 bigint; v_days int; v_phase text;
  v_show numeric := public.setting('show_up_rate_confirmed', 0.70);
  v_walk_exp numeric := public.setting('expected_walk_ins', 100);
  v_cap numeric := public.setting('venue_capacity_unique', 2600);
  p_regs numeric; p_conf numeric; p_vis numeric; p_spend numeric;
begin
  select * into e from public.event limit 1;
  select * into t from public.targets_as_of(v_as_of);

  select count(*) into v_people from public.people where person_type='external' and first_seen_at < v_c;
  select count(distinct person_id),
         count(distinct person_id) filter (where status='confirmed'),
         count(distinct person_id) filter (where status='cancelled'),
         count(distinct person_id) filter (where status='waitlisted'),
         count(distinct person_id) filter (where status='interested')
    into v_regs, v_conf, v_canc, v_wait, v_intr from public.registration_status_as_of(v_as_of);
  select count(*), count(*) filter (where not walk_in), count(*) filter (where walk_in)
    into v_vis, v_vis_reg, v_walk from public.visitors_as_of(v_as_of);
  select coalesce(sum(marketing_spend_inr),0), coalesce(sum(impressions),0), coalesce(sum(clicks),0),
         coalesce(sum(landing_page_sessions),0), coalesce(sum(registration_starts),0)
    into v_spend, v_impr, v_clicks, v_sess, v_fs from public.daily_marketing where activity_date <= v_as_of;
  select count(distinct person_id) into v_regs14 from public.registration_status_as_of(v_as_of) where registered_at >= v_c - interval '14 days';
  select coalesce(sum(marketing_spend_inr),0) into v_spend14 from public.daily_marketing where activity_date > v_as_of - 14 and activity_date <= v_as_of;

  v_days := greatest(0, (e.event_starts_at at time zone 'Asia/Kolkata')::date - v_as_of);
  v_phase := case when v_c <= e.event_starts_at then 'pre_event'
                  when v_c <= e.event_ends_at + interval '4 hours' then 'live' else 'post_event' end;

  if v_phase = 'pre_event' then
    p_regs  := v_regs + (v_regs14 / 14.0) * v_days;
    p_conf  := p_regs * (v_conf::numeric / nullif(v_regs,0));
    p_vis   := least(v_cap, coalesce(p_conf,0) * v_show + v_walk_exp);
    p_spend := v_spend + (v_spend14 / 14.0) * v_days;
  else
    p_regs := v_regs; p_conf := v_conf; p_vis := v_vis; p_spend := v_spend;
  end if;

  return jsonb_build_object(
    'as_of', v_as_of, 'phase', v_phase, 'days_to_event', v_days,
    'event', jsonb_build_object('name', e.event_name, 'starts_at', e.event_starts_at, 'ends_at', e.event_ends_at),
    'target', jsonb_build_object('version', t.target_version, 'effective_at', t.effective_at,
        'identified_people_goal', t.identified_external_people_goal, 'registration_goal', t.registration_goal,
        'visitors_goal', t.unique_external_visitors_goal, 'budget_inr', t.marketing_budget_inr),
    'actual', jsonb_build_object(
        'impressions', v_impr, 'clicks', v_clicks, 'landing_page_sessions', v_sess, 'form_starts', v_fs,
        'identified_people', v_people, 'registrants', v_regs,
        'confirmed', v_conf, 'cancelled', v_canc, 'waitlisted', v_wait, 'interested', v_intr,
        'verified_visitors', v_vis, 'registered_visitors', v_vis_reg, 'walk_in_visitors', v_walk,
        'spend_inr', v_spend),
    'rates', jsonb_build_object(
        'identified_to_registrant', round(v_regs::numeric / nullif(v_people,0), 4),
        'registrant_show_up', round(v_vis_reg::numeric / nullif(v_regs,0), 4),
        'confirmed_show_up', round(v_vis_reg::numeric / nullif(v_conf,0), 4),
        'cancellation_rate', round(v_canc::numeric / nullif(v_regs,0), 4),
        'cost_per_registrant', round(v_spend::numeric / nullif(v_regs,0), 1),
        'cost_per_visitor', round(v_spend::numeric / nullif(v_vis,0), 1),
        'cost_per_attributed_visitor', round(v_spend::numeric / nullif(v_vis_reg,0), 1)),
    'attainment', jsonb_build_object(
        'identified_people', round(v_people::numeric / nullif(t.identified_external_people_goal,0), 4),
        'registrants', round(v_regs::numeric / nullif(t.registration_goal,0), 4),
        'visitors', round(v_vis::numeric / nullif(t.unique_external_visitors_goal,0), 4),
        'budget_used', round(v_spend::numeric / nullif(t.marketing_budget_inr,0), 4)),
    'pacing', jsonb_build_object(
        'registrants_last_14d', v_regs14, 'daily_registrant_run_rate', round(v_regs14/14.0, 1),
        'required_daily_registrants', case when v_days > 0 then round(greatest(0, t.registration_goal - v_regs)::numeric / v_days, 1) end,
        'daily_spend_run_rate', round(v_spend14/14.0, 0)),
    'projection', jsonb_build_object(
        'method', case when v_phase='pre_event'
                       then 'registrants + 14-day run-rate x days left; visitors = projected confirmed x show-up assumption + expected walk-ins, capped at capacity'
                       else 'actuals (event has started)' end,
        'registrants', round(p_regs), 'confirmed', round(p_conf), 'visitors', round(p_vis), 'spend_inr', round(p_spend),
        'assumptions', jsonb_build_object('show_up_rate_confirmed', v_show, 'expected_walk_ins', v_walk_exp, 'venue_capacity_unique', v_cap))
  );
end $$;

-- ---------------------------------------------------------------------
-- Daily time series (optionally one campaign)
-- ---------------------------------------------------------------------
create or replace function public.daily_trend(p_as_of date default null, p_campaign_id text default null)
returns table (day date, impressions bigint, clicks bigint, sessions bigint, form_starts bigint, spend_inr bigint,
               new_people bigint, new_registrants bigint, new_cancellations bigint, new_visitors bigint,
               cum_spend_inr bigint, cum_people bigint, cum_registrants bigint, cum_visitors bigint)
language sql stable as $$
  with a as (select coalesce(p_as_of, public.default_as_of()) as as_of),
  ds as (select g::date as d0 from generate_series((select min(history_start) from public.event)::timestamp,
                                                   (select as_of from a)::timestamp, interval '1 day') g),
  dm as (select activity_date as d0, sum(impressions) as i, sum(clicks) as c, sum(landing_page_sessions) as s,
                sum(registration_starts) as f, sum(marketing_spend_inr) as sp
         from public.daily_marketing where (p_campaign_id is null or campaign_id = p_campaign_id) group by 1),
  pp as (select (first_seen_at at time zone 'Asia/Kolkata')::date as d0, count(*) as n from public.people
         where person_type='external' and (p_campaign_id is null or first_campaign_id = p_campaign_id) group by 1),
  rr as (select (x.registered_at at time zone 'Asia/Kolkata')::date as d0, count(distinct x.person_id) as n
         from public.registration_status_as_of((select as_of from a)) x
         where (p_campaign_id is null or x.campaign_id = p_campaign_id) group by 1),
  cx as (select (h.effective_at at time zone 'Asia/Kolkata')::date as d0, count(*) as n
         from public.registration_history h join public.registrations r on r.registration_id = h.registration_id
         join public.people p on p.person_id = r.person_id and p.person_type='external'
         where h.status='cancelled' and (p_campaign_id is null or r.campaign_id = p_campaign_id) group by 1),
  vv as (select (v.first_admitted_at at time zone 'Asia/Kolkata')::date as d0, count(*) as n
         from public.visitors_as_of((select as_of from a)) v
         where (p_campaign_id is null or v.campaign_id = p_campaign_id) group by 1)
  select ds.d0,
    coalesce(dm.i,0)::bigint, coalesce(dm.c,0)::bigint, coalesce(dm.s,0)::bigint, coalesce(dm.f,0)::bigint, coalesce(dm.sp,0)::bigint,
    coalesce(pp.n,0)::bigint, coalesce(rr.n,0)::bigint, coalesce(cx.n,0)::bigint, coalesce(vv.n,0)::bigint,
    (sum(coalesce(dm.sp,0)) over w)::bigint, (sum(coalesce(pp.n,0)) over w)::bigint,
    (sum(coalesce(rr.n,0)) over w)::bigint, (sum(coalesce(vv.n,0)) over w)::bigint
  from ds left join dm on dm.d0 = ds.d0 left join pp on pp.d0 = ds.d0 left join rr on rr.d0 = ds.d0
       left join cx on cx.d0 = ds.d0 left join vv on vv.d0 = ds.d0
  window w as (order by ds.d0)
  order by ds.d0;
$$;

-- ---------------------------------------------------------------------
-- Diagnosis: stage conversion vs portfolio, bottleneck, recommendation
-- Thresholds live in settings so the team (and copilot) share one rulebook.
-- ---------------------------------------------------------------------
create or replace function public.campaign_diagnostics(p_as_of date default null)
returns table (campaign_id text, campaign_name text, owner_name text, registrants bigint, verified_visitors bigint, spend_inr bigint,
               cost_per_visitor numeric, cpv_index numeric, show_up_rate numeric,
               ctr_index numeric, identified_to_registrant_index numeric, show_up_index numeric,
               bottleneck_stage text, recommendation text, reason text)
language sql stable as $$
  with m as (select * from public.campaign_metrics(p_as_of)),
  tot as (select sum(spend_inr)::numeric sp, sum(verified_visitors)::numeric vis, sum(registrants)::numeric regs,
                 sum(identified_people)::numeric ppl, sum(clicks)::numeric clk, sum(impressions)::numeric imp from m),
  p as (select tot.sp / nullif(tot.vis,0) cpv, tot.vis / nullif(tot.regs,0) show, tot.regs / nullif(tot.ppl,0) i2r,
               tot.clk / nullif(tot.imp,0) ctr from tot),
  s as (select
          public.setting('scale_cpv_index_max', 0.8)  scale_max,
          public.setting('stop_cpv_index_min', 2.0)   stop_min,
          public.setting('show_up_floor', 0.60)       show_floor,
          public.setting('min_registrants_for_decision', 50) min_n),
  x as (
    select m.*, round(m.cost_per_visitor / nullif(p.cpv,0), 2) cpv_idx,
           round(m.ctr / nullif(p.ctr,0), 2) ctr_idx,
           round(m.identified_to_registrant / nullif(p.i2r,0), 2) i2r_idx,
           round(m.show_up_rate / nullif(p.show,0), 2) show_idx
    from m, p)
  select x.campaign_id, x.campaign_name, x.owner_name, x.registrants, x.verified_visitors, x.spend_inr,
         x.cost_per_visitor, x.cpv_idx, x.show_up_rate, x.ctr_idx, x.i2r_idx, x.show_idx,
         case least(coalesce(x.ctr_idx,9), coalesce(x.i2r_idx,9), coalesce(x.show_idx,9))
              when coalesce(x.show_idx,9) then 'registration -> attendance (no-shows)'
              when coalesce(x.i2r_idx,9) then 'interest -> registration'
              else 'impression -> click' end,
         case
           when x.registrants < s.min_n then 'test'
           when x.cpv_idx >= s.stop_min and x.show_up_rate < s.show_floor then 'stop'
           when x.show_up_rate < s.show_floor then 'change'
           when x.cpv_idx <= s.scale_max then 'scale'
           else 'keep' end,
         case
           when x.registrants < s.min_n then format('Only %s registrants (< %s): not enough evidence; keep testing.', x.registrants, s.min_n)
           when x.cpv_idx >= s.stop_min and x.show_up_rate < s.show_floor then
             format('Cost per visitor INR %s is %sx portfolio and show-up %s%% is below the %s%% floor.', x.cost_per_visitor, x.cpv_idx, round(x.show_up_rate*100), round(s.show_floor*100))
           when x.show_up_rate < s.show_floor then
             format('Show-up %s%% is below the %s%% floor; fix reminders/commitment before adding budget.', round(x.show_up_rate*100), round(s.show_floor*100))
           when x.cpv_idx <= s.scale_max then
             format('Cost per visitor INR %s is %sx portfolio (<= %s) with healthy show-up %s%%.', x.cost_per_visitor, x.cpv_idx, s.scale_max, round(x.show_up_rate*100))
           else format('Cost per visitor INR %s (%sx portfolio) is within the keep band.', x.cost_per_visitor, x.cpv_idx) end
  from x, s order by x.cpv_idx nulls last;
$$;

-- ---------------------------------------------------------------------
-- Data quality / caveats the dashboard and copilot surface
-- ---------------------------------------------------------------------
create table if not exists public.load_stats (
  table_name text primary key, source_rows int, duplicate_rows_removed int, loaded_rows int);

create or replace function public.data_quality(p_as_of date default null)
returns jsonb language sql stable as $$
  with a as (select coalesce(p_as_of, public.default_as_of()) as_of),
  d as (select public.cutoff_ts((select as_of from a)) c)
  select jsonb_build_object(
    'duplicates_removed', (select coalesce(jsonb_object_agg(table_name, duplicate_rows_removed),'{}'::jsonb) from public.load_stats),
    'ledger_credits', (select jsonb_build_object('rows', count(*), 'inr', coalesce(sum(marketing_spend_inr),0))
                       from public.daily_marketing, a where marketing_spend_inr < 0 and activity_date <= a.as_of),
    'non_external_admissions_excluded', (select count(distinct ch.person_id) from public.checkins ch join public.people p using (person_id), d
                       where p.person_type <> 'external' and ch.result='admitted' and ch.occurred_at < d.c),
    'denied_checkins', (select count(*) from public.checkins, d where result='denied' and occurred_at < d.c),
    'pending_unverified_checkins', (select count(*) from public.checkins, d where (result='pending' or verification='unverified') and occurred_at < d.c),
    'manual_checkins', (select count(*) from public.checkins, d where source='manual' and occurred_at < d.c),
    'visitors_with_multiple_admissions', (select count(*) from public.visitors_as_of((select as_of from a)) where admissions > 1),
    'walk_in_visitors_unattributed', (select count(*) from public.visitors_as_of((select as_of from a)) where walk_in),
    'identified_people_without_registration', (select count(*) from public.people p, d where p.person_type='external' and p.first_seen_at < d.c
                       and not exists (select 1 from public.registrations r where r.person_id = p.person_id and r.registered_at < d.c)),
    'confirmed_no_shows', (select count(*) from public.registration_status_as_of((select as_of from a)) s
                       where s.status='confirmed' and not exists (select 1 from public.visitors_as_of((select as_of from a)) v where v.person_id = s.person_id)),
    'notes', jsonb_build_array(
      'Reach is platform-reported per day; summing days does not give unique people.',
      'Impressions, clicks, sessions and form starts are anonymous event counts, not people.',
      'Attribution = the registration''s recorded acquisition campaign (single-touch). Walk-ins have no campaign.',
      'A shared name does not mean the same person; person_id is the identity key.'));
$$;
