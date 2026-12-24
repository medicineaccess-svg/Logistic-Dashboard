// TEST: receives signed WhatsApp events from the Ikris chatbot (message.status / message.received)
// and records them in the bd_test sandbox via public.bdt_webhook_event (token-guarded).
// Callback URL: https://<project>.supabase.co/functions/v1/bdt-whatsapp-webhook?token=<bd_test.settings.webhook_token>
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? req.headers.get("x-webhook-token") ?? "";

  // "Validate URL" checks usually send GET/HEAD/OPTIONS: answer OK without touching the database.
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return json({ ok: true, service: "ikris-bd-test-webhook" });
  }
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);

  const raw = await req.text();
  if (raw.length > 200_000) return json({ ok: false, error: "payload too large" }, 413);
  let payload: unknown;
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ ok: false, error: "invalid JSON" }, 400);
  }
  const signature =
    req.headers.get("x-ikris-signature") ?? req.headers.get("x-signature") ?? req.headers.get("x-hub-signature-256") ?? null;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/bdt_webhook_event`, {
    method: "POST",
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token, p_payload: payload, p_signature: signature }),
  });
  if (res.status === 401 || res.status === 403) return json({ ok: false, error: "unauthorized" }, 401);
  if (!res.ok) {
    const t = await res.text();
    if (/unauthorized/i.test(t)) return json({ ok: false, error: "unauthorized" }, 401);
    console.error("bdt_webhook_event failed", res.status, t.slice(0, 300));
    return json({ ok: false, error: "temporary error" }, 500); // chatbot retries
  }
  return json(await res.json());
});
