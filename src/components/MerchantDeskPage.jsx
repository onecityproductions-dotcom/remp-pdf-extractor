import { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  CloudDownload,
  Copy,
  CreditCard,
  ExternalLink,
  Search,
  Square,
  Wifi,
} from 'lucide-react';
import Papa from 'papaparse';
import PartnerHandoffBar from './PartnerHandoffBar';
import {
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  pushRecordsToSupabase,
  updateTelecomLeadsInSupabase,
} from '../lib/supabaseClient';

const MERCHANT_STATUS_OPTIONS = [
  { value: 'unpitched', label: 'Unpitched', badge: 'bg-slate-100 text-slate-700' },
  { value: 'audit_invited', label: 'Audit Invited', badge: 'bg-amber-100 text-amber-800' },
  { value: 'bill_uploaded', label: 'Statement Uploaded', badge: 'bg-emerald-100 text-emerald-800' },
  { value: 'site_survey_scheduled', label: 'Rate Quote Sent', badge: 'bg-sky-100 text-sky-800' },
  { value: 'sent_to_verizon_rep', label: 'Sent to ISO / Rep', badge: 'bg-indigo-100 text-indigo-800' },
  { value: 'closed_paid', label: 'Boarded / Live', badge: 'bg-teal-100 text-teal-800' },
];

function getStatusBadge(status) {
  return MERCHANT_STATUS_OPTIONS.find((s) => s.value === status) || MERCHANT_STATUS_OPTIONS[0];
}

