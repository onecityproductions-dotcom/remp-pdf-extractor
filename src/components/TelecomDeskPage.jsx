import { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  CloudDownload,
  Copy,
  ExternalLink,
  Search,
  Smartphone,
  Square,
  Wifi,
} from 'lucide-react';
import Papa from 'papaparse';
import PartnerHandoffBar from './PartnerHandoffBar';
import {
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  updateTelecomLeadsInSupabase,
} from '../lib/supabaseClient';

const TELECOM_STATUS_OPTIONS = [
  { value: 'unpitched', label: 'Unpitched', badge: 'bg-slate-100 text-slate-700' },
  { value: 'audit_invited', label: 'Audit Invited', badge: 'bg-amber-100 text-amber-800' },
  { value: 'bill_uploaded', label: 'Bill Uploaded', badge: 'bg-rose-100 text-rose-800' },
  { value: 'sent_to_verizon_rep', label: 'Sent to Rep / Team', badge: 'bg-indigo-100 text-indigo-800' },
  { value: 'closed_paid', label: 'Closed Paid', badge: 'bg-emerald-100 text-emerald-800' },
];

function getStatusBadge(status) {
  return (
    TELECOM_STATUS_OPTIONS.find((s) => s.value === status) || TELECOM_STATUS_OPTIONS[0]
  );
}

function isRepReady(rec) {
  const prop = rec.extracted_entities?.associated_property ?? {};
  const audit = rec.meta_data?.telecom_audit_data ?? {};
  const hasAddress = Boolean(prop.street_address);
  const hasCarrierOrIsp = Boolean(audit.current_carrier || audit.carrier || audit.current_isp);
  const hasConsent = Boolean(rec.meta_data?.telecom_consent_at);
  return hasAddress && hasCarrierOrIsp && hasConsent;
}

