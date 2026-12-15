import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, KeyRound, Loader2, Play, Save, XCircle } from 'lucide-react';
import { supabase, unwrap, callFunction } from '../lib/supabase';
import { VERTICAL_BY_ID } from '../lib/constants';

const FIELDS = [
  ['business_postal_address', 'Business mailing address (required in every email by CAN-SPAM)', 'text', '123 Main St, Suite 100, Tampa, FL 33606'],
  ['daily_send_limit', 'Daily send limit (Gmail Apps Script allows ~100/day on a free account)', 'number'],
  ['cooldown_days', 'Cooldown days before the same contact can be emailed again', 'number'],
  ['send_window_start', 'Send window start (Eastern)', 'time'],
  ['send_window_end', 'Send window end (Eastern)', 'time'],
  ['sender_name', 'Sender name', 'text'],
  ['reply_to_email', 'Reply-to inbox', 'email'],
  ['test_recipient', 'Test inbox (when set, EVERY email goes here instead of the lead, and leads are not used up)', 'email', 'you@example.com'],
  ['site_url', 'Command Center URL (used in unsubscribe links)', 'url'],
  ['owners_deck_url', 'Owners Deck URL', 'url'],
];

export default function SettingsPanel({ settings, canEdit, onSettingsChange }) {
  const [draft, setDraft] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [secretStatus, setSecretStatus] = useState(null);
  const [scriptUrl, setScriptUrl] = useState('');
  const [scriptSecret, setScriptSecret] = useState('');
  const [previews, setPreviews] = useState(null);
  const [runResult, setRunResult] = useState(null);

  useEffect(() => setDraft(settings), [settings]);
  const refreshSecrets = () => supabase.rpc('remp_secret_status').then(({ data }) => setSecretStatus(data));
  useEffect(() => { refreshSecrets(); }, []);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const patch = Object.fromEntries(FIELDS.map(([k, , type]) => [k, type === 'number' ? Number(draft[k]) : (draft[k] === '' && k === 'test_recipient' ? null : draft[k])]));
      const row = unwrap(await supabase.from('system_settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1).select().single());
      onSettingsChange(row);
      setMsg('Settings saved.');
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveSecrets() {
    setBusy(true);
    setMsg(null);
    try {
      if (scriptUrl.trim()) {
        if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(scriptUrl.trim())) throw new Error('The Apps Script URL should look like https://script.google.com/macros/s/…/exec');
        unwrap(await supabase.rpc('set_remp_secret', { p_name: 'remp_apps_script_url', p_value: scriptUrl.trim() }));
      }
      if (scriptSecret.trim()) {
        if (scriptSecret.trim().length < 24) throw new Error('Use a shared secret of at least 24 characters.');
        unwrap(await supabase.rpc('set_remp_secret', { p_name: 'remp_apps_script_secret', p_value: scriptSecret.trim() }));
      }
      setScriptUrl('');
      setScriptSecret('');
      await refreshSecrets();
      setMsg('Mail connection saved.');
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  const genSecret = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    setScriptSecret(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''));
  };

  async function preview() {
    setBusy(true);
    setRunResult(null);
    try { setPreviews((await callFunction('run-icebreaker-worker', { mode: 'preview', limit: 5 })).previews); }
    catch (e) { setMsg(e.message); } finally { setBusy(false); }
  }

  async function runNow() {
    const target = settings.test_recipient ? `the TEST inbox (${settings.test_recipient})` : 'real leads';
    if (!window.confirm(`Send one batch now to ${target}?`)) return;
    setBusy(true);
    try { setRunResult(await callFunction('run-icebreaker-worker', { mode: 'run_now' })); }
    catch (e) { setMsg(e.message); } finally { setBusy(false); }
  }

  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h2 className="font-bold text-slate-900">Engine settings</h2>
        {!canEdit && <p className="text-xs text-amber-700">Only admins/managers can change settings.</p>}
        {FIELDS.map(([k, label, type, ph]) => (
          <label key={k} className="block">
            <span className="text-xs font-semibold text-slate-600">{label}</span>
            <input type={type} disabled={!canEdit} placeholder={ph} value={draft?.[k] ?? ''}
              onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm ${k === 'business_postal_address' && !draft?.[k] ? 'border-amber-400 bg-amber-50' : 'border-slate-300'}`} />
          </label>
        ))}
        {canEdit && (
          <button onClick={save} disabled={busy} className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-semibold flex items-center gap-2">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save settings
          </button>
        )}
        {msg && <p className="text-xs text-slate-700">{msg}</p>}
      </section>

      <div className="space-y-4">
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2"><KeyRound className="h-4 w-4" /> Gmail connection (remp_mail_merge.js)</h2>
          <div className="flex gap-4 text-xs">
            <Check ok={secretStatus?.apps_script_url} label="Apps Script URL" />
            <Check ok={secretStatus?.apps_script_secret} label="Shared secret" />
          </div>
          <p className="text-xs text-slate-500">
            Deploy <code>google-apps-script/remp_mail_merge.js</code> from the remprentals@gmail.com account (steps are at the top of
            that file), then paste its /exec URL and the same shared secret here. They're stored in Supabase Vault, never in the browser.
          </p>
          {canEdit && (
            <>
              <input value={scriptUrl} onChange={(e) => setScriptUrl(e.target.value)} placeholder="https://script.google.com/macros/s/…/exec"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <div className="flex gap-2">
                <input value={scriptSecret} onChange={(e) => setScriptSecret(e.target.value)} placeholder="Shared secret"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
                <button onClick={genSecret} className="text-xs rounded-lg border border-slate-300 px-3">Generate</button>
              </div>
              {scriptSecret && <p className="text-[11px] text-amber-700">Copy this secret into the Apps Script's REMP_SHARED_SECRET property before saving. It won't be shown again.</p>}
              <button onClick={saveSecrets} disabled={busy || (!scriptUrl && !scriptSecret)}
                className="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50">Save mail connection</button>
            </>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-slate-900">Test the engine</h2>
          <div className="flex flex-wrap gap-2">
            <button onClick={preview} disabled={busy} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold flex items-center gap-2">
              <Eye className="h-4 w-4" /> Preview next 5 emails
            </button>
            {canEdit && (
              <button onClick={runNow} disabled={busy} className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-semibold flex items-center gap-2">
                <Play className="h-4 w-4" /> Run one batch now
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-500">Preview never sends anything. "Run one batch now" ignores the time window but still honors the switch, daily limit, cooldown and DNC. With a test inbox set it sends 3 emails there and doesn't use up any leads.</p>
          {runResult && <pre className="text-xs bg-slate-50 rounded p-2">{JSON.stringify(runResult, null, 2)}</pre>}
          {previews && (
            <div className="space-y-3 max-h-[600px] overflow-auto">
              {previews.length === 0 && <p className="text-sm text-slate-500">Nobody is ready to email right now.</p>}
              {previews.map((p, i) => (
                <div key={i} className="rounded-lg border border-slate-200 p-3">
                  <div className="text-[11px] text-slate-500">To {p.contact} &lt;{p.email}&gt; • {VERTICAL_BY_ID[p.vertical]?.label} • {p.template}</div>
                  {p.error ? <p className="text-xs text-rose-600">{p.error}</p> : (
                    <>
                      <p className="text-sm font-semibold mt-1">{p.subject}</p>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 mt-1">{p.body}</pre>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Check({ ok, label }) {
  return (
    <span className={`flex items-center gap-1 font-semibold ${ok ? 'text-emerald-700' : 'text-slate-400'}`}>
      {ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />} {label}
    </span>
  );
}
