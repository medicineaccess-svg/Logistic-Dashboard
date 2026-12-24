-- Supabase Cron (pg_cron) jobs for the BD test. Times are UTC: 12:30 UTC = 6:00 PM IST.
create extension if not exists pg_cron;
select cron.schedule('bdt-refresh-from-production', '*/15 * * * *', $$select bd_test.refresh_from_production()$$);
select cron.schedule('bdt-delay-scan', '5 * * * *', $$select bd_test.scan_delays()$$);
select cron.schedule('bdt-eod-report', '30 12 * * 1-5', $$select bd_test.generate_eod(null, 'cron', false)$$);