export default function TelecomDeskPage({
  telecomRecords,
  pendingCount = 0,
  setAllRecords,
  onLoadSupabaseLeads,
  onOpenBillAudit,
  onOpenVerizonCheck,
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
    return telecomRecords.filter((rec) => {
      const profile = rec.meta_data?.profile_id || '';
      const tStatus = rec.meta_data?.telecom_status || 'unpitched';
      const rep = rec.meta_data?.sold_to || '';

      if (laneFilter === 'bill_audit' && profile !== 'Competitor Bill Audit' && tStatus !== 'bill_uploaded') {
        return false;
      }
      if (laneFilter === 'b2b' && profile !== 'B2B Field-Crew & Storefront') {
        return false;
      }
      if (laneFilter === 'consumer' && profile !== 'Move-In / Residential Fiber & 5G') {
        return false;
      }
      if (laneFilter === 'unassigned' && rep.trim()) {
        return false;
      }

      if (!q) return true;
      const person = rec.extracted_entities?.target_person ?? {};
      const prop = rec.extracted_entities?.associated_property ?? {};
      const aff = rec.extracted_entities?.professional_affiliation ?? {};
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
        rec.meta_data?.telecom_audit_data?.carrier,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [telecomRecords, searchQuery, laneFilter]);

  const counts = useMemo(() => {
    let billAudits = 0;
    let unassigned = 0;
    let sentToRep = 0;
    let closedPaid = 0;
    for (const r of telecomRecords) {
      const st = r.meta_data?.telecom_status || 'unpitched';
      if (st === 'bill_uploaded' || r.meta_data?.profile_id === 'Competitor Bill Audit') billAudits += 1;
      if (!r.meta_data?.sold_to?.trim()) unassigned += 1;
      if (st === 'sent_to_verizon_rep') sentToRep += 1;
      if (st === 'closed_paid') closedPaid += 1;
    }
    return { billAudits, unassigned, sentToRep, closedPaid };
  }, [telecomRecords]);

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
        message: `Updated ${targetRecords.length} telecom lead(s) to "${getStatusBadge(targetStatus).label}"${
          trimmedRep ? ` and assigned to ${trimmedRep}` : ''
        }.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update leads.',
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
      const audit = r.meta_data?.telecom_audit_data ?? {};
      return {
        Contact_Name: p.full_name || '',
        Company_Or_Entity: aff.brokerage_or_entity || '',
        Phone: p.phone || '',
        Email: p.email || '',
        Service_Address: prop.street_address || '',
        City: prop.city || '',
        State: prop.state || '',
        Zip: prop.zip_code || '',
        Trigger_Event: audit.trigger_event || r.meta_data?.profile_id || '',
        Move_In_Or_Closing_Date: audit.move_in_or_closing_date || '',
        Current_Wireless_Carrier: audit.current_carrier || audit.carrier || '',
        Current_ISP: audit.current_isp || '',
        Line_Count: audit.line_count || audit.lines || '',
        Contact_Window_Or_Role: audit.contact_window || audit.decision_maker_role || '',
        Consent_Timestamp: r.meta_data?.telecom_consent_at || '',
        Rep_Ready: isRepReady(r) ? 'Yes' : 'Needs Opt-In / Fields',
        Telecom_Status: r.meta_data?.telecom_status || 'unpitched',
        Assigned_Rep: r.meta_data?.sold_to || '',
        Est_Monthly_Savings: audit.estimated_monthly_savings || audit.estimatedMonthlySavings || '',
        Est_ETF_Credit: audit.etf_credit_eligible || audit.etfCredit || '',
        Source_File: r.meta_data?.source_file || '',
      };
    });

    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `verizon-telecom-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyHandoff = async (record) => {
    const uid = record.meta_data?.lead_uid;
    const p = record.extracted_entities?.target_person ?? {};
    const prop = record.extracted_entities?.associated_property ?? {};
    const aff = record.extracted_entities?.professional_affiliation ?? {};
    const audit = record.meta_data?.telecom_audit_data ?? {};
    const lines = [
      `Verizon Lead Handoff (${audit.trigger_event || record.meta_data?.profile_id || 'Cell & Internet'})`,
      `Name: ${p.full_name || 'N/A'}${aff.brokerage_or_entity ? ` (${aff.brokerage_or_entity})` : ''}`,
      `Phone: ${p.phone || 'N/A'} | Email: ${p.email || 'N/A'}`,
      `Service Address: ${[prop.street_address, prop.city, prop.state, prop.zip_code].filter(Boolean).join(', ') || 'N/A'}`,
      audit.move_in_or_closing_date ? `Move-In / Closing Date: ${audit.move_in_or_closing_date}` : null,
      (audit.current_carrier || audit.carrier || audit.current_isp)
        ? `Current: ${[audit.current_carrier || audit.carrier, audit.current_isp, (audit.line_count || audit.lines) ? `${audit.line_count || audit.lines} lines` : null].filter(Boolean).join(' • ')}`
        : null,
      record.meta_data?.telecom_consent_at
        ? `Opt-In Consent: ${record.meta_data.telecom_consent_at}${audit.contact_window ? ` (${audit.contact_window})` : ''}`
        : `Opt-In Consent: Missing`,
    ]
      .filter(Boolean)
      .join('\n');

    await navigator.clipboard.writeText(lines);
    setCopiedUid(uid);
    setTimeout(() => setCopiedUid(null), 2000);
  };

  const handleCopyAuditLink = async () => {
    const url = `${window.location.origin}/bill-audit`;
    await navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <section className="rounded-3xl border border-rose-200/80 bg-white/95 p-6 shadow-xl shadow-rose-500/10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-600 to-indigo-600 text-white shadow-md">
              <Smartphone className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold text-slate-900">
                  Telecom Desk: Verizon Cell &amp; Internet Leads
                </h2>
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                  Separated Team Pipeline
                </span>
                {pendingCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    {pendingCount} Pending Skip-Trace in Marketplace
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Collected from <span className="font-semibold">/bill-audit</span>, DBPR Field-Crew / POS extractions, and Move-In feeds. Assign leads to your Verizon reps or export clean handoff CSVs.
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
              {isLoadingSupabase ? 'Syncing...' : 'Load Telecom Leads'}
            </button>
            <button
              type="button"
              onClick={handleCopyAuditLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? 'Copied /bill-audit Link' : 'Copy Bill-Audit Link'}
            </button>
            <button
              type="button"
              onClick={onOpenBillAudit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
            >
              <Wifi className="h-4 w-4" />
              Open /bill-audit
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            {onOpenVerizonCheck && (
              <button
                type="button"
                onClick={onOpenVerizonCheck}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
              >
                <Wifi className="h-4 w-4" />
                Open /verizon-check
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* KPI Cards */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-slate-500">Total Telecom</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{telecomRecords.length}</div>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-rose-700">Bill Audits</div>
            <div className="mt-1 text-2xl font-extrabold text-rose-800">{counts.billAudits}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-amber-700">Unassigned</div>
            <div className="mt-1 text-2xl font-extrabold text-amber-800">{counts.unassigned}</div>
          </div>
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-indigo-700">Sent to Team/Rep</div>
            <div className="mt-1 text-2xl font-extrabold text-indigo-800">{counts.sentToRep}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-emerald-700">Closed Paid</div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-800">{counts.closedPaid}</div>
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

      {/* Team Distribution & Filters */}
      <section className="rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-lg">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            {[
              { id: 'all', label: `All (${telecomRecords.length})` },
              { id: 'bill_audit', label: `Bill Audits (${counts.billAudits})` },
              { id: 'b2b', label: 'B2B Field-Crew & POS' },
              { id: 'consumer', label: 'Move-In / Consumer' },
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
              placeholder="Search name, carrier, rep, phone..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Team Handoff Bar */}
        <PartnerHandoffBar
          deskKey="telecom"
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
          statusOptions={TELECOM_STATUS_OPTIONS}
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
              `VERIZON PARTNER HANDOFF (${list.length} Lead${list.length === 1 ? '' : 's'})${rep ? ` -> ${rep}` : ''}`,
              '====================================',
              ...list.map((rec, idx) => {
                const p = rec.extracted_entities?.target_person ?? {};
                const prop = rec.extracted_entities?.associated_property ?? {};
                const aff = rec.extracted_entities?.professional_affiliation ?? {};
                const audit = rec.meta_data?.telecom_audit_data ?? {};
                return [
                  `${idx + 1}. ${p.full_name || 'N/A'}${aff.brokerage_or_entity ? ` (${aff.brokerage_or_entity})` : ''}`,
                  `   Phone: ${p.phone || 'N/A'} | Email: ${p.email || 'N/A'}`,
                  `   Address: ${[prop.street_address, prop.city, prop.state, prop.zip_code].filter(Boolean).join(', ') || 'N/A'}`,
                  `   Trigger: ${audit.trigger_event || rec.meta_data?.profile_id || 'Cell & Internet'}${audit.move_in_or_closing_date ? ` (${audit.move_in_or_closing_date})` : ''}`,
                  `   Current: ${[audit.current_carrier || audit.carrier, audit.current_isp, (audit.line_count || audit.lines) ? `${audit.line_count || audit.lines} lines` : null].filter(Boolean).join(' • ') || 'N/A'}`,
                  `   Opt-In Consent: ${rec.meta_data?.telecom_consent_at || 'Pending'}${audit.contact_window ? ` | Window: ${audit.contact_window}` : ''}`,
                ].join('\n');
              }),
            ].join('\n\n')
          }
        />

        {/* Table */}
        {filteredRecords.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center">
            <Wifi className="mx-auto mb-2 h-8 w-8 text-slate-400" />
            <p className="text-sm font-bold text-slate-700">No collected Cell &amp; Internet leads yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Upload a prospect bill on <span className="font-semibold">/bill-audit</span>, extract &amp; skip-trace a Cell &amp; Internet batch in Lead Marketplace, or click <span className="font-semibold">Load Telecom Leads</span> above.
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
                      className="text-slate-500 hover:text-indigo-600"
                      title="Select / Deselect All"
                    >
                      {filteredRecords.every((r) => selectedUids.has(r.meta_data?.lead_uid)) ? (
                        <CheckSquare className="h-4 w-4 text-indigo-600" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">Lead / Company</th>
                  <th className="py-2.5 pr-4">Contact</th>
                  <th className="py-2.5 pr-4">Address</th>
                  <th className="py-2.5 pr-4">Lane &amp; Audit Details</th>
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
                  const audit = rec.meta_data?.telecom_audit_data ?? {};
                  const status = rec.meta_data?.telecom_status || 'unpitched';
                  const rep = rec.meta_data?.sold_to || '';
                  const checked = selectedUids.has(uid);

                  return (
                    <tr key={uid} className={checked ? 'bg-indigo-50/40' : 'hover:bg-slate-50/70'}>
                      <td className="py-3 pr-3 align-top">
                        <button
                          type="button"
                          onClick={() => toggleSelect(uid)}
                          className="text-slate-400 hover:text-indigo-600"
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-indigo-600" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-bold text-slate-900">{p.full_name || 'Unknown Contact'}</div>
                        {aff.brokerage_or_entity && (
                          <div className="text-[11px] font-medium text-slate-600">
                            {aff.brokerage_or_entity}
                          </div>
                        )}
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
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="inline-block rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            {audit.trigger_event || rec.meta_data?.profile_id || 'Cell & Internet'}
                          </span>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isRepReady(rec)
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {isRepReady(rec) ? 'Rep Ready' : 'Needs Opt-In'}
                          </span>
                        </div>
                        {(audit.current_carrier || audit.carrier || audit.current_isp) && (
                          <div className="mt-1 text-[11px] text-slate-600">
                            {[
                              audit.current_carrier || audit.carrier,
                              audit.current_isp,
                              (audit.line_count || audit.lines) ? `${audit.line_count || audit.lines} lines` : null,
                            ]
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
                          {TELECOM_STATUS_OPTIONS.map((opt) => (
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
