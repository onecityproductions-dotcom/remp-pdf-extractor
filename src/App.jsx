import { useEffect, useRef, useState } from 'react';
import { Building2, ClipboardList, Cookie, CreditCard, Database, FileSpreadsheet, Home, Smartphone, Sparkles, Store, Sun, Wifi, Zap } from 'lucide-react';
import ExtractionConfig from './components/ExtractionConfig';
import BatchUploader from './components/BatchUploader';
import ResultsTable from './components/ResultsTable';
import SkipTracerPanel from './components/SkipTracerPanel';
import CompletedLeadsPanel from './components/CompletedLeadsPanel';
import RempInternalPage from './components/RempInternalPage';
import BillAuditPage from './components/BillAuditPage';
import TelecomDeskPage from './components/TelecomDeskPage';
import SolarDeskPage from './components/SolarDeskPage';
import MerchantDeskPage from './components/MerchantDeskPage';
import VerizonCheckPage from './components/VerizonCheckPage';
import NewMoversPage from './components/NewMoversPage';
import OpenHousePage from './components/OpenHousePage';
import { getIndustryById } from './config/industries';
import {
  fetchExistingPropertyAddresses,
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  normalizeAddressKey,
} from './lib/supabaseClient';
import { processPdfBatch } from './utils/batchProcessor';
import { parseSpreadsheetFile } from './utils/spreadsheetParser';

const MAX_BATCH_FILES = 1000;

function isSpreadsheet(fileName) {
  const lower = (fileName || '').toLowerCase();
  return lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.xls');
}

function isLeadComplete(record) {
  if (record?.meta_data?.force_complete) return true;
  const p = record?.extracted_entities?.target_person ?? {};
  return Boolean(p.email && p.phone);
}

const REMP_INTERNAL_PROFILES = new Set([
  'Absentee Homeowner',
  'BPO & REO Sources',
  'Commercial / Multifamily',
]);

function isRempInternalLead(record) {
  return REMP_INTERNAL_PROFILES.has(record?.meta_data?.profile_id);
}

const TELECOM_PROFILES = new Set([
  'Competitor Bill Audit',
  'Move-In / Residential Fiber & 5G',
  'B2B Field-Crew & Storefront',
  'Business Expansion / New LLC',
  'New Business / LLC Telecom',
  'Commercial Lease / New Tenant',
  'Commercial / MDU Telecom',
]);

function isTelecomLead(record) {
  const ind = record?.meta_data?.industry_id;
  const prof = record?.meta_data?.profile_id;
  const verts = record?.meta_data?.eligible_verticals;
  return (
    ind === 'telecom' ||
    TELECOM_PROFILES.has(prof) ||
    (Array.isArray(verts) && (verts.includes('verizon_b2b') || verts.includes('verizon_consumer')))
  );
}

function hasAnyContact(record) {
  const p = record?.extracted_entities?.target_person ?? {};
  return Boolean(p.email || p.phone);
}

function isTelecomCollected(record) {
  return (
    isLeadComplete(record) ||
    hasAnyContact(record) ||
    record?.meta_data?.telecom_status === 'bill_uploaded' ||
    record?.meta_data?.profile_id === 'Competitor Bill Audit'
  );
}

const SOLAR_PROFILES = new Set([
  'High-Bill Electric Audit',
  'New Roof → Solar Cross-Sell',
  'Pool, HVAC & EV High-Usage',
  'Solar & Battery Storage',
  'Commercial Rooftop Solar',
  'Solar & Electrical Permits',
]);

function isSolarLead(record) {
  const ind = record?.meta_data?.industry_id;
  const prof = record?.meta_data?.profile_id;
  const verts = record?.meta_data?.eligible_verticals;
  return (
    ind === 'solar' ||
    SOLAR_PROFILES.has(prof) ||
    (Array.isArray(verts) && (verts.includes('solar_residential') || verts.includes('solar_commercial')))
  );
}

function isSolarCollected(record) {
  return (
    isLeadComplete(record) ||
    hasAnyContact(record) ||
    record?.meta_data?.telecom_status === 'bill_uploaded' ||
    record?.meta_data?.profile_id === 'High-Bill Electric Audit'
  );
}

const MERCHANT_PROFILES = new Set([
  'Restaurant & Retail POS',
  'New Business / Payroll Setup',
  'Merchant Statement Audit',
  'DBPR Hospitality & Salons',
  'High-Ticket Field Service & Auto',
]);

