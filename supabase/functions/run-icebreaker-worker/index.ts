// REMP Autonomous Icebreaker Worker
// Called every 15 min on weekdays by pg_cron (x-worker-secret), or by signed-in staff from the Command Center:
//   { mode: "preview", limit }  -> render the next emails without sending or claiming anything
//   { mode: "run_now" }         -> run one batch now (ignores the time window; still honors switch, quota, DNC)
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-worker-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Settings = {
  icebreaker_active: boolean; daily_send_limit: number; sends_today_count: number;
  send_window_start: string; send_window_end: string; timezone: string;
  business_postal_address: string; sender_name: string; reply_to_email: string;
  site_url: string; test_recipient: string | null;
};
type Template = { key: string; vertical: string; applies_to_role: string | null; subject: string; body: string };
type Prop = { property_id: string; street_address: string; city: string | null; county: string; days_on_market: number | null };
type Claimed = {
  contact_id: string; full_name: string; first_name: string; role: string; email: string;
  unsubscribe_token: string; primary_vertical: string; grouped_properties: Prop[];
};

async function secret(name: string): Promise<string | null> {
  const { data } = await db.rpc("get_remp_secret", { p_name: name });
  return (data as string) || null;
}

function nowInZone(tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const minutes = (parseInt(parts.hour) % 24) * 60 + parseInt(parts.minute);
  return { weekday: parts.weekday as string, minutes };
}
const toMinutes = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

function pickTemplate(templates: Template[], vertical: string, role: string): Template | null {
  const pool = templates.filter((t) => t.vertical === vertical);
  return pool.find((t) => t.applies_to_role === role) ?? pool.find((t) => !t.applies_to_role) ?? null;
}

export function render(c: Claimed, t: Template, s: Settings) {
  const props = c.grouped_properties ?? [];
  const county = props[0]?.county ?? "Hillsborough";
  const street = props.length === 1 ? props[0].street_address : `your properties in ${county} County`;
  const list = props.map((p) =>
    `• ${p.street_address}${p.city ? `, ${p.city}` : ""}${p.days_on_market ? ` (${p.days_on_market} days on market)` : ""}`
  ).join("\n");
  const fill = (txt: string) => txt
    .replaceAll("{{first_name}}", c.first_name || "there")
    .replaceAll("{{property_list}}", list)
    .replaceAll("{{street_address}}", street)
    .replaceAll("{{county}}", county);
  const site = s.site_url.replace(/\/$/, "");
  const footer = `\n\n--\n${s.business_postal_address}\n` +
    `Not interested? Unsubscribe here: ${site}/unsubscribe?t=${c.unsubscribe_token} (or just reply "stop").`;
  return { subject: fill(t.subject), body: fill(t.body) + footer };
}

async function sendViaAppsScript(url: string, sharedSecret: string, msg: Record<string, string>) {
  const res = await fetch(url, {
    method: "POST", redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ secret: sharedSecret, ...msg }),
  });
  const text = await res.text();
  let out: { ok?: boolean; error?: string } = {};
  try { out = JSON.parse(text); } catch { /* Apps Script returned HTML */ }
  if (!res.ok || !out.ok) throw new Error(out.error || `Apps Script HTTP ${res.status}: ${text.slice(0, 200)}`);
}

