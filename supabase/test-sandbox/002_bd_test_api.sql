-- =====================================================================================
-- BD Management TEST — API (public.bdt_* RPCs). Admin only. Touch bd_test only.
-- =====================================================================================

-- Everything the test screens need in one call.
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
        'note', o.status_text, 'remarks', o.remarks, 'next', o.next_action, 'hold', o.is_on_hold, 'delivered_on', o.delivery_date,
        'legacy_owner', o.legacy_owner, 'bd_id', o.bd_owner_id, 'bd_name', e.full_name, 'bd_emp', e.employee_id,
        'pending', bd_test.pending_days(o.current_stage, o.stage_entered_at),
        'delay', bd_test.delay_status(o.current_stage, o.stage_entered_at, o.is_on_hold)) order by o.shipment_code desc)
      from bd_test.orders o left join bd_test.employees e on e.id = o.bd_owner_id), '[]'),
    'history', coalesce((select jsonb_agg(x order by x.changed_at desc) from (
        select h.*, o.shipment_code, pe.full_name prev_name, ne.full_name new_name
        from bd_test.assignment_history h join bd_test.orders o on o.id = h.order_id
        left join bd_test.employees pe on pe.id = h.previous_bd_id left join bd_test.employees ne on ne.id = h.new_bd_id
        order by h.changed_at desc limit 500) x), '[]'),
    'updates', coalesce((select jsonb_agg(x order by x.updated_at desc) from (
        select u.*, o.shipment_code from bd_test.order_updates u join bd_test.orders o on o.id = u.order_id
        order by u.updated_at desc limit 300) x), '[]'),
    'notifications', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select n.*, o.shipment_code from bd_test.notifications n left join bd_test.orders o on o.id = n.order_id
        order by n.created_at desc limit 500) x), '[]'),
    'imports', coalesce((select jsonb_agg(x order by x.imported_at desc) from (select * from bd_test.import_logs order by imported_at desc limit 50) x), '[]'),
    'eod_reports', coalesce((select jsonb_agg(x order by x.report_date desc) from (select * from bd_test.eod_reports order by report_date desc limit 120) x), '[]')
  ) into r;
  return r;
end $$;

