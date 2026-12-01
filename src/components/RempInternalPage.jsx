import { useMemo, useState } from 'react';
import {
  Building2,
  ClipboardList,
  Database,
  Download,
  Home,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  pushRecordsToSupabase,
} from '../lib/supabaseClient';
import { exportRecordsToCsv } from '../utils/csvExport';

export default function RempInternalPage({
  rempRecords,
  setAllRecords,
  onLoadSupabaseLeads,
  customFields,
}) {
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'bpo' | 'pm'
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoadingSupabase, setIsLoadingSupabase] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [enrichingUid, setEnrichingUid] = useState(null);
  const [statusBanner, setStatusBanner] = useState(null);

  // BPO Worksheet modal state
  const [bpoLoadingUid, setBpoLoadingUid] = useState(null);
  const [bpoWorksheet, setBpoWorksheet] = useState(null);

  const bpoCount = useMemo(
    () => rempRecords.filter((r) => r.meta_data?.profile_id === 'BPO & REO Sources').length,
    [rempRecords]
  );
  const pmCount = useMemo(
    () => rempRecords.filter((r) => r.meta_data?.profile_id === 'Absentee Homeowner').length,
    [rempRecords]
  );

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rempRecords.filter((record) => {
      const pId = record.meta_data?.profile_id || '';
      if (activeTab === 'bpo' && pId !== 'BPO & REO Sources') return false;
      if (activeTab === 'pm' && pId !== 'Absentee Homeowner') return false;
      if (!q) return true;

      const person = record.extracted_entities?.target_person ?? {};
      const prop = record.extracted_entities?.associated_property ?? {};
      const aff = record.extracted_entities?.professional_affiliation ?? {};

      return [
        person.full_name,
        person.email,
        person.phone,
        prop.street_address,
        prop.city,
        prop.state,
        prop.zip_code,
        aff.brokerage_or_entity,
        record.meta_data?.source_file,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [rempRecords, activeTab, searchQuery]);

  const customFieldNames = useMemo(() => {
    const names = new Set(customFields.map((f) => f.name));
    for (const r of filteredRecords) {
      const cf = r.extracted_entities?.custom_fields;
      if (cf && typeof cf === 'object') {
        Object.keys(cf).forEach((k) => names.add(k));
      }
    }
    return Array.from(names);
  }, [filteredRecords, customFields]);

  const handleLoadSupabase = async () => {
    setIsLoadingSupabase(true);
    setStatusBanner(null);
    try {
      const loaded = await fetchLeadsFromSupabase(2000);
      const added = onLoadSupabaseLeads(loaded);
      setStatusBanner({
        type: 'success',
        message: `Synced ${added} new lead(s) from Supabase. REMP BPO & Property Management leads routed here.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load leads.',
      });
    } finally {
      setIsLoadingSupabase(false);
    }
  };

  const handleEnrichRow = async (record) => {
    const uid = record.meta_data?.lead_uid;
    setEnrichingUid(uid);
    setStatusBanner(null);
    try {
      const person = record.extracted_entities?.target_person ?? {};
      const prop = record.extracted_entities?.associated_property ?? {};
      const res = await fetch('/.netlify/functions/enrich-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: record.meta_data?.from_supabase ? uid : undefined,
          full_name: person.full_name || '',
          street_address: prop.street_address || '',
          city: prop.city || '',
          state: prop.state || '',
          zip_code: prop.zip_code || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Enrichment failed');

      setAllRecords((prev) =>
        prev.map((item) =>
          item.meta_data?.lead_uid === uid
            ? {
                ...item,
                extracted_entities: {
                  ...item.extracted_entities,
                  target_person: {
                    ...item.extracted_entities?.target_person,
                    email: data.email || item.extracted_entities?.target_person?.email || '',
                    phone: data.phone || item.extracted_entities?.target_person?.phone || '',
                  },
                },
                meta_data: {
                  ...item.meta_data,
                  enrichment_provider: data.provider,
                  dnc_status: data.dnc_status,
                },
              }
            : item
        )
      );
      setStatusBanner({
        type: data.email || data.phone ? 'success' : 'info',
        message:
          data.email || data.phone
            ? `Enriched ${person.full_name || prop.street_address} via ${data.provider} (DNC: ${data.dnc_status}).`
            : `No non-DNC contact found for ${prop.street_address}.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Enrichment failed.',
      });
    } finally {
      setEnrichingUid(null);
    }
  };

  const handleGenerateBpoWorksheet = async (record) => {
    const uid = record.meta_data?.lead_uid;
    const prop = record.extracted_entities?.associated_property ?? {};
    if (!prop.street_address) {
      setStatusBanner({ type: 'error', message: 'A street address is required for a BPO worksheet.' });
      return;
    }

    setBpoLoadingUid(uid);
    setStatusBanner(null);
    try {
      const res = await fetch('/.netlify/functions/bpo-worksheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          street_address: prop.street_address,
          zip_code: prop.zip_code || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'BPO worksheet lookup failed.');
      setBpoWorksheet({ record, data });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to generate BPO worksheet.',
      });
    } finally {
      setBpoLoadingUid(null);
    }
  };

  const handlePushRempSupabase = async () => {
    setIsSyncing(true);
    setStatusBanner(null);
    try {
      const count = await pushRecordsToSupabase(
        filteredRecords,
        activeTab === 'bpo' ? 'BPO & REO Sources' : 'Absentee Homeowner',
        null,
        'remp_extracted_records'
      );
      setStatusBanner({
        type: 'success',
        message: `Pushed ${count} REMP internal record(s) to Supabase.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Supabase sync failed.',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-2xl border border-indigo-200 bg-white/95 p-6 shadow-sm backdrop-blur-sm">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white">
                <Building2 className="h-4 w-4" />
              </span>
              <h2 className="text-lg font-extrabold text-slate-900">
                REMP Internal Desk — BPO &amp; Property Management
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              Dedicated internal workspace for REMP. Out-of-State Homeowners &amp; BPO/REO leads route here automatically—kept completely separate from the sellable Lead Marketplace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!isSupabaseConfigured || isLoadingSupabase}
              onClick={handleLoadSupabase}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50"
            >
              {isLoadingSupabase ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-indigo-600" />
              )}
              Load 8AM REMP Leads
            </button>

            <button
              type="button"
              disabled={filteredRecords.length === 0}
              onClick={() => exportRecordsToCsv(filteredRecords, customFieldNames)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export REMP CSV ({filteredRecords.length})
            </button>

            <button
              type="button"
              disabled={filteredRecords.length === 0 || isSyncing}
              onClick={handlePushRempSupabase}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50"
            >
              {isSyncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Database className="h-3.5 w-3.5" />
              )}
              Push to Supabase
            </button>
          </div>
        </div>

        {/* Sub-tabs: All REMP vs BPO vs Property Management */}
        <div className="mb-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'all'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All REMP Internal ({rempRecords.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pm')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'pm'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'border border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            Property Management / Out-of-State ({pmCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bpo')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'bpo'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'border border-indigo-200 bg-indigo-50/70 text-indigo-900 hover:bg-indigo-100'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            BPO &amp; REO Sources ({bpoCount})
          </button>
        </div>

        {statusBanner && (
          <div
            className={`mb-4 flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              statusBanner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : statusBanner.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-800'
            }`}
          >
            <span>{statusBanner.message}</span>
            <button type="button" onClick={() => setStatusBanner(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="relative mb-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search REMP owners, lenders, attorneys, or addresses..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-gradient-to-r from-indigo-50 via-slate-50 to-emerald-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-3 py-3">REMP Queue</th>
                <th className="px-3 py-3">Owner / Decision Maker</th>
                <th className="px-3 py-3">Contact</th>
                <th className="px-3 py-3">Subject Property</th>
                <th className="px-3 py-3">Asset Co / Servicer / Foreclosure Firm</th>
                <th className="px-3 py-3">Source</th>
                <th className="px-3 py-3 text-right">REMP Tools</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-400">
                    No REMP internal leads loaded yet. Click <strong>Load 8AM REMP Leads</strong> above or extract Absentee Homeowner / BPO &amp; REO documents!
                  </td>
                </tr>
              ) : (
                filteredRecords.map((record, idx) => {
                  const uid = record.meta_data?.lead_uid;
                  const person = record.extracted_entities?.target_person ?? {};
                  const prop = record.extracted_entities?.associated_property ?? {};
                  const aff = record.extracted_entities?.professional_affiliation ?? {};
                  const pId = record.meta_data?.profile_id || 'REMP Lead';
                  const needsEnrich = !person.email || !person.phone;

                  return (
                    <tr key={uid || idx} className="hover:bg-indigo-50/30">
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            pId === 'BPO & REO Sources'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {pId === 'BPO & REO Sources' ? 'BPO / REO' : 'Property Mgmt'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {person.full_name || <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col gap-0.5">
                          {person.email ? (
                            <a href={`mailto:${person.email}`} className="font-medium text-indigo-600 hover:underline">
                              {person.email}
                            </a>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                          {person.phone && (
                            <a href={`tel:${person.phone}`} className="text-emerald-700 hover:underline">
                              {person.phone}
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        <div className="flex flex-col">
                          <span className="font-semibold">{prop.street_address || '—'}</span>
                          <span className="text-slate-500">
                            {[prop.city, prop.state, prop.zip_code].filter(Boolean).join(', ')}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        <div className="flex flex-col">
                          <span className="font-semibold">
                            {aff.brokerage_or_entity || <span className="text-slate-300">—</span>}
                          </span>
                          {aff.role && <span className="text-[11px] text-slate-500">{aff.role}</span>}
                        </div>
                      </td>
                      <td className="max-w-[160px] truncate px-3 py-2.5 text-slate-500" title={record.meta_data?.source_file}>
                        {record.meta_data?.source_file}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {needsEnrich && (
                            <button
                              type="button"
                              disabled={enrichingUid === uid}
                              onClick={() => handleEnrichRow(record)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                            >
                              {enrichingUid === uid ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Sparkles className="h-3 w-3" />
                              )}
                              Enrich
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={bpoLoadingUid === uid}
                            onClick={() => handleGenerateBpoWorksheet(record)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
                          >
                            {bpoLoadingUid === uid ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ClipboardList className="h-3 w-3" />
                            )}
                            BPO Worksheet
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* BPO Worksheet Modal */}
      {bpoWorksheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-indigo-200 bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  REMP BPO Property &amp; Comp Worksheet
                </h3>
                <p className="text-xs text-slate-500">
                  Subject: {bpoWorksheet.data.subject?.street_address} {bpoWorksheet.data.subject?.zip_code}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setBpoWorksheet(null)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="mb-2 font-bold uppercase text-slate-600">County Parcel Snapshot</div>
                {bpoWorksheet.data.pasco_parcel ? (
                  <dl className="space-y-1">
                    <div><strong>Parcel ID:</strong> {bpoWorksheet.data.pasco_parcel.ParcelID}</div>
                    <div><strong>Owner of Record:</strong> {bpoWorksheet.data.pasco_parcel.NAD_NAME_1}</div>
                    <div><strong>Appraised Value:</strong> ${Number(bpoWorksheet.data.pasco_parcel.VAL_APPR || 0).toLocaleString()}</div>
                    <div><strong>Last Sale:</strong> {bpoWorksheet.data.pasco_parcel.SALE_YEAR || '—'} (${Number(bpoWorksheet.data.pasco_parcel.SALE_AMT || 0).toLocaleString()})</div>
                    <div><strong>Homestead:</strong> {bpoWorksheet.data.pasco_parcel.HAS_HX} | <strong>Acres:</strong> {bpoWorksheet.data.pasco_parcel.VAL_ACRES}</div>
                  </dl>
                ) : bpoWorksheet.data.hillsborough_parcel ? (
                  <dl className="space-y-1">
                    <div><strong>Folio:</strong> {bpoWorksheet.data.hillsborough_parcel.FOLIO}</div>
                    <div><strong>STRAP:</strong> {bpoWorksheet.data.hillsborough_parcel.STRAP}</div>
                    <div><strong>Address:</strong> {bpoWorksheet.data.hillsborough_parcel.FULLADDR}</div>
                    <div><strong>City / ZIP:</strong> {bpoWorksheet.data.hillsborough_parcel.MSAG} {bpoWorksheet.data.hillsborough_parcel.ZIP}</div>
                  </dl>
                ) : (
                  <p className="text-slate-500">No exact county GIS parcel match found for this street prefix.</p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="mb-2 font-bold uppercase text-slate-600">Recent County Permits</div>
                {bpoWorksheet.data.hillsborough_permits?.length > 0 ? (
                  <ul className="space-y-1.5">
                    {bpoWorksheet.data.hillsborough_permits.map((p, i) => (
                      <li key={i} className="rounded bg-white p-2 border border-slate-200">
                        <div className="font-semibold">{p.PERMIT__} — {p.PERMIT_TYPE} ({p.STATUS_1})</div>
                        <div className="text-slate-600">{p.JOB_TITLE} • Val: ${Number(p.VAL_TOTAL || 0).toLocaleString()}</div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">No recent Hillsborough permits found on this address.</p>
                )}
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 p-4 text-xs">
              <div className="mb-2 font-bold uppercase text-slate-600">
                Nearby Recent County Sales Comps (Same ZIP, 2023+)
              </div>
              {bpoWorksheet.data.nearby_county_sales?.length > 0 ? (
                <table className="min-w-full divide-y divide-slate-200 text-left">
                  <thead>
                    <tr className="text-[10px] uppercase text-slate-500">
                      <th className="py-1.5">Address</th>
                      <th className="py-1.5">Sale Year</th>
                      <th className="py-1.5">Sale Price</th>
                      <th className="py-1.5">Appraised Value</th>
                      <th className="py-1.5">Acres</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bpoWorksheet.data.nearby_county_sales.map((c, i) => (
                      <tr key={i}>
                        <td className="py-1.5 font-medium">{c.PHYS_STREET}, {c.PHYS_CITY}</td>
                        <td className="py-1.5">{c.SALE_YEAR}</td>
                        <td className="py-1.5 font-semibold text-emerald-700">${Number(c.SALE_AMT || 0).toLocaleString()}</td>
                        <td className="py-1.5">${Number(c.VAL_APPR || 0).toLocaleString()}</td>
                        <td className="py-1.5">{c.VAL_ACRES}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-slate-500">No nearby county sales returned for this ZIP in Pasco GIS (use MLS for Hillsborough comps).</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
