-- Refresh only passes on stage changes made in PRODUCTION since the last refresh, so stage changes
-- made in the test app are not undone. (Applied after 001/002.)
alter table bd_test.orders add column if not exists prod_stage public.shipment_stage;
update bd_test.orders o set prod_stage = s.current_stage from public.shipments s where s.id = o.id and o.prod_stage is null;
update bd_test.orders set prod_stage = current_stage where prod_stage is null;
alter table bd_test.orders alter column prod_stage set not null;

create or replace function bd_test.refresh_from_production() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_new int; v_changed int; first_run boolean;
begin
  first_run := not exists (select 1 from bd_test.orders);
  with ins as (
    insert into bd_test.orders (id, shipment_code, department, patient_name, hospital_name, medicine_name, quantity_text,
      current_stage, prod_stage, stage_entered_at, last_activity_at, status_text, delivery_date, is_on_hold, legacy_owner)
    select s.id, s.shipment_code, s.department, s.patient_name, s.hospital_name, s.medicine_name, s.quantity_text,
      s.current_stage, s.current_stage, s.stage_entered_at, s.last_activity_at, s.status_text, s.delivery_date, s.is_on_hold, s.owner_name
    from public.shipments s
    where s.archived_at is null and not exists (select 1 from bd_test.orders o where o.id = s.id)
    returning 1)
  select count(*) into v_new from ins;

  with ch as (
    select o.id, o.current_stage old_stage, s.current_stage new_stage, s.stage_entered_at, s.status_text
    from bd_test.orders o join public.shipments s on s.id = o.id
    where s.current_stage <> o.prod_stage),
  upd as (
    update bd_test.orders o set previous_stage = ch.old_stage, current_stage = ch.new_stage, prod_stage = ch.new_stage, stage_entered_at = ch.stage_entered_at
    from ch where o.id = ch.id returning o.id, ch.old_stage, ch.new_stage, ch.status_text),
  log as (
    insert into bd_test.order_updates (order_id, previous_stage, new_stage, remarks, source, updated_by_name)
    select id, old_stage, new_stage, status_text, 'production_sync', 'Production (sheet/app)' from upd where old_stage <> new_stage returning 1)
  select count(*) into v_changed from log;

  update bd_test.orders o set last_activity_at = greatest(o.last_activity_at, s.last_activity_at), status_text = s.status_text,
    delivery_date = coalesce(o.delivery_date, s.delivery_date), is_on_hold = s.is_on_hold, patient_name = s.patient_name,
    hospital_name = s.hospital_name, medicine_name = s.medicine_name, quantity_text = s.quantity_text, legacy_owner = s.owner_name
  from public.shipments s where s.id = o.id;

  update bd_test.settings set last_refresh_at = now() where id = 1;
  return jsonb_build_object('new_orders', v_new, 'stage_changes', v_changed, 'first_run', first_run);
end $$;
revoke all on function bd_test.refresh_from_production() from public, anon, authenticated;
