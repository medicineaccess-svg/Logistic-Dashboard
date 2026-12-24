-- Removes the whole BD Management test sandbox. Production tables are not touched.
select cron.unschedule(jobname) from cron.job where jobname like 'bdt-%';
drop function if exists public.bdt_snapshot(), public.bdt_eod_rows(bigint), public.bdt_save_employee(jsonb, uuid),
  public.bdt_set_employee_status(uuid, text, uuid), public.bdt_import_employees(jsonb, text, text, boolean),
  public.bdt_assign_orders(uuid[], uuid, text), public.bdt_update_stage(uuid, public.shipment_stage, text, text),
  public.bdt_save_settings(jsonb), public.bdt_run(text, date), public.bdt_notification_message(bigint),
  public.bdt_webhook_event(text, jsonb, text);
-- Also delete the Edge Function 'bdt-whatsapp-webhook' in Supabase (Edge Functions → bdt-whatsapp-webhook → Delete).
drop schema if exists bd_test cascade;
-- pg_cron is left installed (harmless). Remove with: drop extension pg_cron;
