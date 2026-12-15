import { Fragment, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { VERTICAL_BY_ID } from '../lib/constants';

const TONE = {
  sent: 'text-sky-700', replied: 'text-violet-700', bounced: 'text-rose-700', failed: 'text-rose-700', delivered: 'text-emerald-700', queued: 'text-slate-500',
};

export default function OutreachLogPanel() {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('');
  const [showTests, setShowTests] = useState(true);
  const [open, setOpen] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let q = supabase.from('outreach_logs')
      .select('id,vertical,template_key,subject_line,body_preview,recipient_email,delivery_status,error_message,is_test,sent_at,reply_detected_at,properties_included,contacts(full_name,company_or_brokerage)')
      .order('sent_at', { ascending: false }).limit(300);
    if (status) q = q.eq('delivery_status', status);
    if (!showTests) q = q.eq('is_test', false);
    setLoading(true);
    q.then(({ data }) => { setRows(data || []); setLoading(false); });
  }, [status, showTests]);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-4">
        <h2 className="font-bold text-slate-900 flex-1">Outreach log</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
          <option value="">All statuses</option>
          {['sent', 'replied', 'bounced', 'failed'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <label className="text-xs text-slate-600 flex items-center gap-1">
          <input type="checkbox" checked={showTests} onChange={(e) => setShowTests(e.target.checked)} /> Show test sends
        </label>
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 overflow-auto">
        {loading ? <div className="p-6"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div> : (
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>{['When', 'Contact', 'To', 'Vertical', 'Subject', 'Status'].map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <Fragment key={r.id}>
                  <tr onClick={() => setOpen(open === r.id ? null : r.id)} className="hover:bg-slate-50 cursor-pointer">
                    <td className="px-3 py-2 whitespace-nowrap">{new Date(r.sent_at).toLocaleString()}</td>
                    <td className="px-3 py-2">{r.contacts?.full_name}</td>
                    <td className="px-3 py-2">{r.recipient_email}{r.is_test && <span className="ml-1 text-amber-600 font-semibold">TEST</span>}</td>
                    <td className="px-3 py-2">{VERTICAL_BY_ID[r.vertical]?.label}</td>
                    <td className="px-3 py-2">{r.subject_line}</td>
                    <td className={`px-3 py-2 font-semibold ${TONE[r.delivery_status] || ''}`}>{r.delivery_status}</td>
                  </tr>
                  {open === r.id && (
                    <tr>
                      <td colSpan={6} className="px-3 py-3 bg-slate-50">
                        {r.error_message && <p className="text-rose-600 mb-2">{r.error_message}</p>}
                        <pre className="whitespace-pre-wrap font-sans text-slate-700">{r.body_preview}</pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-500">No emails sent yet.</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