async function setStatus(status: string) {
  await db.from("system_settings").update({ last_run_at: new Date().toISOString(), last_run_status: status.slice(0, 500) }).eq("id", 1);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const body = await req.json().catch(() => ({}));
  const mode: "cron" | "preview" | "run_now" = body.mode === "preview" ? "preview" : body.mode === "run_now" ? "run_now" : "cron";

  // ---- Auth ----
  if (mode === "cron") {
    const expected = await secret("remp_worker_secret");
    if (!expected || req.headers.get("x-worker-secret") !== expected) return json({ error: "Unauthorized" }, 401);
  } else {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await db.auth.getUser(jwt);
    if (!u?.user) return json({ error: "Sign in required" }, 401);
    const { data: role } = await db.rpc("remp_staff_check", { p_uid: u.user.id });
    if (!role) return json({ error: "Active REMP staff only" }, 403);
  }

  await db.rpc("reset_daily_counter_if_needed");
  const { data: s, error: sErr } = await db.from("system_settings").select("*").eq("id", 1).single<Settings>();
  if (sErr || !s) return json({ error: "Settings missing" }, 500);
  const { data: templates } = await db.from("email_templates").select("*").eq("active", true);

  // ---- Preview: render without claiming ----
  if (mode === "preview") {
    const { data: rows } = await db.rpc("claim_icebreaker_batch", { p_batch_size: Math.min(Number(body.limit) || 5, 25), p_preview: true });
    const previews = ((rows as Claimed[]) || []).map((c) => {
      const t = pickTemplate(templates as Template[], c.primary_vertical, c.role);
      if (!t) return { contact: c.full_name, email: c.email, vertical: c.primary_vertical, error: "No active template" };
      const r = render(c, t, s);
      return { contact: c.full_name, email: c.email, vertical: c.primary_vertical, template: t.key, ...r };
    });
    return json({ ok: true, previews, postal_address_set: !!s.business_postal_address.trim() });
  }

  // ---- Gates ----
  const testMode = !!s.test_recipient?.trim();
  if (mode === "cron" && !s.icebreaker_active) return json({ ok: true, skipped: "Icebreaker is OFF" });
  if (mode === "run_now" && !s.icebreaker_active && !testMode) {
    return json({ ok: false, skipped: "Turn the Icebreaker ON, or set a test inbox in Settings, to run a batch." });
  }
  const { weekday, minutes } = nowInZone(s.timezone);
  const start = toMinutes(s.send_window_start), end = toMinutes(s.send_window_end);
  if (mode === "cron" && (["Sat", "Sun"].includes(weekday) || minutes < start || minutes >= end)) {
    return json({ ok: true, skipped: "Outside send window" });
  }
  if (!s.business_postal_address.trim()) {
    await setStatus("Blocked: add your business mailing address in Settings (required in every email).");
    return json({ ok: false, skipped: "Postal address missing" });
  }
  const url = await secret("remp_apps_script_url");
  const shared = await secret("remp_apps_script_secret");
  if (!url || !shared) {
    await setStatus("Blocked: connect the Gmail Apps Script (URL + secret) in Settings.");
    return json({ ok: false, skipped: "Mail endpoint not configured" });
  }

  // ---- Pacing: spread the remaining daily quota across the remaining 15-minute slots ----
  let batch: number;
  if (testMode) {
    batch = 3;
  } else {
    const remaining = Math.max(0, s.daily_send_limit - s.sends_today_count);
    if (remaining === 0) { await setStatus(`Daily limit reached (${s.daily_send_limit}).`); return json({ ok: true, skipped: "Daily limit reached" }); }
    const slotsLeft = mode === "run_now" ? 1 : Math.max(1, Math.floor((end - minutes) / 15));
    batch = Math.min(10, Math.ceil(remaining / slotsLeft), remaining);
  }

  const { data: claimed, error: cErr } = await db.rpc("claim_icebreaker_batch", { p_batch_size: batch, p_preview: false });
  if (cErr) { await setStatus(`Claim failed: ${cErr.message}`); return json({ error: cErr.message }, 500); }

  let sent = 0, failed = 0;
  for (const c of (claimed as Claimed[]) || []) {
    const t = pickTemplate(templates as Template[], c.primary_vertical, c.role);
    const propIds = (c.grouped_properties || []).map((p) => p.property_id);
    if (!t) {
      await db.rpc("record_icebreaker_send", { p_contact_id: c.contact_id, p_vertical: c.primary_vertical, p_property_ids: propIds,
        p_template_key: null, p_subject: "(no template)", p_body: "", p_recipient: c.email, p_success: false,
        p_error: `No active template for ${c.primary_vertical}`, p_is_test: testMode });
      failed++; continue;
    }
    const { subject, body: text } = render(c, t, s);
    const to = testMode ? s.test_recipient!.trim() : c.email;
    try {
      await sendViaAppsScript(url, shared, {
        to, subject: testMode ? `[TEST → ${c.email}] ${subject}` : subject, body: text,
        name: s.sender_name, replyTo: s.reply_to_email,
      });
      await db.rpc("record_icebreaker_send", { p_contact_id: c.contact_id, p_vertical: c.primary_vertical, p_property_ids: propIds,
        p_template_key: t.key, p_subject: subject, p_body: text, p_recipient: to, p_success: true, p_error: null, p_is_test: testMode });
      sent++;
    } catch (e) {
      await db.rpc("record_icebreaker_send", { p_contact_id: c.contact_id, p_vertical: c.primary_vertical, p_property_ids: propIds,
        p_template_key: t.key, p_subject: subject, p_body: text, p_recipient: to, p_success: false,
        p_error: String((e as Error).message || e).slice(0, 500), p_is_test: testMode });
      failed++;
    }
  }

  const status = `${testMode ? "TEST MODE — " : ""}Sent ${sent}, failed ${failed} (${mode}).`;
  await setStatus(status);
  return json({ ok: true, sent, failed, test_mode: testMode });
});
