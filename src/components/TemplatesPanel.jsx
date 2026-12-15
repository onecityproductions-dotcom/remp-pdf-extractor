import { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { supabase, unwrap } from '../lib/supabase';
import { VERTICAL_BY_ID } from '../lib/constants';

const SAMPLE = {
  first_name: 'Maria',
  county: 'Hillsborough',
  street_address: '1234 Bayshore Blvd',
  property_list: '• 1234 Bayshore Blvd, Tampa (98 days on market)\n• 5678 West Shore Blvd, Tampa (112 days on market)',
};
const fill = (t) => Object.entries(SAMPLE).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, v), t);

export default function TemplatesPanel({ canEdit, settings }) {
  const [templates, setTemplates] = useState([]);
  const [selected, setSelected] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    supabase.from('email_templates').select('*').order('vertical').then(({ data }) => {
      setTemplates(data || []);
      if (data?.length) { setSelected(data[0].key); setDraft(data[0]); }
    });
  }, []);

  function pick(key) {
    const t = templates.find((x) => x.key === key);
    setSelected(key);
    setDraft(t);
    setMsg(null);
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const row = unwrap(await supabase.from('email_templates')
        .update({ subject: draft.subject, body: draft.body, active: draft.active, updated_at: new Date().toISOString() })
        .eq('key', draft.key).select().single());
      setTemplates(templates.map((t) => (t.key === row.key ? row : t)));
      setMsg('Saved.');
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!draft) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  const footer = `\n\n--\n${settings?.business_postal_address || '[YOUR MAILING ADDRESS — set in Settings]'}\nNot interested? Unsubscribe here: ${settings?.site_url || ''}/unsubscribe?t=… (or just reply "stop").`;

  return (
    <div className="grid lg:grid-cols-[260px_1fr] gap-4">
      <div className="bg-white rounded-2xl border border-slate-200 divide-y h-fit">
        {templates.map((t) => (
          <button key={t.key} onClick={() => pick(t.key)}
            className={`w-full text-left px-4 py-3 text-sm ${selected === t.key ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
            <div className="font-semibold text-slate-800">{VERTICAL_BY_ID[t.vertical]?.emoji} {t.label}</div>
            <div className="text-[11px] text-slate-500">{t.applies_to_role ? `Only for ${t.applies_to_role.replace('_', ' ')}s` : 'Default for this vertical'}{!t.active && ' • INACTIVE'}</div>
          </button>
        ))}
      </div>
      <div className="grid xl:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold text-slate-900">Edit</h3>
          <p className="text-[11px] text-slate-500">Merge fields: {'{{first_name}} {{property_list}} {{street_address}} {{county}}'}. The unsubscribe footer is added automatically.</p>
          <input disabled={!canEdit} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold" />
          <textarea disabled={!canEdit} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={20}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" disabled={!canEdit} checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> Active
          </label>
          {canEdit && (
            <button onClick={save} disabled={busy} className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-semibold flex items-center gap-2">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save template
            </button>
          )}
          {msg && <p className="text-xs text-slate-600">{msg}</p>}
        </div>
        <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4">
          <h3 className="font-bold text-slate-900 mb-2">Preview (sample contact)</h3>
          <p className="text-sm font-semibold text-slate-800 mb-3">{fill(draft.subject)}</p>
          <pre className="whitespace-pre-wrap font-sans text-sm text-slate-700">{fill(draft.body) + footer}</pre>
        </div>
      </div>
    </div>
  );
}