function isMerchantLead(record) {
  const ind = record?.meta_data?.industry_id;
  const prof = record?.meta_data?.profile_id;
  const verts = record?.meta_data?.eligible_verticals;
  return (
    ind === 'merchant' ||
    MERCHANT_PROFILES.has(prof) ||
    (Array.isArray(verts) && verts.includes('merchant_pos'))
  );
}

function isMerchantCollected(record) {
  return (
    isLeadComplete(record) ||
    hasAnyContact(record) ||
    record?.meta_data?.telecom_status === 'bill_uploaded' ||
    record?.meta_data?.profile_id === 'Merchant Statement Audit'
  );
}

const BPO_SOURCE_PROFILES = new Set(['Pre-Foreclosure / Lis Pendens', 'Probate & Estate Filings']);

function deriveBpoLeadsFromFilings(marketplaceRecords) {
  const derived = [];
  for (const rec of marketplaceRecords) {
    if (rec?.meta_data?.industry_id && rec.meta_data.industry_id !== 'real_estate') continue;
    const pId = rec?.meta_data?.profile_id || '';
    const aff = rec?.extracted_entities?.professional_affiliation ?? {};
    const custom = rec?.extracted_entities?.custom_fields ?? {};
    const servicer = custom.servicer_lender || aff.brokerage_or_entity || '';
    const firm = custom.foreclosure_firm || '';

    const hasBpoEntity = Boolean(servicer || firm);
    if (!BPO_SOURCE_PROFILES.has(pId) && !hasBpoEntity) continue;
    if (!hasBpoEntity) continue;

    derived.push({
      ...rec,
      document_type: `BPO Lead (${rec.document_type || pId})`,
      extracted_entities: {
        ...rec.extracted_entities,
        professional_affiliation: {
          brokerage_or_entity: [servicer, firm].filter(Boolean).join(' / '),
          role: firm ? 'Foreclosure Firm / Servicer' : aff.role || 'Asset Co / Servicer',
        },
      },
      meta_data: {
        ...rec.meta_data,
        lead_uid: `${rec.meta_data?.lead_uid || crypto.randomUUID()}-bpo`,
        industry_id: 'real_estate',
        profile_id: 'BPO & REO Sources',
        derived_from_filing: true,
      },
    });
  }
  return derived;
}

