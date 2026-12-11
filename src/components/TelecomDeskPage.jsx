import { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckSquare,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Radar,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  Square,
  Wifi,
} from 'lucide-react';
import Papa from 'papaparse';
import PartnerHandoffBar from './PartnerHandoffBar';
import TpsQuickLookup from './TpsQuickLookup';
import {
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  pushRecordsToSupabase,
  supabase,
  updateTelecomLeadsInSupabase,
} from '../lib/supabaseClient';

const TELECOM_STATUS_OPTIONS = [
  { value: 'unpitched', label: 'Unpitched', badge: 'bg-slate-100 text-slate-700' },
  { value: 'audit_invited', label: 'Audit Invited', badge: 'bg-amber-100 text-amber-800' },
  { value: 'bill_uploaded', label: 'Bill Uploaded', badge: 'bg-rose-100 text-rose-800' },
  { value: 'sent_to_verizon_rep', label: 'Sent to Rep / Team', badge: 'bg-indigo-100 text-indigo-800' },
  { value: 'rep_contacted', label: 'Rep Contacted', badge: 'bg-sky-100 text-sky-800' },
  { value: 'quoted', label: 'Quoted', badge: 'bg-violet-100 text-violet-800' },
  { value: 'closed_paid', label: 'Closed Paid', badge: 'bg-emerald-100 text-emerald-800' },
  { value: 'not_serviceable', label: 'Not Serviceable', badge: 'bg-slate-200 text-slate-600' },
];

const VERIZON_5G_PRIORITY_ZIPS = new Set([
  '33602', '33605', '33606', '33607', '33609', '33610', '33611', '33612',
  '33613', '33614', '33615', '33616', '33617', '33618', '33619', '33621',
  '33624', '33625', '33626', '33629', '33634', '33647',
]);

function getStatusBadge(status) {
  return (
    TELECOM_STATUS_OPTIONS.find((s) => s.value === status) || TELECOM_STATUS_OPTIONS[0]
  );
}

function getChannelType(rec) {
  const verts = rec.meta_data?.eligible_verticals || [];
  const profile = (rec.meta_data?.profile_id || '').toLowerCase();
  if (
    verts.includes('verizon_b2b') ||
    profile.includes('b2b') ||
    profile.includes('commercial') ||
    profile.includes('llc') ||
    profile.includes('mdu') ||
    profile.includes('fleet')
  ) {
    return 'b2b';
  }
  return 'consumer';
}

