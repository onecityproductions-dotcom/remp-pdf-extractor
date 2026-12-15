import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase, isConfigured } from './lib/supabase';
import Login from './components/Login';
import UnsubscribePage from './components/UnsubscribePage';
import TopBar from './components/TopBar';
import IngestPanel from './components/IngestPanel';
import ContactsPanel from './components/ContactsPanel';
import EnrichmentPanel from './components/EnrichmentPanel';
import RepliesPanel from './components/RepliesPanel';
import OutreachLogPanel from './components/OutreachLogPanel';
import TemplatesPanel from './components/TemplatesPanel';
import SettingsPanel from './components/SettingsPanel';
import { VERTICALS } from './lib/constants';

const TABS = [
  ['ingest', 'Ingest'],
  ['contacts', 'Contacts'],
  ['enrichment', 'Enrichment Queue'],
  ['replies', 'Replies'],
  ['log', 'Outreach Log'],
  ['templates', 'Templates'],
  ['settings', 'Settings'],
];

export default function App() {
  if (window.location.pathname.startsWith('/unsubscribe')) return <UnsubscribePage />;
  if (!isConfigured) {
    return <div className="p-8 text-sm">Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Netlify.</div>;
  }
  return <AuthedApp />;
}

function AuthedApp() {
  const [session, setSession] = useState(undefined);
  const [role, setRole] = useState(undefined);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) { setRole(undefined); return; }
    supabase.rpc('current_staff_role').then(({ data }) => setRole(data || null));
  }, [session]);

  if (session === undefined || (session && role === undefined)) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
  }
  if (!session) return <Login />;
  if (!role) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-sm text-slate-600">
        <p>{session.user.email} isn't an active REMP staff account.</p>
        <button onClick={() => supabase.auth.signOut()} className="text-indigo-600 underline">Sign out</button>
      </div>
    );
  }
  return <CommandCenter role={role} />;
}

function CommandCenter({ role }) {
  const [tab, setTab] = useState('contacts');
  const [settings, setSettings] = useState(null);
  const [stats, setStats] = useState(null);
  const [secrets, setSecrets] = useState(null);
  const canEdit = role === 'admin' || role === 'manager';

  const refresh = useCallback(async () => {
    const [s, st, sec] = await Promise.all([
      supabase.from('system_settings').select('*').eq('id', 1).single(),
      supabase.rpc('remp_dashboard_stats'),
      supabase.rpc('remp_secret_status'),
    ]);
    if (s.data) setSettings(s.data);
    if (st.data) setStats(st.data);
    if (sec.data) setSecrets(sec.data);
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 60000);
    return () => clearInterval(t);
  }, [refresh]);

  const setupIssues = [];
  if (settings && !settings.business_postal_address?.trim()) setupIssues.push('mailing address');
  if (secrets && (!secrets.apps_script_url || !secrets.apps_script_secret)) setupIssues.push('Gmail connection');

  if (!settings) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;

  return (
    <div className="min-h-screen bg-slate-50">
      <TopBar settings={settings} stats={stats} role={role} setupIssues={setupIssues}
        onSettingsChange={(s) => { setSettings(s); refresh(); }} onSignOut={() => supabase.auth.signOut()} />

      <nav className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {TABS.map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)}
              className={`px-4 py-3 text-sm font-semibold border-b-2 whitespace-nowrap ${tab === id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
              {label}
              {id === 'replies' && stats?.replies_open > 0 && <span className="ml-1.5 rounded-full bg-violet-600 text-white text-[10px] px-1.5">{stats.replies_open}</span>}
              {id === 'enrichment' && stats?.by_status?.needs_enrichment > 0 && <span className="ml-1.5 rounded-full bg-amber-100 text-amber-800 text-[10px] px-1.5">{stats.by_status.needs_enrichment.toLocaleString()}</span>}
            </button>
          ))}
        </div>
      </nav>

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {tab === 'contacts' && stats && <VerticalSummary stats={stats} />}
        {tab === 'ingest' && <IngestPanel onIngested={refresh} />}
        {tab === 'contacts' && <ContactsPanel settings={settings} onChanged={refresh} />}
        {tab === 'enrichment' && <EnrichmentPanel onChanged={refresh} />}
        {tab === 'replies' && <RepliesPanel settings={settings} onChanged={refresh} />}
        {tab === 'log' && <OutreachLogPanel />}
        {tab === 'templates' && <TemplatesPanel canEdit={canEdit} settings={settings} />}
        {tab === 'settings' && <SettingsPanel settings={settings} canEdit={canEdit} onSettingsChange={(s) => { setSettings(s); refresh(); }} />}
      </main>

      <footer className="max-w-7xl mx-auto px-4 pb-8 text-[11px] text-slate-400">
        Privacy: contact and owner data stays inside REMP and vetted partner introductions. It is never exported or sold to third-party call centers.
      </footer>
    </div>
  );
}

function VerticalSummary({ stats }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2">
      {VERTICALS.map((v) => (
        <div key={v.id} className="bg-white rounded-xl border border-slate-200 px-3 py-2" title={v.hint}>
          <div className="text-[11px] text-slate-500">{v.emoji} {v.label}</div>
          <div className="text-lg font-bold text-slate-900">{(stats.by_vertical?.[v.id] || 0).toLocaleString()}</div>
          <div className="text-[10px] text-slate-400">{v.brand}</div>
        </div>
      ))}
    </div>
  );
}
