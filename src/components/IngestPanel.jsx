import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, ClipboardPaste, FileUp, Loader2, Trash2, UploadCloud, XCircle } from 'lucide-react';
import { supabase, accessToken } from '../lib/supabase';
import { SOURCE_PRESETS, VERTICALS, ROLES } from '../lib/constants';
import { readSpreadsheet, rowToRecord, pdfResultToRecord } from '../lib/parse';
import { processPdfBatch } from '../utils/batchProcessor';

const PDF_CUSTOM_FIELDS = [
  { name: 'days_on_market', description: 'Days on market (DOM/CDOM) as a number, or empty' },
  { name: 'year_built', description: 'Four-digit year built, or empty' },
  { name: 'asking_price', description: 'List/asking price, or empty' },
  { name: 'mailing_address', description: "Owner's mailing address if different from the property, or empty" },
];

const isSheet = (f) => /\.(csv|xlsx|xls|txt)$/i.test(f.name);
const isDoc = (f) => /\.(pdf|png|jpe?g|webp)$/i.test(f.name);

export default function IngestPanel({ onIngested }) {
  const [presetId, setPresetId] = useState('stale_mls');
  const preset = SOURCE_PRESETS.find((p) => p.id === presetId);
  const [verticals, setVerticals] = useState(preset.verticals);
  const [role, setRole] = useState(preset.role || '');
  const [absenteeOnly, setAbsenteeOnly] = useState(false);
  const [tab, setTab] = useState('files');
  const [pasteText, setPasteText] = useState('');
  const [queue, setQueue] = useState([]); // {id, file, status, error}
  const [records, setRecords] = useState([]);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  function choosePreset(id) {
    const p = SOURCE_PRESETS.find((x) => x.id === id);
    setPresetId(id);
    setVerticals(p.verticals);
    setRole(p.role || '');
  }

  const sourceTag = useMemo(() => `${presetId}:${new Date().toISOString().slice(0, 10)}`, [presetId]);

  function addFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => isSheet(f) || isDoc(f)).slice(0, 1000);
    setQueue((q) => [...q, ...files.map((file) => ({ id: crypto.randomUUID(), file, status: 'queued', error: null }))]);
  }

  async function extract() {
    setBusy(true);
    setError(null);
    setSummary(null);
    const ctx = { sourceTag, role: role || undefined };
    try {
      const pending = queue.filter((q) => q.status === 'queued' || q.status === 'error');
      const sheets = pending.filter((q) => isSheet(q.file));
      const docs = pending.filter((q) => isDoc(q.file));
      const out = [];

      for (const item of sheets) {
        try {
          const rows = await readSpreadsheet(item.file);
          let recs = rows.map((r) => rowToRecord(r, { ...ctx, sourceFile: item.file.name }));
          if (absenteeOnly) {
            recs = recs.filter((r) => {
              const mail = (r.mailing_address || '').toUpperCase();
              return mail && (!mail.includes((r.street_address || '').toUpperCase().slice(0, 10)) || !/\bFL\b/.test(mail));
            });
          }
          out.push(...recs.filter((r) => r.full_name || r.email || r.phone || r.company_or_brokerage));
          setQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'completed', error: `${recs.length} rows` } : x)));
        } catch (e) {
          setQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'error', error: e.message } : x)));
        }
      }

      if (docs.length) {
        const token = await accessToken();
        await processPdfBatch({
          items: docs,
          profile: preset.profile,
          profileGuidance: `Source list type: ${preset.label}. Tampa Bay, Florida (Hillsborough, Pinellas, Pasco).`,
          customFields: PDF_CUSTOM_FIELDS,
          accessToken: token,
          onItemStatus: (id, status, err) => setQueue((q) => q.map((x) => (x.id === id ? { ...x, status, error: err } : x))),
          onResults: (results) => out.push(...results.map((r) => pdfResultToRecord(r, ctx))),
        });
      }

      setRecords((prev) => [...prev, ...out]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function extractPaste() {
    if (!pasteText.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const token = await accessToken();
      const res = await fetch('/.netlify/functions/parse-pdfs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          rawText: pasteText, sourceName: 'Pasted text', profile: preset.profile,
          profileGuidance: `Source list type: ${preset.label}. Tampa Bay, Florida.`, customFields: PDF_CUSTOM_FIELDS,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setRecords((prev) => [...prev, ...(data.results || []).map((r) => pdfResultToRecord(r, { sourceTag, role: role || undefined }))]);
      setPasteText('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    const totals = {};
    try {
      for (let i = 0; i < records.length; i += 400) {
        const chunk = records.slice(i, i + 400).map((r) => ({ ...r, role: role || r.role }));
        const { data, error: e } = await supabase.rpc('ingest_leads', { p_records: chunk, p_default_verticals: verticals });
        if (e) throw e;
        for (const [k, v] of Object.entries(data || {})) totals[k] = (totals[k] || 0) + v;
      }
      setSummary(totals);
      setRecords([]);
      setQueue([]);
      onIngested?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const withEmail = records.filter((r) => r.email).length;

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h2 className="font-bold text-slate-900">1. What are you uploading?</h2>
        <div className="grid md:grid-cols-3 gap-3">
          <label className="block md:col-span-2">
            <span className="text-xs font-semibold text-slate-600">Source list type</span>
            <select value={presetId} onChange={(e) => choosePreset(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              {SOURCE_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">Contact role</span>
            <select value={role} onChange={(e) => setRole(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="">Auto / mixed</option>
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
        </div>
        <div>
          <span className="text-xs font-semibold text-slate-600">Tag every property with these verticals</span>
          <p className="text-[11px] text-slate-500">Auto-tags also apply: 90+ DOM → Property Mgmt, pre-1990 → Plumbing, sold in last 180 days → Security + Solar.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {VERTICALS.map((v) => {
              const on = verticals.includes(v.id);
              return (
                <button key={v.id} type="button" title={v.hint}
                  onClick={() => setVerticals(on ? verticals.filter((x) => x !== v.id) : [...verticals, v.id])}
                  className={`rounded-full px-3 py-1 text-xs font-semibold border ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-300'}`}>
                  {v.emoji} {v.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-900">2. Drop files or paste text</h2>
          <div className="flex rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold">
            <button onClick={() => setTab('files')} className={`px-3 py-1.5 ${tab === 'files' ? 'bg-slate-900 text-white' : ''}`}>Files</button>
            <button onClick={() => setTab('paste')} className={`px-3 py-1.5 ${tab === 'paste' ? 'bg-slate-900 text-white' : ''}`}>Paste text</button>
          </div>
        </div>

        {tab === 'files' ? (
          <>
            <div onClick={() => inputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
              className="border-2 border-dashed border-slate-300 rounded-xl p-8 text-center cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/40">
              <UploadCloud className="h-8 w-8 mx-auto text-slate-400" />
              <p className="mt-2 text-sm text-slate-700 font-medium">Drop MLS exports, county/PAO CSV or Excel files, deed lists, PDFs or images</p>
              <p className="text-xs text-slate-500">CSV/Excel is read in your browser. PDFs and images go through AI extraction (scanned PDFs use OCR).</p>
              <input ref={inputRef} type="file" multiple hidden accept=".pdf,.csv,.xlsx,.xls,.txt,.png,.jpg,.jpeg,.webp"
                onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <input type="checkbox" checked={absenteeOnly} onChange={(e) => setAbsenteeOnly(e.target.checked)} />
              Absentee filter for spreadsheets (keep only rows where the mailing address differs from the property or is out of state)
            </label>
            {queue.length > 0 && (
              <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 divide-y text-xs">
                {queue.map((q) => (
                  <div key={q.id} className="flex items-center gap-2 px-3 py-1.5">
                    {q.status === 'completed' ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      : q.status === 'error' ? <XCircle className="h-3.5 w-3.5 text-rose-500" />
                      : q.status === 'processing' ? <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                      : <FileUp className="h-3.5 w-3.5 text-slate-400" />}
                    <span className="flex-1 truncate">{q.file.name}</span>
                    <span className="text-slate-400">{q.error || q.status}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={extract} disabled={busy || !queue.some((q) => q.status !== 'completed')}
                className="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 flex items-center gap-2">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Extract
              </button>
              {queue.length > 0 && <button onClick={() => setQueue([])} className="text-xs text-slate-500">Clear list</button>}
            </div>
          </>
        ) : (
          <>
            <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={7}
              placeholder="Paste an email, listing sheet text, or a buyer inquiry…"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <button onClick={extractPaste} disabled={busy || !pasteText.trim()}
              className="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 flex items-center gap-2">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardPaste className="h-4 w-4" />} Extract from text
            </button>
          </>
        )}
      </section>

      {(records.length > 0 || summary) && (
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-slate-900">3. Review & save</h2>
            {records.length > 0 && (
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span>{records.length} rows • {withEmail} with email • {records.length - withEmail} go to enrichment</span>
                <button onClick={() => setRecords([])} className="text-rose-600">Discard</button>
                <button onClick={save} disabled={busy}
                  className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 flex items-center gap-2">
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save, dedupe & tag
                </button>
              </div>
            )}
          </div>
          {summary && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
              Saved: {summary.contacts_created || 0} new contacts, {summary.contacts_merged || 0} merged into existing,
              {' '}{summary.properties_added || 0} new properties, {summary.vertical_tags_added || 0} vertical tags,
              {' '}{summary.skipped || 0} skipped (no name/email/phone).
            </div>
          )}
          {records.length > 0 && (
            <div className="overflow-auto max-h-[420px] border border-slate-200 rounded-lg">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 sticky top-0">
                  <tr className="text-left text-slate-500">
                    {['Name', 'Company', 'Email', 'Phone', 'Property', 'City', 'DOM', 'Yr', ''].map((h) => <th key={h} className="px-2 py-1.5 font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {records.slice(0, 500).map((r, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-2 py-1">{r.full_name}</td>
                      <td className="px-2 py-1 text-slate-500">{r.company_or_brokerage}</td>
                      <td className="px-2 py-1">{r.email || <span className="text-amber-600">missing</span>}</td>
                      <td className="px-2 py-1">{r.phone}</td>
                      <td className="px-2 py-1">{r.street_address}</td>
                      <td className="px-2 py-1">{r.city}</td>
                      <td className="px-2 py-1">{r.days_on_market}</td>
                      <td className="px-2 py-1">{r.year_built}</td>
                      <td className="px-2 py-1">
                        <button onClick={() => setRecords(records.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5 text-slate-400 hover:text-rose-600" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {records.length > 500 && <p className="p-2 text-xs text-slate-500">Showing first 500 of {records.length}. All rows will be saved.</p>}
            </div>
          )}
        </section>
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </div>
  );
}
