insert into public.settings (key,value,label,description,kind) values
('show_up_rate_confirmed',0.70,'Show-up rate of confirmed registrants','Used only for pre-event visitor projections. Assumption for a free college fest; replace with actuals once the event starts.','assumption'),
('expected_walk_ins',100,'Expected walk-in visitors','Unregistered visitors expected at the gate (projection only).','assumption'),
('venue_capacity_unique',2600,'Venue capacity (unique visitors, 2 days)','Hard cap applied to projected visitors. Simulated; the dataset has a waitlist but no explicit capacity.','assumption'),
('response_exponent',0.70,'Budget response exponent','Scenario planner: visitors scale with (new budget / current budget)^exponent. <1 means diminishing returns.','assumption'),
('scale_cpv_index_max',0.80,'Scale if cost/visitor index <=','Campaign cost per verified visitor divided by portfolio cost per attributed visitor.','threshold'),
('stop_cpv_index_min',2.00,'Stop if cost/visitor index >=','Combined with show-up below the floor => stop / cut budget.','threshold'),
('show_up_floor',0.60,'Show-up floor (visitors / registrants)','Below this, fix commitment and reminders before adding budget.','threshold'),
('min_registrants_for_decision',50,'Minimum registrants before deciding','Below this a campaign stays in test mode.','threshold');
insert into public.tasks (title,description,campaign_id,owner_id,due_date,status,priority,source,kpi,created_at) values
('Reminder ladder for Paid Social & Creator registrants','D-7 / D-2 / D-1 WhatsApp + email with QR pass and "add to calendar".','C02','T04','2025-04-05','in_progress','high','manual','Show-up >= 65%','2025-03-15T10:00:00+05:30'),
('Move Creator Partners to pay-per-verified-attendee','Unique QR code per creator; pay only on verified gate scans.','C03','T05','2025-03-22','todo','high','manual','Cost per visitor <= INR 150','2025-03-15T10:05:00+05:30'),
('Bring-3-friends fast-lane for referrers','Referrer gets fast-lane entry when 3 invited friends register.','C05','T06','2025-03-20','todo','high','manual','Referral registrants +25%','2025-03-15T10:10:00+05:30'),
('Sign 10 more college clubs for group registration','Groups of 10+ get a reserved zone and one organiser pass.','C04','T03','2025-03-28','in_progress','medium','manual','+150 registrants','2025-03-15T10:15:00+05:30'),
('Retarget form-starters, exclude out-of-city audiences','Paid Social retargeting of identified form-starts who did not register.','C02','T04','2025-03-18','done','medium','manual','Identified -> registrant >= 75%','2025-03-10T10:00:00+05:30'),
('Ambassador leaderboard with weekly payout on verified registrations',null,'C01','T03','2025-03-25','todo','medium','manual','Ambassador registrants +20%','2025-03-15T10:20:00+05:30'),
('Cap nurture emails at 3 per person for Community Groups','Keep opt-outs below 5% of identified people.','C07','T05','2025-03-12','done','low','manual','Opt-out rate < 5%','2025-03-01T10:00:00+05:30'),
('Release waitlist seats 48h before the event','Text the 88 waitlisted registrants when cancellations free capacity.',null,'T01','2025-04-10','todo','medium','manual','Waitlist -> confirmed >= 50%','2025-03-20T10:00:00+05:30');
insert into public.decisions (campaign_id,decision,rationale,budget_delta_inr,source,created_at) values
('C03','change','Revised plan: creator content drives clicks but only ~half of registrants show up; tie payment to verified attendance before adding budget.',0,'manual','2025-03-15T11:00:00+05:30'),
('C05','scale','Referrals have the lowest cost per registrant; shift INR 5,000 from Paid Social into referral rewards.',5000,'manual','2025-03-15T11:05:00+05:30'),
('C02','change','Paid Social volume is high but show-up is weak; launch reminder ladder and hold budget flat.',-5000,'manual','2025-03-15T11:10:00+05:30');
