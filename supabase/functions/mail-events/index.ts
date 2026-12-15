// Receives reply / bounce / unsubscribe events from the remp_mail_merge.js Apps Script.
// Body: { secret, events: [{ type: "reply"|"bounce"|"unsubscribe", email, detail? }] }
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await req.json().catch(() => ({}));
  const { data: expected } = await db.rpc("get_remp_secret", { p_name: "remp_apps_script_secret" });
  if (!expected || body.secret !== expected) return json({ error: "Unauthorized" }, 401);

  const events = Array.isArray(body.events) ? body.events.slice(0, 200) : [];
  const results = [];
  for (const ev of events) {
    if (!["reply", "bounce", "unsubscribe"].includes(ev?.type) || !ev?.email) continue;
    const { data, error } = await db.rpc("apply_mail_event", {
      p_type: ev.type, p_email: String(ev.email), p_detail: ev.detail ? String(ev.detail).slice(0, 500) : null,
    });
    results.push({ email: ev.email, type: ev.type, ...(error ? { error: error.message } : data) });
  }
  return json({ ok: true, processed: results.length, results });
});
