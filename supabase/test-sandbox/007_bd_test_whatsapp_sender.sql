-- TEST ONLY (bd_test sandbox): real WhatsApp sending to ONE test number through the Ikris chatbot
-- API Integration Center. Production tables/functions are not touched.
-- Edge function: supabase/functions/bdt-send-whatsapp (secret IKRIS_CHATBOT_KEY, verify_jwt=false).

alter table bd_test.settings
  add column if not exists wa_api_url text not null default 'https://mdyniigwwhupdnxwtnvo.supabase.co/functions/v1/integrations',
  add column if not exists wa_integration text not null default 'whatsapp',
  add column if not exists wa_phone_number_id text,
  add column if not exists wa_send_mode text not null default 'text' check (wa_send_mode in ('text','template')),
  add column if not exists wa_template_name text,
  add column if not exists wa_template_lang text not null default 'en',
  add column if not exists test_hourly_cap int not null default 20,
  add column if not exists test_npp_only boolean not null default true,
  add column if not exists sender_token text not null default encode(extensions.gen_random_bytes(24),'hex');

CREATE OR REPLACE FUNCTION public.bdt_claim_notifications(p_token text, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s bd_test.settings; v_room int; r jsonb;
begin
  select * into s from bd_test.settings where id = 1;
  if p_token is null or p_token <> s.sender_token then raise exception 'unauthorized' using errcode = '42501'; end if;
  if s.whatsapp_mode = 'dry_run' then return jsonb_build_object('mode', 'dry_run', 'items', '[]'::jsonb); end if;
  v_room := greatest(0, s.test_hourly_cap - (select count(*) from bd_test.notifications where status in ('sent', 'delivered', 'read', 'processing') and updated_at > now() - interval '1 hour'));
  with due as (
    select id from bd_test.notifications
    where status = 'pending' and coalesce(next_attempt_at, now()) <= now()
    order by id limit least(greatest(p_limit, 0), v_room)
    for update skip locked),
  upd as (
    update bd_test.notifications n set status = 'processing', attempts = attempts + 1, updated_at = now()
    from due where n.id = due.id
    returning n.id, n.recipient_whatsapp, n.message, n.attempts)
  select coalesce(jsonb_agg(to_jsonb(upd)), '[]') into r from upd;
  return jsonb_build_object('mode', s.whatsapp_mode, 'api_url', s.wa_api_url, 'integration', s.wa_integration,
    'phone_number_id', s.wa_phone_number_id, 'send_mode', s.wa_send_mode, 'template', s.wa_template_name, 'lang', s.wa_template_lang,
    'room', v_room, 'items', r);
end $function$
;

CREATE OR REPLACE FUNCTION public.bdt_mark_notification(p_token text, p_id bigint, p_ok boolean, p_provider_id text DEFAULT NULL::text, p_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s bd_test.settings; n bd_test.notifications;
begin
  select * into s from bd_test.settings where id = 1;
  if p_token is null or p_token <> s.sender_token then raise exception 'unauthorized' using errcode = '42501'; end if;
  select * into n from bd_test.notifications where id = p_id for update;
  if n.id is null or n.status <> 'processing' then return; end if;
  if p_ok then
    update bd_test.notifications set status = 'sent', provider_message_id = left(p_provider_id, 200), last_error = null, updated_at = now() where id = p_id;
  elsif n.attempts < 4 then  -- retry with exponential backoff: 2, 4, 8 minutes
    update bd_test.notifications set status = 'pending', next_attempt_at = now() + make_interval(mins => power(2, n.attempts)::int),
      last_error = left(coalesce(p_error, 'Send failed'), 500), updated_at = now() where id = p_id;
  else
    update bd_test.notifications set status = 'failed', last_error = left(coalesce(p_error, 'Send failed'), 500), updated_at = now() where id = p_id;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.bdt_save_settings(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform bd_test.assert_admin();
  if (p->>'whatsapp_mode') = 'live' then raise exception 'Live sending is disabled in the test. Use test_number mode.'; end if;
  if (p->>'whatsapp_mode') = 'test_number' and not coalesce(bd_test.valid_phone(bd_test.clean_phone(p->>'test_whatsapp_number')), false) then
    raise exception 'Enter a valid test WhatsApp number.'; end if;
  if (p->>'wa_send_mode') is not null and (p->>'wa_send_mode') not in ('text','template') then
    raise exception 'Send mode must be text or template.'; end if;
  if (p->>'wa_phone_number_id') is not null and nullif(trim(p->>'wa_phone_number_id'),'') !~ '^[0-9]{6,25}$' then
    raise exception 'WhatsApp phone number ID must be digits only.'; end if;
  update bd_test.settings set
    warn_days = coalesce((p->>'warn_days')::int, warn_days),
    critical_days = coalesce((p->>'critical_days')::int, critical_days),
    management_employee_ids = coalesce((select array_agg(upper(trim(x))) from jsonb_array_elements_text(p->'management_employee_ids') x), management_employee_ids),
    whatsapp_mode = coalesce(p->>'whatsapp_mode', whatsapp_mode),
    test_whatsapp_number = coalesce(bd_test.clean_phone(p->>'test_whatsapp_number'), test_whatsapp_number),
    sheet_url = case when p ? 'sheet_url' then nullif(trim(p->>'sheet_url'), '') else sheet_url end,
    wa_phone_number_id = case when p ? 'wa_phone_number_id' then nullif(trim(p->>'wa_phone_number_id'),'') else wa_phone_number_id end,
    wa_integration = coalesce(nullif(trim(p->>'wa_integration'),''), wa_integration),
    wa_send_mode = coalesce(p->>'wa_send_mode', wa_send_mode),
    wa_template_name = case when p ? 'wa_template_name' then nullif(trim(p->>'wa_template_name'),'') else wa_template_name end,
    wa_template_lang = coalesce(nullif(trim(p->>'wa_template_lang'),''), wa_template_lang),
    test_hourly_cap = least(greatest(coalesce((p->>'test_hourly_cap')::int, test_hourly_cap),1),100),
    updated_at = now()
  where id = 1;
end $function$
;

CREATE OR REPLACE FUNCTION bd_test.enqueue(p_kind text, p_order uuid, p_emp uuid, p_message text, p_dedupe text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e bd_test.employees;
  s bd_test.settings;
  o bd_test.orders;
  v_status text;
  v_err text;
  v_to text;
begin
  select * into s from bd_test.settings where id = 1;
  if p_emp is not null then select * into e from bd_test.employees where id = p_emp; end if;
  if p_order is not null then select * into o from bd_test.orders where id = p_order; end if;
  v_to := case when s.whatsapp_mode = 'test_number' then s.test_whatsapp_number else e.whatsapp_number end;
  if p_emp is null then v_status := 'skipped'; v_err := 'No BD owner assigned to this order';
  elsif e.status <> 'Active' then v_status := 'skipped'; v_err := 'BD owner is inactive';
  elsif not e.whatsapp_enabled then v_status := 'skipped'; v_err := 'WhatsApp notifications switched off for this employee';
  elsif v_to is null or not bd_test.valid_phone(v_to) then v_status := 'skipped'; v_err := 'No valid WhatsApp number';
  elsif s.whatsapp_mode = 'dry_run' then v_status := 'dry_run'; v_err := 'Not sent – WhatsApp provider not configured (dry run)';
  elsif s.whatsapp_mode = 'test_number' and p_kind <> 'status_change' then v_status := 'dry_run'; v_err := 'Test mode: delay alerts are not sent';
  elsif s.whatsapp_mode = 'test_number' and s.test_npp_only and o.department is distinct from 'NPP' then v_status := 'dry_run'; v_err := 'Test mode: only NPP orders are sent';
  else v_status := 'pending';
  end if;
  insert into bd_test.notifications (kind, order_id, recipient_employee_id, recipient_name, recipient_whatsapp, message, status, dedupe_key, last_error, next_attempt_at)
  values (p_kind, p_order, p_emp,
          case when s.whatsapp_mode = 'test_number' and v_status = 'pending' then coalesce(e.full_name, '') || ' → TEST NUMBER' else e.full_name end,
          v_to,
          case when s.whatsapp_mode = 'test_number' then '[TEST – would go to ' || coalesce(e.full_name, 'BD owner') || E']\n\n' || p_message else p_message end,
          v_status, p_dedupe, v_err, case when v_status = 'pending' then now() end)
  on conflict (dedupe_key) do nothing;
end $function$
;

grant execute on function public.bdt_claim_notifications(text,int) to anon, authenticated;
grant execute on function public.bdt_mark_notification(text,bigint,boolean,text,text) to anon, authenticated;

update bd_test.settings set whatsapp_mode='test_number', test_whatsapp_number='+918448645084', test_npp_only=true where id=1;

select cron.schedule('bdt-send-whatsapp','* * * * *', $c$
  select net.http_post(
    url := 'https://mmqesztrrwmmqiuadvyi.supabase.co/functions/v1/bdt-send-whatsapp',
    headers := jsonb_build_object('Content-Type','application/json','x-sender-token',(select sender_token from bd_test.settings where id=1)),
    body := '{}'::jsonb)
  where exists (select 1 from bd_test.notifications where status='pending' and coalesce(next_attempt_at, now()) <= now())
$c$);

-- v2: chatbot template API (integration wa_templates_send, template logistics_order_status_update, 11 variables:
-- BD name, Patient, Order ID, Medicine, Program, Previous status, New status, Updated by, Updated at, Remarks, Next action;
-- idempotency_key = <order code>-<new status>). bdt_claim_notifications now returns item.tpl for status_change rows.
alter table bd_test.settings add column if not exists wa_template_integration text not null default 'wa_templates_send';
alter table bd_test.notifications drop constraint if exists notifications_kind_check;
alter table bd_test.notifications add constraint notifications_kind_check check (kind in ('status_change','delay_critical','assignment','daily_summary'));
update bd_test.settings set wa_send_mode='template', wa_template_name='logistics_order_status_update', wa_template_lang='en' where id=1;
-- (function body of bdt_claim_notifications v2 applied directly; see pg_get_functiondef)
