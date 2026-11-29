-- Diagnostics v2: phase-aware rules.
-- Before anyone has attended (pre-event), show-up is unknowable, so the rules
-- judge cost per REGISTRANT and the share of registrants still confirmed.
-- After admissions exist, they judge cost per VERIFIED VISITOR and show-up.
-- The bottleneck is only named when a stage is >10% worse than portfolio.
insert into public.settings (key,value,label,description,kind) values
('confirmed_floor',0.85,'Pre-event floor: share still confirmed','Before the event, a campaign whose registrants are less than this share still confirmed is flagged to fix.','threshold')
on conflict (key) do nothing;

drop function if exists public.campaign_diagnostics(date);
create or replace function public.campaign_diagnostics(p_as_of date default null)
returns table (campaign_id text, campaign_name text, owner_name text, registrants bigint, verified_visitors bigint, spend_inr bigint,
               cost_per_visitor numeric, cpv_index numeric, show_up_rate numeric,
               ctr_index numeric, identified_to_registrant_index numeric, show_up_index numeric,
               bottleneck_stage text, recommendation text, reason text, basis text)
language sql stable as $$
  with m as (select * from public.campaign_metrics(p_as_of)),
  tot as (select sum(spend_inr)::numeric sp, sum(verified_visitors)::numeric vis, sum(registrants)::numeric regs, sum(confirmed)::numeric conf,
                 sum(identified_people)::numeric ppl, sum(clicks)::numeric clk, sum(impressions)::numeric imp from m),
  p as (select tot.vis > 0 as post,
               tot.sp / nullif(tot.vis,0) cpv, tot.sp / nullif(tot.regs,0) cpr,
               tot.vis / nullif(tot.regs,0) show, tot.conf / nullif(tot.regs,0) conf,
               tot.regs / nullif(tot.ppl,0) i2r, tot.clk / nullif(tot.imp,0) ctr from tot),
  s as (select
          public.setting('scale_cpv_index_max', 0.8)  scale_max,
          public.setting('stop_cpv_index_min', 2.0)   stop_min,
          public.setting('show_up_floor', 0.60)       show_floor,
          public.setting('confirmed_floor', 0.85)     conf_floor,
          public.setting('min_registrants_for_decision', 50) min_n),
  x as (
    select m.*, p.post,
           round(case when p.post then m.cost_per_visitor / nullif(p.cpv,0) else m.cost_per_registrant / nullif(p.cpr,0) end, 2) cost_idx,
           case when p.post then m.show_up_rate else m.registrant_to_confirmed end as commit_rate,
           round(m.ctr / nullif(p.ctr,0), 2) ctr_idx,
           round(m.identified_to_registrant / nullif(p.i2r,0), 2) i2r_idx,
           round(case when p.post then m.show_up_rate / nullif(p.show,0) else m.registrant_to_confirmed / nullif(p.conf,0) end, 2) commit_idx
    from m, p),
  y as (
    select x.*, s.*,
           case when x.post then s.show_floor else s.conf_floor end as floor_v,
           least(coalesce(x.ctr_idx,9), coalesce(x.i2r_idx,9), coalesce(x.commit_idx,9)) as worst
    from x, s)
  select y.campaign_id, y.campaign_name, y.owner_name, y.registrants, y.verified_visitors, y.spend_inr,
         y.cost_per_visitor, y.cost_idx, y.show_up_rate, y.ctr_idx, y.i2r_idx, y.commit_idx,
         case when y.worst >= 0.9 then 'none (every stage within 10% of portfolio or better)'
              when y.worst = coalesce(y.commit_idx,9) then case when y.post then 'registration -> attendance (no-shows)' else 'registration -> staying confirmed' end
              when y.worst = coalesce(y.i2r_idx,9) then 'interest -> registration'
              else 'impression -> click' end,
         case
           when y.registrants < y.min_n then 'test'
           when y.cost_idx >= y.stop_min and y.commit_rate < y.floor_v then 'stop'
           when y.commit_rate < y.floor_v then 'change'
           when y.cost_idx <= y.scale_max then 'scale'
           else 'keep' end,
         case
           when y.registrants < y.min_n then format('Only %s registrants (< %s): not enough evidence; keep testing.', y.registrants, y.min_n)
           when y.post and y.cost_idx >= y.stop_min and y.commit_rate < y.floor_v then
             format('Cost per visitor INR %s is %sx portfolio and show-up %s%% is below the %s%% floor.', y.cost_per_visitor, y.cost_idx, round(y.commit_rate*100), round(y.floor_v*100))
           when y.post and y.commit_rate < y.floor_v then
             format('Show-up %s%% is below the %s%% floor; fix reminders/commitment before adding budget.', round(y.commit_rate*100), round(y.floor_v*100))
           when y.post and y.cost_idx <= y.scale_max then
             format('Cost per visitor INR %s is %sx portfolio (<= %s) with healthy show-up %s%%.', y.cost_per_visitor, y.cost_idx, y.scale_max, round(y.commit_rate*100))
           when y.post then format('Cost per visitor INR %s (%sx portfolio) is within the keep band.', y.cost_per_visitor, y.cost_idx)
           when y.cost_idx >= y.stop_min and y.commit_rate < y.floor_v then
             format('Pre-event: cost per registrant INR %s is %sx portfolio and only %s%% of registrants are still confirmed (floor %s%%).', round(y.spend_inr::numeric / nullif(y.registrants,0)), y.cost_idx, round(y.commit_rate*100), round(y.floor_v*100))
           when y.commit_rate < y.floor_v then
             format('Pre-event: only %s%% of registrants are still confirmed (floor %s%%); tighten commitment before adding budget.', round(y.commit_rate*100), round(y.floor_v*100))
           when y.cost_idx <= y.scale_max then
             format('Pre-event: cost per registrant INR %s is %sx portfolio (<= %s) and %s%% are still confirmed.', round(y.spend_inr::numeric / nullif(y.registrants,0)), y.cost_idx, y.scale_max, round(y.commit_rate*100))
           else format('Pre-event: cost per registrant INR %s (%sx portfolio) is within the keep band.', round(y.spend_inr::numeric / nullif(y.registrants,0)), y.cost_idx) end,
         case when y.post then 'post-event: cost per verified visitor + show-up' else 'pre-event: cost per registrant + share still confirmed' end
  from y order by y.cost_idx nulls last;
$$;
