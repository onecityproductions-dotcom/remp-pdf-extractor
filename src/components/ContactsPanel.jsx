import { useCallback, useEffect, useState } from 'react';
import { Ban, ChevronDown, ChevronRight, ExternalLink, Loader2, Save, Search } from 'lucide-react';
import { supabase, unwrap } from '../lib/supabase';
import { COUNTIES, ROLES, STATUSES, STATUS_BY_ID, VERTICALS, VERTICAL_BY_ID, ownersDeckLink } from '../lib/constants';

const PAGE = 50;

export function StatusBadge({ status }) {
  const s = STATUS_BY_ID[status] || { label: status, tone: 'slate' };
  const tones = {
    amber: 'bg-amber-100 text-amber-800', emerald: 'bg-emerald-100 text-emerald-800', sky: 'bg-sky-100 text-sky-800',
    violet: 'bg-violet-100 text-violet-800', indigo: 'bg-indigo-100 text-indigo-800', rose: 'bg-rose-100 text-rose-800',
    slate: 'bg-slate-100 text-slate-700',
  };
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${tones[s.tone]}`}>{s.label}</span>;
}

export function buildContactQuery({ q, status, county, vertical }) {
  const needInner = county || vertical;
  const verticalSel = vertical ? 'property_verticals!inner(id,vertical,route_status)' : 'property_verticals(id,vertical,route_status)';
  let query = supabase.from('contacts').select(
    `id,full_name,company_or_brokerage,role,email,phone,status,do_not_contact,email_bounced,last_contacted_at,replied_at,handed_off_at,notes,source_tags,created_at,
     properties${needInner ? '!inner' : ''}(id,street_address,city,county,zip_code,days_on_market,year_built,last_sale_date,property_type,pushed_to_owners_deck,${verticalSel})`,
    { count: 'exact' });
  if (status) query = query.eq('status', status);
  if (county) query = query.eq('properties.county', county);
  if (vertical) query = query.eq('properties.property_verticals.vertical', vertical);
  if (q?.trim()) {
    const term = q.trim().replace(/[%,()]/g, ' ');
    query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,company_or_brokerage.ilike.%${term}%,phone.ilike.%${term}%`);
  }
  return query;
}

export default function ContactsPanel({ settings, onChanged, initialStatus = '' }) {
  const [filters, setFilters] = useState({ q: '', status: initialStatus, county: '', vertical: '' });
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, count: c, error: e } = await buildContactQuery(filters)
        .order('updated_at', { ascending: false })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (e) throw e;
      setRows(data || []);
      setCount(c || 0);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const set = (k) => (e) => { setPage(0); setFilters((f) => ({ ...f, [k]: e.target.value })); };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-3 items-end">
        <label className="flex-1 min-w-[220px] relative">
          <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
          <input value={filters.q} onChange={set('q')} placeholder="Search name, email, company, phone…"
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm" />
        </label>
        <Select value={filters.status} onChange={set('status')} label="Status" options={STATUSES.map((s) => [s.id, s.label])} />
        <Select value={filters.county} onChange={set('county')} label="County" options={COUNTIES.map((c) => [c, c])} />
        <Select value={filters.vertical} onChange={set('vertical')} label="Vertical" options={VERTICALS.map((v) => [v.id, v.label])} />
        <span className="text-xs text-slate-500 pb-2">{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : `${count.toLocaleString()} contacts`}</span>
      </div>

      {error && <p className="text-sm text-rose-600">{error}</p>}

      <div className="bg-white rounded-2xl border border-slate-200 divide-y">
        {rows.map((c) => <ContactRow key={c.id} contact={c} settings={settings} onSaved={() => { load(); onChanged?.(); }} />)}
        {!loading && rows.length === 0 && <p className="p-6 text-sm text-slate-500 text-center">No contacts match these filters.</p>}
      </div>

      <div className="flex justify-between text-sm">
        <button disabled={page === 0} onClick={() => setPage(page - 1)} className="text-indigo-600 disabled:text-slate-300">← Previous</button>
        <span className="text-slate-500">Page {page + 1} of {Math.max(1, Math.ceil(count / PAGE))}</span>
        <button disabled={(page + 1) * PAGE >= count} onClick={() => setPage(page + 1)} className="text-indigo-600 disabled:text-slate-300">Next →</button>
      </div>
    </div>
  );
}

function Select({ value, onChange, label, options }) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold text-slate-500">{label}</span>
      <select value={value} onChange={onChange} className="mt-0.5 block rounded-lg border border-slate-300 px-2 py-2 text-sm">
        <option value="">All</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