export default function MerchantDeskPage({
  merchantRecords,
  pendingCount = 0,
  setAllRecords,
  onLoadSupabaseLeads,
  onOpenPosAudit,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [laneFilter, setLaneFilter] = useState('all');
  const [selectedUids, setSelectedUids] = useState(new Set());
  const [repName, setRepName] = useState('');
  const [targetStatus, setTargetStatus] = useState('sent_to_verizon_rep');
  const [isLoadingSupabase, setIsLoadingSupabase] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [copiedUid, setCopiedUid] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [statusBanner, setStatusBanner] = useState(null);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return merchantRecords.filter((rec) => {
      const profile = rec.meta_data?.profile_id || '';
      const status = rec.meta_data?.telecom_status || 'unpitched';
      const rep = rec.meta_data?.sold_to || '';

      if (laneFilter === 'statement_audit' && profile !== 'Merchant Statement Audit' && status !== 'bill_uploaded') {
        return false;
      }
      if (laneFilter === 'dbpr_hospitality' && profile !== 'DBPR Hospitality & Salons') {
        return false;
      }
      if (laneFilter === 'field_auto' && profile !== 'High-Ticket Field Service & Auto') {
        return false;
      }
      if (laneFilter === 'retail' && profile !== 'Restaurant & Retail POS') {
        return false;
      }
      if (laneFilter === 'unassigned' && rep.trim()) {
        return false;
      }

      if (!q) return true;
      const person = rec.extracted_entities?.target_person ?? {};
      const prop = rec.extracted_entities?.associated_property ?? {};
      const aff = rec.extracted_entities?.professional_affiliation ?? {};
      const custom = rec.extracted_entities?.custom_fields ?? {};
      const audit = rec.meta_data?.telecom_audit_data ?? {};
      const haystack = [
        person.full_name,
        person.email,
        person.phone,
        aff.brokerage_or_entity,
        prop.street_address,
        prop.city,
        prop.zip_code,
        profile,
        rep,
        custom.current_processor,
        audit.current_processor,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [merchantRecords, searchQuery, laneFilter]);

  const counts = useMemo(() => {
    let statementAudits = 0;
    let dbprHospitality = 0;
    let unassigned = 0;
    let boarded = 0;
    for (const r of merchantRecords) {
      const st = r.meta_data?.telecom_status || 'unpitched';
      const prof = r.meta_data?.profile_id || '';
      if (st === 'bill_uploaded' || prof === 'Merchant Statement Audit') statementAudits += 1;
      if (prof === 'DBPR Hospitality & Salons' || r.meta_data?.distress_signals?.includes('pos_hospitality_dbpr')) {
        dbprHospitality += 1;
      }
      if (!r.meta_data?.sold_to?.trim()) unassigned += 1;
      if (st === 'closed_paid') boarded += 1;
    }
    return { statementAudits, dbprHospitality, unassigned, boarded };
  }, [merchantRecords]);

  const toggleSelect = (uid) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredRecords.map((r) => r.meta_data?.lead_uid).filter(Boolean);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedUids.has(id));
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filteredIds.forEach((id) => next.delete(id));
      } else {
        filteredIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleLoadFromSupabase = async () => {
    if (!isSupabaseConfigured) {
      setStatusBanner({ type: 'error', message: 'Supabase environment variables are not configured.' });
      return;
    }
    setIsLoadingSupabase(true);
    setStatusBanner(null);
    try {
      const loaded = await fetchLeadsFromSupabase(2000);
      const added = onLoadSupabaseLeads(loaded);
      setStatusBanner({
        type: 'success',
        message: `Synced from Supabase (${loaded.length} total rows checked, ${added} new leads loaded).`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load leads from Supabase.',
      });
    } finally {
      setIsLoadingSupabase(false);
    }
  };

  const handleSaveToSupabase = async () => {
    const unsaved = merchantRecords.filter((r) => !r.meta_data?.from_supabase);
    if (!isSupabaseConfigured || unsaved.length === 0) return;
    setIsUpdating(true);
    setStatusBanner(null);
    try {
      const inserted = await pushRecordsToSupabase(unsaved, 'DBPR Hospitality & Salons', null, 'scraped_leads');
      const unsavedSet = new Set(unsaved.map((u) => u.meta_data?.lead_uid));
      setAllRecords((prev) =>
        prev.map((r) =>
          unsavedSet.has(r.meta_data?.lead_uid)
            ? { ...r, meta_data: { ...r.meta_data, from_supabase: true } }
            : r
        )
      );
      setStatusBanner({
        type: 'success',
        message: `Saved ${inserted} Merchant & POS lead(s) to Supabase.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save to Supabase.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleBatchAssignOrUpdate = async () => {
    const targetRecords =
      selectedUids.size > 0
        ? filteredRecords.filter((r) => selectedUids.has(r.meta_data?.lead_uid))
        : filteredRecords;
    if (targetRecords.length === 0) return;

    const uidSet = new Set(targetRecords.map((r) => r.meta_data?.lead_uid).filter(Boolean));
    const supaIds = targetRecords
      .filter((r) => r.meta_data?.from_supabase)
      .map((r) => r.meta_data?.lead_uid)
      .filter(Boolean);

    setIsUpdating(true);
    setStatusBanner(null);
    try {
      if (isSupabaseConfigured && supaIds.length > 0) {
        await updateTelecomLeadsInSupabase(supaIds, {
          telecomStatus: targetStatus,
          assignedRep: repName,
        });
      }

      const trimmedRep = repName.trim();
      setAllRecords((prev) =>
        prev.map((rec) => {
          if (!uidSet.has(rec.meta_data?.lead_uid)) return rec;
          return {
            ...rec,
            meta_data: {
              ...rec.meta_data,
              telecom_status: targetStatus,
              ...(trimmedRep
                ? { sold_to: trimmedRep, sold_at: new Date().toISOString() }
                : {}),
            },
          };
        })
      );

      setStatusBanner({
        type: 'success',
        message: `Updated ${targetRecords.length} merchant lead(s) to "${getStatusBadge(targetStatus).label}"${
          trimmedRep ? ` and assigned to ${trimmedRep}` : ''
        }.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update merchant leads.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleInlineStatusChange = async (record, nextStatus) => {
    const uid = record.meta_data?.lead_uid;
    if (!uid) return;
    setAllRecords((prev) =>
      prev.map((r) =>
        r.meta_data?.lead_uid === uid
          ? { ...r, meta_data: { ...r.meta_data, telecom_status: nextStatus } }
          : r
      )
    );
    if (isSupabaseConfigured && record.meta_data?.from_supabase) {
      try {
        await updateTelecomLeadsInSupabase([uid], { telecomStatus: nextStatus });
      } catch (err) {
        setStatusBanner({
          type: 'error',
          message: err instanceof Error ? err.message : 'Could not sync status to Supabase.',
        });
      }
    }
  };

  const handleExportCsv = () => {
    const exportList =
      selectedUids.size > 0
        ? filteredRecords.filter((r) => selectedUids.has(r.meta_data?.lead_uid))
        : filteredRecords;
    if (exportList.length === 0) return;

    const rows = exportList.map((r) => {
      const p = r.extracted_entities?.target_person ?? {};
      const prop = r.extracted_entities?.associated_property ?? {};
      const aff = r.extracted_entities?.professional_affiliation ?? {};
      const custom = r.extracted_entities?.custom_fields ?? {};
      const audit = r.meta_data?.telecom_audit_data ?? {};
      return {
        Merchant_Contact: p.full_name || '',
        Business_DBA: aff.brokerage_or_entity || '',
        Phone: p.phone || '',
        Email: p.email || '',
        Business_Address: prop.street_address || '',
        City: prop.city || '',
        State: prop.state || '',
        Zip: prop.zip_code || '',
        POS_Lane: r.meta_data?.profile_id || '',
        POS_Status: getStatusBadge(r.meta_data?.telecom_status || 'unpitched').label,
        Assigned_ISO_Rep: r.meta_data?.sold_to || '',
        Current_Processor: audit.current_processor || custom.current_processor || '',
        Monthly_Card_Volume: audit.monthly_card_volume || custom.monthly_card_volume || '',
        Effective_Rate: audit.effective_rate || custom.effective_rate || '',
        Est_Monthly_Savings: audit.estimated_monthly_savings || '',
        Verizon_5G_Failover_Eligible: 'Yes ($10-$30/mo Backup)',
        Lead_Score: r.meta_data?.lead_score || '',
        Source_File: r.meta_data?.source_file || '',
      };
    });

    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `merchant-pos-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyHandoff = async (record) => {
    const uid = record.meta_data?.lead_uid;
    const p = record.extracted_entities?.target_person ?? {};
    const prop = record.extracted_entities?.associated_property ?? {};
    const aff = record.extracted_entities?.professional_affiliation ?? {};
    const custom = record.extracted_entities?.custom_fields ?? {};
    const audit = record.meta_data?.telecom_audit_data ?? {};
    const proc = audit.current_processor || custom.current_processor || '';
    const vol = audit.monthly_card_volume || custom.monthly_card_volume || '';
    const rate = audit.effective_rate || custom.effective_rate || '';
    const lines = [
      `POS / Merchant Lead Handoff (${record.meta_data?.profile_id || 'Merchant & POS'})`,
      `Owner/Contact: ${p.full_name || 'N/A'}${aff.brokerage_or_entity ? ` (${aff.brokerage_or_entity})` : ''}`,
      `Phone: ${p.phone || 'N/A'} | Email: ${p.email || 'N/A'}`,
      `Address: ${[prop.street_address, prop.city, prop.state, prop.zip_code].filter(Boolean).join(', ') || 'N/A'}`,
      proc || vol || rate
        ? `Processing: ${[proc, vol ? `$${String(vol).replace(/^\$/, '')}/mo` : null, rate ? `${rate}%` : null].filter(Boolean).join(' • ')}`
        : null,
      `Cross-Sell: Eligible for Verizon Business 5G POS Failover Internet`,
    ]
      .filter(Boolean)
      .join('\n');

    await navigator.clipboard.writeText(lines);
    setCopiedUid(uid);
    setTimeout(() => setCopiedUid(null), 2000);
  };

  const handleCopyAuditLink = async () => {
    const url = `${window.location.origin}/pos-audit`;
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-3xl border border-emerald-200/90 bg-white/95 p-6 shadow-xl shadow-emerald-500/10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-md">
              <CreditCard className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold text-slate-900">
                  Merchant Desk: POS &amp; Processing Leads
                </h2>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  Separated POS Pipeline
                </span>
                {pendingCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    {pendingCount} Pending Skip-Trace in Marketplace
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Collected from <span className="font-semibold">/pos-audit</span> statements, DBPR Food/Salon licenses, and high-ticket service shops — cross-tagged for Verizon 5G POS Failover.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadFromSupabase}
              disabled={isLoadingSupabase}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-50"
            >
              <CloudDownload className="h-4 w-4" />
              {isLoadingSupabase ? 'Syncing...' : 'Load Merchant Leads'}
            </button>
            <button
              type="button"
              onClick={handleSaveToSupabase}
              disabled={isUpdating || merchantRecords.filter((r) => !r.meta_data?.from_supabase).length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
            >
              Save to Supabase ({merchantRecords.filter((r) => !r.meta_data?.from_supabase).length})
            </button>
            <button
              type="button"
              onClick={handleCopyAuditLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? 'Copied /pos-audit Link' : 'Copy POS-Audit Link'}
            </button>
            <button
              type="button"
              onClick={onOpenPosAudit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
            >
              <CreditCard className="h-4 w-4" />
              Open /pos-audit
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-slate-500">Total Merchant</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{merchantRecords.length}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-emerald-800">Statement Audits</div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-900">{counts.statementAudits}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-amber-800">DBPR Hospitality</div>
            <div className="mt-1 text-2xl font-extrabold text-amber-900">{counts.dbprHospitality}</div>
          </div>
          <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-teal-800">Boarded / Live</div>
            <div className="mt-1 text-2xl font-extrabold text-teal-900">{counts.boarded}</div>
          </div>
        </div>
      </section>

      {statusBanner && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold ${
            statusBanner.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {statusBanner.message}
        </div>
      )}

      <section className="rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-lg">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            {[
              { id: 'all', label: `All (${merchantRecords.length})` },
              { id: 'statement_audit', label: `Statement Audits (${counts.statementAudits})` },
              { id: 'dbpr_hospitality', label: `DBPR Hospitality (${counts.dbprHospitality})` },
              { id: 'field_auto', label: 'High-Ticket Service' },
              { id: 'retail', label: 'Restaurants & Retail' },
              { id: 'unassigned', label: `Unassigned (${counts.unassigned})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLaneFilter(tab.id)}
                className={`rounded-xl px-3 py-1.5 transition ${
                  laneFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search merchant, processor, rep..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <PartnerHandoffBar
          deskKey="merchant"
          targetRecords={
            selectedUids.size > 0
              ? filteredRecords.filter((r) => selectedUids.has(r.meta_data?.lead_uid))
              : filteredRecords
          }
          selectedCount={selectedUids.size}
          repName={repName}
          setRepName={setRepName}
          targetStatus={targetStatus}
          setTargetStatus={setTargetStatus}
          statusOptions={MERCHANT_STATUS_OPTIONS}
          isUpdating={isUpdating}
          onAssignAndUpdate={handleBatchAssignOrUpdate}
          onExportCsv={handleExportCsv}
          onSelectTopFive={() => {
            const unassigned = filteredRecords.filter((r) => !r.meta_data?.sold_to?.trim());
            const pick = (unassigned.length >= 5 ? unassigned : filteredRecords).slice(0, 5);
            setSelectedUids(new Set(pick.map((r) => r.meta_data?.lead_uid).filter(Boolean)));
          }}
          onStatusMessage={setStatusBanner}
          formatBatchText={(list, rep) =>
            [
              `POS / MERCHANT PARTNER HANDOFF (${list.length} Lead${list.length === 1 ? '' : 's'})${rep ? ` -> ${rep}` : ''}`,
              '====================================',
              ...list.map((rec, idx) => {
                const p = rec.extracted_entities?.target_person ?? {};
                const prop = rec.extracted_entities?.associated_property ?? {};
                const aff = rec.extracted_entities?.professional_affiliation ?? {};
                const custom = rec.extracted_entities?.custom_fields ?? {};
                const audit = rec.meta_data?.telecom_audit_data ?? {};
                const proc = audit.current_processor || custom.current_processor || '';
                const vol = audit.monthly_card_volume || custom.monthly_card_volume || '';
                const rate = audit.effective_rate || custom.effective_rate || '';
                return [
                  `${idx + 1}. ${p.full_name || 'N/A'}${aff.brokerage_or_entity ? ` (${aff.brokerage_or_entity})` : ''}`,
                  `   Phone: ${p.phone || 'N/A'} | Email: ${p.email || 'N/A'}`,
                  `   Address: ${[prop.street_address, prop.city, prop.state, prop.zip_code].filter(Boolean).join(', ') || 'N/A'}`,
                  `   Lane: ${rec.meta_data?.profile_id || 'Merchant & POS'}`,
                  (proc || vol || rate)
                    ? `   Processing: ${[proc, vol ? `$${String(vol).replace(/^\$/, '')}/mo` : null, rate ? `${rate}%` : null].filter(Boolean).join(' • ')}`
                    : null,
                ]
                  .filter(Boolean)
                  .join('\n');
              }),
            ].join('\n\n')
          }
        />

        {filteredRecords.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center">
            <CreditCard className="mx-auto mb-2 h-8 w-8 text-emerald-500" />
            <p className="text-sm font-bold text-slate-700">No collected Merchant &amp; POS leads yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Upload a processing statement on <span className="font-semibold">/pos-audit</span>, extract &amp; skip-trace a Merchant &amp; POS batch in Lead Marketplace, or click <span className="font-semibold">Load Merchant Leads</span> above.
            </p>
          </div>
        ) : (
          <div className="mt-4 max-h-[460px] overflow-auto rounded-xl border border-slate-100">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={toggleSelectAllFiltered}
                      className="text-slate-500 hover:text-emerald-600"
                    >
                      {filteredRecords.every((r) => selectedUids.has(r.meta_data?.lead_uid)) ? (
                        <CheckSquare className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">Merchant / Business</th>
                  <th className="py-2.5 pr-4">Contact</th>
                  <th className="py-2.5 pr-4">Address</th>
                  <th className="py-2.5 pr-4">POS Lane &amp; Volume</th>
                  <th className="py-2.5 pr-4">Assigned Rep</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Handoff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.slice(0, 200).map((rec) => {
                  const uid = rec.meta_data?.lead_uid;
                  const p = rec.extracted_entities?.target_person ?? {};
                  const prop = rec.extracted_entities?.associated_property ?? {};
                  const aff = rec.extracted_entities?.professional_affiliation ?? {};
                  const custom = rec.extracted_entities?.custom_fields ?? {};
                  const audit = rec.meta_data?.telecom_audit_data ?? {};
                  const status = rec.meta_data?.telecom_status || 'unpitched';
                  const rep = rec.meta_data?.sold_to || '';
                  const checked = selectedUids.has(uid);
                  const proc = audit.current_processor || custom.current_processor || '';
                  const vol = audit.monthly_card_volume || custom.monthly_card_volume || '';
                  const rate = audit.effective_rate || custom.effective_rate || '';

                  return (
                    <tr key={uid} className={checked ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'}>
                      <td className="py-3 pr-3 align-top">
                        <button
                          type="button"
                          onClick={() => toggleSelect(uid)}
                          className="text-slate-400 hover:text-emerald-600"
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-bold text-slate-900">{p.full_name || 'Unknown Owner'}</div>
                        {aff.brokerage_or_entity && (
                          <div className="text-[11px] font-medium text-slate-600">
                            {aff.brokerage_or_entity}
                          </div>
                        )}
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                          <Wifi className="h-3 w-3" />
                          Verizon 5G Backup Eligible
                        </span>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-semibold text-slate-800">{p.phone || '—'}</div>
                        <div className="text-[11px] text-slate-500">{p.email || '—'}</div>
                      </td>
                      <td className="py-3 pr-4 align-top text-slate-700">
                        {[prop.street_address, prop.city, prop.state, prop.zip_code]
                          .filter(Boolean)
                          .join(', ') || '—'}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          {rec.meta_data?.profile_id || 'Merchant & POS'}
                        </span>
                        {(proc || vol || rate) && (
                          <div className="mt-1 text-[11px] text-slate-600">
                            {[proc, vol ? `$${String(vol).replace(/^\$/, '')}/mo` : null, rate ? `${rate}%` : null]
                              .filter(Boolean)
                              .join(' • ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        {rep ? (
                          <span className="inline-flex rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                            {rep}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">Unassigned</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <select
                          value={status}
                          onChange={(e) => handleInlineStatusChange(rec, e.target.value)}
                          className={`rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold ${
                            getStatusBadge(status).badge
                          }`}
                        >
                          {MERCHANT_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 text-right align-top">
                        <button
                          type="button"
                          onClick={() => handleCopyHandoff(rec)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                        >
                          {copiedUid === uid ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