create or replace function public.bdt_eod_rows(p_report_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform bd_test.assert_admin();
  return coalesce((select jsonb_agg(r order by r.bd_owner_name nulls last, r.patient_name) from bd_test.eod_rows r where r.report_id = p_report_id), '[]');
end $$;

-- Validate one employee record (used by the form and the bulk upload). Returns a list of problems.
create or replace function bd_test.validate_employee(p jsonb, p_self uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare errs text[] := '{}'; v_email text := nullif(lower(trim(p->>'email')), ''); v_wa text := bd_test.clean_phone(p->>'whatsapp_number');
  v_mob text := coalesce(bd_test.clean_phone(p->>'mobile_number'), bd_test.clean_phone(p->>'whatsapp_number'));
begin
  if coalesce(trim(p->>'employee_id'), '') = '' then errs := errs || 'Employee ID is required'::text; end if;
  if coalesce(trim(p->>'full_name'), '') = '' then errs := errs || 'BD Employee Name is required'::text; end if;
  if v_wa is null then errs := errs || 'WhatsApp number is required'::text;
  elsif not bd_test.valid_phone(v_wa) then errs := errs || 'WhatsApp number is not valid (10–15 digits, optional +)'::text; end if;
  if v_mob is not null and not bd_test.valid_phone(v_mob) then errs := errs || 'Mobile number is not valid'::text; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then errs := errs || 'Email is not valid'::text; end if;
  if coalesce(p->>'department', 'BOTH') not in ('NPP', 'RARE_DISEASE', 'BOTH', '') then errs := errs || 'Department must be NPP, Rare Disease or Both'::text; end if;
  if coalesce(p->>'status', 'Active') not in ('Active', 'Inactive', '') then errs := errs || 'Status must be Active or Inactive'::text; end if;
  if nullif(p->>'joining_date', '') is not null and (p->>'joining_date') !~ '^\d{4}-\d{2}-\d{2}$' then errs := errs || 'Joining date must be YYYY-MM-DD'::text; end if;
  if v_email is not null and exists (select 1 from bd_test.employees e where lower(e.email) = v_email and e.id is distinct from p_self and e.employee_id <> upper(trim(coalesce(p->>'employee_id', '')))) then
    errs := errs || 'Email already used by another employee'::text; end if;
  return errs;
end $$;

create or replace function bd_test.norm_employee(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'employee_id', nullif(upper(trim(p->>'employee_id')), ''),
    'full_name', regexp_replace(trim(p->>'full_name'), '\s+', ' ', 'g'),
    'email', nullif(lower(trim(p->>'email')), ''),
    'whatsapp_number', bd_test.clean_phone(p->>'whatsapp_number'),
    'mobile_number', coalesce(bd_test.clean_phone(p->>'mobile_number'), bd_test.clean_phone(p->>'whatsapp_number')),
    'department', coalesce(nullif(p->>'department', ''), 'BOTH'),
    'designation', nullif(trim(p->>'designation'), ''),
    'reporting_manager', nullif(trim(p->>'reporting_manager'), ''),
    'reporting_manager_whatsapp', bd_test.clean_phone(p->>'reporting_manager_whatsapp'),
    'joining_date', nullif(p->>'joining_date', ''),
    'status', coalesce(nullif(p->>'status', ''), 'Active'))
$$;

-- Add (p_id null) or edit one employee from the form.
create or replace function public.bdt_save_employee(p jsonb, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare errs text[]; n jsonb := bd_test.norm_employee(p); v_id uuid;
begin
  perform bd_test.assert_admin();
  errs := bd_test.validate_employee(p, p_id);
  if exists (select 1 from bd_test.employees where employee_id = n->>'employee_id' and id is distinct from p_id) then
    errs := errs || 'Employee ID already exists'::text; end if;
  if array_length(errs, 1) > 0 then raise exception '%', array_to_string(errs, '; ') using errcode = '22023'; end if;
  if p_id is null then
    insert into bd_test.employees (employee_id, full_name, email, mobile_number, whatsapp_number, department, designation, reporting_manager,
      reporting_manager_whatsapp, joining_date, status, created_by)
    values (n->>'employee_id', n->>'full_name', n->>'email', n->>'mobile_number', n->>'whatsapp_number', n->>'department', n->>'designation',
      n->>'reporting_manager', n->>'reporting_manager_whatsapp', (n->>'joining_date')::date, n->>'status', auth.uid())
    returning id into v_id;
  else
    update bd_test.employees set employee_id = n->>'employee_id', full_name = n->>'full_name', email = n->>'email', mobile_number = n->>'mobile_number',
      whatsapp_number = n->>'whatsapp_number', department = n->>'department', designation = n->>'designation', reporting_manager = n->>'reporting_manager',
      reporting_manager_whatsapp = n->>'reporting_manager_whatsapp', joining_date = (n->>'joining_date')::date,
      whatsapp_enabled = coalesce((p->>'whatsapp_enabled')::boolean, whatsapp_enabled), updated_at = now()
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Employee not found.'; end if;
  end if;
  return v_id;
end $$;

-- Activate / deactivate. Deactivating keeps history; active orders can be moved to another BD in the same step.
create or replace function public.bdt_set_employee_status(p_id uuid, p_status text, p_reassign_to uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int := 0;
begin
  perform bd_test.assert_admin();
  if p_status not in ('Active', 'Inactive') then raise exception 'Invalid status.'; end if;
  if p_reassign_to is not null then
    if p_reassign_to = p_id or not exists (select 1 from bd_test.employees where id = p_reassign_to and status = 'Active') then
      raise exception 'Choose another active BD employee to take over the orders.'; end if;
    with moved as (
      update bd_test.orders set bd_owner_id = p_reassign_to
      where bd_owner_id = p_id and current_stage not in ('Delivered', 'POD received') returning id)
    insert into bd_test.assignment_history (order_id, previous_bd_id, new_bd_id, reason, changed_by, changed_by_name)
    select id, p_id, p_reassign_to, 'Previous BD owner deactivated', auth.uid(), bd_test.actor_name() from moved;
    get diagnostics n = row_count;
  end if;
  update bd_test.employees set status = p_status, updated_at = now() where id = p_id;
  return n;
end $$;

-- Bulk upload. p_apply=false -> preview only; p_mode = 'new_only' | 'new_and_update'. Employee ID is the match key.
create or replace function public.bdt_import_employees(p_rows jsonb, p_mode text, p_file text, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb; i int := 0; n jsonb; errs text[]; ex bd_test.employees; changes jsonb; st text; rownum int;
  out jsonb := '[]'; seen_ids text[] := '{}'; seen_emails text[] := '{}';
  c_new int := 0; c_upd int := 0; c_same int := 0; c_skip int := 0; c_bad int := 0; c_dup int := 0;
  fail jsonb := '[]';
begin
  perform bd_test.assert_admin();
  if p_mode not in ('new_only', 'new_and_update') then raise exception 'Unknown import mode.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows.'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Too many rows (max 2000).'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    rownum := coalesce((r->>'_row')::int, i + 1);
    n := bd_test.norm_employee(r);
    errs := bd_test.validate_employee(r, null);
    if n->>'employee_id' is not null and n->>'employee_id' = any (seen_ids) then errs := errs || 'Duplicate Employee ID in file'::text; c_dup := c_dup + 1; end if;
    if n->>'email' is not null and n->>'email' = any (seen_emails) then errs := errs || 'Duplicate email in file'::text; end if;
    if n->>'employee_id' is not null then seen_ids := seen_ids || (n->>'employee_id'); end if;
    if n->>'email' is not null then seen_emails := seen_emails || (n->>'email'); end if;

    ex := null;
    select * into ex from bd_test.employees where employee_id = n->>'employee_id';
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
      insert into bd_test.employees (employee_id, full_name, email, mobile_number, whatsapp_number, department, designation, reporting_manager,
        reporting_manager_whatsapp, joining_date, status, created_by)
      values (n->>'employee_id', n->>'full_name', n->>'email', n->>'mobile_number', n->>'whatsapp_number', n->>'department', n->>'designation',
        n->>'reporting_manager', n->>'reporting_manager_whatsapp', (n->>'joining_date')::date, n->>'status', auth.uid());
    elsif p_apply and st = 'update' then
      update bd_test.employees set full_name = n->>'full_name', email = n->>'email', mobile_number = n->>'mobile_number', whatsapp_number = n->>'whatsapp_number',
        department = n->>'department', designation = n->>'designation', reporting_manager = n->>'reporting_manager',
        reporting_manager_whatsapp = n->>'reporting_manager_whatsapp', joining_date = (n->>'joining_date')::date, status = n->>'status', updated_at = now()
      where id = ex.id;
    end if;
  end loop;

  if p_apply then
    insert into bd_test.import_logs (file_name, mode, total, added, updated, skipped, failed, errors, imported_by, imported_by_name)
    values (p_file, p_mode, i, c_new, c_upd, c_same + c_skip, c_bad, fail, auth.uid(), bd_test.actor_name());
  end if;
  return jsonb_build_object('total', i, 'new', c_new, 'update', c_upd, 'unchanged', c_same, 'exists_skipped', c_skip, 'invalid', c_bad,
    'duplicates', c_dup, 'applied', p_apply, 'rows', out, 'failures', fail);
end $$;

-- Assign / reassign orders to a BD owner (one or many). Keeps full history.
create or replace function public.bdt_assign_orders(p_orders uuid[], p_bd uuid, p_reason text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform bd_test.assert_admin();
  if p_bd is not null and not exists (select 1 from bd_test.employees where id = p_bd and status = 'Active') then
    raise exception 'Choose an active BD employee.'; end if;
  with old as (select id, bd_owner_id from bd_test.orders where id = any (p_orders) and bd_owner_id is distinct from p_bd),
  upd as (update bd_test.orders o set bd_owner_id = p_bd from old where o.id = old.id returning o.id, old.bd_owner_id prev)
  insert into bd_test.assignment_history (order_id, previous_bd_id, new_bd_id, reason, changed_by, changed_by_name)
  select id, prev, p_bd, nullif(trim(coalesce(p_reason, '')), ''), auth.uid(), bd_test.actor_name() from upd;
  get diagnostics n = row_count;
  return n;
end $$;

-- Test stage change on the COPY of an order (production is not touched). Fires the WhatsApp notification.
create or replace function public.bdt_update_stage(p_order uuid, p_stage public.shipment_stage, p_remarks text default null, p_next text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o bd_test.orders;
begin
  perform bd_test.assert_admin();
  select * into o from bd_test.orders where id = p_order for update;
  if o.id is null then raise exception 'Order not found.'; end if;
  if o.current_stage = p_stage then raise exception 'Order is already at %.', p_stage; end if;
  update bd_test.orders set previous_stage = current_stage, current_stage = p_stage, stage_entered_at = now(), last_activity_at = now(),
    remarks = coalesce(nullif(trim(p_remarks), ''), remarks), next_action = coalesce(nullif(trim(p_next), ''), next_action),
    delivery_date = case when p_stage in ('Delivered', 'POD received') then coalesce(delivery_date, bd_test.ist_today()) else delivery_date end
  where id = p_order;
  insert into bd_test.order_updates (order_id, previous_stage, new_stage, remarks, next_action, updated_by, updated_by_name)
  values (p_order, o.current_stage, p_stage, nullif(trim(p_remarks), ''), nullif(trim(p_next), ''), auth.uid(), bd_test.actor_name());
end $$;

create or replace function public.bdt_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform bd_test.assert_admin();
  if (p->>'whatsapp_mode') = 'live' then raise exception 'Live sending is disabled in the test until the chatbot API is connected.'; end if;
  if (p->>'whatsapp_mode') = 'test_number' and not coalesce(bd_test.valid_phone(bd_test.clean_phone(p->>'test_whatsapp_number')), false) then
    raise exception 'Enter a valid test WhatsApp number.'; end if;
  update bd_test.settings set
    warn_days = coalesce((p->>'warn_days')::int, warn_days),
    critical_days = coalesce((p->>'critical_days')::int, critical_days),
    management_employee_ids = coalesce((select array_agg(upper(trim(x))) from jsonb_array_elements_text(p->'management_employee_ids') x), management_employee_ids),
    whatsapp_mode = coalesce(p->>'whatsapp_mode', whatsapp_mode),
    test_whatsapp_number = coalesce(bd_test.clean_phone(p->>'test_whatsapp_number'), test_whatsapp_number),
    sheet_url = case when p ? 'sheet_url' then nullif(trim(p->>'sheet_url'), '') else sheet_url end,
    updated_at = now()
  where id = 1;
end $$;

create or replace function public.bdt_run(p_job text, p_date date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform bd_test.assert_admin();
  case p_job
    when 'refresh' then return bd_test.refresh_from_production();
    when 'delays' then return jsonb_build_object('queued', bd_test.scan_delays());
    when 'eod' then return bd_test.generate_eod(p_date, 'manual', false);
    when 'eod_force' then return bd_test.generate_eod(p_date, 'manual', true);
    else raise exception 'Unknown job.';
  end case;
end $$;

revoke all on function public.bdt_snapshot(), public.bdt_eod_rows(bigint), public.bdt_save_employee(jsonb, uuid),
  public.bdt_set_employee_status(uuid, text, uuid), public.bdt_import_employees(jsonb, text, text, boolean),
  public.bdt_assign_orders(uuid[], uuid, text), public.bdt_update_stage(uuid, public.shipment_stage, text, text),
  public.bdt_save_settings(jsonb), public.bdt_run(text, date) from public, anon;
grant execute on function public.bdt_snapshot(), public.bdt_eod_rows(bigint), public.bdt_save_employee(jsonb, uuid),
  public.bdt_set_employee_status(uuid, text, uuid), public.bdt_import_employees(jsonb, text, text, boolean),
  public.bdt_assign_orders(uuid[], uuid, text), public.bdt_update_stage(uuid, public.shipment_stage, text, text),
  public.bdt_save_settings(jsonb), public.bdt_run(text, date) to authenticated;
revoke all on all functions in schema bd_test from public, anon, authenticated;
