import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Building,
  CheckCircle2,
  CloudDownload,
  Download,
  Home,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
} from 'lucide-react';
import Papa from 'papaparse';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';

const VERTICAL_TAG_OPTIONS = [
  'internet_telecom',
  'home_services',
  'pool_service',
  'landscaping',
  'home_security',
  'solar_roofing',
  'moving_cleaning',
];

function pickCsvField(row, candidates) {
  const keys = Object.keys(row || {});
  for (const cand of candidates) {
    const match = keys.find(
      (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === cand.toLowerCase().replace(/[^a-z0-9]/g, '')
    );
    if (match && String(row[match] || '').trim()) {
      return String(row[match]).trim();
    }
  }
  return '';
}

function parseBool(val) {
  const s = String(val || '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === 'y' || s === '1' || s.includes('pool');
}

export default function NewMoversPage() {
  const [subTab, setSubTab] = useState('movers'); // 'movers' | 'buyers' | 'deliveries'
  const [movers, setMovers] = useState([]);
  const [buyers, setBuyers] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(false);
  const [isIngesting, setIsIngesting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [banner, setBanner] = useState(null);

  // Add Vertical Buyer form state
  const [buyerName, setBuyerName] = useState('');
  const [buyerTag, setBuyerTag] = useState('pool_service');
  const [buyerZips, setBuyerZips] = useState('');
  const [buyerWebhook, setBuyerWebhook] = useState('');

  const loadAll = async () => {
    if (!supabase) return;
    setIsLoading(true);
    try {
      const [mRes, bRes, dRes] = await Promise.all([
        supabase.from('new_movers').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('vertical_buyers').select('*').order('created_at', { ascending: false }),
        supabase.from('lead_deliveries').select('*').order('delivered_at', { ascending: false }).limit(200),
      ]);
      if (mRes.error) throw new Error(mRes.error.message);
      setMovers(mRes.data || []);
      setBuyers(bRes.data || []);
      setDeliveries(dRes.data || []);
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Run Section 6 of supabase/schema.sql first to create new_movers tables.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleIngestCsv = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !supabase) return;

    setIsIngesting(true);
    setBanner(null);
    try {
      const text = await file.text();
      const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
      const rows = (parsed.data || [])
        .map((row) => {
          const propertyAddress = pickCsvField(row, [
            'property_address', 'address', 'street_address', 'site_addr', 'situs_address', 'prop_addr',
          ]);
          if (!propertyAddress) return null;

          const closingRaw = pickCsvField(row, [
            'closing_date', 'sale_date', 'close_date', 'recorded_date', 'lease_date',
          ]);
          const closingDate = closingRaw && !Number.isNaN(Date.parse(closingRaw))
            ? new Date(closingRaw).toISOString().slice(0, 10)
            : new Date().toISOString().slice(0, 10);

          const txRaw = pickCsvField(row, ['transaction_type', 'status', 'deed_type', 'type']).toLowerCase();
          const transactionType = txRaw.includes('lease') || txRaw.includes('rent') ? 'lease' : 'sale';

          const salePrice = Number(
            pickCsvField(row, ['sale_price', 'price', 'close_price', 'consideration', 'sale_amt']).replace(/[^0-9.]/g, '')
          ) || 0;
          const sqFt = parseInt(
            pickCsvField(row, ['sq_ft', 'sqft', 'living_area', 'heated_sqft']).replace(/[^0-9]/g, ''),
            10
          ) || 0;
          const lotSize = Number(
            pickCsvField(row, ['lot_size', 'acres', 'lot_acres']).replace(/[^0-9.]/g, '')
          ) || 0;
          const hasPool = parseBool(
            pickCsvField(row, ['has_pool', 'pool', 'pool_flag', 'pool_yn'])
          );

          return {
            property_address: propertyAddress,
            city: pickCsvField(row, ['city', 'site_city', 'situs_city']),
            state: pickCsvField(row, ['state', 'site_state']) || 'FL',
            zip_code: pickCsvField(row, ['zip_code', 'zip', 'site_zip', 'postal_code']).slice(0, 10),
            county: pickCsvField(row, ['county']),
            resident_name: pickCsvField(row, [
              'resident_name', 'buyer_name', 'grantee', 'owner_name', 'tenant_name', 'full_name', 'name',
            ]),
            closing_date: closingDate,
            transaction_type: transactionType,
            sale_price: salePrice,
            sq_ft: sqFt,
            lot_size: lotSize,
            has_pool: hasPool,
            phone: pickCsvField(row, ['phone', 'mobile', 'cell']) || null,
            email: pickCsvField(row, ['email', 'email_address']) || null,
            routing_status: 'raw',
            source_file: file.name,
          };
        })
        .filter(Boolean);

      if (rows.length === 0) {
        throw new Error('No valid property_address rows found in CSV.');
      }

      const CHUNK = 200;
      for (let i = 0; i < rows.length; i += CHUNK) {
        const { error } = await supabase
          .from('new_movers')
          .upsert(rows.slice(i, i + CHUNK), {
            onConflict: 'property_address,closing_date',
            ignoreDuplicates: true,
          });
        if (error) throw new Error(error.message);
      }

      setBanner({
        type: 'success',
        message: `Ingested ${rows.length} record(s) from ${file.name} into new_movers (deduplicated by address + closing date).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'CSV ingestion failed.',
      });
    } finally {
      setIsIngesting(false);
    }
  };

  const handleEnrichMover = async (mover) => {
    setBusyId(mover.id);
    setBanner(null);
    try {
      const res = await fetch('/.netlify/functions/enrich-mover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moverId: mover.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Enrichment failed.');
      setMovers((prev) => prev.map((m) => (m.id === mover.id ? data.mover : m)));
      setBanner({
        type: 'success',
        message: `Enriched & tagged ${mover.property_address} (${(data.mover?.vertical_tags || []).join(', ')}).`,
      });
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Enrichment failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRouteMover = async (mover) => {
    setBusyId(mover.id);
    setBanner(null);
    try {
      const res = await fetch('/.netlify/functions/route-mover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ moverId: mover.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Routing failed.');
      setMovers((prev) => prev.map((m) => (m.id === mover.id ? data.mover : m)));
      setBanner({
        type: 'success',
        message: `Routed ${mover.property_address} to ${data.deliveriesCount || 0} destination(s).`,
      });
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Routing failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleAddBuyer = async (e) => {
    e.preventDefault();
    if (!buyerName.trim() || !buyerWebhook.trim() || !supabase) return;
    try {
      const zipArray = buyerZips
        .split(',')
        .map((z) => z.trim())
        .filter(Boolean);
      const { error } = await supabase.from('vertical_buyers').insert({
        buyer_name: buyerName.trim(),
        vertical_tag: buyerTag,
        zip_codes: zipArray,
        webhook_url: buyerWebhook.trim(),
        is_active: true,
      });
      if (error) throw new Error(error.message);
      setBuyerName('');
      setBuyerZips('');
      setBuyerWebhook('');
      await loadAll();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Failed to save buyer.' });
    }
  };

  const handleDeleteBuyer = async (id) => {
    if (!supabase) return;
    await supabase.from('vertical_buyers').delete().eq('id', id);
    setBuyers((prev) => prev.filter((b) => b.id !== id));
  };

  const filteredMovers = useMemo(() => {
    return movers.filter((m) => {
      if (statusFilter !== 'all' && m.routing_status !== statusFilter) return false;
      if (tagFilter !== 'all' && !(m.vertical_tags || []).includes(tagFilter)) return false;
      return true;
    });
  }, [movers, statusFilter, tagFilter]);

  const counts = useMemo(() => {
    let raw = 0;
    let enriched = 0;
    let routed = 0;
    for (const m of movers) {
      if (m.routing_status === 'raw') raw += 1;
      else if (m.routing_status === 'enriched') enriched += 1;
      else if (m.routing_status === 'routed') routed += 1;
    }
    return { raw, enriched, routed };
  }, [movers]);

  const handleExportCsv = () => {
    if (filteredMovers.length === 0) return;
    const csv = Papa.unparse(
      filteredMovers.map((m) => ({
        Resident_Name: m.resident_name || '',
        Property_Address: m.property_address,
        City: m.city,
        State: m.state,
        Zip: m.zip_code,
        Closing_Date: m.closing_date,
        Transaction_Type: m.transaction_type,
        Sale_Price: m.sale_price,
        Has_Pool: m.has_pool,
        Lot_Size: m.lot_size,
        Phone: m.phone || '',
        Email: m.email || '',
        DNC_Status: m.dnc_status,
        Vertical_Tags: (m.vertical_tags || []).join(' | '),
        Routing_Status: m.routing_status,
      }))
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `new-movers-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <section className="rounded-3xl border border-sky-200/90 bg-white/95 p-6 shadow-xl shadow-sky-500/10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-600 to-indigo-600 text-white shadow-md">
              <Home className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold text-slate-900">
                  New-Mover Trigger Engine &amp; Router
                </h2>
                <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                  Separated Deed &amp; MLS Pipeline
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Ingest County Clerk Deeds &amp; MLS Closed/Leased exports into <code className="rounded bg-slate-100 px-1">new_movers</code>, auto-tag trades, enrich with DNC scrubbing, and route to Verizon &amp; local buyers.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              disabled={isLoading || !isSupabaseConfigured}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              <CloudDownload className="h-4 w-4" />
              {isLoading ? 'Syncing...' : 'Refresh Movers'}
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-sky-700">
              {isIngesting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
              {isIngesting ? 'Ingesting...' : 'Upload Deed / MLS CSV'}
              <input type="file" accept=".csv" className="hidden" onChange={handleIngestCsv} />
            </label>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-slate-500">Total Movers</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{movers.length}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-amber-800">Raw</div>
            <div className="mt-1 text-2xl font-extrabold text-amber-900">{counts.raw}</div>
          </div>
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-indigo-800">Enriched</div>
            <div className="mt-1 text-2xl font-extrabold text-indigo-900">{counts.enriched}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-emerald-800">Routed</div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-900">{counts.routed}</div>
          </div>
          <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-sky-800">Trade Buyers</div>
            <div className="mt-1 text-2xl font-extrabold text-sky-900">{buyers.length}</div>
          </div>
        </div>
      </section>

      {banner && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
            banner.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {banner.message}
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-bold shadow-xs">
          <button
            type="button"
            onClick={() => setSubTab('movers')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 ${
              subTab === 'movers' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            New Movers ({movers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('buyers')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 ${
              subTab === 'buyers' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Vertical Buyers ({buyers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('deliveries')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 ${
              subTab === 'deliveries' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Delivery Logs ({deliveries.length})
          </button>
        </div>

        {subTab === 'movers' && (
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredMovers.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Movers CSV
          </button>
        )}
      </div>

      {/* Tab 1: New Movers Pipeline */}
      {subTab === 'movers' && (
        <section className="rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-lg">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              {['all', 'raw', 'enriched', 'routed'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-xl px-3 py-1.5 capitalize ${
                    statusFilter === st ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="all">All Vertical Tags</option>
              {VERTICAL_TAG_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {filteredMovers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center">
              <Building className="mx-auto mb-2 h-8 w-8 text-sky-400" />
              <p className="text-sm font-bold text-slate-700">No new-mover records yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Upload a Hillsborough/Pinellas/Pasco Clerk Deed CSV or MLS Closed/Leased CSV above to start.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 pr-4">Resident / Property</th>
                    <th className="py-2.5 pr-4">Closing / Specs</th>
                    <th className="py-2.5 pr-4">Contact &amp; DNC</th>
                    <th className="py-2.5 pr-4">Vertical Tags</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMovers.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4 align-top">
                        <div className="font-bold text-slate-900">{m.resident_name || 'New Resident'}</div>
                        <div className="text-[11px] text-slate-600">
                          {[m.property_address, m.city, m.state, m.zip_code].filter(Boolean).join(', ')}
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-semibold text-slate-800">
                          {m.closing_date} ({m.transaction_type})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {m.sale_price > 0 ? `$${Number(m.sale_price).toLocaleString()}` : '—'}
                          {m.has_pool ? ' • Pool' : ''}
                          {m.lot_size > 0 ? ` • ${m.lot_size} ac` : ''}
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-semibold text-slate-800">{m.phone || '—'}</div>
                        <div className="text-[11px] text-slate-500">{m.email || '—'}</div>
                        <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          DNC: {m.dnc_status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="flex flex-wrap gap-1">
                          {(m.vertical_tags || []).map((t) => (
                            <span
                              key={t}
                              className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize ${
                            m.routing_status === 'routed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : m.routing_status === 'enriched'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {m.routing_status}
                        </span>
                      </td>
                      <td className="py-3 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEnrichMover(m)}
                            disabled={busyId === m.id}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                          >
                            <Sparkles className="h-3 w-3" />
                            Enrich
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRouteMover(m)}
                            disabled={busyId === m.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                          >
                            <Send className="h-3 w-3" />
                            Route
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Vertical Buyers */}
      {subTab === 'buyers' && (
        <section className="space-y-4 rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-lg">
          <form onSubmit={handleAddBuyer} className="grid gap-2.5 rounded-2xl border border-sky-100 bg-sky-50/50 p-4 sm:grid-cols-5">
            <input
              type="text"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="Buyer Name (e.g. Bay Pool Co)"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <select
              value={buyerTag}
              onChange={(e) => setBuyerTag(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
            >
              {VERTICAL_TAG_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={buyerZips}
              onChange={(e) => setBuyerZips(e.target.value)}
              placeholder="ZIPs (33611, 33629 or blank=all)"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <input
              type="url"
              value={buyerWebhook}
              onChange={(e) => setBuyerWebhook(e.target.value)}
              placeholder="GHL / Webhook URL"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700"
            >
              <Plus className="h-4 w-4" />
              Add Buyer
            </button>
          </form>

          <div className="divide-y divide-slate-100 text-xs">
            {buyers.map((b) => (
              <div key={b.id} className="flex items-center justify-between py-3">
                <div>
                  <span className="font-bold text-slate-900">{b.buyer_name}</span>{' '}
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                    {b.vertical_tag}
                  </span>
                  <div className="text-[11px] text-slate-500">
                    ZIPs: {(b.zip_codes || []).length > 0 ? b.zip_codes.join(', ') : 'All'} • {b.webhook_url}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteBuyer(b.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tab 3: Delivery Audit Logs */}
      {subTab === 'deliveries' && (
        <section className="rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-lg">
          <div className="divide-y divide-slate-100 text-xs">
            {deliveries.length === 0 ? (
              <p className="py-8 text-center text-slate-500">No deliveries logged yet.</p>
            ) : (
              deliveries.map((d) => (
                <div key={d.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <span className="font-bold text-slate-900">{d.destination_name}</span>{' '}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                      {d.vertical_tag}
                    </span>
                    <div className="text-[11px] text-slate-500">
                      {new Date(d.delivered_at).toLocaleString()} • HTTP {d.response_code || '—'}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      d.delivery_status === 'sent'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    {d.delivery_status}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