export function ContactRow({ contact, settings, onSaved, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const [draft, setDraft] = useState({ email: contact.email || '', phone: contact.phone || '', role: contact.role, notes: contact.notes || '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const props = contact.properties || [];
  const tags = [...new Set(props.flatMap((p) => (p.property_verticals || []).map((v) => v.vertical)))];

  async function run(fn) {
    setBusy(true);
    setErr(null);
    try { await fn(); onSaved?.(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  const save = () => run(async () => {
    unwrap(await supabase.from('contacts').update({
      email: draft.email.trim() || null, phone: draft.phone.trim() || null, role: draft.role, notes: draft.notes || null,
      ...(draft.email.trim() && draft.email.trim().toLowerCase() !== (contact.email || '').toLowerCase() ? { email_bounced: false } : {}),
    }).eq('id', contact.id));
  });

  const toggleDnc = () => run(async () => {
    if (!contact.do_not_contact && !window.confirm(`Mark ${contact.full_name} Do-Not-Contact? This blocks them across all 8 verticals.`)) return;
    unwrap(await supabase.from('contacts').update({ do_not_contact: !contact.do_not_contact }).eq('id', contact.id));
  });

  const addTag = (propertyId, vertical) => run(async () => {
    unwrap(await supabase.from('property_verticals').upsert({ property_id: propertyId, vertical }, { onConflict: 'property_id,vertical', ignoreDuplicates: true }));
  });

  const pushOwnersDeck = () => run(async () => {
    window.open(ownersDeckLink(settings?.owners_deck_url, contact, props), '_blank', 'noopener');
    unwrap(await supabase.from('contacts').update({ status: 'converted_owners_deck', handed_off_at: new Date().toISOString() }).eq('id', contact.id));
    if (props.length) {
      unwrap(await supabase.from('properties').update({ pushed_to_owners_deck: true }).in('id', props.map((p) => p.id)));
      unwrap(await supabase.from('property_verticals').update({ route_status: 'handed_off' })
        .in('property_id', props.map((p) => p.id)).eq('vertical', 'property_management'));
    }
  });

  return (
    <div>
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
        {open ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-900 truncate">{contact.full_name}</span>
            {contact.company_or_brokerage && <span className="text-xs text-slate-500 truncate">{contact.company_or_brokerage}</span>}
            <StatusBadge status={contact.status} />
            {contact.email_bounced && <span className="text-[11px] text-rose-600 font-semibold">bounced</span>}
          </div>
          <div className="text-xs text-slate-500 truncate">
            {contact.email || 'no email'} • {contact.phone || 'no phone'} • {props.length} propert{props.length === 1 ? 'y' : 'ies'}
          </div>
        </div>
        <div className="hidden md:flex flex-wrap gap-1 justify-end max-w-[260px]">
          {tags.map((t) => <span key={t} className="text-[10px] rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{VERTICAL_BY_ID[t]?.emoji} {VERTICAL_BY_ID[t]?.short}</span>)}
        </div>
      </button>

      {open && (
        <div className="px-4 pb-4 pl-11 space-y-3">
          <div className="grid md:grid-cols-4 gap-2">
            <input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} placeholder="Email"
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
            <input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="Phone"
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
            <select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
              {ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
            <button onClick={save} disabled={busy} className="rounded-lg bg-slate-900 text-white text-sm font-semibold flex items-center justify-center gap-1 disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save
            </button>
          </div>
          <textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} rows={2} placeholder="Notes"
            className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />

          <div className="rounded-lg border border-slate-200 divide-y">
            {props.map((p) => {
              const have = (p.property_verticals || []).map((v) => v.vertical);
              return (
                <div key={p.id} className="px-3 py-2 text-xs flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-800">{p.street_address}{p.city ? `, ${p.city}` : ''} {p.zip_code}</span>
                  <span className="text-slate-400">{p.county}{p.days_on_market ? ` • ${p.days_on_market} DOM` : ''}{p.year_built ? ` • built ${p.year_built}` : ''}</span>
                  <span className="flex-1" />
                  {(p.property_verticals || []).map((v) => (
                    <span key={v.id} className="rounded bg-indigo-50 text-indigo-700 px-1.5 py-0.5">{VERTICAL_BY_ID[v.vertical]?.short} · {v.route_status}</span>
                  ))}
                  <select value="" onChange={(e) => e.target.value && addTag(p.id, e.target.value)} className="rounded border border-slate-200 text-[11px] py-0.5">
                    <option value="">+ tag</option>
                    {VERTICALS.filter((v) => !have.includes(v.id)).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                  </select>
                </div>
              );
            })}
            {props.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">No properties on file.</p>}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button onClick={toggleDnc} disabled={busy}
              className={`rounded-lg px-3 py-1.5 font-semibold flex items-center gap-1 ${contact.do_not_contact ? 'bg-slate-200 text-slate-700' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
              <Ban className="h-3.5 w-3.5" /> {contact.do_not_contact ? 'Remove DNC' : 'Mark Do-Not-Contact'}
            </button>
            <button onClick={pushOwnersDeck} disabled={busy}
              className="rounded-lg px-3 py-1.5 font-semibold bg-indigo-600 text-white flex items-center gap-1">
              <ExternalLink className="h-3.5 w-3.5" /> Push to Owners Deck
            </button>
            {contact.last_contacted_at && <span className="text-slate-400 self-center">Last emailed {new Date(contact.last_contacted_at).toLocaleDateString()}</span>}
            {contact.source_tags?.length > 0 && <span className="text-slate-400 self-center">Sources: {contact.source_tags.slice(0, 3).join(', ')}</span>}
          </div>
          {contact.do_not_contact && <p className="text-[11px] text-slate-500">Removing DNC here doesn't remove them from the suppression list. A manager has to do that deliberately in Supabase.</p>}
          {err && <p className="text-xs text-rose-600">{err}</p>}
        </div>
      )}
    </div>
  );
}

