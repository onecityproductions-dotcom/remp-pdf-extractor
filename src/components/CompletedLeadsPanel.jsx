import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Database,
  Download,
  Flame,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { INDUSTRIES, getIndustryById } from '../config/industries';
import {
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  markSupabaseLeadsExported,
  pushRecordsToSupabase,
} from '../lib/supabaseClient';
import { exportRecordsToCsv } from '../utils/csvExport';
import IceBreakerModal from './IceBreakerModal';

export default function CompletedLeadsPanel({
  completedRecords,
  setAllRecords,
  onLoadSupabaseLeads,
  activeIndustryId,
  activeProfileMode,
  customFields,
  onClearCompleted,
}) {
  const [selectedIndustryId, setSelectedIndustryId] = useState(null);
  const [selectedProfileId, setSelectedProfileId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState('score_desc');
  const [hideSold, setHideSold] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [targetTable, setTargetTable] = useState('remp_extracted_records');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoadingSupabase, setIsLoadingSupabase] = useState(false);
  const [syncStatus, setSyncStatus] = useState(null);
  const [showIceBreaker, setShowIceBreaker] = useState(false);

  // CRM Webhook Destination state
  const [buyerName, setBuyerName] = useState(() => localStorage.getItem('remp_crm_buyer') || '');
  const [crmWebhookUrl, setCrmWebhookUrl] = useState(
    () => localStorage.getItem('remp_crm_webhook') || ''
  );
  const [isDeliveringCrm, setIsDeliveringCrm] = useState(false);

  const effectiveIndustryId = selectedIndustryId || activeIndustryId || 'real_estate';
  const currentIndustry = getIndustryById(effectiveIndustryId);

  const industryCounts = useMemo(() => {
    const counts = {};
    for (const ind of INDUSTRIES) counts[ind.id] = 0;
    for (const r of completedRecords) {
      const indId = r.meta_data?.industry_id || 'real_estate';
      counts[indId] = (counts[indId] || 0) + 1;
    }
    return counts;
  }, [completedRecords]);

  const recordsInIndustry = useMemo(() => {
    return completedRecords.filter(
      (r) => (r.meta_data?.industry_id || 'real_estate') === effectiveIndustryId
    );
  }, [completedRecords, effectiveIndustryId]);

  const profileCounts = useMemo(() => {
    const counts = {};
    for (const r of recordsInIndustry) {
      const pId = r.meta_data?.profile_id || 'Custom';
      counts[pId] = (counts[pId] || 0) + 1;
    }
    return counts;
  }, [recordsInIndustry]);

  const availableProfiles = useMemo(() => {
    const base = currentIndustry.profiles.map((p) => ({ id: p.id, label: p.label }));
    // Include Custom or any extra profile_id present in records
    const knownIds = new Set(base.map((b) => b.id));
    for (const pId of Object.keys(profileCounts)) {
      if (!knownIds.has(pId)) {
        base.push({ id: pId, label: pId });
        knownIds.add(pId);
      }
    }
    return base;
  }, [currentIndustry, profileCounts]);

  const effectiveProfileId =
    selectedProfileId && availableProfiles.some((p) => p.id === selectedProfileId)
      ? selectedProfileId
      : activeProfileMode && availableProfiles.some((p) => p.id === activeProfileMode)
        ? activeProfileMode
        : availableProfiles[0]?.id || 'all';

  const tabRecords = useMemo(() => {
    if (effectiveProfileId === 'all') return recordsInIndustry;
    return recordsInIndustry.filter(
      (r) => (r.meta_data?.profile_id || 'Custom') === effectiveProfileId
    );
  }, [recordsInIndustry, effectiveProfileId]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = hideSold
      ? tabRecords.filter((r) => !r.meta_data?.sold_to && !r.meta_data?.exported_at)
      : tabRecords;
    if (q) {
      list = list.filter((record) => {
        const person = record.extracted_entities?.target_person ?? {};
        const prop = record.extracted_entities?.associated_property ?? {};
        const aff = record.extracted_entities?.professional_affiliation ?? {};
        const custom = record.extracted_entities?.custom_fields ?? {};

        return [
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
          .toLowerCase()
          .includes(q);
      });
    }

    if (sortOrder === 'default') return list;
    return [...list].sort((a, b) => {
      const sa = Number(a.meta_data?.lead_score ?? 50);
      const sb = Number(b.meta_data?.lead_score ?? 50);
      return sortOrder === 'score_desc' ? sb - sa : sa - sb;
    });
  }, [tabRecords, searchQuery, sortOrder, hideSold]);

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

  const handleLoadFromSupabase = async () => {
    setIsLoadingSupabase(true);
    setSyncStatus(null);
    try {
      const loaded = await fetchLeadsFromSupabase(2000);
      if (onLoadSupabaseLeads) {
        const added = onLoadSupabaseLeads(loaded);
        setSyncStatus({
          type: 'success',
          message: `Loaded ${added} lead${added === 1 ? '' : 's'} from Supabase (auto-routed to Sections 3 & 5).`,
        });
      }
    } catch (err) {
      setSyncStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load leads from Supabase.',
      });
    } finally {
      setIsLoadingSupabase(false);
    }
  };

  const handleExportTabCsv = async () => {
    exportRecordsToCsv(filteredRecords, customFieldNames);
    const supabaseIds = filteredRecords
      .filter((r) => r.meta_data?.from_supabase && r.meta_data?.lead_uid)
      .map((r) => r.meta_data.lead_uid);
    const now = new Date().toISOString();
    if (setAllRecords) {
      const uidSet = new Set(filteredRecords.map((r) => r.meta_data?.lead_uid));
      setAllRecords((prev) =>
        prev.map((item) =>
          uidSet.has(item.meta_data?.lead_uid)
            ? { ...item, meta_data: { ...item.meta_data, exported_at: now } }
            : item
        )
      );
    }
    if (supabaseIds.length > 0) {
      await markSupabaseLeadsExported(supabaseIds).catch(() => {});
    }
  };

  const handleDeliverToCrm = async () => {
    if (!crmWebhookUrl.trim() || filteredRecords.length === 0) return;
    localStorage.setItem('remp_crm_buyer', buyerName.trim());
    localStorage.setItem('remp_crm_webhook', crmWebhookUrl.trim());
    setIsDeliveringCrm(true);
    setSyncStatus(null);
    try {
      const res = await fetch('/.netlify/functions/deliver-to-crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: crmWebhookUrl.trim(),
          buyerName: buyerName.trim() || 'CRM Buyer',
          leads: filteredRecords,
          markAsSold: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'CRM delivery failed.');

      const now = new Date().toISOString();
      const uidSet = new Set(filteredRecords.map((r) => r.meta_data?.lead_uid));
      if (setAllRecords) {
        setAllRecords((prev) =>
          prev.map((item) =>
            uidSet.has(item.meta_data?.lead_uid)
              ? {
                  ...item,
                  meta_data: {
                    ...item.meta_data,
                    sold_to: buyerName.trim() || 'CRM Buyer',
                    sold_at: now,
                    exported_at: now,
                  },
                }
              : item
          )
        );
      }

      setSyncStatus({
        type: 'success',
        message: `Delivered ${data.delivered} lead(s) to ${data.buyer} webhook & marked as Sold!`,
      });
    } catch (err) {
      setSyncStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'CRM delivery failed.',
      });
    } finally {
      setIsDeliveringCrm(false);
    }
  };

  const handlePushToSupabase = async () => {
    setIsSyncing(true);
    setSyncStatus(null);
    try {
      const target = filteredRecords;
      const count = await pushRecordsToSupabase(
        target,
        effectiveProfileId === 'all' ? currentIndustry.label : effectiveProfileId,
        (done, total) => {
          setSyncStatus({
            type: 'info',
            message: `Syncing ${done} / ${total} completed leads to ${targetTable}...`,
          });
        },
        targetTable
      );
      setSyncStatus({
        type: 'success',
        message: `Synced ${count} completed lead${count === 1 ? '' : 's'} to ${targetTable}!`,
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

  return (
    <section className="rounded-2xl border border-emerald-200 bg-white/95 p-6 shadow-sm backdrop-blur-sm">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-xs font-bold text-white">
              5
            </span>
            Completed Leads Vault
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <Trophy className="h-3 w-3 text-emerald-600" />
              {completedRecords.length.toLocaleString()} Ready to Export
            </span>
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Leads with complete contact info automatically land here, organized by industry &amp; sub-category until exported.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isSupabaseConfigured || isLoadingSupabase}
            onClick={handleLoadFromSupabase}
            title="Pull 8:00 AM auto-fed & enriched leads from Supabase scraped_leads"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isLoadingSupabase ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-emerald-600" />
            )}
            Load 8AM Leads
          </button>

          {completedRecords.length > 0 && (
            <button
              type="button"
              onClick={onClearCompleted}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Trash2 className="h-4 w-4 text-slate-500" />
              Clear Vault
            </button>
          )}

          <button
            type="button"
            disabled={filteredRecords.length === 0}
            onClick={() => setShowIceBreaker(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 px-3.5 py-2 text-sm font-extrabold text-white shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Flame className="h-4 w-4" />
            Ice Breaker ({filteredRecords.length})
          </button>

          <button
            type="button"
            disabled={filteredRecords.length === 0}
            onClick={handleExportTabCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-800 shadow-xs transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <Download className="h-4 w-4" />
            Export Tab CSV ({filteredRecords.length})
          </button>

          <select
            value={targetTable}
            onChange={(e) => setTargetTable(e.target.value)}
            aria-label="Target Supabase Table for Completed Leads"
            className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-semibold text-emerald-900 focus:border-emerald-500 focus:outline-none"
          >
            <option value="remp_extracted_records">Table: remp_extracted_records</option>
            <option value="scraped_leads">Table: scraped_leads</option>
          </select>

          <button
            type="button"
            disabled={filteredRecords.length === 0 || isSyncing}
            onClick={handlePushToSupabase}
            title={
              isSupabaseConfigured
                ? `Push completed leads to ${targetTable}`
                : 'Configure Supabase env vars to sync'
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

      {/* Industry Tabs */}
      <div className="mb-3 flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {INDUSTRIES.map((ind) => {
          const active = ind.id === effectiveIndustryId;
          const count = industryCounts[ind.id] || 0;
          return (
            <button
              key={ind.id}
              type="button"
              onClick={() => {
                setSelectedIndustryId(ind.id);
                setSelectedProfileId(ind.profiles[0]?.id || 'all');
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-emerald-50/60'
              }`}
            >
              <span>{ind.emoji}</span>
              <span>{ind.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Sub-Profile Tabs (e.g., Consumer Cell/Internet vs Commercial Wireless/Fiber) */}
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedProfileId('all')}
          className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
            effectiveProfileId === 'all'
              ? 'bg-slate-900 text-white'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          All {currentIndustry.label} ({recordsInIndustry.length})
        </button>

        {availableProfiles.map((prof) => {
          const count = profileCounts[prof.id] || 0;
          const active = effectiveProfileId === prof.id;
          return (
            <button
              key={prof.id}
              type="button"
              onClick={() => setSelectedProfileId(prof.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                active
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100'
              }`}
            >
              {prof.label} ({count})
            </button>
          );
        })}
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

      {/* CRM Destinations & Sold Tracking Bar */}
      <div className="mb-4 flex flex-col gap-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 sm:flex-row sm:items-center">
        <input
          type="text"
          value={buyerName}
          onChange={(e) => setBuyerName(e.target.value)}
          placeholder="Buyer Name (e.g. Tampa DSCR Lender)"
          className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none sm:w-52"
        />
        <input
          type="url"
          value={crmWebhookUrl}
          onChange={(e) => setCrmWebhookUrl(e.target.value)}
          placeholder="GoHighLevel / HubSpot / Zapier Webhook URL..."
          className="flex-1 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="button"
          disabled={!crmWebhookUrl.trim() || filteredRecords.length === 0 || isDeliveringCrm}
          onClick={handleDeliverToCrm}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {isDeliveringCrm ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Push Tab to CRM
        </button>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
          <input
            type="checkbox"
            checked={hideSold}
            onChange={(e) => setHideSold(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
          />
          <span>Hide Sold/Exported</span>
        </label>
      </div>

      {/* Search & Sort within active tab */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Search completed ${currentIndustry.label} leads...`}
            className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          aria-label="Sort completed leads by quality score"
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-sm font-semibold text-emerald-900 focus:border-emerald-500 focus:outline-none"
        >
          <option value="score_desc">Quality: Highest First ↓</option>
          <option value="score_asc">Quality: Lowest First ↑</option>
          <option value="default">Original Order</option>
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-gradient-to-r from-emerald-50/80 via-slate-50 to-teal-50/60 text-[11px] font-bold uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-3 py-3">Score</th>
              <th className="px-3 py-3">Target Person</th>
              <th className="px-3 py-3">Verified Contact</th>
              <th className="px-3 py-3">Property / Service Address</th>
              <th className="px-3 py-3">Affiliation / Role</th>
              {customFieldNames.map((field) => (
                <th key={field} className="px-3 py-3 font-mono text-fuchsia-700">
                  {field}
                </th>
              ))}
              <th className="px-3 py-3">Source</th>
              <th className="px-3 py-3 text-right">JSON</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {filteredRecords.length === 0 ? (
              <tr>
                <td
                  colSpan={7 + customFieldNames.length}
                  className="px-4 py-10 text-center text-sm text-slate-400"
                >
                  No completed leads in this tab yet. Enrich leads in Section 4 or upload leads with full contact info!
                </td>
              </tr>
            ) : (
              filteredRecords.map((record, idx) => {
                const person = record.extracted_entities?.target_person ?? {};
                const prop = record.extracted_entities?.associated_property ?? {};
                const aff = record.extracted_entities?.professional_affiliation ?? {};
                const custom = record.extracted_entities?.custom_fields ?? {};
                const score = record.meta_data?.lead_score ?? 50;
                const cityStateZip = [prop.city, prop.state, prop.zip_code]
                  .filter(Boolean)
                  .join(', ');

                return (
                  <tr
                    key={record.meta_data?.lead_uid || `${record.meta_data?.source_file}-${idx}`}
                    className="transition hover:bg-emerald-50/40"
                  >
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex w-fit rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          {score}/100
                        </span>
                        {record.meta_data?.sold_to ? (
                          <span className="inline-flex w-fit rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                            Sold: {record.meta_data.sold_to}
                          </span>
                        ) : record.meta_data?.exported_at ? (
                          <span className="inline-flex w-fit rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            Exported
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {person.full_name || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col gap-0.5">
                        {person.email && (
                          <a
                            href={`mailto:${person.email}`}
                            className="font-semibold text-indigo-600 hover:underline"
                          >
                            {person.email}
                          </a>
                        )}
                        {person.phone && (
                          <a
                            href={`tel:${person.phone}`}
                            className="font-semibold text-emerald-700 hover:underline"
                          >
                            {person.phone}
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      <div className="flex flex-col">
                        <span className="font-semibold">{prop.street_address || '—'}</span>
                        {cityStateZip && <span className="text-slate-500">{cityStateZip}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      <div className="flex flex-col">
                        <span className="font-semibold">{aff.brokerage_or_entity || '—'}</span>
                        {aff.role && <span className="text-slate-500">{aff.role}</span>}
                      </div>
                    </td>
                    {customFieldNames.map((field) => (
                      <td key={field} className="px-3 py-2.5 font-medium text-fuchsia-900">
                        {custom[field] || '—'}
                      </td>
                    ))}
                    <td
                      className="max-w-[160px] truncate px-3 py-2.5 text-slate-500"
                      title={record.meta_data?.source_file}
                    >
                      {record.meta_data?.source_file}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedRecord(record)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        JSON
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-emerald-50 to-teal-50 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Completed Lead JSON</h3>
                <p className="text-xs text-slate-500">{selectedRecord.meta_data?.source_file}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="max-h-[70vh] overflow-auto bg-slate-950 p-5 text-xs leading-relaxed text-emerald-300">
              {JSON.stringify(selectedRecord, null, 2)}
            </pre>
          </div>
        </div>
      )}
      <IceBreakerModal
        isOpen={showIceBreaker}
        onClose={() => setShowIceBreaker(false)}
        deskKey="marketplace"
        records={filteredRecords}
        onMarkWarmed={async (list) => {
          const uids = new Set(list.map((r) => r.meta_data?.lead_uid).filter(Boolean));
          setAllRecords((prev) =>
            prev.map((r) =>
              uids.has(r.meta_data?.lead_uid)
                ? { ...r, meta_data: { ...r.meta_data, telecom_status: 'audit_invited' } }
                : r
            )
          );
        }}
        onStatusMessage={setSyncStatus}
      />
    </section>
  );
}