function scoreTelecomLead(rec) {
  const p = rec.extracted_entities?.target_person ?? {};
  const prop = rec.extracted_entities?.associated_property ?? {};
  const audit = rec.meta_data?.telecom_audit_data ?? {};
  const zip = String(prop.zip_code || '').trim().slice(0, 5);

  let score = 0;
  if (p.phone) score += 25;
  if (p.email) score += 15;
  if (prop.street_address) score += 15;
  if (VERIZON_5G_PRIORITY_ZIPS.has(zip)) score += 10;
  if (audit.current_carrier || audit.carrier || audit.current_isp) score += 15;
  if (audit.line_count || audit.lines || audit.estimated_monthly_savings) score += 10;
  if (rec.meta_data?.telecom_consent_at || rec.meta_data?.telecom_status === 'bill_uploaded') {
    score += 10;
  }

  let tier = 'C';
  let tierLabel = 'Tier C (Needs Contact)';
  let tierBadge = 'bg-slate-100 text-slate-700';
  if (score >= 70) {
    tier = 'A';
    tierLabel = 'Tier A (Rep-Ready)';
    tierBadge = 'bg-emerald-100 text-emerald-800';
  } else if (score >= 40) {
    tier = 'B';
    tierLabel = 'Tier B (Warm)';
    tierBadge = 'bg-amber-100 text-amber-800';
  }

  return {
    score: Math.min(score, 100),
    tier,
    tierLabel,
    tierBadge,
    is5gPriority: VERIZON_5G_PRIORITY_ZIPS.has(zip),
  };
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
  allRecords = [],
  pendingCount = 0,
  setAllRecords,
  onLoadSupabaseLeads,
  onOpenBillAudit,
  onOpenVerizonCheck,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [laneFilter, setLaneFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [selectedUids, setSelectedUids] = useState(new Set());
  const [repName, setRepName] = useState('');
  const [targetStatus, setTargetStatus] = useState('sent_to_verizon_rep');
  const [isLoadingSupabase, setIsLoadingSupabase] = useState(false);
  const [isPushingSupabase, setIsPushingSupabase] = useState(false);
  const [isDeepScanning, setIsDeepScanning] = useState(false);
  const [isSyncingMovers, setIsSyncingMovers] = useState(false);
  const [deepScanSource, setDeepScanSource] = useState('all');
  const [isUpdating, setIsUpdating] = useState(false);
  const [copiedUid, setCopiedUid] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [statusBanner, setStatusBanner] = useState(null);

  const scoredRecords = useMemo(() => {
    return telecomRecords
      .map((rec) => ({
        rec,
        quality: scoreTelecomLead(rec),
        channel: getChannelType(rec),
      }))
      .sort((a, b) => b.quality.score - a.quality.score);
  }, [telecomRecords]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scoredRecords
      .filter(({ rec, quality, channel }) => {
        const profile = rec.meta_data?.profile_id || '';
        const tStatus = rec.meta_data?.telecom_status || 'unpitched';
        const rep = rec.meta_data?.sold_to || '';

        if (channelFilter !== 'all' && channel !== channelFilter) return false;
        if (tierFilter !== 'all' && quality.tier !== tierFilter) return false;

        if (
          laneFilter === 'bill_audit' &&
          profile !== 'Competitor Bill Audit' &&
          tStatus !== 'bill_uploaded'
        ) {
          return false;
        }
        if (
          laneFilter === 'b2b' &&
          profile !== 'B2B Field-Crew & Storefront' &&
          profile !== 'Commercial Wireless & Fiber'
        ) {
          return false;
        }
        if (
          laneFilter === 'new_llc' &&
          profile !== 'New Business / LLC Telecom' &&
          profile !== 'Business Expansion / New LLC'
        ) {
          return false;
        }
        if (
          laneFilter === 'consumer' &&
          profile !== 'Move-In / Residential Fiber & 5G' &&
          profile !== 'New Mover Fiber Leads' &&
          profile !== 'Consumer Wireless / Home Internet'
        ) {
          return false;
        }
        if (laneFilter === 'mdu' && profile !== 'Commercial / MDU Telecom') {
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
          rec.meta_data?.telecom_audit_data?.trigger_event,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .map((item) => item.rec);
  }, [scoredRecords, searchQuery, laneFilter, channelFilter, tierFilter]);

  const counts = useMemo(() => {
    let billAudits = 0;
    let unassigned = 0;
    let sentToRep = 0;
    let closedPaid = 0;
    let tierA = 0;
    let b2b = 0;
    let consumer = 0;
    let unsavedLocal = 0;

    for (const { rec, quality, channel } of scoredRecords) {
      const st = rec.meta_data?.telecom_status || 'unpitched';
      if (st === 'bill_uploaded' || rec.meta_data?.profile_id === 'Competitor Bill Audit') {
        billAudits += 1;
      }
      if (!rec.meta_data?.sold_to?.trim()) unassigned += 1;
      if (st === 'sent_to_verizon_rep' || st === 'rep_contacted' || st === 'quoted') sentToRep += 1;
      if (st === 'closed_paid') closedPaid += 1;
      if (quality.tier === 'A') tierA += 1;
      if (channel === 'b2b') b2b += 1;
      else consumer += 1;
      if (!rec.meta_data?.from_supabase) unsavedLocal += 1;
    }
    return {
      billAudits,
      unassigned,
      sentToRep,
      closedPaid,
      tierA,
      b2b,
      consumer,
      unsavedLocal,
    };
  }, [scoredRecords]);

  const appendUniqueTelecomRecords = (incoming) => {
    if (!Array.isArray(incoming) || incoming.length === 0) return 0;
    let addedCount = 0;
    setAllRecords((prev) => {
      const existingKeys = new Set();
      for (const r of prev) {
        if (r.meta_data?.lead_uid) existingKeys.add(r.meta_data.lead_uid);
        const addr = (r.extracted_entities?.associated_property?.street_address || '')
          .trim()
          .toLowerCase();
        const name = (r.extracted_entities?.target_person?.full_name || '')
          .trim()
          .toLowerCase();
        if (addr) existingKeys.add(`${addr}|${name}`);
      }
      const uniqueNew = [];
      for (const rec of incoming) {
        const uid = rec.meta_data?.lead_uid;
        const addr = (rec.extracted_entities?.associated_property?.street_address || '')
          .trim()
          .toLowerCase();
        const name = (rec.extracted_entities?.target_person?.full_name || '')
          .trim()
          .toLowerCase();
        const key = `${addr}|${name}`;
        if ((uid && existingKeys.has(uid)) || (addr && existingKeys.has(key))) continue;
        if (uid) existingKeys.add(uid);
        if (addr) existingKeys.add(key);
        uniqueNew.push(rec);
      }
      addedCount = uniqueNew.length;
      return uniqueNew.length > 0 ? [...uniqueNew, ...prev] : prev;
    });
    return addedCount;
  };

  const handleDeepScan = async () => {
    setIsDeepScanning(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/.netlify/functions/fetch-telecom-sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: deepScanSource, limit: 50 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deep scan failed');
      const incoming = Array.isArray(data.records) ? data.records : [];
      const added = appendUniqueTelecomRecords(incoming);
      const breakdownText = Object.entries(data.breakdown || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      setStatusBanner({
        type: 'success',
        message: `Deep Scan pulled ${incoming.length} Tampa leads (${breakdownText}). Added ${added} new unique lead(s) to Telecom Desk.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Deep scan failed.',
      });
    } finally {
      setIsDeepScanning(false);
    }
  };

  const handleSyncNewMovers = async () => {
    if (!supabase) {
      setStatusBanner({ type: 'error', message: 'Supabase is not configured.' });
      return;
    }
    setIsSyncingMovers(true);
    setStatusBanner(null);
    try {
      const { data, error } = await supabase
        .from('new_movers')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(150);
      if (error) throw new Error(error.message);
      const rows = Array.isArray(data) ? data : [];
      const converted = rows
        .filter((m) => m.street_address)
        .map((m) => {
          const zip = String(m.zip_code || '').trim().slice(0, 5);
          return {
            document_type: 'New Mover Telecom Cross-Feed',
            extracted_entities: {
              target_person: {
                full_name: m.full_name || m.owner_name || 'Recent Homebuyer',
                phone: m.phone || '',
                email: m.email || '',
              },
              associated_property: {
                street_address: m.street_address || '',
                city: m.city || 'TAMPA',
                state: m.state || 'FL',
                zip_code: zip,
              },
              professional_affiliation: {
                brokerage_or_entity: '',
                role: 'New Homeowner / Mover',
              },
              custom_fields: {
                verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(zip) ? 'Yes' : 'Check Address',
              },
            },
            meta_data: {
              lead_uid: `mover-telecom-${m.id}`,
              industry_id: 'telecom',
              profile_id: 'Move-In / Residential Fiber & 5G',
              eligible_verticals: ['verizon_consumer'],
              telecom_status: 'unpitched',
              force_complete: true,
              source_file: 'New_Movers_CrossFeed',
              processing_timestamp: new Date().toISOString(),
              telecom_audit_data: {
                trigger_event: 'New Mover Deed Cross-Feed',
                move_in_or_closing_date: m.sale_date || m.created_at?.slice(0, 10) || '',
                line_count: '2-4 (Home Internet + Mobile Bundle)',
                verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(zip),
              },
            },
          };
        });
      const added = appendUniqueTelecomRecords(converted);
      setStatusBanner({
        type: 'success',
        message: `Synced ${rows.length} New Movers from Supabase -> ${added} new Consumer Verizon lead(s) added.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to sync New Movers.',
      });
    } finally {
      setIsSyncingMovers(false);
    }
  };

  const handleSyncRempCommercial = () => {
    const candidates = allRecords.filter((r) => {
      const prof = r.meta_data?.profile_id || '';
      const bucket = r.meta_data?.remp_bucket || '';
      const aff = (r.extracted_entities?.professional_affiliation?.brokerage_or_entity || '').toUpperCase();
      return (
        prof === 'Commercial / Multifamily' ||
        bucket === 'commercial_owners' ||
        bucket === 'investment_companies' ||
        bucket === 'multi_property_owners' ||
        aff.includes('LLC') ||
        aff.includes('HOLDING') ||
        aff.includes('PROPERTIES')
      );
    });

    const converted = candidates
      .filter((r) => r.extracted_entities?.associated_property?.street_address)
      .slice(0, 150)
      .map((r) => {
        const p = r.extracted_entities?.target_person ?? {};
        const prop = r.extracted_entities?.associated_property ?? {};
        const aff = r.extracted_entities?.professional_affiliation ?? {};
        const zip = String(prop.zip_code || '').trim().slice(0, 5);
        return {
          document_type: 'REMP Commercial / MDU Telecom',
          extracted_entities: {
            target_person: {
              full_name: p.full_name || aff.brokerage_or_entity || 'Portfolio Owner',
              phone: p.phone || '',
              email: p.email || '',
            },
            associated_property: { ...prop, zip_code: zip },
            professional_affiliation: {
              brokerage_or_entity: aff.brokerage_or_entity || p.full_name || '',
              role: 'Commercial / Multi-Unit Owner',
            },
            custom_fields: {
              verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(zip) ? 'Yes' : 'Check Address',
            },
          },
          meta_data: {
            lead_uid: `remp-mdu-${r.meta_data?.lead_uid || prop.street_address}`,
            industry_id: 'telecom',
            profile_id: 'Commercial / MDU Telecom',
            eligible_verticals: ['verizon_b2b'],
            telecom_status: 'unpitched',
            force_complete: true,
            source_file: 'REMP_Commercial_MDU_CrossFeed',
            processing_timestamp: new Date().toISOString(),
            telecom_audit_data: {
              trigger_event: 'Commercial / Multi-Unit Portfolio (Bulk Lines & MDU Wi-Fi)',
              line_count: '5-25+ (Business Lines + IoT/MDU)',
              verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(zip),
            },
          },
        };
      });

    const added = appendUniqueTelecomRecords(converted);
    setStatusBanner({
      type: 'success',
      message: `Cross-fed REMP Commercial & Portfolio Owners -> ${added} new B2B Commercial/MDU lead(s) added.`,
    });
  };

  const handleSyncMerchantAndSolar = () => {
    const candidates = allRecords.filter((r) => {
      const ind = r.meta_data?.industry_id || '';
      return ind === 'merchant' || ind === 'solar';
    });

    const converted = candidates
      .filter((r) => {
        const p = r.extracted_entities?.target_person ?? {};
        return Boolean(p.phone || p.email || r.extracted_entities?.associated_property?.street_address);
      })
      .slice(0, 150)
      .map((r) => {
        const p = r.extracted_entities?.target_person ?? {};
        const prop = r.extracted_entities?.associated_property ?? {};
        const aff = r.extracted_entities?.professional_affiliation ?? {};
        const zip = String(prop.zip_code || '').trim().slice(0, 5);
        return {
          document_type: 'Merchant / Solar B2B Cross-Feed',
          extracted_entities: {
            target_person: { ...p },
            associated_property: { ...prop, zip_code: zip },
            professional_affiliation: {
              brokerage_or_entity: aff.brokerage_or_entity || p.full_name || '',
              role: 'Business / Property Decision Maker',
            },
            custom_fields: {
              verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(zip) ? 'Yes' : 'Check Address',
            },
          },
          meta_data: {
            lead_uid: `cross-b2b-${r.meta_data?.lead_uid || prop.street_address || p.phone}`,
            industry_id: 'telecom',
            profile_id: 'B2B Field-Crew & Storefront',
            eligible_verticals: ['verizon_b2b'],
            telecom_status: 'unpitched',
            force_complete: true,
            source_file: `CrossFeed_${r.meta_data?.industry_id || 'b2b'}`,
            processing_timestamp: new Date().toISOString(),
            telecom_audit_data: {
              trigger_event:
                r.meta_data?.industry_id === 'merchant'
                  ? 'Merchant Storefront (POS Failover + Business Lines)'
                  : 'Solar / Contractor B2B (Crew Lines + Internet)',
              line_count: '3-15 (Storefront / Crew)',
              verizon_5g_priority: VERIZON_5G_PRIORITY_ZIPS.has(zip),
            },
          },
        };
      });

    const added = appendUniqueTelecomRecords(converted);
    setStatusBanner({
      type: 'success',
      message: `Cross-fed Merchant & Solar accounts -> ${added} new B2B Telecom lead(s) added.`,
    });
  };

  const handlePushNewToSupabase = async () => {
    if (!isSupabaseConfigured) {
      setStatusBanner({ type: 'error', message: 'Supabase is not configured.' });
      return;
    }
    const unsaved = telecomRecords.filter((r) => !r.meta_data?.from_supabase);
    if (unsaved.length === 0) {
      setStatusBanner({ type: 'success', message: 'All Telecom leads are already saved in Supabase.' });
      return;
    }
    setIsPushingSupabase(true);
    setStatusBanner(null);
    try {
      const count = await pushRecordsToSupabase(unsaved, 'Telecom Desk Batch');
      const unsavedUids = new Set(unsaved.map((r) => r.meta_data?.lead_uid).filter(Boolean));
      setAllRecords((prev) =>
        prev.map((r) =>
          unsavedUids.has(r.meta_data?.lead_uid)
            ? { ...r, meta_data: { ...r.meta_data, from_supabase: true } }
            : r
        )
      );
      setStatusBanner({
        type: 'success',
        message: `Pushed ${count} new Telecom lead(s) to Supabase.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to push leads to Supabase.',
      });
    } finally {
      setIsPushingSupabase(false);
    }
  };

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

  const buildCsvRows = (list) =>
    list.map((r) => {
      const p = r.extracted_entities?.target_person ?? {};
      const prop = r.extracted_entities?.associated_property ?? {};
      const aff = r.extracted_entities?.professional_affiliation ?? {};
      const audit = r.meta_data?.telecom_audit_data ?? {};
      const q = scoreTelecomLead(r);
      const channel = getChannelType(r) === 'b2b' ? 'Verizon Business (B2B)' : 'Verizon Consumer (B2C)';
      return {
        Quality_Tier: q.tierLabel,
        Lead_Score: q.score,
        Channel: channel,
        Contact_Name: p.full_name || '',
        Company_Or_Entity: aff.brokerage_or_entity || '',
        Phone: p.phone || '',
        Email: p.email || '',
        Service_Address: prop.street_address || '',
        City: prop.city || '',
        State: prop.state || '',
        Zip: prop.zip_code || '',
        Verizon_5G_Priority_Zip: q.is5gPriority ? 'Yes' : 'Check Address',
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
        Source_File: r.meta_data?.source_file || '',
      };
    });

  const handleExportCsv = () => {
    const exportList =
      selectedUids.size > 0
        ? filteredRecords.filter((r) => selectedUids.has(r.meta_data?.lead_uid))
        : filteredRecords;
    if (exportList.length === 0) return;
    const csv = Papa.unparse(buildCsvRows(exportList));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `verizon-telecom-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportWeeklyRepPack = () => {
    const packList = filteredRecords.filter((r) => {
      const q = scoreTelecomLead(r);
      return (q.tier === 'A' || q.tier === 'B') && !r.meta_data?.sold_to?.trim();
    });
    const finalExport = packList.length > 0 ? packList : filteredRecords.slice(0, 100);
    if (finalExport.length === 0) return;
    const csv = Papa.unparse(buildCsvRows(finalExport));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `verizon-WEEKLY-REP-PACK-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setStatusBanner({
      type: 'success',
      message: `Exported Weekly Rep Pack with ${finalExport.length} prioritized Verizon lead(s).`,
    });
  };

  const handleCopyHandoff = async (record) => {
    const uid = record.meta_data?.lead_uid;
    const p = record.extracted_entities?.target_person ?? {};
    const prop = record.extracted_entities?.associated_property ?? {};
    const aff = record.extracted_entities?.professional_affiliation ?? {};
    const audit = record.meta_data?.telecom_audit_data ?? {};
    const q = scoreTelecomLead(record);
    const lines = [
      `Verizon Lead Handoff [${q.tierLabel} - ${q.score}/100] (${audit.trigger_event || record.meta_data?.profile_id || 'Cell & Internet'})`,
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
                  Telecom Desk: Verizon B2B &amp; Consumer Lead Engine
                </h2>
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                  Verizon Weekly Partner Pipeline
                </span>
                {pendingCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    {pendingCount} Pending Skip-Trace
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Scored 0–100 (Tier A/B/C) across <span className="font-semibold">/bill-audit</span>, 2026 Home &amp; Commercial Closings, STR/MDU portfolios, and Merchant/Solar cross-feeds.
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
            {counts.unsavedLocal > 0 && (
              <button
                type="button"
                onClick={handlePushNewToSupabase}
                disabled={isPushingSupabase}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <CloudUpload className="h-4 w-4" />
                {isPushingSupabase ? 'Pushing...' : `Push ${counts.unsavedLocal} to Supabase`}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportWeeklyRepPack}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
              Weekly Rep Pack (Tier A/B)
            </button>
            <button
              type="button"
              onClick={handleCopyAuditLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? 'Copied /bill-audit' : 'Copy Bill-Audit Link'}
            </button>
            <button
              type="button"
              onClick={onOpenBillAudit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-rose-700"
            >
              <Wifi className="h-4 w-4" />
              /bill-audit
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            {onOpenVerizonCheck && (
              <button
                type="button"
                onClick={onOpenVerizonCheck}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
              >
                <Wifi className="h-4 w-4" />
                /verizon-check
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* KPI Cards */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-500">Total Telecom</div>
            <div className="mt-1 text-xl font-extrabold text-slate-900">{telecomRecords.length}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3">
            <div className="text-[10px] font-bold uppercase text-emerald-700">Tier A (70+)</div>
            <div className="mt-1 text-xl font-extrabold text-emerald-800">{counts.tierA}</div>
          </div>
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3">
            <div className="text-[10px] font-bold uppercase text-blue-700">B2B Business</div>
            <div className="mt-1 text-xl font-extrabold text-blue-800">{counts.b2b}</div>
          </div>
          <div className="rounded-2xl border border-purple-200 bg-purple-50/70 p-3">
            <div className="text-[10px] font-bold uppercase text-purple-700">B2C Consumer</div>
            <div className="mt-1 text-xl font-extrabold text-purple-800">{counts.consumer}</div>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3">
            <div className="text-[10px] font-bold uppercase text-rose-700">Bill Audits</div>
            <div className="mt-1 text-xl font-extrabold text-rose-800">{counts.billAudits}</div>
          </div>
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3">
            <div className="text-[10px] font-bold uppercase text-indigo-700">Sent / Active</div>
            <div className="mt-1 text-xl font-extrabold text-indigo-800">{counts.sentToRep}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3">
            <div className="text-[10px] font-bold uppercase text-amber-700">Closed Paid</div>
            <div className="mt-1 text-xl font-extrabold text-amber-800">{counts.closedPaid}</div>
          </div>
        </div>
      </section>

      {/* Deep-Scan & Cross-Feed Lead Engine */}
      <section className="rounded-3xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/70 via-white to-rose-50/70 p-5 shadow-md">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
              <Radar className="h-4 w-4 text-indigo-600" />
              Weekly Lead Maximizer: Live Deep Scan &amp; Internal Cross-Feeds
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Pull fresh 2026 Tampa home closings, commercial acquisitions, South Tampa STR/MDU portfolios, or sync your New Movers, REMP Commercial, and Merchant/Solar desks in 1 click.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={deepScanSource}
              onChange={(e) => setDeepScanSource(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="all">All Live Tampa Sources</option>
              <option value="hcpa_2026_movers">2026 Home Closings (B2C 5G/Fiber)</option>
              <option value="hcpa_commercial_closings">2026 Commercial Closings (New Site B2B)</option>
              <option value="hcpa_str_mdu">South Tampa STR / MDU Portfolios (B2B)</option>
              <option value="osm_tampa_b2b">Active Tampa B2B w/ Direct Phone</option>
            </select>
            <button
              type="button"
              onClick={handleDeepScan}
              disabled={isDeepScanning}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {isDeepScanning ? 'Scanning Tampa...' : 'Run Live Deep Scan'}
            </button>
            <button
              type="button"
              onClick={handleSyncNewMovers}
              disabled={isSyncingMovers}
              className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 px-3 py-2 text-xs font-bold text-purple-800 transition hover:bg-purple-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncingMovers ? 'animate-spin' : ''}`} />
              Sync New Movers (B2C)
            </button>
            <button
              type="button"
              onClick={handleSyncRempCommercial}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800 transition hover:bg-blue-100"
            >
              <Building2 className="h-3.5 w-3.5" />
              Sync REMP Commercial (B2B)
            </button>
            <button
              type="button"
              onClick={handleSyncMerchantAndSolar}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync Merchant &amp; Solar (B2B)
            </button>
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
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
              {[
                { id: 'all', label: `All (${telecomRecords.length})` },
                { id: 'bill_audit', label: `Bill Audits (${counts.billAudits})` },
                { id: 'b2b', label: 'B2B Fleets & Storefronts' },
                { id: 'new_llc', label: 'New LLCs & Closings' },
                { id: 'consumer', label: 'Move-In / Consumer' },
                { id: 'mdu', label: 'Commercial / MDU' },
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

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
              >
                <option value="all">All Channels (B2B + B2C)</option>
                <option value="b2b">Verizon Business (B2B)</option>
                <option value="consumer">Verizon Consumer (B2C)</option>
              </select>
              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
              >
                <option value="all">All Quality Tiers</option>
                <option value="A">Tier A (Rep-Ready 70+)</option>
                <option value="B">Tier B (Warm 40-69)</option>
                <option value="C">Tier C (Needs Contact)</option>
              </select>
              <div className="relative w-64">
                <Search className="pointer-events-none absolute top-2 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, zip, carrier, phone..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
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
                const q = scoreTelecomLead(rec);
                return [
                  `${idx + 1}. [${q.tierLabel} | ${q.score}/100] ${p.full_name || 'N/A'}${aff.brokerage_or_entity ? ` (${aff.brokerage_or_entity})` : ''}`,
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
              Click <span className="font-semibold">Run Live Deep Scan</span>, <span className="font-semibold">Sync New Movers</span>, <span className="font-semibold">Sync REMP Commercial</span>, or <span className="font-semibold">Load Telecom Leads</span> above.
            </p>
          </div>
        ) : (
          <div className="mt-4 max-h-[500px] overflow-auto rounded-xl border border-slate-100">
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
                  <th className="py-2.5 pr-4">Quality &amp; Channel</th>
                  <th className="py-2.5 pr-4">Contact</th>
                  <th className="py-2.5 pr-4">Service Address</th>
                  <th className="py-2.5 pr-4">Trigger &amp; Audit Details</th>
                  <th className="py-2.5 pr-4">Assigned Rep</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Handoff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.slice(0, 250).map((rec) => {
                  const uid = rec.meta_data?.lead_uid;
                  const p = rec.extracted_entities?.target_person ?? {};
                  const prop = rec.extracted_entities?.associated_property ?? {};
                  const aff = rec.extracted_entities?.professional_affiliation ?? {};
                  const audit = rec.meta_data?.telecom_audit_data ?? {};
                  const status = rec.meta_data?.telecom_status || 'unpitched';
                  const rep = rec.meta_data?.sold_to || '';
                  const checked = selectedUids.has(uid);
                  const quality = scoreTelecomLead(rec);
                  const channel = getChannelType(rec);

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
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${quality.tierBadge}`}>
                            {quality.tierLabel} ({quality.score})
                          </span>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              channel === 'b2b'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            {channel === 'b2b' ? 'B2B' : 'B2C'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-semibold text-slate-800">{p.phone || '—'}</div>
                        <div className="text-[11px] text-slate-500">{p.email || '—'}</div>
                        <TpsQuickLookup record={rec} setRecords={setAllRecords} />
                      </td>
                      <td className="py-3 pr-4 align-top text-slate-700">
                        <div>
                          {[prop.street_address, prop.city, prop.state, prop.zip_code]
                            .filter(Boolean)
                            .join(', ') || '—'}
                        </div>
                        {quality.is5gPriority && (
                          <span className="mt-0.5 inline-block rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            5G/Fiber Priority Zip
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="inline-block rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            {audit.trigger_event || rec.meta_data?.profile_id || 'Cell & Internet'}
                          </span>
                          {isRepReady(rec) && (
                            <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              Consent Verified
                            </span>
                          )}
                        </div>
                        {(audit.current_carrier || audit.carrier || audit.current_isp || audit.line_count || audit.lines) && (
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
