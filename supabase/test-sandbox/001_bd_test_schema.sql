-- =====================================================================================
-- BD Management / WhatsApp / EOD — TEST SANDBOX (schema bd_test)
--
-- Isolated test area inside the existing database. It never writes to production tables:
-- orders are COPIED from public.shipments into bd_test.orders (read-only use of production).
-- Everything here is removed with:  supabase/test-sandbox/999_remove_bd_test.sql
-- =====================================================================================

create schema if not exists bd_test;
revoke all on schema bd_test from public, anon, authenticated;

-- ---------- Settings (one row) ----------
create table bd_test.settings (
  id int primary key default 1 check (id = 1),
  warn_days int not null default 3 check (warn_days between 1 and 60),
  critical_days int not null default 5 check (critical_days between 1 and 90),
  eod_time text not null default '18:00',
  timezone text not null default 'Asia/Kolkata',
  working_days text not null default 'Mon-Fri',
  management_employee_ids text[] not null default array['IK039', 'IK005'], -- Nainsi Yadav, Bharat Sikri
  whatsapp_mode text not null default 'dry_run' check (whatsapp_mode in ('dry_run', 'test_number', 'live')),
  test_whatsapp_number text,
  sheet_url text,
  last_refresh_at timestamptz,
  updated_at timestamptz not null default now(),
  check (critical_days > warn_days)
);
insert into bd_test.settings default values;

-- ---------- BD employees ----------
create table bd_test.employees (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null unique check (length(trim(employee_id)) between 1 and 30),
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  email text,
  mobile_number text not null,
  whatsapp_number text not null,
  department text not null default 'BOTH' check (department in ('NPP', 'RARE_DISEASE', 'BOTH')),
  designation text,
  reporting_manager text,
  reporting_manager_whatsapp text,
  joining_date date,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  whatsapp_enabled boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index employees_email_uq on bd_test.employees (lower(email)) where email is not null;

-- ---------- Orders: copy of production shipments + BD ownership ----------
create table bd_test.orders (
  id uuid primary key,                       -- same id as public.shipments.id
  shipment_code text not null unique,
  department public.department not null,
  patient_name text,
  hospital_name text,
  medicine_name text,
  quantity_text text,
  current_stage public.shipment_stage not null,
  previous_stage public.shipment_stage,
  stage_entered_at timestamptz not null,
  last_activity_at timestamptz not null,
  status_text text,
  delivery_date date,
  is_on_hold boolean not null default false,
  legacy_owner text,                         -- free-text owner from production (owner_name)
  bd_owner_id uuid references bd_test.employees (id),
  remarks text,
  next_action text,
  created_at timestamptz not null default now()
);
create index orders_bd_owner_idx on bd_test.orders (bd_owner_id);

create table bd_test.order_updates (
  id bigserial primary key,
  order_id uuid not null references bd_test.orders (id) on delete cascade,
  previous_stage public.shipment_stage,
  new_stage public.shipment_stage not null,
  remarks text,
  next_action text,
  source text not null default 'test_app' check (source in ('test_app', 'production_sync')),
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz not null default now()
);
create index order_updates_order_idx on bd_test.order_updates (order_id, updated_at desc);

create table bd_test.assignment_history (
  id bigserial primary key,
  order_id uuid not null references bd_test.orders (id) on delete cascade,
  previous_bd_id uuid references bd_test.employees (id),
  new_bd_id uuid references bd_test.employees (id),
  reason text,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz not null default now()
);

create table bd_test.import_logs (
  id bigserial primary key,
  file_name text,
  mode text not null,
  total int not null,
  added int not null,
  updated int not null,
  skipped int not null,
  failed int not null,
  errors jsonb not null default '[]',
  imported_by uuid,
  imported_by_name text,
  imported_at timestamptz not null default now()
);

-- ---------- Notification queue + log ----------
create table bd_test.notifications (
  id bigserial primary key,
  kind text not null check (kind in ('status_change', 'delay_critical', 'assignment')),
  order_id uuid references bd_test.orders (id) on delete cascade,
  recipient_employee_id uuid references bd_test.employees (id),
  recipient_name text,
  recipient_whatsapp text,
  message text not null,
  status text not null check (status in ('pending', 'processing', 'sent', 'delivered', 'read', 'failed', 'retry_required', 'dry_run', 'skipped')),
  dedupe_key text not null unique,
  attempts int not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  provider_message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notifications_created_idx on bd_test.notifications (created_at desc);

-- ---------- EOD reports ----------
create table bd_test.eod_reports (
  id bigserial primary key,
  report_date date not null unique,
  generated_at timestamptz not null default now(),
  trigger text not null check (trigger in ('cron', 'manual')),
  kpis jsonb not null,
  row_count int not null,
  sheets_status text not null default 'not_configured',
  dashboard_status text not null default 'ok'
);

create table bd_test.eod_rows (
  report_id bigint not null references bd_test.eod_reports (id) on delete cascade,
  report_date date not null,
  order_id uuid not null,
  shipment_code text not null,
  patient_name text,
  medicine_name text,
  order_type text not null,
  bd_owner_id uuid,
  bd_employee_id text,
  bd_owner_name text,
  current_stage text not null,
  previous_stage text,
  last_updated timestamptz,
  pending_days int,
  remarks text,
  next_action text,
  delay_status text not null,
  updated_today boolean not null,
  delivered_today boolean not null,
  primary key (report_id, order_id)
);

revoke all on all tables in schema bd_test from public, anon, authenticated;
revoke all on all sequences in schema bd_test from public, anon, authenticated;

-- =====================================================================================
-- Internal helpers (schema bd_test, not callable by API roles)
-- =====================================================================================

create or replace function bd_test.ist_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function bd_test.pending_days(p_stage public.shipment_stage, p_entered timestamptz) returns int
language sql stable set search_path = '' as $$
  select case when p_stage in ('Delivered', 'POD received') then null
              else (now() at time zone 'Asia/Kolkata')::date - (p_entered at time zone 'Asia/Kolkata')::date end
$$;

create or replace function bd_test.delay_status(p_stage public.shipment_stage, p_entered timestamptz, p_hold boolean) returns text
language sql stable set search_path = '' as $$
  select case
    when p_stage in ('Delivered', 'POD received') then 'Delivered'
    when p_hold then 'On hold'
    when bd_test.pending_days(p_stage, p_entered) > s.critical_days then 'Critical'
    when bd_test.pending_days(p_stage, p_entered) > s.warn_days then 'Warning'
    else 'On track' end
  from bd_test.settings s where s.id = 1
$$;

create or replace function bd_test.order_type(p public.department) returns text
language sql immutable set search_path = '' as $$ select case when p = 'NPP' then 'NPP' else 'Rare Disease' end $$;

create or replace function bd_test.actor_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select full_name from public.profiles where id = auth.uid()), 'System')
$$;

