-- Callback receiver for the Ikris WhatsApp chatbot (message.status / message.received). Test sandbox only.
-- Edge Function: supabase/functions/bdt-whatsapp-webhook (verify_jwt = false; guarded by ?token=).
alter table bd_test.settings add column if not exists webhook_token text not null default encode(extensions.gen_random_bytes(24), 'hex');

create table if not exists bd_test.webhook_events (
  id bigserial primary key,
  received_at timestamptz not null default now(),
  event text,
  provider_message_id text,
  status text,
  matched_notification_id bigint references bd_test.notifications (id) on delete set null,
  signature text,
  payload jsonb not null
);
revoke all on bd_test.webhook_events from public, anon, authenticated;

create or replace function public.bdt_webhook_event(p_token text, p_payload jsonb, p_signature text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s bd_test.settings;
  v_event text; v_mid text; v_status text; v_err text; v_note bigint; v_new text;
  d jsonb := coalesce(p_payload->'data', p_payload->'message', p_payload);
begin
  select * into s from bd_test.settings where id = 1;
  if p_token is null or length(p_token) < 20 or p_token <> s.webhook_token then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if pg_column_size(p_payload) > 200000 then raise exception 'payload too large'; end if;

  v_event := coalesce(p_payload->>'event', p_payload->>'type', p_payload->>'event_type');
  v_mid := coalesce(d->>'message_id', d->>'messageId', d->>'id', d->>'wamid', p_payload->>'message_id', p_payload->>'messageId');
  v_status := lower(coalesce(d->>'status', p_payload->>'status'));
  v_err := coalesce(d->'error'->>'message', d->>'error', d->>'reason');

  if v_mid is not null then
    select id into v_note from bd_test.notifications where provider_message_id = v_mid order by id desc limit 1;
  end if;
  v_new := case v_status when 'sent' then 'sent' when 'delivered' then 'delivered' when 'read' then 'read' when 'failed' then 'failed' when 'undelivered' then 'failed' else null end;
  if v_note is not null and v_new is not null then
    update bd_test.notifications set status = v_new, updated_at = now(),
      last_error = case when v_new = 'failed' then coalesce(v_err, 'Delivery failed (reported by WhatsApp chatbot)') else null end
    where id = v_note
      and not (status = 'read' or (status = 'delivered' and v_new = 'sent'));
  end if;

  insert into bd_test.webhook_events (event, provider_message_id, status, matched_notification_id, signature, payload)
  values (v_event, v_mid, v_status, v_note, left(p_signature, 300), p_payload);
  return jsonb_build_object('ok', true, 'matched', v_note is not null);
end $$;
revoke all on function public.bdt_webhook_event(text, jsonb, text) from public;
grant execute on function public.bdt_webhook_event(text, jsonb, text) to anon, authenticated;
