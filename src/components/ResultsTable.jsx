import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Download,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, pushRecordsToSupabase } from '../lib/supabaseClient';
import { exportRecordsToCsv } from '../utils/csvExport';
import { INDUSTRIES } from '../config/industries';
import TpsQuickLookup from './TpsQuickLookup';

export default function ResultsTable({
  records,
  setRecords,
  customFields,
  activeProfile,
  onClearResults,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [industryFilter, setIndustryFilter] = useState('all');
  const [docTypeFilter, setDocTypeFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('score_desc');
  const [targetTable, setTargetTable] = useState('remp_extracted_records');
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [copiedJson, setCopiedJson] = useState(false);

  const [enrichingIndex, setEnrichingIndex] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);

  const customFieldNames = useMemo(() => {
    const names = new Set(customFields.map((f) => f.name));
    for (const r of records) {
      const cf = r.extracted_entities?.custom_fields;
      if (cf && typeof cf === 'object') {
        Object.keys(cf).forEach((k) => names.add(k));
      }
    }
    return Array.from(names);
  }, [records, customFields]);

  const docTypes = useMemo(() => {
    const set = new Set(records.map((r) => r.document_type).filter(Boolean));
    return Array.from(set).sort();
  }, [records]);

  const states = useMemo(() => {
    const set = new Set(
      records
        .map((r) => r.extracted_entities?.associated_property?.state)
        .filter(Boolean)
    );
    return Array.from(set).sort();
  }, [records]);

  const industryCounts = useMemo(() => {
    const counts = { all: records.length };
    for (const r of records) {
      const indId = r.meta_data?.industry_id || 'real_estate';
      counts[indId] = (counts[indId] || 0) + 1;
    }
    return counts;
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((record) => {
      const indId = record.meta_data?.industry_id || 'real_estate';
      if (industryFilter !== 'all' && indId !== industryFilter) {
        return false;
      }
      if (docTypeFilter !== 'all' && record.document_type !== docTypeFilter) {
        return false;
      }
      const prop = record.extracted_entities?.associated_property ?? {};
      if (stateFilter !== 'all' && prop.state !== stateFilter) {
        return false;
      }
      if (!q) return true;

      const person = record.extracted_entities?.target_person ?? {};
      const aff = record.extracted_entities?.professional_affiliation ?? {};
      const custom = record.extracted_entities?.custom_fields ?? {};

      const haystack = [
        record.document_type,
        person.full_name,
        person.email,
        person.phone,
        prop.street_address,
        prop.city,
        prop.state,
        prop.zip_code,
        aff.brokerage_or_entity,
        aff.role,
        record.meta_data?.source_file,
        ...Object.values(custom),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [records, searchQuery, industryFilter, docTypeFilter, stateFilter]);

  const sortedRecords = useMemo(() => {
    if (sortOrder === 'default') return filteredRecords;
    return [...filteredRecords].sort((a, b) => {
      const sa = Number(a.meta_data?.lead_score ?? 50);
      const sb = Number(b.meta_data?.lead_score ?? 50);
      return sortOrder === 'score_desc' ? sb - sa : sa - sb;
    });
  }, [filteredRecords, sortOrder]);

  const handlePushToSupabase = async () => {
    setIsSyncing(true);
    setSyncStatus(null);
    try {
      const target = filteredRecords.length > 0 ? filteredRecords : records;
      const count = await pushRecordsToSupabase(
        target,
        activeProfile,
        (done, total) => {
          setSyncStatus({
            type: 'info',
            message: `Syncing ${done} / ${total} records to ${targetTable}...`,
          });
        },
        targetTable
      );
      setSyncStatus({
        type: 'success',
        message: `Boom! Synced ${count} record${count === 1 ? '' : 's'} to ${targetTable}.`,
      });
    } catch (err) {
      setSyncStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Supabase sync failed.',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSkipTraceRow = async (record) => {
    const uid = record.meta_data?.lead_uid;
    setEnrichingIndex(uid);
    setSyncStatus(null);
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
      if (!res.ok) {
        throw new Error(data?.error || `Skip-trace failed (${res.status})`);
      }

      if (setRecords) {
        setRecords((prev) =>
          prev.map((item) => {
            if (item.meta_data?.lead_uid !== uid) return item;
            return {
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
            };
          })
        );
      }

      setSyncStatus({
        type: data.email || data.phone ? 'success' : 'info',
        message:
          data.email || data.phone
            ? `Enriched ${person.full_name || prop.street_address} via ${data.provider} (DNC: ${data.dnc_status}).`
            : `No non-DNC contact found for ${prop.street_address} (status: ${data.enrichment_status}).`,
      });
    } catch (err) {
      setSyncStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Skip-trace enrichment failed.',
      });
    } finally {
      setEnrichingIndex(null);
    }
  };

  const handleCopyJson = async () => {
    if (!selectedRecord) return;
    await navigator.clipboard.writeText(JSON.stringify(selectedRecord, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  return (
    <section className="rounded-2xl border border-indigo-100 bg-white/90 p-6 shadow-sm backdrop-blur-sm">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500 text-xs font-bold text-white">
              3
            </span>
            Needs Contact Info (Incomplete Queue)
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {filteredRecords.length.toLocaleString()} of {records.length.toLocaleString()} leads missing email or phone — enrich in Section 4 to graduate them to Section 5.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {records.length > 0 && (
            <button
              type="button"
              onClick={onClearResults}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Trash2 className="h-4 w-4 text-slate-500" />
              Clear Results
            </button>
          )}

          <button
            type="button"
            disabled={sortedRecords.length === 0}
            onClick={() => exportRecordsToCsv(sortedRecords, customFieldNames)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-800 shadow-xs transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>

          <select
            value={targetTable}
            onChange={(e) => setTargetTable(e.target.value)}
            aria-label="Target Supabase Table"
            className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-900 focus:border-emerald-500 focus:outline-none"
          >
            <option value="remp_extracted_records">Table: remp_extracted_records</option>
            <option value="scraped_leads">Table: scraped_leads (Auto Skip-Trace)</option>
          </select>

          <button
            type="button"
            disabled={filteredRecords.length === 0 || isSyncing}
            onClick={handlePushToSupabase}
            title={
              isSupabaseConfigured
                ? `Push extracted records to ${targetTable}`
                : 'Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sync'
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-sm font-bold text-white shadow-md shadow-emerald-500/20 transition hover:from-emerald-700 hover:to-teal-700 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300 disabled:shadow-none"
          >
            {isSyncing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Database className="h-4 w-4" />
            )}
            Push to Supabase
          </button>
        </div>
      </div>

      {syncStatus && (
        <div
          className={`mb-4 flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
            syncStatus.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : syncStatus.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : 'border-indigo-200 bg-indigo-50 text-indigo-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {syncStatus.type === 'success' && <CheckCircle2 className="h-4 w-4" />}
            <span>{syncStatus.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncStatus(null)}
            className="rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Industry Filter Tabs */}
      {records.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
          <button
            type="button"
            onClick={() => setIndustryFilter('all')}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              industryFilter === 'all'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All ({industryCounts.all || 0})
          </button>
          {INDUSTRIES.map((ind) => {
            const count = industryCounts[ind.id] || 0;
            if (count === 0) return null;
            const active = industryFilter === ind.id;
            return (
              <button
                key={ind.id}
                type="button"
                onClick={() => setIndustryFilter(ind.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'bg-amber-500 text-white shadow-2xs'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-amber-50'
                }`}
              >
                <span>{ind.emoji}</span>
                <span>{ind.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                    active ? 'bg-white/25 text-white' : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Search and filters */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, email, phone, address, brokerage, or file..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <select
          value={docTypeFilter}
          onChange={(e) => setDocTypeFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="all">All Document Types</option>
          {docTypes.map((dt) => (
            <option key={dt} value={dt}>
              {dt}
            </option>
          ))}
        </select>

        <select
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="all">All States</option>
          {states.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          aria-label="Sort leads by quality score"
          className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-sm font-semibold text-indigo-900 focus:border-indigo-500 focus:outline-none"
        >
          <option value="score_desc">Quality: Highest First ↓</option>
          <option value="score_asc">Quality: Lowest First ↑</option>
          <option value="default">Original Upload Order</option>
        </select>
      </div>

      {/* Table */}
      <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 shadow-2xs text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-3 py-3">Score &amp; Signals</th>
              <th className="px-3 py-3">Document Type</th>
              <th className="px-3 py-3">Target Person</th>
              <th className="px-3 py-3">Contact</th>
              <th className="px-3 py-3">Property Address</th>
              <th className="px-3 py-3">Affiliation / Role</th>
              {customFieldNames.map((field) => (
                <th key={field} className="px-3 py-3 font-mono text-fuchsia-700">
                  {field}
                </th>
              ))}
              <th className="px-3 py-3">Source File</th>
              <th className="px-3 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {sortedRecords.length === 0 ? (
              <tr>
                <td
                  colSpan={8 + customFieldNames.length}
                  className="px-4 py-12 text-center text-sm text-slate-400"
                >
                  {records.length === 0
                    ? 'No leads extracted yet — drop PDFs, CSVs, or images above and hit Extract! 🚀'
                    : 'No records match your current search or filter criteria.'}
                </td>
              </tr>
            ) : (
              sortedRecords.map((record, idx) => {
                const uid = record.meta_data?.lead_uid;
                const person = record.extracted_entities?.target_person ?? {};
                const prop = record.extracted_entities?.associated_property ?? {};
                const aff = record.extracted_entities?.professional_affiliation ?? {};
                const custom = record.extracted_entities?.custom_fields ?? {};
                const score = record.meta_data?.lead_score ?? 50;
                const signals = Array.isArray(record.meta_data?.distress_signals)
                  ? record.meta_data.distress_signals
                  : [];

                const cityStateZip = [prop.city, prop.state, prop.zip_code]
                  .filter(Boolean)
                  .join(', ');

                const needsEnrichment = !person.email || !person.phone;

                const scoreColor =
                  score >= 80
                    ? 'bg-emerald-100 text-emerald-800'
                    : score >= 60
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-100 text-slate-700';

                return (
                  <tr
                    key={uid || `${record.meta_data?.source_file}-${idx}`}
                    className="transition hover:bg-indigo-50/40"
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col gap-1">
                        <span
                          className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[11px] font-bold ${scoreColor}`}
                        >
                          {score}/100
                        </span>
                        {signals.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {signals.slice(0, 2).map((sig) => (
                              <span
                                key={sig}
                                className="rounded bg-fuchsia-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-fuchsia-700"
                              >
                                {sig}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-800">
                      <span className="inline-flex rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                        {record.document_type || 'Unknown'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {person.full_name || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      <div className="flex flex-col gap-0.5">
                        {person.email ? (
                          <a
                            href={`mailto:${person.email}`}
                            className="font-medium text-indigo-600 hover:underline"
                          >
                            {person.email}
                          </a>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                        {person.phone && (
                          <a
                            href={`tel:${person.phone}`}
                            className="text-slate-500 hover:text-slate-800"
                          >
                            {person.phone}
                          </a>
                        )}
                        <TpsQuickLookup record={record} setRecords={setRecords} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      <div className="flex flex-col">
                        <span className="font-semibold">
                          {prop.street_address || <span className="text-slate-300">—</span>}
                        </span>
                        {cityStateZip && (
                          <span className="text-slate-500">{cityStateZip}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      <div className="flex flex-col">
                        <span className="font-semibold">
                          {aff.brokerage_or_entity || <span className="text-slate-300">—</span>}
                        </span>
                        {aff.role && <span className="text-slate-500">{aff.role}</span>}
                      </div>
                    </td>
                    {customFieldNames.map((field) => (
                      <td key={field} className="px-3 py-2.5 font-medium text-fuchsia-900">
                        {custom[field] || <span className="text-slate-300">—</span>}
                      </td>
                    ))}
                    <td
                      className="max-w-[180px] truncate px-3 py-2.5 text-slate-500"
                      title={record.meta_data?.source_file}
                    >
                      {record.meta_data?.source_file}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {needsEnrichment && (
                          <button
                            type="button"
                            disabled={enrichingIndex === uid}
                            onClick={() => handleSkipTraceRow(record)}
                            title="Skip-trace missing email & mobile number"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                          >
                            {enrichingIndex === uid ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3 text-amber-600" />
                            )}
                            Enrich
                          </button>
                        )}
                        {(person.email || person.phone) && setRecords && (
                          <button
                            type="button"
                            onClick={() =>
                              setRecords((prev) =>
                                prev.map((item) =>
                                  item.meta_data?.lead_uid === uid
                                    ? {
                                        ...item,
                                        meta_data: { ...item.meta_data, force_complete: true },
                                      }
                                    : item
                                )
                              )
                            }
                            title="Move to Section 5 Completed Leads"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            Complete →
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(record)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          JSON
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

      {/* Raw JSON Modal */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-indigo-50 to-fuchsia-50 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Strict JSON Output
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedRecord.meta_data?.source_file}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  {copiedJson ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRecord(null)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <pre className="max-h-[70vh] overflow-auto bg-slate-950 p-5 text-xs leading-relaxed text-emerald-300">
              {JSON.stringify(selectedRecord, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
}
