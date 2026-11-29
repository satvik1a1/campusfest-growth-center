-- Applied AFTER the initial data load so the import itself is not logged.
-- Change-log triggers on every editable source/management table
create trigger log_campaigns after insert or update or delete on public.campaigns for each row execute function public.tg_change_log('campaign_id');
create trigger log_daily after insert or update or delete on public.daily_marketing for each row execute function public.tg_change_log('activity_id');
create trigger log_people after insert or update or delete on public.people for each row execute function public.tg_change_log('person_id');
create trigger log_regs after insert or update or delete on public.registrations for each row execute function public.tg_change_log('registration_id');
create trigger log_hist after insert or update or delete on public.registration_history for each row execute function public.tg_change_log('history_id');
create trigger log_checkins after insert or update or delete on public.checkins for each row execute function public.tg_change_log('event_id');
create trigger log_targets after insert or update or delete on public.targets for each row execute function public.tg_change_log('target_version');
create trigger log_settings after insert or update or delete on public.settings for each row execute function public.tg_change_log('key');
create trigger log_tasks after insert or update or delete on public.tasks for each row execute function public.tg_change_log('id');
create trigger log_decisions after insert or update or delete on public.decisions for each row execute function public.tg_change_log('id');
