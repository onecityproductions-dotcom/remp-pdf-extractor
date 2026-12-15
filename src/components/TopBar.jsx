import { useState } from 'react';
import { AlertTriangle, Building2, Loader2, LogOut, Power, Send, Inbox, Users } from 'lucide-react';
import { supabase, unwrap } from '../lib/supabase';

export default function TopBar({ settings, stats, role, onSettingsChange, onSignOut, setupIssues }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const active = !!settings?.icebreaker_active;
  const canToggle = role === 'admin' || role === 'manager';
  const blocked = setupIssues.length > 0;

  async function toggle() {
    if (!canToggle) return;
    if (!active && blocked) {
      setErr(`Finish setup first: ${setupIssues.join('; ')}`);
      return;
    }
    if (!active && !window.confirm(
      `Turn the Icebreaker ON?\n\nIt will email up to ${settings.daily_send_limit} Ready leads per weekday ` +
      `(${settings.send_window_start.slice(0, 5)}–${settings.send_window_end.slice(0, 5)} ET) until you turn it OFF.` +
      (settings.test_recipient ? `\n\nTEST MODE is on: every email goes to ${settings.test_recipient} instead.` : ''))) return;
    setBusy(true);
    setErr(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const row = unwrap(await supabase.from('system_settings')
        .update({ icebreaker_active: !active, updated_at: new Date().toISOString(), updated_by: user?.id })
        .eq('id', 1).select().single());
      onSettingsChange(row);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  const sent = settings?.sends_today_count ?? 0;
  const limit = settings?.daily_send_limit ?? 0;
  const pct = limit ? Math.min(100, Math.round((sent / limit) * 100)) : 0;

  return (
    <header className="bg-slate-900 text-white">
      <div className="max-w-7xl mx-auto px-4 py-4 flex flex-wrap items-center gap-4 justify-between">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-500 flex items-center justify-center"><Building2 className="h-5 w-5" /></div>
          <div>
            <h1 className="font-bold leading-tight">REMP Lead Command Center</h1>
            <p className="text-[11px] text-slate-400">REMP • Feel Great RE • Lend OS • Vetted Trade Partners — Hillsborough · Pinellas · Pasco</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Stat icon={Users} label="Contacts" value={stats?.contacts ?? '—'} />
          <Stat icon={Send} label="Ready queue" value={stats?.queued_ready ?? '—'} />
          <Stat icon={Inbox} label="Open replies" value={stats?.replies_open ?? '—'} highlight={stats?.replies_open > 0} />

          <div className="bg-slate-800 rounded-xl px-3 py-2 min-w-[150px]">
            <div className="flex justify-between text-[11px] text-slate-400"><span>Sent today</span><span>{sent}/{limit}</span></div>
            <div className="mt-1 h-1.5 bg-slate-700 rounded-full overflow-hidden">
              <div className="h-full bg-emerald-400 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <button onClick={toggle} disabled={busy || !canToggle}
            title={canToggle ? '' : 'Only admins/managers can flip the switch'}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 font-bold text-sm shadow transition
              ${active ? 'bg-emerald-500 hover:bg-emerald-600 text-white ring-2 ring-emerald-300' : 'bg-slate-700 hover:bg-slate-600 text-slate-200'}
              disabled:opacity-60`}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
            Icebreaker {active ? 'ON' : 'OFF'}
          </button>

          <button onClick={onSignOut} className="text-slate-400 hover:text-white p-2" title="Sign out"><LogOut className="h-4 w-4" /></button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 pb-3 flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-slate-400">
        {settings?.test_recipient && <span className="text-amber-300 font-semibold">TEST MODE → all emails go to {settings.test_recipient}</span>}
        {settings?.last_run_at && <span>Last run {new Date(settings.last_run_at).toLocaleString()}: {settings.last_run_status}</span>}
        {blocked && <span className="text-amber-300 flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> Setup needed: {setupIssues.join(' • ')}</span>}
        {err && <span className="text-rose-300">{err}</span>}
      </div>
    </header>
  );
}

function Stat({ icon: Icon, label, value, highlight }) {
  return (
    <div className={`rounded-xl px-3 py-2 ${highlight ? 'bg-violet-600' : 'bg-slate-800'}`}>
      <div className="flex items-center gap-1 text-[11px] text-slate-300"><Icon className="h-3 w-3" />{label}</div>
      <div className="text-sm font-bold">{typeof value === 'number' ? value.toLocaleString() : value}</div>
    </div>
  );
}