export default function App() {
  const [activePage, setActivePage] = useState(() => {
    if (typeof window === 'undefined') return 'marketplace';
    if (window.location.pathname.startsWith('/remp')) return 'remp';
    if (window.location.pathname.startsWith('/telecom')) return 'telecom';
    if (window.location.pathname.startsWith('/solar-audit')) return 'solar-audit';
    if (window.location.pathname.startsWith('/solar')) return 'solar';
    if (window.location.pathname.startsWith('/pos-audit')) return 'pos-audit';
    if (window.location.pathname.startsWith('/merchant')) return 'merchant';
    if (window.location.pathname.startsWith('/new-movers')) return 'new-movers';
    if (window.location.pathname.startsWith('/open-houses')) return 'open-houses';
    if (window.location.pathname.startsWith('/verizon-check')) return 'verizon-check';
    if (window.location.pathname.startsWith('/bill-audit')) return 'bill-audit';
    return 'marketplace';
  });

  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname.startsWith('/remp')) setActivePage('remp');
      else if (window.location.pathname.startsWith('/telecom')) setActivePage('telecom');
      else if (window.location.pathname.startsWith('/solar-audit')) setActivePage('solar-audit');
      else if (window.location.pathname.startsWith('/solar')) setActivePage('solar');
      else if (window.location.pathname.startsWith('/pos-audit')) setActivePage('pos-audit');
      else if (window.location.pathname.startsWith('/merchant')) setActivePage('merchant');
      else if (window.location.pathname.startsWith('/new-movers')) setActivePage('new-movers');
      else if (window.location.pathname.startsWith('/open-houses')) setActivePage('open-houses');
      else if (window.location.pathname.startsWith('/verizon-check')) setActivePage('verizon-check');
      else if (window.location.pathname.startsWith('/bill-audit')) setActivePage('bill-audit');
      else setActivePage('marketplace');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigateTo = (page) => {
    setActivePage(page);
    if (typeof window !== 'undefined') {
      const targetPath =
        page === 'remp'
          ? '/remp'
          : page === 'telecom'
          ? '/telecom'
          : page === 'solar'
          ? '/solar'
          : page === 'solar-audit'
          ? '/solar-audit'
          : page === 'merchant'
          ? '/merchant'
          : page === 'pos-audit'
          ? '/pos-audit'
          : page === 'new-movers'
          ? '/new-movers'
          : page === 'open-houses'
          ? '/open-houses'
          : page === 'verizon-check'
          ? '/verizon-check'
          : page === 'bill-audit'
          ? '/bill-audit'
          : '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
  };

  const [industryId, setIndustryId] = useState('real_estate');
  const [profileMode, setProfileMode] = useState('Realtor / Stale Listing');
  const [customProfileName, setCustomProfileName] = useState('');
  const [customFields, setCustomFields] = useState([]);
  const [absenteeOnly, setAbsenteeOnly] = useState(false);
  const [dedupeEnabled, setDedupeEnabled] = useState(true);

  const [queue, setQueue] = useState([]);
  const [results, setResults] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [batchWarning, setBatchWarning] = useState('');

  const abortRef = useRef(null);

  const activeIndustry = getIndustryById(industryId);
  const matchedProfileObj = activeIndustry.profiles.find((p) => p.id === profileMode);

  const activeProfile =
    profileMode === 'Custom'
      ? customProfileName.trim() || 'Custom Extraction'
      : profileMode;

  const activeGuidance = matchedProfileObj?.guidance || '';

  const handleSelectIndustry = (nextIndustryId) => {
    const nextInd = getIndustryById(nextIndustryId);
    setIndustryId(nextIndustryId);
    setProfileMode(nextInd.profiles[0]?.id || 'Custom');
  };

  const appendDeduplicatedResults = (incoming, existingSet) => {
    let skipped = 0;
    const accepted = [];
    for (const rec of incoming) {
      const addrKey = normalizeAddressKey(
        rec.extracted_entities?.associated_property?.street_address
      );
      if (dedupeEnabled && addrKey && existingSet.has(addrKey)) {
        skipped += 1;
        continue;
      }
      if (addrKey) existingSet.add(addrKey);
      accepted.push({
        ...rec,
        meta_data: {
          ...rec.meta_data,
          lead_uid: rec.meta_data?.lead_uid || crypto.randomUUID(),
          industry_id: rec.meta_data?.industry_id || industryId,
          profile_id: rec.meta_data?.profile_id || activeProfile,
        },
      });
    }
    if (accepted.length > 0) {
      setResults((prev) => [...prev, ...accepted]);
    }
    return skipped;
  };

  const handleAddFiles = (newFiles) => {
    setBatchWarning('');
    setQueue((prev) => {
      const remainingSlots = MAX_BATCH_FILES - prev.length;
      if (remainingSlots <= 0) {
        setBatchWarning(
          `Batch limit of ${MAX_BATCH_FILES.toLocaleString()} files reached. Clear the queue to upload more.`
        );
        return prev;
      }

      let accepted = newFiles;
      if (newFiles.length > remainingSlots) {
        accepted = newFiles.slice(0, remainingSlots);
        setBatchWarning(
          `Only ${remainingSlots} more file(s) could be added to stay within the ${MAX_BATCH_FILES.toLocaleString()}-file batch limit.`
        );
      }

      const nextItems = accepted.map((file) => ({
        id: crypto.randomUUID(),
        file,
        status: 'queued',
        error: null,
      }));
      return [...prev, ...nextItems];
    });
  };

  const handleStartBatch = async () => {
    const pendingItems = queue.filter(
      (item) => item.status === 'queued' || item.status === 'error'
    );
    if (pendingItems.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setIsProcessing(true);
    setBatchWarning('');

    const existingAddresses = dedupeEnabled
      ? await fetchExistingPropertyAddresses().catch(() => new Set())
      : new Set();

    for (const r of results) {
      const k = normalizeAddressKey(r.extracted_entities?.associated_property?.street_address);
      if (k) existingAddresses.add(k);
    }

    let totalSkippedDupes = 0;

    // 1. Process CSV / Excel spreadsheets client-side (zero LLM cost)
    const spreadsheetItems = pendingItems.filter((item) => isSpreadsheet(item.file.name));
    for (const item of spreadsheetItems) {
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'processing', error: null } : q))
      );
      try {
        const parsed = await parseSpreadsheetFile(item.file, {
          absenteeOwnerOnly: absenteeOnly,
          profile: activeProfile,
        });
        totalSkippedDupes += appendDeduplicatedResults(parsed.records, existingAddresses);
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'completed', error: null } : q))
        );
      } catch (err) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? { ...q, status: 'error', error: err instanceof Error ? err.message : 'Parse error' }
              : q
          )
        );
      }
    }

    // 2. Process PDFs & Images via Netlify Function (with Vision OCR fallback)
    const documentItems = pendingItems.filter((item) => !isSpreadsheet(item.file.name));
    if (documentItems.length > 0) {
      await processPdfBatch({
        items: documentItems,
        profile: activeProfile,
        profileGuidance: activeGuidance,
        customFields: customFields.map(({ name, description }) => ({
          name,
          description,
        })),
        signal: controller.signal,
        onItemStatus: (id, status, error) => {
          setQueue((prev) =>
            prev.map((item) => (item.id === id ? { ...item, status, error } : item))
          );
        },
        onResults: (batchRecords) => {
          totalSkippedDupes += appendDeduplicatedResults(batchRecords, existingAddresses);
        },
      });
    }

    if (totalSkippedDupes > 0) {
      setBatchWarning(
        `Deduplication skipped ${totalSkippedDupes} duplicate record${totalSkippedDupes === 1 ? '' : 's'} already in your table or Supabase.`
      );
    }

    abortRef.current = null;
    setIsProcessing(false);
  };

  const handleExtractPastedText = async (rawText, sourceName) => {
    setBatchWarning('');
    const response = await fetch('/.netlify/functions/parse-pdfs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText,
        sourceName,
        profile: activeProfile,
        profileGuidance: activeGuidance,
        customFields: customFields.map(({ name, description }) => ({
          name,
          description,
        })),
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      setBatchWarning(data?.error || 'Failed to extract pasted text.');
      return;
    }
    if (Array.isArray(data.results) && data.results.length > 0) {
      const stamped = data.results.map((rec) => ({
        ...rec,
        meta_data: {
          ...rec.meta_data,
          lead_uid: rec.meta_data?.lead_uid || crypto.randomUUID(),
          industry_id: industryId,
          profile_id: activeProfile,
        },
      }));
      setResults((prev) => [...prev, ...stamped]);
    }
  };

  const marketplaceLeads = results.filter((r) => !isRempInternalLead(r));
  const rempInternalLeads = [
    ...results.filter((r) => isRempInternalLead(r)),
    ...deriveBpoLeadsFromFilings(marketplaceLeads),
  ];
  const telecomCollectedLeads = results.filter((r) => isTelecomLead(r) && isTelecomCollected(r));
  const telecomPendingCount = results.filter((r) => isTelecomLead(r) && !isTelecomCollected(r)).length;
  const solarCollectedLeads = results.filter((r) => isSolarLead(r) && isSolarCollected(r));
  const solarPendingCount = results.filter((r) => isSolarLead(r) && !isSolarCollected(r)).length;
  const merchantCollectedLeads = results.filter((r) => isMerchantLead(r) && isMerchantCollected(r));
  const merchantPendingCount = results.filter((r) => isMerchantLead(r) && !isMerchantCollected(r)).length;
  const incompleteLeads = marketplaceLeads.filter(
    (r) =>
      !isLeadComplete(r) &&
      !(isTelecomLead(r) && isTelecomCollected(r)) &&
      !(isSolarLead(r) && isSolarCollected(r)) &&
      !(isMerchantLead(r) && isMerchantCollected(r))
  );
  const completedLeads = marketplaceLeads.filter(
    (r) => isLeadComplete(r) && !isTelecomLead(r) && !isSolarLead(r) && !isMerchantLead(r)
  );

  const handleMergeSupabaseLeads = (loaded) => {
    let addedCount = 0;
    setResults((prev) => {
      const existingIds = new Set(prev.map((r) => r.meta_data?.lead_uid).filter(Boolean));
      const netNew = loaded.filter((r) => !existingIds.has(r.meta_data?.lead_uid));
      addedCount = netNew.length;
      return netNew.length > 0 ? [...prev, ...netNew] : prev;
    });
    return addedCount;
  };

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    fetchLeadsFromSupabase(5000)
      .then((loaded) => {
        if (!cancelled && Array.isArray(loaded) && loaded.length > 0) {
          handleMergeSupabaseLeads(loaded);
        }
      })
      .catch(() => {
        // non-blocking initial sync
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCancelBatch = () => {
    abortRef.current?.abort();
  };

  const handleClearQueue = () => {
    if (isProcessing) return;
    setQueue([]);
    setBatchWarning('');
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-gradient-to-br from-indigo-50 via-fuchsia-50/40 to-amber-50/50 text-slate-900">
      <div className="pointer-events-none fixed -top-24 -left-24 h-96 w-96 rounded-full bg-indigo-300/25 blur-3xl" />
      <div className="pointer-events-none fixed top-1/3 -right-24 h-96 w-96 rounded-full bg-fuchsia-300/20 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-24 left-1/3 h-96 w-96 rounded-full bg-amber-300/20 blur-3xl" />

      <header className="relative border-b border-indigo-100/80 bg-white/85 backdrop-blur-md">
        <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-fuchsia-500 to-amber-500 animate-gradient-x" />
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white shadow-md shadow-indigo-500/25">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="bg-gradient-to-r from-indigo-700 via-violet-700 to-fuchsia-600 bg-clip-text text-xl font-extrabold tracking-tight text-transparent">
                  REMP Lead Command Center
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                  <Zap className="h-3 w-3 fill-amber-500 text-amber-600" />
                  Six Pillars • 11 Verticals
                </span>
              </div>
              <p className="text-xs font-medium text-slate-500">
                Real Estate • Cell &amp; Internet • Solar • Loans • Insurance • Auto • Home Services • Merchant • Legal • Marketing • Medical ✨
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="inline-flex rounded-xl border border-indigo-200 bg-indigo-50/70 p-0.5 font-bold">
              <button
                type="button"
                onClick={() => navigateTo('marketplace')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'marketplace'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-indigo-800 hover:bg-white/70'
                }`}
              >
                <Store className="h-3.5 w-3.5" />
                Lead Marketplace ({marketplaceLeads.length})
              </button>
              <button
                type="button"
                onClick={() => navigateTo('remp')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'remp'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-emerald-800 hover:bg-white/70'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                REMP Internal: BPO &amp; PM ({rempInternalLeads.length})
              </button>
              <button
                type="button"
                onClick={() => navigateTo('telecom')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'telecom'
                    ? 'bg-violet-600 text-white shadow-xs'
                    : 'text-violet-800 hover:bg-white/70'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                Telecom Desk ({telecomCollectedLeads.length})
              </button>
              <button
                type="button"
                onClick={() => navigateTo('solar')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'solar'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-amber-800 hover:bg-white/70'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                Solar Desk ({solarCollectedLeads.length})
              </button>
              <button
                type="button"
                onClick={() => navigateTo('merchant')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'merchant'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'text-teal-800 hover:bg-white/70'
                }`}
              >
                <CreditCard className="h-3.5 w-3.5" />
                Merchant Desk ({merchantCollectedLeads.length})
              </button>
              <button
                type="button"
                onClick={() => navigateTo('new-movers')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'new-movers'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-sky-800 hover:bg-white/70'
                }`}
              >
                <Home className="h-3.5 w-3.5" />
                New Movers
              </button>
              <button
                type="button"
                onClick={() => navigateTo('open-houses')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'open-houses'
                    ? 'bg-pink-600 text-white shadow-xs'
                    : 'text-pink-800 hover:bg-white/70'
                }`}
              >
                <Cookie className="h-3.5 w-3.5" />
                Open Houses
              </button>
              <button
                type="button"
                onClick={() => navigateTo('bill-audit')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  activePage === 'bill-audit' || activePage === 'solar-audit' || activePage === 'pos-audit'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-rose-800 hover:bg-white/70'
                }`}
              >
                <Wifi className="h-3.5 w-3.5" />
                Bill Audit (/bill-audit)
              </button>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 font-semibold text-indigo-700">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              {results.length.toLocaleString()} Total Leads
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-fuchsia-200 bg-fuchsia-50 px-3 py-1 font-semibold text-fuchsia-700">
              <FileSpreadsheet className="h-3.5 w-3.5 text-fuchsia-600" />
              CSV Ready
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
                isSupabaseConfigured
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              {isSupabaseConfigured ? 'Supabase Connected' : 'Supabase Env Pending'}
            </span>
          </div>
        </div>
      </header>

      <main className="relative mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        {activePage === 'remp' ? (
          <RempInternalPage
            rempRecords={rempInternalLeads}
            allRecords={results}
            setAllRecords={setResults}
            onLoadSupabaseLeads={handleMergeSupabaseLeads}
            customFields={customFields}
          />
        ) : activePage === 'telecom' ? (
          <TelecomDeskPage
            telecomRecords={telecomCollectedLeads}
            allRecords={results}
            pendingCount={telecomPendingCount}
            setAllRecords={setResults}
            onLoadSupabaseLeads={handleMergeSupabaseLeads}
            onOpenBillAudit={() => navigateTo('bill-audit')}
            onOpenVerizonCheck={() => navigateTo('verizon-check')}
          />
        ) : activePage === 'verizon-check' ? (
          <VerizonCheckPage
            onAddOptInLead={(lead) => setResults((prev) => [lead, ...prev])}
          />
        ) : activePage === 'solar' ? (
          <SolarDeskPage
            solarRecords={solarCollectedLeads}
            pendingCount={solarPendingCount}
            setAllRecords={setResults}
            onLoadSupabaseLeads={handleMergeSupabaseLeads}
            onOpenSolarAudit={() => navigateTo('solar-audit')}
          />
        ) : activePage === 'merchant' ? (
          <MerchantDeskPage
            merchantRecords={merchantCollectedLeads}
            pendingCount={merchantPendingCount}
            setAllRecords={setResults}
            onLoadSupabaseLeads={handleMergeSupabaseLeads}
            onOpenPosAudit={() => navigateTo('pos-audit')}
          />
        ) : activePage === 'new-movers' ? (
          <NewMoversPage />
        ) : activePage === 'open-houses' ? (
          <OpenHousePage />
        ) : activePage === 'bill-audit' || activePage === 'solar-audit' || activePage === 'pos-audit' ? (
          <BillAuditPage
            initialMode={
              activePage === 'solar-audit'
                ? 'solar'
                : activePage === 'pos-audit'
                ? 'merchant'
                : 'business'
            }
            onAddAuditedLead={(lead) => setResults((prev) => [lead, ...prev])}
          />
        ) : (
          <>
            <ExtractionConfig
              industryId={industryId}
              onSelectIndustry={handleSelectIndustry}
              profileMode={profileMode}
              setProfileMode={setProfileMode}
              customProfileName={customProfileName}
              setCustomProfileName={setCustomProfileName}
              customFields={customFields}
              setCustomFields={setCustomFields}
              absenteeOnly={absenteeOnly}
              setAbsenteeOnly={setAbsenteeOnly}
              dedupeEnabled={dedupeEnabled}
              setDedupeEnabled={setDedupeEnabled}
              disabled={isProcessing}
            />

            <BatchUploader
              queue={queue}
              onAddFiles={handleAddFiles}
              onClearQueue={handleClearQueue}
              onStartBatch={handleStartBatch}
              onCancelBatch={handleCancelBatch}
              onExtractPastedText={handleExtractPastedText}
              isProcessing={isProcessing}
              batchWarning={batchWarning}
            />

            <ResultsTable
              records={incompleteLeads}
              setRecords={setResults}
              customFields={customFields}
              activeProfile={activeProfile}
              onClearResults={() =>
                setResults((prev) =>
                  prev.filter((r) => isRempInternalLead(r) || isLeadComplete(r))
                )
              }
            />

            <SkipTracerPanel
              records={incompleteLeads}
              completedCount={completedLeads.length}
              setRecords={setResults}
              activeIndustryId={industryId}
              activeProfileId={activeProfile}
            />

            <CompletedLeadsPanel
              completedRecords={completedLeads}
              setAllRecords={setResults}
              onLoadSupabaseLeads={handleMergeSupabaseLeads}
              activeIndustryId={industryId}
              activeProfileMode={activeProfile}
              customFields={customFields}
              onClearCompleted={() =>
                setResults((prev) =>
                  prev.filter((r) => isRempInternalLead(r) || !isLeadComplete(r))
                )
              }
            />
          </>
        )}
      </main>
    </div>
  );
}
