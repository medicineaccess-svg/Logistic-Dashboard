// TEST: sends queued WhatsApp messages from the bd_test sandbox through the Ikris chatbot
// API Integration Center (integration "whatsapp" = WhatsApp Cloud API). Called every minute by pg_cron.
// Secrets: IKRIS_CHATBOT_KEY (project key ikr_live_…). Guarded by x-sender-token (bd_test.settings.sender_token).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const CHATBOT_KEY = Deno.env.get("IKRIS_CHATBOT_KEY") ?? "";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${fn} ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

interface Item { id: number; recipient_whatsapp: string; message: string; attempts: number; tpl: { idempotency_key: string; variables: string[] } | null }

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "method not allowed" }, 405);
  const token = req.headers.get("x-sender-token") ?? "";
  let claim: { mode: string; api_url: string; integration: string; template_integration: string; phone_number_id: string | null; send_mode: string; template: string | null; lang: string; items: Item[] };
  try {
    claim = await rpc("bdt_claim_notifications", { p_token: token, p_limit: 10 });
  } catch (e) {
    const msg = String(e);
    return json({ ok: false, error: /unauthorized/i.test(msg) ? "unauthorized" : "claim failed" }, /unauthorized/i.test(msg) ? 401 : 500);
  }
  const items = claim.items ?? [];
  if (!items.length) return json({ ok: true, sent: 0, mode: claim.mode });

  const results: { id: number; ok: boolean; error?: string }[] = [];
  for (const it of items) {
    let ok = false, providerId: string | null = null, error: string | null = null;
    try {
      if (!CHATBOT_KEY) throw new Error("IKRIS_CHATBOT_KEY secret is not set");
      const to = it.recipient_whatsapp.replace(/[^0-9]/g, "");
      const useTemplate = claim.send_mode === "template" && !!claim.template && !!it.tpl;
      let payload: Record<string, unknown>;
      if (useTemplate) {
        // Chatbot template API: wa_templates_send + approved template with 11 variables.
        payload = { action: "request", integration: claim.template_integration || "wa_templates_send", to, template: claim.template,
          language: claim.lang || "en", variables: it.tpl!.variables, idempotency_key: it.tpl!.idempotency_key };
      } else {
        // Plain text (works only inside the 24-hour window) through the WhatsApp Cloud API integration.
        if (!claim.phone_number_id) throw new Error("WhatsApp phone number ID is not set in Automation Settings");
        const wa = { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { preview_url: false, body: it.message.slice(0, 4000) } };
        payload = { action: "request", integration: claim.integration, method: "POST", path: `/${claim.phone_number_id}/messages`, body: wa };
      }
      const r = await fetch(claim.api_url, {
        method: "POST",
        headers: { "x-ikris-key": CHATBOT_KEY, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await r.text();
      let out: { status?: number; body?: unknown; ok?: boolean } = {};
      try { out = JSON.parse(text); } catch { /* not JSON */ }
      const raw = out.body === undefined ? out : out.body;
      const inner = (typeof raw === "string" ? (() => { try { return JSON.parse(raw as string); } catch { return raw; } })() : raw) as
        { messages?: { id: string }[]; id?: string; message_id?: string; wamid?: string; error?: { message?: string; code?: number } | string } | undefined;
      const st = typeof out.status === "number" ? out.status : r.status;
      const pid = inner?.messages?.[0]?.id ?? inner?.message_id ?? inner?.wamid ?? inner?.id ?? null;
      const ierr = inner?.error;
      if (r.ok && st >= 200 && st < 300 && !ierr && out.ok !== false && (pid || useTemplate)) {
        ok = true;
        providerId = pid ? String(pid) : null;
      } else {
        const em = typeof ierr === "string" ? ierr : ierr?.message;
        const code = typeof ierr === "object" && ierr?.code ? ` (code ${ierr.code})` : "";
        error = em ? `WhatsApp: ${em}${code}` : `Chatbot API HTTP ${r.status}/${st}: ${text.slice(0, 200)}`;
      }
    } catch (e) {
      error = String((e as Error).message ?? e).slice(0, 300);
    }
    await rpc("bdt_mark_notification", { p_token: token, p_id: it.id, p_ok: ok, p_provider_id: providerId, p_error: error }).catch(() => undefined);
    results.push({ id: it.id, ok, ...(error ? { error } : {}) });
  }
  return json({ ok: true, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results });
});
