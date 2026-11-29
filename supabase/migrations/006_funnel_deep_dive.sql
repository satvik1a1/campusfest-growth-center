-- Stage-by-stage person funnel + behavioural diagnostics, as of a date,
-- optionally for one acquisition campaign (people are attributed to their
-- first campaign). Powers the Funnel page and the copilot.
create or replace function public.funnel_deep_dive(p_as_of date default null, p_campaign_id text default null)
returns jsonb language sql stable as $$
with a as (select coalesce(p_as_of, public.default_as_of()) as as_of),
d as (select a.as_of, public.cutoff_ts(a.as_of) c,
             (select (event_starts_at at time zone 'Asia/Kolkata')::date from public.event limit 1) ev from a),
ppl as (
  select p.person_id, p.first_seen_at from public.people p, d
  where p.person_type = 'external' and p.first_seen_at < d.c and p.first_campaign_id is not null
    and (p_campaign_id is null or p.first_campaign_id = p_campaign_id)),
ix as (
  select i.person_id,
         bool_or(i.event_type = 'page_visit') pv, bool_or(i.event_type = 'brochure_download') br,
         bool_or(i.event_type = 'event_question_submitted') qu, bool_or(i.event_type = 'registration_start') fs,
         bool_or(i.event_type = 'nurture_email_clicked') ec, bool_or(i.event_type = 'opted_out') oo
  from public.interactions i join ppl using (person_id), d where i.occurred_at < d.c group by 1),
reg as (select s.person_id, min(s.registered_at) reg_at, (array_agg(s.status order by s.registered_at desc))[1] status
        from public.registration_status_as_of((select as_of from a)) s join ppl using (person_id) group by 1),
vis as (select v.person_id, v.first_admitted_at, v.admissions from public.visitors_as_of((select as_of from a)) v join ppl using (person_id)),
f as (
  select ppl.person_id, ppl.first_seen_at, coalesce(ix.pv,false) pv, coalesce(ix.br,false) br, coalesce(ix.qu,false) qu,
         coalesce(ix.fs,false) or reg.person_id is not null fs, coalesce(ix.ec,false) ec, coalesce(ix.oo,false) oo,
         reg.reg_at, reg.status, reg.person_id is not null registered, vis.person_id is not null attended
  from ppl left join ix using (person_id) left join reg using (person_id) left join vis using (person_id)),
sig as (
  select k, label, jsonb_build_object(
     'with', jsonb_build_object('people', count(*) filter (where flag), 'registered', count(*) filter (where flag and registered),
                                'attended', count(*) filter (where flag and attended)),
     'without', jsonb_build_object('people', count(*) filter (where not flag), 'registered', count(*) filter (where not flag and registered),
                                'attended', count(*) filter (where not flag and attended))) j
  from (select 'brochure' k, 'Downloaded the brochure' label, br flag, registered, attended from f
        union all select 'question', 'Asked an event question', qu, registered, attended from f
        union all select 'email_click', 'Clicked a nurture email', ec, registered, attended from f
        union all select 'opted_out', 'Opted out of messages', oo, registered, attended from f) x
  group by k, label),
spd as (
  select b, ord, count(*) n, count(*) filter (where attended) att from (
    select attended, case when extract(epoch from reg_at - first_seen_at) < 86400 then 'same day'
                          when extract(epoch from reg_at - first_seen_at) < 3*86400 then '1–2 days'
                          when extract(epoch from reg_at - first_seen_at) < 8*86400 then '3–7 days'
                          when extract(epoch from reg_at - first_seen_at) < 15*86400 then '8–14 days' else '15+ days' end b,
                     case when extract(epoch from reg_at - first_seen_at) < 86400 then 1
                          when extract(epoch from reg_at - first_seen_at) < 3*86400 then 2
                          when extract(epoch from reg_at - first_seen_at) < 8*86400 then 3
                          when extract(epoch from reg_at - first_seen_at) < 15*86400 then 4 else 5 end ord
    from f where registered) s group by b, ord),
