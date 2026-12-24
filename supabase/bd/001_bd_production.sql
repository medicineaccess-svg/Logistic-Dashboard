-- PRODUCTION: BD Management, Management Reporting and WhatsApp notifications (schema bd, admin-only bd_* RPCs).
-- Ported from the bd_test sandbox (supabase/test-sandbox). Orders mirror public.shipments (refresh every 5 min);
-- stage changes made in BD Management go through public.update_shipment_stage, so production stays the source of truth.

-- =====================================================================================

create schema if not exists bd;
revoke all on schema bd from public, anon, authenticated;

-- ---------- Settings (one row) ----------
create table bd.settings (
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
insert into bd.settings default values;

-- ---------- BD employees ----------
create table bd.employees (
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
create unique index employees_email_uq on bd.employees (lower(email)) where email is not null;

-- ---------- Orders: copy of production shipments + BD ownership ----------
create table bd.orders (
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
  bd_owner_id uuid references bd.employees (id),
  remarks text,
  next_action text,
  created_at timestamptz not null default now()
);
create index orders_bd_owner_idx on bd.orders (bd_owner_id);

create table bd.order_updates (
  id bigserial primary key,
  order_id uuid not null references bd.orders (id) on delete cascade,
  previous_stage public.shipment_stage,
  new_stage public.shipment_stage not null,
  remarks text,
  next_action text,
  source text not null default 'app' check (source in ('app', 'production_sync')),
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz not null default now()
);
create index order_updates_order_idx on bd.order_updates (order_id, updated_at desc);

create table bd.assignment_history (
  id bigserial primary key,
  order_id uuid not null references bd.orders (id) on delete cascade,
  previous_bd_id uuid references bd.employees (id),
  new_bd_id uuid references bd.employees (id),
  reason text,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz not null default now()
);

create table bd.import_logs (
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
create table bd.notifications (
  id bigserial primary key,
  kind text not null check (kind in ('status_change', 'delay_critical', 'assignment')),
  order_id uuid references bd.orders (id) on delete cascade,
  recipient_employee_id uuid references bd.employees (id),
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
create index notifications_created_idx on bd.notifications (created_at desc);

-- ---------- EOD reports ----------
create table bd.eod_reports (
  id bigserial primary key,
  report_date date not null unique,
  generated_at timestamptz not null default now(),
  trigger text not null check (trigger in ('cron', 'manual')),
  kpis jsonb not null,
  row_count int not null,
  sheets_status text not null default 'not_configured',
  dashboard_status text not null default 'ok'
);

create table bd.eod_rows (
  report_id bigint not null references bd.eod_reports (id) on delete cascade,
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

revoke all on all tables in schema bd from public, anon, authenticated;
revoke all on all sequences in schema bd from public, anon, authenticated;

alter table bd.orders add column if not exists prod_stage public.shipment_stage;
alter table bd.orders alter column prod_stage set not null;
alter table bd.settings add column if not exists webhook_token text not null default encode(extensions.gen_random_bytes(24), 'hex');
create table if not exists bd.webhook_events (
  id bigserial primary key,
  received_at timestamptz not null default now(),
  event text,
  provider_message_id text,
  status text,
  matched_notification_id bigint references bd.notifications (id) on delete set null,
  signature text,
  payload jsonb not null
);
revoke all on bd.webhook_events from public, anon, authenticated;
alter table bd.settings
  add column if not exists wa_api_url text not null default 'https://mdyniigwwhupdnxwtnvo.supabase.co/functions/v1/integrations',
  add column if not exists wa_integration text not null default 'whatsapp',
  add column if not exists wa_phone_number_id text,
  add column if not exists wa_send_mode text not null default 'template' check (wa_send_mode in ('text','template')),
  add column if not exists wa_template_name text default 'logistics_order_status_update',
  add column if not exists wa_template_lang text not null default 'en',
  add column if not exists wa_template_integration text not null default 'wa_templates_send',
  add column if not exists test_hourly_cap int not null default 20,
  add column if not exists live_hourly_cap int not null default 300,
  add column if not exists test_npp_only boolean not null default false,
  add column if not exists delay_alerts_live boolean not null default false,
  add column if not exists sender_token text not null default encode(extensions.gen_random_bytes(24),'hex');
alter table bd.notifications add column if not exists template_vars jsonb;
alter table bd.notifications drop constraint if exists notifications_kind_check;
alter table bd.notifications add constraint notifications_kind_check check (kind in ('status_change','delay_critical','assignment','daily_summary'));

CREATE OR REPLACE FUNCTION bd.actor_name()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select full_name from public.profiles where id = auth.uid()), 'System')
$function$;

CREATE OR REPLACE FUNCTION bd.assert_admin()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or private.current_app_role() is distinct from 'admin' then
    raise exception 'Only an administrator can use BD Management.' using errcode = '42501';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION bd.clean_phone(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select nullif(regexp_replace(coalesce(p, ''), '[^0-9+]', '', 'g'), '')
$function$;

CREATE OR REPLACE FUNCTION bd.delay_status(p_stage shipment_stage, p_entered timestamp with time zone, p_hold boolean)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case
    when p_stage in ('Delivered', 'POD received') then 'Delivered'
    when p_hold then 'On hold'
    when bd.pending_days(p_stage, p_entered) > s.critical_days then 'Critical'
    when bd.pending_days(p_stage, p_entered) > s.warn_days then 'Warning'
    else 'On track' end
  from bd.settings s where s.id = 1
$function$;

CREATE OR REPLACE FUNCTION bd.enqueue(p_kind text, p_order uuid, p_emp uuid, p_message text, p_dedupe text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e bd.employees;
  s bd.settings;
  o bd.orders;
  v_status text;
  v_err text;
  v_to text;
begin
  select * into s from bd.settings where id = 1;
  if p_emp is not null then select * into e from bd.employees where id = p_emp; end if;
  if p_order is not null then select * into o from bd.orders where id = p_order; end if;
  v_to := case when s.whatsapp_mode = 'test_number' then s.test_whatsapp_number else e.whatsapp_number end;
  if p_emp is null then v_status := 'skipped'; v_err := 'No BD owner assigned to this order';
  elsif e.status <> 'Active' then v_status := 'skipped'; v_err := 'BD owner is inactive';
  elsif not e.whatsapp_enabled then v_status := 'skipped'; v_err := 'WhatsApp notifications switched off for this employee';
  elsif v_to is null or not bd.valid_phone(v_to) then v_status := 'skipped'; v_err := 'No valid WhatsApp number';
  elsif s.whatsapp_mode = 'dry_run' then v_status := 'dry_run'; v_err := 'Not sent – WhatsApp provider not configured (dry run)';
  elsif s.whatsapp_mode = 'test_number' and p_kind <> 'status_change' then v_status := 'dry_run'; v_err := 'Test mode: delay alerts are not sent';
  elsif s.whatsapp_mode = 'test_number' and s.test_npp_only and o.department is distinct from 'NPP' then v_status := 'dry_run'; v_err := 'Test mode: only NPP orders are sent';
  else v_status := 'pending';
  end if;
  insert into bd.notifications (kind, order_id, recipient_employee_id, recipient_name, recipient_whatsapp, message, status, dedupe_key, last_error, next_attempt_at)
  values (p_kind, p_order, p_emp,
          case when s.whatsapp_mode = 'test_number' and v_status = 'pending' then coalesce(e.full_name, '') || ' → TEST NUMBER' else e.full_name end,
          v_to,
          case when s.whatsapp_mode = 'test_number' then '[TEST – would go to ' || coalesce(e.full_name, 'BD owner') || E']\n\n' || p_message else p_message end,
          v_status, p_dedupe, v_err, case when v_status = 'pending' then now() end)
  on conflict (dedupe_key) do nothing;
end $function$;

CREATE OR REPLACE FUNCTION bd.generate_eod(p_date date, p_trigger text, p_force boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d date := coalesce(p_date, bd.ist_today());
  v_id bigint;
  v_kpis jsonb;
  v_rows int;
  v_pod int;
begin
  if p_trigger = 'cron' and extract(isodow from d) in (6, 7) then
    return jsonb_build_object('skipped', 'weekend', 'date', d);
  end if;
  perform pg_advisory_xact_lock(hashtext('bd.eod:' || d));
  select id into v_id from bd.eod_reports where report_date = d;
  if v_id is not null and not p_force then
    return jsonb_build_object('skipped', 'already_generated', 'date', d, 'report_id', v_id);
  end if;
  if v_id is not null then delete from bd.eod_reports where id = v_id; end if;

  insert into bd.eod_reports (report_date, trigger, kpis, row_count, sheets_status)
  values (d, p_trigger, '{}', 0, case when (select sheet_url from bd.settings where id = 1) is null then 'not_configured' else 'pending' end)
  returning id into v_id;

  -- Every active order (updated today or not) + orders delivered or updated today.
  insert into bd.eod_rows (report_id, report_date, order_id, shipment_code, patient_name, medicine_name, order_type, bd_owner_id,
    bd_employee_id, bd_owner_name, current_stage, previous_stage, last_updated, pending_days, remarks, next_action, delay_status,
    updated_today, delivered_today)
  select v_id, d, o.id, o.shipment_code, o.patient_name, o.medicine_name, bd.order_type(o.department), o.bd_owner_id,
    e.employee_id, e.full_name, o.current_stage::text, o.previous_stage::text, o.last_activity_at,
    bd.pending_days(o.current_stage, o.stage_entered_at), coalesce(o.remarks, o.status_text), o.next_action,
    bd.delay_status(o.current_stage, o.stage_entered_at, o.is_on_hold),
    (o.last_activity_at at time zone 'Asia/Kolkata')::date = d
      or exists (select 1 from bd.order_updates u where u.order_id = o.id and (u.updated_at at time zone 'Asia/Kolkata')::date = d),
    coalesce(o.delivery_date = d, false)
      or exists (select 1 from bd.order_updates u where u.order_id = o.id and u.new_stage = 'Delivered' and (u.updated_at at time zone 'Asia/Kolkata')::date = d)
  from bd.orders o left join bd.employees e on e.id = o.bd_owner_id
  where o.current_stage not in ('Delivered', 'POD received')
     or o.delivery_date = d
     or (o.last_activity_at at time zone 'Asia/Kolkata')::date = d
     or exists (select 1 from bd.order_updates u where u.order_id = o.id and (u.updated_at at time zone 'Asia/Kolkata')::date = d);
  get diagnostics v_rows = row_count;

  select count(*) into v_pod from bd.orders where current_stage = 'Delivered';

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
  into v_kpis from bd.eod_rows where report_id = v_id;

  update bd.eod_reports set kpis = v_kpis, row_count = v_rows where id = v_id;
  return jsonb_build_object('report_id', v_id, 'date', d, 'rows', v_rows, 'kpis', v_kpis);
end $function$;

CREATE OR REPLACE FUNCTION bd.ist_today()
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select (now() at time zone 'Asia/Kolkata')::date $function$;

CREATE OR REPLACE FUNCTION bd.norm_employee(p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'employee_id', nullif(upper(trim(p->>'employee_id')), ''),
    'full_name', regexp_replace(trim(p->>'full_name'), '\s+', ' ', 'g'),
    'email', nullif(lower(trim(p->>'email')), ''),
    'whatsapp_number', bd.clean_phone(p->>'whatsapp_number'),
    'mobile_number', coalesce(bd.clean_phone(p->>'mobile_number'), bd.clean_phone(p->>'whatsapp_number')),
    'department', coalesce(nullif(p->>'department', ''), 'BOTH'),
    'designation', nullif(trim(p->>'designation'), ''),
    'reporting_manager', nullif(trim(p->>'reporting_manager'), ''),
    'reporting_manager_whatsapp', bd.clean_phone(p->>'reporting_manager_whatsapp'),
    'joining_date', nullif(p->>'joining_date', ''),
    'status', coalesce(nullif(p->>'status', ''), 'Active'))
$function$;

CREATE OR REPLACE FUNCTION bd.on_order_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o bd.orders;
  e bd.employees;
begin
  select * into o from bd.orders where id = new.order_id;
  if o.bd_owner_id is not null then select * into e from bd.employees where id = o.bd_owner_id; end if;
  perform bd.enqueue('status_change', o.id, o.bd_owner_id,
    bd.status_message(e.full_name, o.patient_name, o.shipment_code, o.medicine_name, bd.order_type(o.department),
      new.previous_stage::text, new.new_stage::text, new.updated_by_name, new.updated_at, new.remarks, new.next_action),
    'status:' || new.id);
  return new;
end $function$;

CREATE OR REPLACE FUNCTION bd.order_type(p department)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select case when p = 'NPP' then 'NPP' else 'Rare Disease' end $function$;

CREATE OR REPLACE FUNCTION bd.pending_days(p_stage shipment_stage, p_entered timestamp with time zone)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when p_stage in ('Delivered', 'POD received') then null
              else (now() at time zone 'Asia/Kolkata')::date - (p_entered at time zone 'Asia/Kolkata')::date end
$function$;

CREATE OR REPLACE FUNCTION bd.refresh_from_production()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_new int; v_changed int; first_run boolean;
begin
  first_run := not exists (select 1 from bd.orders);
  with ins as (
    insert into bd.orders (id, shipment_code, department, patient_name, hospital_name, medicine_name, quantity_text,
      current_stage, prod_stage, stage_entered_at, last_activity_at, status_text, delivery_date, is_on_hold, legacy_owner)
    select s.id, s.shipment_code, s.department, s.patient_name, s.hospital_name, s.medicine_name, s.quantity_text,
      s.current_stage, s.current_stage, s.stage_entered_at, s.last_activity_at, s.status_text, s.delivery_date, s.is_on_hold, s.owner_name
    from public.shipments s
    where s.archived_at is null and not exists (select 1 from bd.orders o where o.id = s.id)
    returning 1)
  select count(*) into v_new from ins;

  -- Only stages that moved in PRODUCTION since the last refresh are passed on (changes made in BD Management already set prod_stage).
  with ch as (
    select o.id, o.current_stage old_stage, s.current_stage new_stage, s.stage_entered_at, s.status_text
    from bd.orders o join public.shipments s on s.id = o.id
    where s.current_stage <> o.prod_stage),
  upd as (
    update bd.orders o set previous_stage = ch.old_stage, current_stage = ch.new_stage, prod_stage = ch.new_stage, stage_entered_at = ch.stage_entered_at
    from ch where o.id = ch.id returning o.id, ch.old_stage, ch.new_stage, ch.status_text),
  log as (
    insert into bd.order_updates (order_id, previous_stage, new_stage, remarks, source, updated_by_name)
    select id, old_stage, new_stage, status_text, 'production_sync', 'Logistics team (app/sheet)' from upd where old_stage <> new_stage returning 1)
  select count(*) into v_changed from log;

  update bd.orders o set last_activity_at = greatest(o.last_activity_at, s.last_activity_at), status_text = s.status_text,
    delivery_date = coalesce(o.delivery_date, s.delivery_date), is_on_hold = s.is_on_hold, patient_name = s.patient_name,
    hospital_name = s.hospital_name, medicine_name = s.medicine_name, quantity_text = s.quantity_text, legacy_owner = s.owner_name
  from public.shipments s where s.id = o.id;

  update bd.settings set last_refresh_at = now() where id = 1;
  return jsonb_build_object('new_orders', v_new, 'stage_changes', v_changed, 'first_run', first_run);
end $function$;

CREATE OR REPLACE FUNCTION bd.scan_delays()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o record; m record; n int := 0; v_msg text;
begin
  for o in
    select x.*, e.full_name owner_name, bd.pending_days(x.current_stage, x.stage_entered_at) pd
    from bd.orders x left join bd.employees e on e.id = x.bd_owner_id
    where bd.delay_status(x.current_stage, x.stage_entered_at, x.is_on_hold) = 'Critical'
  loop
    v_msg := concat_ws(E'\n', 'IKRIS PHARMA NETWORK', '', 'CRITICAL DELAY ALERT', '',
      'Order ID: ' || o.shipment_code,
      'Patient: ' || coalesce(o.patient_name, '—'),
      'Medicine: ' || coalesce(o.medicine_name, '—'),
      'Program: ' || bd.order_type(o.department),
      'BD Owner: ' || coalesce(o.owner_name, 'Not assigned'),
      'Current Stage: ' || o.current_stage,
      'Pending for: ' || o.pd || ' days',
      'Delay Reason: ' || coalesce(nullif(o.remarks, ''), nullif(o.status_text, ''), '—'),
      'Next Action: ' || coalesce(nullif(o.next_action, ''), '—'), '',
      'Please act on this order today.', '', 'Ikris Logistics Team.');
    if o.bd_owner_id is not null then
      perform bd.enqueue('delay_critical', o.id, o.bd_owner_id, v_msg, 'delay:' || o.id || ':' || o.current_stage || ':' || extract(epoch from o.stage_entered_at)::bigint || ':' || o.bd_owner_id);
      n := n + 1;
    end if;
    for m in select e.id from bd.employees e join bd.settings s on s.id = 1 where e.employee_id = any (s.management_employee_ids) and e.id is distinct from o.bd_owner_id loop
      perform bd.enqueue('delay_critical', o.id, m.id, v_msg, 'delay:' || o.id || ':' || o.current_stage || ':' || extract(epoch from o.stage_entered_at)::bigint || ':' || m.id);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION bd.status_message(p_owner text, p_patient text, p_code text, p_medicine text, p_type text, p_prev text, p_new text, p_by text, p_at timestamp with time zone, p_remarks text, p_next text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION bd.valid_phone(p text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select p ~ '^\+?[0-9]{10,15}$' $function$;

CREATE OR REPLACE FUNCTION bd.validate_employee(p jsonb, p_self uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare errs text[] := '{}'; v_email text := nullif(lower(trim(p->>'email')), ''); v_wa text := bd.clean_phone(p->>'whatsapp_number');
  v_mob text := coalesce(bd.clean_phone(p->>'mobile_number'), bd.clean_phone(p->>'whatsapp_number'));
begin
  if coalesce(trim(p->>'employee_id'), '') = '' then errs := errs || 'Employee ID is required'::text; end if;
  if coalesce(trim(p->>'full_name'), '') = '' then errs := errs || 'BD Employee Name is required'::text; end if;
  if v_wa is null then errs := errs || 'WhatsApp number is required'::text;
  elsif not bd.valid_phone(v_wa) then errs := errs || 'WhatsApp number is not valid (10–15 digits, optional +)'::text; end if;
  if v_mob is not null and not bd.valid_phone(v_mob) then errs := errs || 'Mobile number is not valid'::text; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then errs := errs || 'Email is not valid'::text; end if;
  if coalesce(p->>'department', 'BOTH') not in ('NPP', 'RARE_DISEASE', 'BOTH', '') then errs := errs || 'Department must be NPP, Rare Disease or Both'::text; end if;
  if coalesce(p->>'status', 'Active') not in ('Active', 'Inactive', '') then errs := errs || 'Status must be Active or Inactive'::text; end if;
  if nullif(p->>'joining_date', '') is not null and (p->>'joining_date') !~ '^\d{4}-\d{2}-\d{2}$' then errs := errs || 'Joining date must be YYYY-MM-DD'::text; end if;
  if v_email is not null and exists (select 1 from bd.employees e where lower(e.email) = v_email and e.id is distinct from p_self and e.employee_id <> upper(trim(coalesce(p->>'employee_id', '')))) then
    errs := errs || 'Email already used by another employee'::text; end if;
  return errs;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_assign_orders(p_orders uuid[], p_bd uuid, p_reason text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int;
begin
  perform bd.assert_admin();
  if p_bd is not null and not exists (select 1 from bd.employees where id = p_bd and status = 'Active') then
    raise exception 'Choose an active BD employee.'; end if;
  with old as (select id, bd_owner_id from bd.orders where id = any (p_orders) and bd_owner_id is distinct from p_bd),
  upd as (update bd.orders o set bd_owner_id = p_bd from old where o.id = old.id returning o.id, old.bd_owner_id prev)
  insert into bd.assignment_history (order_id, previous_bd_id, new_bd_id, reason, changed_by, changed_by_name)
  select id, prev, p_bd, nullif(trim(coalesce(p_reason, '')), ''), auth.uid(), bd.actor_name() from upd;
  get diagnostics n = row_count;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_claim_notifications(p_token text, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s bd.settings; v_room int; r jsonb;
begin
  select * into s from bd.settings where id = 1;
  if p_token is null or p_token <> s.sender_token then raise exception 'unauthorized' using errcode = '42501'; end if;
  if s.whatsapp_mode = 'dry_run' then return jsonb_build_object('mode', 'dry_run', 'items', '[]'::jsonb); end if;
  v_room := greatest(0, s.test_hourly_cap - (select count(*) from bd.notifications where status in ('sent', 'delivered', 'read', 'processing') and updated_at > now() - interval '1 hour'));
  with due as (
    select id from bd.notifications
    where status = 'pending' and coalesce(next_attempt_at, now()) <= now()
    order by id limit least(greatest(p_limit, 0), v_room)
    for update skip locked),
  upd as (
    update bd.notifications n set status = 'processing', attempts = attempts + 1, updated_at = now()
    from due where n.id = due.id
    returning n.id, n.kind, n.dedupe_key, n.order_id, n.recipient_whatsapp, n.message, n.attempts, n.template_vars),
  enriched as (
    select upd.id, upd.recipient_whatsapp, upd.message, upd.attempts,
      case when upd.template_vars is not null then upd.template_vars when upd.kind = 'status_change' and u.id is not null then jsonb_build_object(
        'idempotency_key', o.shipment_code || '-' || u.new_stage::text,
        'variables', jsonb_build_array(
          coalesce(nullif(trim(e.full_name), ''), 'BD owner'),
          coalesce(nullif(trim(o.patient_name), ''), '-'),
          o.shipment_code,
          coalesce(nullif(trim(o.medicine_name), ''), '-'),
          bd.order_type(o.department),
          coalesce(u.previous_stage::text, '-'),
          u.new_stage::text,
          coalesce(nullif(trim(u.updated_by_name), ''), '-'),
          to_char(u.updated_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST',
          coalesce(nullif(regexp_replace(trim(u.remarks), '\s+', ' ', 'g'), ''), '-'),
          coalesce(nullif(regexp_replace(trim(u.next_action), '\s+', ' ', 'g'), ''), '-')))
      end as tpl
    from upd
    left join bd.order_updates u on upd.dedupe_key = 'status:' || u.id
    left join bd.orders o on o.id = u.order_id
    left join bd.employees e on e.id = o.bd_owner_id)
  select coalesce(jsonb_agg(to_jsonb(enriched)), '[]') into r from enriched;
  return jsonb_build_object('mode', s.whatsapp_mode, 'api_url', s.wa_api_url, 'integration', s.wa_integration,
    'template_integration', s.wa_template_integration,
    'phone_number_id', s.wa_phone_number_id, 'send_mode', s.wa_send_mode, 'template', s.wa_template_name, 'lang', s.wa_template_lang,
    'room', v_room, 'items', r);
end $function$;

CREATE OR REPLACE FUNCTION public.bd_eod_rows(p_report_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform bd.assert_admin();
  return coalesce((select jsonb_agg(r order by r.bd_owner_name nulls last, r.patient_name) from bd.eod_rows r where r.report_id = p_report_id), '[]');
end $function$;

CREATE OR REPLACE FUNCTION public.bd_import_employees(p_rows jsonb, p_mode text, p_file text, p_apply boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r jsonb; i int := 0; n jsonb; errs text[]; ex bd.employees; changes jsonb; st text; rownum int;
  out jsonb := '[]'; seen_ids text[] := '{}'; seen_emails text[] := '{}';
  c_new int := 0; c_upd int := 0; c_same int := 0; c_skip int := 0; c_bad int := 0; c_dup int := 0;
  fail jsonb := '[]';
begin
  perform bd.assert_admin();
  if p_mode not in ('new_only', 'new_and_update') then raise exception 'Unknown import mode.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows.'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Too many rows (max 2000).'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    rownum := coalesce((r->>'_row')::int, i + 1);
    n := bd.norm_employee(r);
    errs := bd.validate_employee(r, null);
    if n->>'employee_id' is not null and n->>'employee_id' = any (seen_ids) then errs := errs || 'Duplicate Employee ID in file'::text; c_dup := c_dup + 1; end if;
    if n->>'email' is not null and n->>'email' = any (seen_emails) then errs := errs || 'Duplicate email in file'::text; end if;
    if n->>'employee_id' is not null then seen_ids := seen_ids || (n->>'employee_id'); end if;
    if n->>'email' is not null then seen_emails := seen_emails || (n->>'email'); end if;

    ex := null;
    select * into ex from bd.employees where employee_id = n->>'employee_id';
    changes := '{}';
    if array_length(errs, 1) > 0 then st := 'invalid'; c_bad := c_bad + 1;
      fail := fail || jsonb_build_object('row', rownum, 'employee_id', r->>'employee_id', 'name', r->>'full_name', 'reason', array_to_string(errs, '; '));
    elsif ex.id is null then st := 'new'; c_new := c_new + 1;
    else
      select coalesce(jsonb_object_agg(k, jsonb_build_object('from', to_jsonb(ex)->k, 'to', n->k)), '{}') into changes
      from unnest(array['full_name', 'email', 'mobile_number', 'whatsapp_number', 'department', 'designation', 'reporting_manager', 'reporting_manager_whatsapp', 'joining_date', 'status']) k
      where (to_jsonb(ex)->>k) is distinct from (n->>k);
      if changes = '{}' then st := 'unchanged'; c_same := c_same + 1;
      elsif p_mode = 'new_only' then st := 'exists_skipped'; c_skip := c_skip + 1;
      else st := 'update'; c_upd := c_upd + 1; end if;
    end if;
    out := out || jsonb_build_object('row', rownum, 'status', st, 'errors', to_jsonb(errs), 'data', n, 'changes', changes);

    if p_apply and st = 'new' then
      insert into bd.employees (employee_id, full_name, email, mobile_number, whatsapp_number, department, designation, reporting_manager,
        reporting_manager_whatsapp, joining_date, status, created_by)
      values (n->>'employee_id', n->>'full_name', n->>'email', n->>'mobile_number', n->>'whatsapp_number', n->>'department', n->>'designation',
        n->>'reporting_manager', n->>'reporting_manager_whatsapp', (n->>'joining_date')::date, n->>'status', auth.uid());
    elsif p_apply and st = 'update' then
      update bd.employees set full_name = n->>'full_name', email = n->>'email', mobile_number = n->>'mobile_number', whatsapp_number = n->>'whatsapp_number',
        department = n->>'department', designation = n->>'designation', reporting_manager = n->>'reporting_manager',
        reporting_manager_whatsapp = n->>'reporting_manager_whatsapp', joining_date = (n->>'joining_date')::date, status = n->>'status', updated_at = now()
      where id = ex.id;
    end if;
  end loop;

  if p_apply then
    insert into bd.import_logs (file_name, mode, total, added, updated, skipped, failed, errors, imported_by, imported_by_name)
    values (p_file, p_mode, i, c_new, c_upd, c_same + c_skip, c_bad, fail, auth.uid(), bd.actor_name());
  end if;
  return jsonb_build_object('total', i, 'new', c_new, 'update', c_upd, 'unchanged', c_same, 'exists_skipped', c_skip, 'invalid', c_bad,
    'duplicates', c_dup, 'applied', p_apply, 'rows', out, 'failures', fail);
end $function$;

CREATE OR REPLACE FUNCTION public.bd_mark_notification(p_token text, p_id bigint, p_ok boolean, p_provider_id text DEFAULT NULL::text, p_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s bd.settings; n bd.notifications;
begin
  select * into s from bd.settings where id = 1;
  if p_token is null or p_token <> s.sender_token then raise exception 'unauthorized' using errcode = '42501'; end if;
  select * into n from bd.notifications where id = p_id for update;
  if n.id is null or n.status <> 'processing' then return; end if;
  if p_ok then
    update bd.notifications set status = 'sent', provider_message_id = left(p_provider_id, 200), last_error = null, updated_at = now() where id = p_id;
  elsif n.attempts < 4 then  -- retry with exponential backoff: 2, 4, 8 minutes
    update bd.notifications set status = 'pending', next_attempt_at = now() + make_interval(mins => power(2, n.attempts)::int),
      last_error = left(coalesce(p_error, 'Send failed'), 500), updated_at = now() where id = p_id;
  else
    update bd.notifications set status = 'failed', last_error = left(coalesce(p_error, 'Send failed'), 500), updated_at = now() where id = p_id;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_notification_message(p_id bigint)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform bd.assert_admin();
  return (select message from bd.notifications where id = p_id);
end $function$;

CREATE OR REPLACE FUNCTION public.bd_run(p_job text, p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform bd.assert_admin();
  case p_job
    when 'refresh' then return bd.refresh_from_production();
    when 'delays' then return jsonb_build_object('queued', bd.scan_delays());
    when 'eod' then return bd.generate_eod(p_date, 'manual', false);
    when 'eod_force' then return bd.generate_eod(p_date, 'manual', true);
    else raise exception 'Unknown job.';
  end case;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_save_employee(p jsonb, p_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare errs text[]; n jsonb := bd.norm_employee(p); v_id uuid;
begin
  perform bd.assert_admin();
  errs := bd.validate_employee(p, p_id);
  if exists (select 1 from bd.employees where employee_id = n->>'employee_id' and id is distinct from p_id) then
    errs := errs || 'Employee ID already exists'::text; end if;
  if array_length(errs, 1) > 0 then raise exception '%', array_to_string(errs, '; ') using errcode = '22023'; end if;
  if p_id is null then
    insert into bd.employees (employee_id, full_name, email, mobile_number, whatsapp_number, department, designation, reporting_manager,
      reporting_manager_whatsapp, joining_date, status, created_by)
    values (n->>'employee_id', n->>'full_name', n->>'email', n->>'mobile_number', n->>'whatsapp_number', n->>'department', n->>'designation',
      n->>'reporting_manager', n->>'reporting_manager_whatsapp', (n->>'joining_date')::date, n->>'status', auth.uid())
    returning id into v_id;
  else
    update bd.employees set employee_id = n->>'employee_id', full_name = n->>'full_name', email = n->>'email', mobile_number = n->>'mobile_number',
      whatsapp_number = n->>'whatsapp_number', department = n->>'department', designation = n->>'designation', reporting_manager = n->>'reporting_manager',
      reporting_manager_whatsapp = n->>'reporting_manager_whatsapp', joining_date = (n->>'joining_date')::date,
      whatsapp_enabled = coalesce((p->>'whatsapp_enabled')::boolean, whatsapp_enabled), updated_at = now()
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Employee not found.'; end if;
  end if;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_save_settings(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform bd.assert_admin();
  if (p->>'whatsapp_mode') = 'live' then raise exception 'Live sending is disabled in the test. Use test_number mode.'; end if;
  if (p->>'whatsapp_mode') = 'test_number' and not coalesce(bd.valid_phone(bd.clean_phone(p->>'test_whatsapp_number')), false) then
    raise exception 'Enter a valid test WhatsApp number.'; end if;
  if (p->>'wa_send_mode') is not null and (p->>'wa_send_mode') not in ('text','template') then
    raise exception 'Send mode must be text or template.'; end if;
  if (p->>'wa_phone_number_id') is not null and nullif(trim(p->>'wa_phone_number_id'),'') !~ '^[0-9]{6,25}$' then
    raise exception 'WhatsApp phone number ID must be digits only.'; end if;
  update bd.settings set
    warn_days = coalesce((p->>'warn_days')::int, warn_days),
    critical_days = coalesce((p->>'critical_days')::int, critical_days),
    management_employee_ids = coalesce((select array_agg(upper(trim(x))) from jsonb_array_elements_text(p->'management_employee_ids') x), management_employee_ids),
    whatsapp_mode = coalesce(p->>'whatsapp_mode', whatsapp_mode),
    test_whatsapp_number = coalesce(bd.clean_phone(p->>'test_whatsapp_number'), test_whatsapp_number),
    sheet_url = case when p ? 'sheet_url' then nullif(trim(p->>'sheet_url'), '') else sheet_url end,
    wa_phone_number_id = case when p ? 'wa_phone_number_id' then nullif(trim(p->>'wa_phone_number_id'),'') else wa_phone_number_id end,
    wa_integration = coalesce(nullif(trim(p->>'wa_integration'),''), wa_integration),
    wa_send_mode = coalesce(p->>'wa_send_mode', wa_send_mode),
    wa_template_name = case when p ? 'wa_template_name' then nullif(trim(p->>'wa_template_name'),'') else wa_template_name end,
    wa_template_lang = coalesce(nullif(trim(p->>'wa_template_lang'),''), wa_template_lang),
    test_hourly_cap = least(greatest(coalesce((p->>'test_hourly_cap')::int, test_hourly_cap),1),100),
    updated_at = now()
  where id = 1;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_set_employee_status(p_id uuid, p_status text, p_reassign_to uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n int := 0;
begin
  perform bd.assert_admin();
  if p_status not in ('Active', 'Inactive') then raise exception 'Invalid status.'; end if;
  if p_reassign_to is not null then
    if p_reassign_to = p_id or not exists (select 1 from bd.employees where id = p_reassign_to and status = 'Active') then
      raise exception 'Choose another active BD employee to take over the orders.'; end if;
    with moved as (
      update bd.orders set bd_owner_id = p_reassign_to
      where bd_owner_id = p_id and current_stage not in ('Delivered', 'POD received') returning id)
    insert into bd.assignment_history (order_id, previous_bd_id, new_bd_id, reason, changed_by, changed_by_name)
    select id, p_id, p_reassign_to, 'Previous BD owner deactivated', auth.uid(), bd.actor_name() from moved;
    get diagnostics n = row_count;
  end if;
  update bd.employees set status = p_status, updated_at = now() where id = p_id;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb; t date := bd.ist_today();
begin
  perform bd.assert_admin();
  select jsonb_build_object(
    'today', t,
    'settings', (select to_jsonb(s) - 'sender_token' - 'webhook_token' from bd.settings s where id = 1),
    'employees', coalesce((select jsonb_agg(x order by x.full_name) from (
        select e.*, count(o.id) total_orders,
          count(o.id) filter (where o.current_stage not in ('Delivered', 'POD received')) active_orders,
          count(o.id) filter (where o.current_stage in ('Delivered', 'POD received')) delivered_orders,
          count(o.id) filter (where bd.delay_status(o.current_stage, o.stage_entered_at, o.is_on_hold) in ('Warning', 'Critical')) delayed_orders,
          count(o.id) filter (where (o.last_activity_at at time zone 'Asia/Kolkata')::date = t) updated_today
        from bd.employees e left join bd.orders o on o.bd_owner_id = e.id group by e.id) x), '[]'),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'code', o.shipment_code, 'dept', o.department, 'type', bd.order_type(o.department),
        'patient', o.patient_name, 'hospital', o.hospital_name, 'medicine', o.medicine_name, 'qty', o.quantity_text,
        'stage', o.current_stage, 'prev', o.previous_stage, 'entered', o.stage_entered_at, 'updated', o.last_activity_at,
        'note', left(o.status_text, 160), 'remarks', o.remarks, 'next', o.next_action, 'hold', o.is_on_hold, 'delivered_on', o.delivery_date,
        'legacy_owner', o.legacy_owner, 'bd_id', o.bd_owner_id, 'bd_name', e.full_name, 'bd_emp', e.employee_id,
        'pending', bd.pending_days(o.current_stage, o.stage_entered_at),
        'delay', bd.delay_status(o.current_stage, o.stage_entered_at, o.is_on_hold)) order by o.shipment_code desc)
      from bd.orders o left join bd.employees e on e.id = o.bd_owner_id), '[]'),
    'history', coalesce((select jsonb_agg(x order by x.changed_at desc) from (
        select h.id, h.order_id, h.reason, h.changed_by_name, h.changed_at, o.shipment_code, pe.full_name prev_name, ne.full_name new_name
        from bd.assignment_history h join bd.orders o on o.id = h.order_id
        left join bd.employees pe on pe.id = h.previous_bd_id left join bd.employees ne on ne.id = h.new_bd_id
        order by h.changed_at desc limit 500) x), '[]'),
    'updates', coalesce((select jsonb_agg(x order by x.updated_at desc) from (
        select u.id, u.order_id, u.previous_stage, u.new_stage, left(u.remarks, 160) remarks, u.next_action, u.source, u.updated_by_name, u.updated_at, o.shipment_code
        from bd.order_updates u join bd.orders o on o.id = u.order_id
        order by u.updated_at desc limit 300) x), '[]'),
    'notifications', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select n.id, n.kind, n.order_id, n.recipient_employee_id, n.recipient_name, n.recipient_whatsapp, n.status, n.attempts,
          n.last_error, n.provider_message_id, n.created_at, n.updated_at, o.shipment_code
        from bd.notifications n left join bd.orders o on o.id = n.order_id
        order by n.created_at desc limit 500) x), '[]'),
    'notification_counts', (select jsonb_object_agg(status, c) from (select status, count(*) c from bd.notifications group by status) z),
    'imports', coalesce((select jsonb_agg(x order by x.imported_at desc) from (select * from bd.import_logs order by imported_at desc limit 50) x), '[]'),
    'eod_reports', coalesce((select jsonb_agg(x order by x.report_date desc) from (select * from bd.eod_reports order by report_date desc limit 120) x), '[]')
  ) into r;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.bd_update_stage(p_order uuid, p_stage shipment_stage, p_remarks text DEFAULT NULL::text, p_next text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o bd.orders;
begin
  perform bd.assert_admin();
  select * into o from bd.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.current_stage = p_stage then raise exception 'Order is already at %.', p_stage; end if;
  update bd.orders set previous_stage = current_stage, current_stage = p_stage, stage_entered_at = now(), last_activity_at = now(),
    remarks = coalesce(nullif(trim(p_remarks), ''), remarks), next_action = coalesce(nullif(trim(p_next), ''), next_action),
    delivery_date = case when p_stage in ('Delivered', 'POD received') then coalesce(delivery_date, bd.ist_today()) else delivery_date end
  where id = p_order;
  insert into bd.order_updates (order_id, previous_stage, new_stage, remarks, next_action, updated_by, updated_by_name)
  values (p_order, o.current_stage, p_stage, nullif(trim(p_remarks), ''), nullif(trim(p_next), ''), auth.uid(), bd.actor_name());
end $function$;

CREATE OR REPLACE FUNCTION public.bd_webhook_event(p_token text, p_payload jsonb, p_signature text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s bd.settings;
  v_event text; v_mid text; v_status text; v_err text; v_note bigint; v_new text;
  d jsonb := coalesce(p_payload->'data', p_payload->'message', p_payload);
begin
  select * into s from bd.settings where id = 1;
  if p_token is null or length(p_token) < 20 or p_token <> s.webhook_token then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if pg_column_size(p_payload) > 200000 then raise exception 'payload too large'; end if;

  v_event := coalesce(p_payload->>'event', p_payload->>'type', p_payload->>'event_type');
  v_mid := coalesce(d->>'message_id', d->>'messageId', d->>'id', d->>'wamid', p_payload->>'message_id', p_payload->>'messageId');
  v_status := lower(coalesce(d->>'status', p_payload->>'status'));
  v_err := coalesce(d->'error'->>'message', d->>'error', d->>'reason');

  if v_mid is not null then
    select id into v_note from bd.notifications where provider_message_id = v_mid order by id desc limit 1;
  end if;
  v_new := case v_status when 'sent' then 'sent' when 'delivered' then 'delivered' when 'read' then 'read' when 'failed' then 'failed' when 'undelivered' then 'failed' else null end;
  if v_note is not null and v_new is not null then
    update bd.notifications set status = v_new, updated_at = now(),
      last_error = case when v_new = 'failed' then coalesce(v_err, 'Delivery failed (reported by WhatsApp chatbot)') else null end
    where id = v_note
      and not (status = 'read' or (status = 'delivered' and v_new = 'sent'));   -- never move backwards
  end if;

  insert into bd.webhook_events (event, provider_message_id, status, matched_notification_id, signature, payload)
  values (v_event, v_mid, v_status, v_note, left(p_signature, 300), p_payload);
  return jsonb_build_object('ok', true, 'matched', v_note is not null);
end $function$;

create trigger order_updates_notify after insert on bd.order_updates for each row execute function bd.on_order_update();
-- ================= PRODUCTION OVERRIDES =================

-- Who gets what: live = stage changes to the BD owner's WhatsApp; delay alerts stay log-only unless delay_alerts_live.
CREATE OR REPLACE FUNCTION bd.enqueue(p_kind text, p_order uuid, p_emp uuid, p_message text, p_dedupe text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare
  e bd.employees; s bd.settings; o bd.orders; v_status text; v_err text; v_to text;
begin
  select * into s from bd.settings where id = 1;
  if p_emp is not null then select * into e from bd.employees where id = p_emp; end if;
  if p_order is not null then select * into o from bd.orders where id = p_order; end if;
  v_to := case when s.whatsapp_mode = 'test_number' then s.test_whatsapp_number else e.whatsapp_number end;
  if p_emp is null then v_status := 'skipped'; v_err := 'No BD owner assigned to this order';
  elsif e.status <> 'Active' then v_status := 'skipped'; v_err := 'BD owner is inactive';
  elsif not e.whatsapp_enabled then v_status := 'skipped'; v_err := 'WhatsApp notifications switched off for this employee';
  elsif v_to is null or not bd.valid_phone(v_to) then v_status := 'skipped'; v_err := 'No valid WhatsApp number';
  elsif s.whatsapp_mode = 'dry_run' then v_status := 'dry_run'; v_err := 'Not sent – WhatsApp sending is switched off (dry run)';
  elsif p_kind <> 'status_change' and not s.delay_alerts_live then v_status := 'dry_run'; v_err := 'Delay alerts are log-only (switch on in Automation settings)';
  elsif s.whatsapp_mode = 'test_number' and s.test_npp_only and o.department is distinct from 'NPP' then v_status := 'dry_run'; v_err := 'Test number mode: only NPP orders are sent';
  else v_status := 'pending';
  end if;
  insert into bd.notifications (kind, order_id, recipient_employee_id, recipient_name, recipient_whatsapp, message, status, dedupe_key, last_error, next_attempt_at)
  values (p_kind, p_order, p_emp,
          case when s.whatsapp_mode = 'test_number' and v_status = 'pending' then coalesce(e.full_name, '') || ' → TEST NUMBER' else e.full_name end,
          v_to,
          case when s.whatsapp_mode = 'test_number' then '[TEST – would go to ' || coalesce(e.full_name, 'BD owner') || E']\n\n' || p_message else p_message end,
          v_status, p_dedupe, v_err, case when v_status = 'pending' then now() end)
  on conflict (dedupe_key) do nothing;
end $function$;

-- Hourly cap: test_hourly_cap in test-number mode, live_hourly_cap in live mode.
do $do$
declare d text;
begin
  select pg_get_functiondef('public.bd_claim_notifications'::regproc) into d;
  d := replace(d, 'v_room := greatest(0, s.test_hourly_cap - ', 'v_room := greatest(0, (case when s.whatsapp_mode = ''live'' then s.live_hourly_cap else s.test_hourly_cap end) - ');
  if position('live_hourly_cap' in d) = 0 then raise exception 'claim patch failed'; end if;
  execute d;
end $do$;

-- Stage change from BD Management = a real production stage change (public.update_shipment_stage), then logged here.
CREATE OR REPLACE FUNCTION public.bd_update_stage(p_order uuid, p_stage shipment_stage, p_remarks text DEFAULT NULL::text, p_next text DEFAULT NULL::text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare o bd.orders; v_prev public.shipment_stage; v_msg text := nullif(trim(coalesce(p_remarks, '')), '');
begin
  perform bd.assert_admin();
  select * into o from bd.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  select current_stage into v_prev from public.shipments where id = p_order;
  perform public.update_shipment_stage(p_order, p_stage, v_msg,
    case when private.stage_index(p_stage) < private.stage_index(v_prev) then coalesce(v_msg, 'Corrected in BD Management') end);
  update bd.orders set previous_stage = v_prev, current_stage = p_stage, prod_stage = p_stage, stage_entered_at = now(), last_activity_at = now(),
    remarks = coalesce(v_msg, remarks), next_action = coalesce(nullif(trim(p_next), ''), next_action),
    delivery_date = case when p_stage in ('Delivered', 'POD received') then coalesce(delivery_date, bd.ist_today()) else delivery_date end
  where id = p_order;
  insert into bd.order_updates (order_id, previous_stage, new_stage, remarks, next_action, updated_by, updated_by_name)
  values (p_order, v_prev, p_stage, v_msg, nullif(trim(p_next), ''), auth.uid(), bd.actor_name());
end $function$;

-- Settings: live allowed; delay alerts switch.
CREATE OR REPLACE FUNCTION public.bd_save_settings(p jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare s bd.settings;
begin
  perform bd.assert_admin();
  select * into s from bd.settings where id = 1;
  if (p->>'whatsapp_mode') is not null and (p->>'whatsapp_mode') not in ('dry_run','test_number','live') then raise exception 'Unknown WhatsApp mode.'; end if;
  if (p->>'whatsapp_mode') = 'test_number' and not coalesce(bd.valid_phone(bd.clean_phone(coalesce(p->>'test_whatsapp_number', s.test_whatsapp_number))), false) then
    raise exception 'Enter a valid test WhatsApp number.'; end if;
  if (p->>'wa_send_mode') is not null and (p->>'wa_send_mode') not in ('text','template') then raise exception 'Send mode must be text or template.'; end if;
  if nullif(trim(p->>'wa_phone_number_id'),'') is not null and trim(p->>'wa_phone_number_id') !~ '^[0-9]{6,25}$' then
    raise exception 'WhatsApp phone number ID must be digits only.'; end if;
  update bd.settings set
    warn_days = coalesce((p->>'warn_days')::int, warn_days),
    critical_days = coalesce((p->>'critical_days')::int, critical_days),
    management_employee_ids = coalesce((select array_agg(upper(trim(x))) from jsonb_array_elements_text(p->'management_employee_ids') x), management_employee_ids),
    whatsapp_mode = coalesce(p->>'whatsapp_mode', whatsapp_mode),
    test_whatsapp_number = case when p ? 'test_whatsapp_number' then bd.clean_phone(nullif(trim(p->>'test_whatsapp_number'),'')) else test_whatsapp_number end,
    sheet_url = case when p ? 'sheet_url' then nullif(trim(p->>'sheet_url'), '') else sheet_url end,
    wa_phone_number_id = case when p ? 'wa_phone_number_id' then nullif(trim(p->>'wa_phone_number_id'),'') else wa_phone_number_id end,
    wa_integration = coalesce(nullif(trim(p->>'wa_integration'),''), wa_integration),
    wa_send_mode = coalesce(p->>'wa_send_mode', wa_send_mode),
    wa_template_name = case when p ? 'wa_template_name' then nullif(trim(p->>'wa_template_name'),'') else wa_template_name end,
    wa_template_lang = coalesce(nullif(trim(p->>'wa_template_lang'),''), wa_template_lang),
    delay_alerts_live = coalesce((p->>'delay_alerts_live')::boolean, delay_alerts_live),
    updated_at = now()
  where id = 1;
end $function$;

-- ================= GRANTS =================
revoke all on all tables in schema bd from public, anon, authenticated;
revoke all on all sequences in schema bd from public, anon, authenticated;
revoke all on all functions in schema bd from public, anon, authenticated;
revoke all on function public.bd_snapshot(), public.bd_eod_rows(bigint), public.bd_save_employee(jsonb, uuid),
  public.bd_set_employee_status(uuid, text, uuid), public.bd_import_employees(jsonb, text, text, boolean),
  public.bd_assign_orders(uuid[], uuid, text), public.bd_update_stage(uuid, public.shipment_stage, text, text),
  public.bd_save_settings(jsonb), public.bd_run(text, date), public.bd_notification_message(bigint),
  public.bd_claim_notifications(text, int), public.bd_mark_notification(text, bigint, boolean, text, text),
  public.bd_webhook_event(text, jsonb, text) from public, anon;
grant execute on function public.bd_snapshot(), public.bd_eod_rows(bigint), public.bd_save_employee(jsonb, uuid),
  public.bd_set_employee_status(uuid, text, uuid), public.bd_import_employees(jsonb, text, text, boolean),
  public.bd_assign_orders(uuid[], uuid, text), public.bd_update_stage(uuid, public.shipment_stage, text, text),
  public.bd_save_settings(jsonb), public.bd_run(text, date), public.bd_notification_message(bigint) to authenticated;
-- token-guarded endpoints used by the edge functions
grant execute on function public.bd_claim_notifications(text, int), public.bd_mark_notification(text, bigint, boolean, text, text),
  public.bd_webhook_event(text, jsonb, text) to anon, authenticated;
