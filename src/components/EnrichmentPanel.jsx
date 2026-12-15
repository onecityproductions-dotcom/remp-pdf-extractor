import { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Upload } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { COUNTIES, VERTICALS } from '../lib/constants';
import { downloadCsv, readSpreadsheet } from '../lib/parse';
import { buildContactQuery } from './ContactsPanel';

export default function EnrichmentPanel({ onChanged }) {
  const [county, setCounty] = useState('');
  const [vertical, setVertical] = useState('');
  const [count, setCount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    let cancel = false;
    buildContactQuery({ status: 'needs_enrichment', county, vertical }).range(0, 0)
      .then(({ count: c }) => { if (!cancel) setCount(c ?? 0); });
    return () => { cancel = true; };
  }, [county, vertical, result]);

  async function exportBatch() {
    setBusy(true);
    setError(null);
    try {
      const all = [];
      for (let from = 0; ; from += 1000) {
        const { data, error: e } = await buildContactQuery({ status: 'needs_enrichment', county, vertical })
          .order('created_at').range(from, from + 999);
        if (e) throw e;
        all.push(...data);
        if (data.length < 1000) break;
      }
      const rows = all.map((c) => {
        const p = (c.properties || [])[0] || {};
        return {
          contact_id: c.id, full_name: c.full_name, company: c.company_or_brokerage || '',
          property_address: p.street_address || '', city: p.city || '', state: 'FL', zip: p.zip_code || '',
          county: p.county || '', other_properties: (c.properties || []).slice(1).map((x) => x.street_address).join(' | '),
          known_phone: c.phone || '', email: '', phone: '',
        };
      });
      downloadCsv(`remp-enrichment-${county || 'all'}-${vertical || 'all'}-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function importFile(file) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const rows = await readSpreadsheet(file);
      const mapped = rows.map((r) => {
        const get = (...keys) => {
          for (const k of Object.keys(r)) if (keys.includes(k.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''))) return String(r[k] || '').trim();
          return '';
        };
        return {
          contact_id: get('contact_id', 'contactid'),
          email: get('email', 'email1', 'emailaddress', 'primaryemail', 'personalemail'),
          phone: get('phone', 'phone1', 'cell', 'mobile', 'wireless1', 'primaryphone'),
        };
      }).filter((r) => /^[0-9a-f-]{36}$/i.test(r.contact_id));
      if (!mapped.length) throw new Error('No rows with a contact_id column found. Re-import the file you exported from here, keeping the contact_id column.');
      const totals = { updated: 0, skipped: 0, email_already_on_other_contact: 0 };
      for (let i = 0; i < mapped.length; i += 500) {
        const { data, error: e } = await supabase.rpc('merge_enrichment', { p_rows: mapped.slice(i, i + 500) });
        if (e) throw e;
        for (const k of Object.keys(totals)) totals[k] += data?.[k] || 0;
      }
      setResult(totals);
      onChanged?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div>
          <h2 className="font-bold text-slate-900">Enrichment queue</h2>
          <p className="text-sm text-slate-600">
            Contacts with no email (or a bounced one) are held here and never emailed. Export a lookup batch, run it through your
            skip-trace provider, then re-import the same file with the <code>email</code> / <code>phone</code> columns filled in.
            Existing values are never overwritten.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 items-end">
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-500">County</span>
            <select value={county} onChange={(e) => setCounty(e.target.value)} className="mt-0.5 block rounded-lg border border-slate-300 px-2 py-2 text-sm">
              <option value="">All</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-[11px] font-semibold text-slate-500">Vertical</span>
            <select value={vertical} onChange={(e) => setVertical(e.target.value)} className="mt-0.5 block rounded-lg border border-slate-300 px-2 py-2 text-sm">
              <option value="">All</option>{VERTICALS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <div className="text-sm text-slate-700 pb-2"><b>{count?.toLocaleString() ?? '…'}</b> contacts need enrichment</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportBatch} disabled={busy || !count}
            className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm font-semibold flex items-center gap-2 disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Export lookup batch (CSV)
          </button>
          <button onClick={() => fileRef.current?.click()} disabled={busy}
            className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-semibold flex items-center gap-2 disabled:opacity-50">
            <Upload className="h-4 w-4" /> Import enriched file
          </button>
          <input ref={fileRef} type="file" hidden accept=".csv,.xlsx,.xls" onChange={(e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; }} />
        </div>
        {result && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
            {result.updated} contacts enriched (now Ready if they got an email). {result.skipped} unchanged.
            {result.email_already_on_other_contact > 0 && ` ${result.email_already_on_other_contact} emails were already on another contact and were skipped.`}
          </div>
        )}
        {error && <p className="text-sm text-rose-600">{error}</p>}
      </div>
    </div>
  );
}