lead as (
  select b, ord, count(*) n, count(*) filter (where attended) att from (
    select attended, ((select ev from d) - (reg_at at time zone 'Asia/Kolkata')::date) dte from f where registered) s,
    lateral (select case when dte <= 7 then '0–7 days' when dte <= 14 then '8–14 days' when dte <= 28 then '15–28 days'
                         when dte <= 56 then '29–56 days' else '57+ days' end b,
                    case when dte <= 7 then 5 when dte <= 14 then 4 when dte <= 28 then 3 when dte <= 56 then 2 else 1 end ord) l
  group by b, ord),
canc as (
  select least(7, (h.effective_at::date - r.registered_at::date)) lag, count(*) n
  from public.registration_history h join public.registrations r using (registration_id) join ppl on ppl.person_id = r.person_id, d
  where h.status = 'cancelled' and h.effective_at < d.c group by 1),
chk as (
  select ch.* from public.checkins ch join ppl using (person_id), d where ch.occurred_at < d.c),
vday as (
  select (v.first_admitted_at at time zone 'Asia/Kolkata')::date dday, count(*) n from vis v group by 1),
vhour as (
  select extract(hour from v.first_admitted_at at time zone 'Asia/Kolkata')::int hr, count(*) n from vis v group by 1)
select jsonb_build_object(
  'as_of', (select as_of from a), 'campaign_id', p_campaign_id,
  'scope', 'People acquired through campaigns (external, attributed to first campaign). Walk-ins excluded.',
  'stages', jsonb_build_array(
     jsonb_build_object('key','identified','label','Identified people','people',(select count(*) from f)),
     jsonb_build_object('key','engaged','label','Downloaded brochure or asked a question','people',(select count(*) from f where br or qu),'optional',true),
     jsonb_build_object('key','form_start','label','Started registration','people',(select count(*) from f where fs)),
     jsonb_build_object('key','registered','label','Registered','people',(select count(*) from f where registered)),
     jsonb_build_object('key','confirmed','label','Still confirmed','people',(select count(*) from f where status = 'confirmed')),
     jsonb_build_object('key','attended','label','Verified visitor','people',(select count(*) from f where attended))),
  'drops', jsonb_build_object(
     'never_started_form', (select count(*) from f where not fs),
     'form_abandoned', (select count(*) from f where fs and not registered),
     'cancelled', (select count(*) from f where status = 'cancelled'),
     'waitlisted', (select count(*) from f where status = 'waitlisted'),
     'never_confirmed', (select count(*) from f where status = 'interested'),
     'confirmed_no_show', (select count(*) from f where status = 'confirmed' and not attended)),
  'signals', (select jsonb_agg(jsonb_build_object('key', k, 'label', label) || j order by k) from sig),
  'speed_to_register', (select jsonb_agg(jsonb_build_object('bucket', b, 'registrants', n, 'attended', att) order by ord) from spd),
  'registration_lead_time', (select jsonb_agg(jsonb_build_object('bucket', b, 'registrants', n, 'attended', att) order by ord) from lead),
  'cancel_lag_days', (select jsonb_agg(jsonb_build_object('days', lag, 'cancellations', n) order by lag) from canc),
  'arrival', jsonb_build_object(
     'first_arrival_by_day', (select jsonb_agg(jsonb_build_object('day', dday, 'visitors', n) order by dday) from vday),
     'came_both_days', (select count(*) from vis where admissions > 1 and
                          (select count(distinct (occurred_at at time zone 'Asia/Kolkata')::date) from chk where chk.person_id = vis.person_id
                             and chk.result = 'admitted' and chk.verification = 'verified') > 1),
     'by_hour', (select jsonb_agg(jsonb_build_object('hour', hr, 'visitors', n) order by hr) from vhour)),
  'gate', jsonb_build_object(
     'denied_scans', (select count(*) from chk where result = 'denied'),
     'pending_unverified_scans', (select count(*) from chk where result = 'pending' or verification = 'unverified'),
     'people_with_failed_scan', (select count(distinct person_id) from chk where result <> 'admitted' or verification <> 'verified'),
     'of_whom_later_admitted', (select count(distinct c1.person_id) from chk c1 where (c1.result <> 'admitted' or c1.verification <> 'verified')
                                  and exists (select 1 from vis where vis.person_id = c1.person_id)))
);
$$;
