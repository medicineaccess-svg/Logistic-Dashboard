-- v2 (applied after 001-004):
--  * EOD patient list = every active order + orders delivered/updated that day; "Awaiting POD" is a count only.
--  * Screen snapshot no longer carries full WhatsApp text; public.bdt_notification_message(id) returns one message.
-- The live definitions can be re-exported with:
--   select pg_get_functiondef('bd_test.generate_eod(date,text,boolean)'::regprocedure);
--   select pg_get_functiondef('public.bdt_snapshot()'::regprocedure);
--   select pg_get_functiondef('public.bdt_notification_message(bigint)'::regprocedure);

create or replace function public.bdt_notification_message(p_id bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform bd_test.assert_admin();
  return (select message from bd_test.notifications where id = p_id);
end $$;
revoke all on function public.bdt_notification_message(bigint) from public, anon;
grant execute on function public.bdt_notification_message(bigint) to authenticated;

create or replace function bd_test.generate_eod(p_date date, p_trigger text, p_force boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d date := coalesce(p_date, bd_test.ist_today());
  v_id bigint;
  v_kpis jsonb;
  v_rows int;
  v_pod int;
begin
  if p_trigger = 'cron' and extract(isodow from d) in (6, 7) then
    return jsonb_build_object('skipped', 'weekend', 'date', d);
  end if;
  perform pg_advisory_xact_lock(hashtext('bd_test.eod:' || d));
  select id into v_id from bd_test.eod_reports where report_date = d;
  if v_id is not null and not p_force then
    return jsonb_build_object('skipped', 'already_generated', 'date', d, 'report_id', v_id);
  end if;
  if v_id is not null then delete from bd_test.eod_reports where id = v_id; end if;

  insert into bd_test.eod_reports (report_date, trigger, kpis, row_count, sheets_status)
  values (d, p_trigger, '{}', 0, case when (select sheet_url from bd_test.settings where id = 1) is null then 'not_configured' else 'pending' end)
  returning id into v_id;

  insert into bd_test.eod_rows (report_id, report_date, order_id, shipment_code, patient_name, medicine_name, order_type, bd_owner_id,
    bd_employee_id, bd_owner_name, current_stage, previous_stage, last_updated, pending_days, remarks, next_action, delay_status,
    updated_today, delivered_today)
  select v_id, d, o.id, o.shipment_code, o.patient_name, o.medicine_name, bd_test.order_type(o.department), o.bd_owner_id,
    e.employee_id, e.full_name, o.current_stage::text, o.previous_stage::text, o.last_activity_at,
    bd_test.pending_days(o.current_stage, o.stage_entered_at), coalesce(o.remarks, o.status_text), o.next_action,
    bd_test.delay_status(o.current_stage, o.stage_entered_at, o.is_on_hold),
    (o.last_activity_at at time zone 'Asia/Kolkata')::date = d
      or exists (select 1 from bd_test.order_updates u where u.order_id = o.id and (u.updated_at at time zone 'Asia/Kolkata')::date = d),
    coalesce(o.delivery_date = d, false)
      or exists (select 1 from bd_test.order_updates u where u.order_id = o.id and u.new_stage = 'Delivered' and (u.updated_at at time zone 'Asia/Kolkata')::date = d)
  from bd_test.orders o left join bd_test.employees e on e.id = o.bd_owner_id
  where o.current_stage not in ('Delivered', 'POD received')                    -- every active order, updated today or not
     or o.delivery_date = d                                                    -- plus today's deliveries
     or (o.last_activity_at at time zone 'Asia/Kolkata')::date = d
     or exists (select 1 from bd_test.order_updates u where u.order_id = o.id and (u.updated_at at time zone 'Asia/Kolkata')::date = d);                                         -- awaiting POD
  get diagnostics v_rows = row_count;

  select count(*) into v_pod from bd_test.orders where current_stage = 'Delivered';

  select jsonb_build_object(
    'total_active', count(*) filter (where current_stage not in ('Delivered', 'POD received')),
    'npp_active', count(*) filter (where current_stage not in ('Delivered', 'POD received') and order_type = 'NPP'),
    'rare_active', count(*) filter (where current_stage not in ('Delivered', 'POD received') and order_type = 'Rare Disease'),
    'updated_today', count(*) filter (where updated_today),
    'delivered_today', count(*) filter (where delivered_today),
    'pending', count(*) filter (where current_stage not in ('Delivered', 'POD received') and delay_status <> 'On hold'),
    'delayed', count(*) filter (where delay_status in ('Warning', 'Critical')),
    'critical', count(*) filter (where delay_status = 'Critical'),
    'awaiting_import_permit', count(*) filter (where current_stage in ('Inquiry', 'Payment received')),
    'in_customs', count(*) filter (where current_stage = 'In customs'),
    'awaiting_clearance', count(*) filter (where current_stage = 'Shipped'),
    'awaiting_pod', v_pod,
    'no_bd_owner', count(*) filter (where bd_owner_id is null and current_stage not in ('Delivered', 'POD received')))
  into v_kpis from bd_test.eod_rows where report_id = v_id;

  update bd_test.eod_reports set kpis = v_kpis, row_count = v_rows where id = v_id;
  return jsonb_build_object('report_id', v_id, 'date', d, 'rows', v_rows, 'kpis', v_kpis);
end $$;
revoke all on function bd_test.generate_eod(date, text, boolean) from public, anon, authenticated;

create or replace function public.bdt_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; t date := bd_test.ist_today();
begin
  perform bd_test.assert_admin();
  select jsonb_build_object(
    'today', t,
    'settings', (select to_jsonb(s) from bd_test.settings s where id = 1),
    'employees', coalesce((select jsonb_agg(x order by x.full_name) from (
        select e.*, count(o.id) total_orders,
          count(o.id) filter (where o.current_stage not in ('Delivered', 'POD received')) active_orders,
          count(o.id) filter (where o.current_stage in ('Delivered', 'POD received')) delivered_orders,
          count(o.id) filter (where bd_test.delay_status(o.current_stage, o.stage_entered_at, o.is_on_hold) in ('Warning', 'Critical')) delayed_orders,
          count(o.id) filter (where (o.last_activity_at at time zone 'Asia/Kolkata')::date = t) updated_today
        from bd_test.employees e left join bd_test.orders o on o.bd_owner_id = e.id group by e.id) x), '[]'),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'code', o.shipment_code, 'dept', o.department, 'type', bd_test.order_type(o.department),
        'patient', o.patient_name, 'hospital', o.hospital_name, 'medicine', o.medicine_name, 'qty', o.quantity_text,
        'stage', o.current_stage, 'prev', o.previous_stage, 'entered', o.stage_entered_at, 'updated', o.last_activity_at,
        'note', left(o.status_text, 160), 'remarks', o.remarks, 'next', o.next_action, 'hold', o.is_on_hold, 'delivered_on', o.delivery_date,
        'legacy_owner', o.legacy_owner, 'bd_id', o.bd_owner_id, 'bd_name', e.full_name, 'bd_emp', e.employee_id,
        'pending', bd_test.pending_days(o.current_stage, o.stage_entered_at),
        'delay', bd_test.delay_status(o.current_stage, o.stage_entered_at, o.is_on_hold)) order by o.shipment_code desc)
      from bd_test.orders o left join bd_test.employees e on e.id = o.bd_owner_id), '[]'),
    'history', coalesce((select jsonb_agg(x order by x.changed_at desc) from (
        select h.id, h.order_id, h.reason, h.changed_by_name, h.changed_at, o.shipment_code, pe.full_name prev_name, ne.full_name new_name
        from bd_test.assignment_history h join bd_test.orders o on o.id = h.order_id
        left join bd_test.employees pe on pe.id = h.previous_bd_id left join bd_test.employees ne on ne.id = h.new_bd_id
        order by h.changed_at desc limit 500) x), '[]'),
    'updates', coalesce((select jsonb_agg(x order by x.updated_at desc) from (
        select u.id, u.order_id, u.previous_stage, u.new_stage, left(u.remarks, 160) remarks, u.next_action, u.source, u.updated_by_name, u.updated_at, o.shipment_code
        from bd_test.order_updates u join bd_test.orders o on o.id = u.order_id
        order by u.updated_at desc limit 300) x), '[]'),
    'notifications', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select n.id, n.kind, n.order_id, n.recipient_employee_id, n.recipient_name, n.recipient_whatsapp, n.status, n.attempts,
          n.last_error, n.provider_message_id, n.created_at, n.updated_at, o.shipment_code
        from bd_test.notifications n left join bd_test.orders o on o.id = n.order_id
        order by n.created_at desc limit 500) x), '[]'),
    'notification_counts', (select jsonb_object_agg(status, c) from (select status, count(*) c from bd_test.notifications group by status) z),
    'imports', coalesce((select jsonb_agg(x order by x.imported_at desc) from (select * from bd_test.import_logs order by imported_at desc limit 50) x), '[]'),
    'eod_reports', coalesce((select jsonb_agg(x order by x.report_date desc) from (select * from bd_test.eod_reports order by report_date desc limit 120) x), '[]')
  ) into r;
  return r;
end $$;
revoke all on function public.bdt_snapshot() from public, anon;
grant execute on function public.bdt_snapshot() to authenticated;
