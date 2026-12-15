import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { buildContactQuery, ContactRow } from './ContactsPanel';
import { VERTICAL_BY_ID } from '../lib/constants';

export default function RepliesPanel({ settings, onChanged }) {
  const [rows, setRows] = useState([]);
  const [logs, setLogs] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: e } = await buildContactQuery({ status: 'replied' }).order('replied_at', { ascending: false }).limit(200);
      if (e) throw e;
      setRows(data || []);
      const ids = (data || []).map((c) => c.id);
      if (ids.length) {
        const { data: l } = await supabase.from('outreach_logs').select('contact_id,vertical,subject_line,sent_at,reply_detected_at')
          .in('contact_id', ids).order('sent_at', { ascending: false });
        const byContact = {};
        for (const row of l || []) if (!byContact[row.contact_id]) byContact[row.contact_id] = row;
        setLogs(byContact);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h2 className="font-bold text-slate-900">Replies — triage & hand off</h2>
        <p className="text-sm text-slate-600">
          Automation stops the moment someone replies. Read their reply in the remprentals@gmail.com inbox, then push property-management
          wins to Owners Deck, or mark them Do-Not-Contact if they're not interested.
        </p>
      </div>
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {loading ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y">
          {rows.map((c) => (
            <div key={c.id}>
              {logs[c.id] && (
                <div className="px-4 pt-3 text-[11px] text-violet-700">
                  Replied {c.replied_at ? new Date(c.replied_at).toLocaleString() : ''} to "{logs[c.id].subject_line}"
                  {' '}({VERTICAL_BY_ID[logs[c.id].vertical]?.label})
                </div>
              )}
              <ContactRow contact={c} settings={settings} defaultOpen onSaved={() => { load(); onChanged?.(); }} />
            </div>
          ))}
          {rows.length === 0 && <p className="p-6 text-sm text-slate-500 text-center">No open replies. 🎉</p>}
        </div>
      )}
    </div>
  );
}