create or replace function bd_test.assert_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.current_app_role() is distinct from 'admin' then
    raise exception 'Only an administrator can use the BD Management test.' using errcode = '42501';
  end if;
end $$;

create or replace function bd_test.clean_phone(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(regexp_replace(coalesce(p, ''), '[^0-9+]', '', 'g'), '')
$$;

create or replace function bd_test.valid_phone(p text) returns boolean
language sql immutable set search_path = '' as $$ select p ~ '^\+?[0-9]{10,15}$' $$;

-- WhatsApp message text (matches the agreed template; patient shown as given in the order).
create or replace function bd_test.status_message(
  p_owner text, p_patient text, p_code text, p_medicine text, p_type text,
  p_prev text, p_new text, p_by text, p_at timestamptz, p_remarks text, p_next text
) returns text language sql stable set search_path = '' as $$
  select concat_ws(E'\n',
    'IKRIS PHARMA NETWORK', '', 'ORDER STATUS UPDATE', '',
    'Hello ' || coalesce(p_owner, 'Team') || ',', '',
    'The logistics status of your assigned patient order has been updated.', '',
    'Patient Name: ' || coalesce(p_patient, '—'),
    'Order ID: ' || p_code,
    'Medicine: ' || coalesce(p_medicine, '—'),
    'Program: ' || p_type,
    'Previous Status: ' || coalesce(p_prev, '—'),
    'Current Status: ' || p_new,
    'Updated By: ' || coalesce(p_by, 'System'),
    'Updated At: ' || to_char(p_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST',
    'Remarks: ' || coalesce(nullif(p_remarks, ''), '—'),
    'Next Action: ' || coalesce(nullif(p_next, ''), '—'), '',
    'Please review the latest order status in the Ikris Logistics Control Tower.', '',
    'Regards,', 'Ikris Logistics Team.')
$$;

-- Queue a WhatsApp message (dry run until a provider is configured).
create or replace function bd_test.enqueue(
  p_kind text, p_order uuid, p_emp uuid, p_message text, p_dedupe text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  e bd_test.employees;
  s bd_test.settings;
  v_status text;
  v_err text;
  v_to text;
begin
  select * into s from bd_test.settings where id = 1;
  if p_emp is not null then select * into e from bd_test.employees where id = p_emp; end if;
  v_to := case when s.whatsapp_mode = 'test_number' then s.test_whatsapp_number else e.whatsapp_number end;
  if p_emp is null then v_status := 'skipped'; v_err := 'No BD owner assigned to this order';
  elsif e.status <> 'Active' then v_status := 'skipped'; v_err := 'BD owner is inactive';
  elsif not e.whatsapp_enabled then v_status := 'skipped'; v_err := 'WhatsApp notifications switched off for this employee';
  elsif v_to is null or not bd_test.valid_phone(v_to) then v_status := 'skipped'; v_err := 'No valid WhatsApp number';
  elsif s.whatsapp_mode = 'dry_run' then v_status := 'dry_run'; v_err := 'Not sent – WhatsApp provider not configured (dry run)';
  else v_status := 'pending';
  end if;
  insert into bd_test.notifications (kind, order_id, recipient_employee_id, recipient_name, recipient_whatsapp, message, status, dedupe_key, last_error, next_attempt_at)
  values (p_kind, p_order, p_emp, e.full_name, v_to, p_message, v_status, p_dedupe, v_err, case when v_status = 'pending' then now() end)
  on conflict (dedupe_key) do nothing;
end $$;

-- Every stage change -> WhatsApp to the order's BD owner.
create or replace function bd_test.on_order_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o bd_test.orders;
  e bd_test.employees;
begin
  select * into o from bd_test.orders where id = new.order_id;
  if o.bd_owner_id is not null then select * into e from bd_test.employees where id = o.bd_owner_id; end if;
  perform bd_test.enqueue('status_change', o.id, o.bd_owner_id,
    bd_test.status_message(e.full_name, o.patient_name, o.shipment_code, o.medicine_name, bd_test.order_type(o.department),
      new.previous_stage::text, new.new_stage::text, new.updated_by_name, new.updated_at, new.remarks, new.next_action),
    'status:' || new.id);
  return new;
end $$;
create trigger order_updates_notify after insert on bd_test.order_updates for each row execute function bd_test.on_order_update();

-- Critical delays -> owner + management (once per order per stage visit).
create or replace function bd_test.scan_delays() returns int
language plpgsql security definer set search_path = '' as $$
declare
  o record; m record; n int := 0; v_msg text;
begin
  for o in
    select x.*, e.full_name owner_name, bd_test.pending_days(x.current_stage, x.stage_entered_at) pd
    from bd_test.orders x left join bd_test.employees e on e.id = x.bd_owner_id
    where bd_test.delay_status(x.current_stage, x.stage_entered_at, x.is_on_hold) = 'Critical'
  loop
    v_msg := concat_ws(E'\n', 'IKRIS PHARMA NETWORK', '', 'CRITICAL DELAY ALERT', '',
      'Order ID: ' || o.shipment_code,
      'Patient: ' || coalesce(o.patient_name, '—'),
      'Medicine: ' || coalesce(o.medicine_name, '—'),
      'Program: ' || bd_test.order_type(o.department),
      'BD Owner: ' || coalesce(o.owner_name, 'Not assigned'),
      'Current Stage: ' || o.current_stage,
      'Pending for: ' || o.pd || ' days',
      'Delay Reason: ' || coalesce(nullif(o.remarks, ''), nullif(o.status_text, ''), '—'),
      'Next Action: ' || coalesce(nullif(o.next_action, ''), '—'), '',
      'Please act on this order today.', '', 'Ikris Logistics Team.');
    if o.bd_owner_id is not null then
      perform bd_test.enqueue('delay_critical', o.id, o.bd_owner_id, v_msg, 'delay:' || o.id || ':' || o.current_stage || ':' || extract(epoch from o.stage_entered_at)::bigint || ':' || o.bd_owner_id);
      n := n + 1;
    end if;
    for m in select e.id from bd_test.employees e join bd_test.settings s on s.id = 1 where e.employee_id = any (s.management_employee_ids) and e.id is distinct from o.bd_owner_id loop
      perform bd_test.enqueue('delay_critical', o.id, m.id, v_msg, 'delay:' || o.id || ':' || o.current_stage || ':' || extract(epoch from o.stage_entered_at)::bigint || ':' || m.id);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

-- Copy / refresh orders from production (reads public.shipments only; never writes it).
-- Stage changes seen in production become order_updates here, which fire the (dry-run) notifications.
create or replace function bd_test.refresh_from_production() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_new int; v_changed int; first_run boolean;
begin
  first_run := not exists (select 1 from bd_test.orders);
  with ins as (
    insert into bd_test.orders (id, shipment_code, department, patient_name, hospital_name, medicine_name, quantity_text,
      current_stage, stage_entered_at, last_activity_at, status_text, delivery_date, is_on_hold, legacy_owner)
    select s.id, s.shipment_code, s.department, s.patient_name, s.hospital_name, s.medicine_name, s.quantity_text,
      s.current_stage, s.stage_entered_at, s.last_activity_at, s.status_text, s.delivery_date, s.is_on_hold, s.owner_name
    from public.shipments s
    where s.archived_at is null and not exists (select 1 from bd_test.orders o where o.id = s.id)
    returning 1)
  select count(*) into v_new from ins;

  with ch as (
    select o.id, o.current_stage old_stage, s.current_stage new_stage, s.stage_entered_at, s.status_text
    from bd_test.orders o join public.shipments s on s.id = o.id
    where s.current_stage <> o.current_stage),
  upd as (
    update bd_test.orders o set previous_stage = ch.old_stage, current_stage = ch.new_stage, stage_entered_at = ch.stage_entered_at
    from ch where o.id = ch.id returning o.id, ch.old_stage, ch.new_stage, ch.status_text),
  log as (
    insert into bd_test.order_updates (order_id, previous_stage, new_stage, remarks, source, updated_by_name)
    select id, old_stage, new_stage, status_text, 'production_sync', 'Production (sheet/app)' from upd returning 1)
  select count(*) into v_changed from log;

  update bd_test.orders o set last_activity_at = s.last_activity_at, status_text = s.status_text, delivery_date = s.delivery_date,
    is_on_hold = s.is_on_hold, patient_name = s.patient_name, hospital_name = s.hospital_name, medicine_name = s.medicine_name,
    quantity_text = s.quantity_text, legacy_owner = s.owner_name
  from public.shipments s where s.id = o.id;

  update bd_test.settings set last_refresh_at = now() where id = 1;
  return jsonb_build_object('new_orders', v_new, 'stage_changes', v_changed, 'first_run', first_run);
end $$;

-- EOD report: idempotent per IST date; cron runs skip Saturday/Sunday.
create or replace function bd_test.generate_eod(p_date date, p_trigger text, p_force boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d date := coalesce(p_date, bd_test.ist_today());
  v_id bigint;
  v_kpis jsonb;
  v_rows int;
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
     or exists (select 1 from bd_test.order_updates u where u.order_id = o.id and (u.updated_at at time zone 'Asia/Kolkata')::date = d)
     or o.current_stage = 'Delivered';                                         -- awaiting POD
  get diagnostics v_rows = row_count;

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
    'awaiting_pod', count(*) filter (where current_stage = 'Delivered'),
    'no_bd_owner', count(*) filter (where bd_owner_id is null and current_stage not in ('Delivered', 'POD received')))
  into v_kpis from bd_test.eod_rows where report_id = v_id;

  update bd_test.eod_reports set kpis = v_kpis, row_count = v_rows where id = v_id;
  return jsonb_build_object('report_id', v_id, 'date', d, 'rows', v_rows, 'kpis', v_kpis);
end $$;
