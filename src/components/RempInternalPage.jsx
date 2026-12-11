import { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import {
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Database,
  Download,
  Flame,
  Home,
  Loader2,
  Mail,
  Printer,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  Upload,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  fetchLeadsFromSupabase,
  importHcpaCompsToSupabase,
  isSupabaseConfigured,
  pushRecordsToSupabase,
  supabase,
} from '../lib/supabaseClient';
import { exportRecordsToCsv } from '../utils/csvExport';
import IceBreakerModal from './IceBreakerModal';
import TpsQuickLookup from './TpsQuickLookup';

export default function RempInternalPage({
  rempRecords,
  allRecords = [],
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

  // Quick BPO Order Catcher
  const [quickAddress, setQuickAddress] = useState('');
  const [quickZip, setQuickZip] = useState('');
  const [quickClient, setQuickClient] = useState('');
  const [isCatchingBpo, setIsCatchingBpo] = useState(false);
  const [copiedBpoScript, setCopiedBpoScript] = useState(false);

  // Daily 10+ BPO Goal Tracker (persisted per day in localStorage)
  const todayKey = `remp_bpo_statuses_${new Date().toISOString().slice(0, 10)}`;
  const [bpoStatuses, setBpoStatuses] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(todayKey) || '{}');
    } catch {
      return {};
    }
  });

  // BPO Worksheet modal & Pitch modal
  const compsInputRef = useRef(null);
  const [isImportingComps, setIsImportingComps] = useState(false);
  const [bpoLoadingUid, setBpoLoadingUid] = useState(null);
  const [bpoWorksheet, setBpoWorksheet] = useState(null);
  const [bpoValuations, setBpoValuations] = useState({
    asIs: '',
    arv: '',
    repairs: '',
    list30: '',
    list90: '',
    notes: '',
  });
  const [pitchModal, setPitchModal] = useState(null);
  const [showIceBreaker, setShowIceBreaker] = useState(false);
  const [copiedPitch, setCopiedPitch] = useState(false);
  const [openHouseAgents, setOpenHouseAgents] = useState([]);

  useEffect(() => {
    if (!supabase) return;
    supabase
      .from('open_house_leads')
      .select('id, agent_full_name, brokerage, agent_phone, agent_email, property_address, city, zip_code')
      .limit(1000)
      .then(({ data }) => {
        if (Array.isArray(data)) setOpenHouseAgents(data);
      })
      .catch(() => {});
  }, []);

  const licensedRealtors = useMemo(() => {
    const seen = new Set();
    const list = [];

    const addRealtor = ({ uid, name, brokerage, phone, email, address, city, zip, source }) => {
      const cleanName = String(name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPhone = String(phone || '').trim();
      if (!cleanName && !cleanEmail && !cleanPhone) return;
      const dedupeKey = cleanEmail || `${cleanName.toLowerCase()}|${cleanPhone.replace(/\D/g, '')}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);

      list.push({
        document_type: `Licensed Realtor (${source})`,
        extracted_entities: {
          target_person: {
            full_name: cleanName || 'Licensed Realtor',
            email: cleanEmail,
            phone: cleanPhone,
          },
          associated_property: {
            street_address: address || '',
            city: city || 'Tampa',
            state: 'FL',
            zip_code: zip || '',
          },
          professional_affiliation: {
            brokerage_or_entity: brokerage || 'Independent / MLS',
            role: 'Licensed Realtor (PM Referral)',
          },
        },
        meta_data: {
          lead_uid: uid || `realtor-${dedupeKey}`,
          profile_id: 'REMP PM Referral',
          source_file: source,
        },
      });
    };

    for (const r of allRecords) {
      const pId = r.meta_data?.profile_id || '';
      const role = r.extracted_entities?.professional_affiliation?.role || '';
      const isRealtor =
        pId === 'Realtor / Stale Listing' ||
        /\b(realtor|listing agent|broker|real estate agent)\b/i.test(role);
      if (!isRealtor) continue;
      const p = r.extracted_entities?.target_person ?? {};
      const prop = r.extracted_entities?.associated_property ?? {};
      const aff = r.extracted_entities?.professional_affiliation ?? {};
      addRealtor({
        uid: r.meta_data?.lead_uid,
        name: p.full_name,
        brokerage: aff.brokerage_or_entity,
        phone: p.phone,
        email: p.email,
        address: prop.street_address,
        city: prop.city,
        zip: prop.zip_code,
        source: 'MLS / Stale Listing',
      });
    }

    for (const oh of openHouseAgents) {
      addRealtor({
        uid: `oh-${oh.id}`,
        name: oh.agent_full_name,
        brokerage: oh.brokerage,
        phone: oh.agent_phone,
        email: oh.agent_email,
        address: oh.property_address,
        city: oh.city,
        zip: oh.zip_code,
        source: 'Open House (Pillar 6)',
      });
    }

    return list;
  }, [allRecords, openHouseAgents]);

  const bpoCount = useMemo(
    () => rempRecords.filter((r) => r.meta_data?.profile_id === 'BPO & REO Sources').length,
    [rempRecords]
  );
  const pmCount = useMemo(
    () => rempRecords.filter((r) => r.meta_data?.profile_id === 'Absentee Homeowner').length,
    [rempRecords]
  );

  const getOwnerKey = (rec) => {
    const p = rec.extracted_entities?.target_person ?? {};
    const aff = rec.extracted_entities?.professional_affiliation ?? {};
    const raw = (aff.brokerage_or_entity || p.full_name || p.email || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    return raw.length >= 4 ? raw : '';
  };

  const ownerPortfolioMap = useMemo(() => {
    const map = new Map();
    for (const r of rempRecords) {
      const key = getOwnerKey(r);
      const addr = (r.extracted_entities?.associated_property?.street_address || '')
        .toLowerCase()
        .trim();
      if (!key) continue;
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(addr || r.meta_data?.lead_uid || Math.random());
    }
    return map;
  }, [rempRecords]);

  const getPortfolioCount = (rec) => {
    const key = getOwnerKey(rec);
    return key ? ownerPortfolioMap.get(key)?.size || 1 : 1;
  };

  const isInvestmentEntity = (rec) => {
    const p = rec.extracted_entities?.target_person ?? {};
    const aff = rec.extracted_entities?.professional_affiliation ?? {};
    const text = `${p.full_name || ''} ${aff.brokerage_or_entity || ''}`;
    return /\b(llc|l\.l\.c\.|inc|corp|trust|holdings|properties|investments|partners|capital|ventures|group|lp|llp|reit|equity)\b/i.test(
      text
    );
  };

  const isMultiUnitOrMultiProp = (rec) => {
    if (getPortfolioCount(rec) >= 2) return true;
    const signals = rec.meta_data?.distress_signals || [];
    if (signals.includes('multi_unit_2plus')) return true;
    const cf = rec.extracted_entities?.custom_fields ?? {};
    const units = parseInt(String(cf.unit_count || '0').replace(/[^0-9]/g, ''), 10) || 0;
    if (units >= 2) return true;
    const text = `${rec.document_type || ''} ${cf.property_type || ''} ${rec.extracted_entities?.associated_property?.street_address || ''}`.toLowerCase();
    return /\b(duplex|triplex|fourplex|quadplex|multi[- ]?family|multifamily|apartments|2\s*units|3\s*units|4\s*units)\b/.test(
      text
    );
  };

  const isCommercialOwner = (rec) => {
    if (rec.meta_data?.profile_id === 'Commercial / Multifamily') return true;
    const signals = rec.meta_data?.distress_signals || [];
    if (signals.includes('commercial_property')) return true;
    const cf = rec.extracted_entities?.custom_fields ?? {};
    const text = `${rec.document_type || ''} ${cf.property_type || ''} ${rec.extracted_entities?.professional_affiliation?.role || ''}`.toLowerCase();
    return /\b(commercial|retail|plaza|warehouse|industrial|office|strip|mixed[- ]?use|hotel|motel|apartments)\b/.test(
      text
    );
  };

  const isInvestmentCoMulti = (rec) => isInvestmentEntity(rec) && isMultiUnitOrMultiProp(rec);

  const multiOwnerCount = useMemo(
    () => rempRecords.filter(isMultiUnitOrMultiProp).length,
    [rempRecords, ownerPortfolioMap]
  );
  const commercialCount = useMemo(
    () => rempRecords.filter(isCommercialOwner).length,
    [rempRecords]
  );
  const investmentCoCount = useMemo(
    () => rempRecords.filter(isInvestmentCoMulti).length,
    [rempRecords, ownerPortfolioMap]
  );

  const completedBpoToday = useMemo(
    () => Object.values(bpoStatuses).filter((s) => s === 'accepted' || s === 'done').length,
    [bpoStatuses]
  );
  const dailyGoalPct = Math.min(100, Math.round((completedBpoToday / 10) * 100));

  const setRowBpoStatus = (uid, nextStatus) => {
    setBpoStatuses((prev) => {
      const updated = { ...prev, [uid]: nextStatus };
      try {
        localStorage.setItem(todayKey, JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }
      return updated;
    });
  };

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const baseList = activeTab === 'realtors' ? licensedRealtors : rempRecords;
    return baseList.filter((record) => {
      const pId = record.meta_data?.profile_id || '';
      if (activeTab === 'bpo' && pId !== 'BPO & REO Sources') return false;
      if (activeTab === 'pm' && pId !== 'Absentee Homeowner') return false;
      if (activeTab === 'multi_owner' && !isMultiUnitOrMultiProp(record)) return false;
      if (activeTab === 'commercial' && !isCommercialOwner(record)) return false;
      if (activeTab === 'investment_co' && !isInvestmentCoMulti(record)) return false;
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
  }, [rempRecords, licensedRealtors, activeTab, searchQuery]);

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

  const handleCatchQuickBpo = async (e) => {
    e.preventDefault();
    if (!quickAddress.trim()) return;
    setIsCatchingBpo(true);
    setStatusBanner(null);

    const uid = crypto.randomUUID();
    const newRecord = {
      document_type: 'BPO Order',
      extracted_entities: {
        target_person: {
          full_name: quickClient.trim() || 'BPO Desk / Asset Manager',
          email: '',
          phone: '',
        },
        associated_property: {
          street_address: quickAddress.trim(),
          city: '',
          state: 'FL',
          zip_code: quickZip.trim(),
        },
        professional_affiliation: {
          brokerage_or_entity: quickClient.trim() || 'Direct BPO Order',
          role: 'BPO Client',
        },
      },
      meta_data: {
        lead_uid: uid,
        industry_id: 'real_estate',
        profile_id: 'BPO & REO Sources',
        source_file: 'REMP Quick BPO Catcher',
        processing_timestamp: new Date().toISOString(),
        lead_score: 95,
      },
    };

    setAllRecords((prev) => [newRecord, ...prev]);
    setRowBpoStatus(uid, 'accepted');
    setActiveTab('bpo');

    try {
      const res = await fetch('/.netlify/functions/bpo-worksheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          street_address: quickAddress.trim(),
          zip_code: quickZip.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setBpoWorksheet({ record: newRecord, data });
      }
      setQuickAddress('');
      setQuickZip('');
      setQuickClient('');
    } catch {
      // still added to queue
    } finally {
      setIsCatchingBpo(false);
    }
  };

  const handleCopyBpoGmailScript = async () => {
    const ingestUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/.netlify/functions/ingest-lead`
        : 'https://remp-pdf-extractor.netlify.app/.netlify/functions/ingest-lead';

    const script = `function catchIncomingBpoOrders() {
  var query = '(ClearCapital OR SingleSource OR Altisource OR ProTeck OR ServiceLink OR "BPO Order") is:unread';
  var threads = GmailApp.search(query);
  for (var i = 0; i < threads.length; i++) {
    var msgs = threads[i].getMessages();
    for (var j = 0; j < msgs.length; j++) {
      UrlFetchApp.fetch('${ingestUrl}', {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({
          rawText: msgs[j].getPlainBody(),
          sourceName: 'BPO Panel Alert: ' + msgs[j].getSubject(),
          profile: 'BPO & REO Sources'
        })
      });
    }
    threads[i].markRead();
  }
}`;
    await navigator.clipboard.writeText(script);
    setCopiedBpoScript(true);
    setTimeout(() => setCopiedBpoScript(false), 2000);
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
      setBpoValuations({ asIs: '', arv: '', repairs: '', list30: '', list90: '', notes: '' });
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

  const openPitchModal = (record) => {
    const person = record.extracted_entities?.target_person ?? {};
    const prop = record.extracted_entities?.associated_property ?? {};
    const aff = record.extracted_entities?.professional_affiliation ?? {};
    const isBpo = record.meta_data?.profile_id === 'BPO & REO Sources';
    const addr = [prop.street_address, prop.city, prop.state, prop.zip_code].filter(Boolean).join(', ');

    const telecomPs = `\n\nP.S. — We also launched a Tampa Move-In & Business Connectivity Concierge with direct Verizon pricing + cash rebates for switching (including portable 5G internet for vacant turnovers & smart locks). Reply "RATES" or check https://remp-pdf-extractor.netlify.app/bill-audit if you want the link for your buyers, properties, or your own lines.`;

    const text = (isBpo
      ? `Hi ${person.full_name || 'Team'},\n\nI'm a licensed Florida Broker with Real Estate Management Partners (REMP) covering Tampa Bay (Hillsborough, Pinellas & Pasco).\n\nI saw the recent filing on ${addr}${aff.brokerage_or_entity ? ` (${aff.brokerage_or_entity})` : ''}. If you need a fast, accurate 24-hour Exterior or Interior BPO—or full REO asset management & disposition—we handle these directly with no AMC delays.\n\nHappy to send over a sample BPO package today. What is the best email for valuation requests?\n\nBest,\nReal Estate Management Partners (REMP)`
      : `Hi ${person.full_name || 'Homeowner'},\n\nI'm reaching out from Real Estate Management Partners (REMP) in Tampa Bay regarding your property at ${addr}.\n\nBecause you own the home from out of area, I wanted to see if you're happy with your current management/rental performance—we specialize in hands-free Tampa Bay property management with full tenant screening, maintenance oversight, and transparent owner reporting.\n\nWould you be open to a quick 5-minute rental market & management review this week?\n\nBest,\nReal Estate Management Partners (REMP)`) + telecomPs;

    setPitchModal({
      title: isBpo ? 'Direct BPO Outreach Script' : 'Out-of-State Property Management Pitch',
      text,
    });
    setCopiedPitch(false);
  };

  const handleImportHcpaComps = async (file) => {
    if (!file) return;
    setIsImportingComps(true);
    setStatusBanner(null);
    try {
      const text = await file.text();
      const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
      const rows = (parsed.data || [])
        .slice(0, 2000)
        .map((r) => {
          const street = String(r.SITE_ADDR || r.ADDRESS || r.STREET_ADDRESS || r.PropertyAddress || '').trim();
          const zip = String(r.SITE_ZIP || r.ZIP || r.ZIP_CODE || '').trim().slice(0, 5);
          const amt = Number(String(r.SALE_AMT || r.PRICE || r.S_AMT || '0').replace(/[^0-9.]/g, '')) || 0;
          if (!street || amt <= 0) return null;
          return {
            folio: String(r.FOLIO || r.PARCEL_NO || '').trim(),
            street_address: street,
            city: String(r.SITE_CITY || r.CITY || 'Tampa').trim(),
            zip_code: zip,
            sale_date: String(r.SALE_DATE || r.S_DATE || r.SALE_YEAR || '').trim(),
            sale_amount: amt,
            sqft: Number(String(r.SQ_FT || r.HEAT_AR || r.SF_TOTAL || '0').replace(/[^0-9]/g, '')) || 0,
            year_built: Number(String(r.YEAR_BUILT || r.ACT_BLT || '0').replace(/[^0-9]/g, '')) || 0,
          };
        })
        .filter(Boolean);

      const inserted = await importHcpaCompsToSupabase(rows);
      setStatusBanner({
        type: 'success',
        message: `Imported ${inserted} Hillsborough sales comps into Supabase for BPO Worksheets!`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to import HCPA comps CSV.',
      });
    } finally {
      setIsImportingComps(false);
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
      {/* Daily 10+ BPO Goal & Quick BPO Catcher */}
      <section className="rounded-2xl border border-emerald-200 bg-white/95 p-6 shadow-sm backdrop-blur-sm">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white shadow-sm">
                <Target className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  REMP Direct BPO Catcher &amp; Property Management Desk
                </h2>
                <p className="text-xs text-slate-500">
                  Catch panel blasts &amp; Day-0 default filings first, pull instant county comps, and convert out-of-state owners.
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyBpoGmailScript}
            className="inline-flex items-center gap-1.5 rounded-xl border border-fuchsia-200 bg-fuchsia-50 px-3.5 py-2 text-xs font-bold text-fuchsia-800 hover:bg-fuchsia-100"
          >
            {copiedBpoScript ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                BPO Panel Gmail Script Copied!
              </>
            ) : (
              <>
                <Radio className="h-3.5 w-3.5 text-fuchsia-600" />
                Copy BPO Panel Auto-Catcher (Gmail Script)
              </>
            )}
          </button>
        </div>

        {/* 3 KPI Cards */}
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/60 p-4">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase text-emerald-800">
              <span>Today&apos;s BPO Goal (10+/Day)</span>
              <span>{completedBpoToday} / 10</span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-emerald-200/70">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 transition-all"
                style={{ width: `${dailyGoalPct}%` }}
              />
            </div>
            <div className="mt-1.5 text-xs font-medium text-emerald-700">
              {completedBpoToday >= 10 ? 'Daily 10+ BPO target hit!' : `${10 - completedBpoToday} more to hit 10 today`}
            </div>
          </div>

          <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-sky-50/60 p-4">
            <div className="text-[11px] font-bold uppercase text-indigo-800">
              BPO &amp; REO Sources Queue
            </div>
            <div className="mt-1 text-2xl font-extrabold text-indigo-950">{bpoCount}</div>
            <div className="text-xs text-indigo-700">Servicers, foreclosure firms &amp; orders</div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50/60 p-4">
            <div className="text-[11px] font-bold uppercase text-amber-800">
              Property Management Pipeline
            </div>
            <div className="mt-1 text-2xl font-extrabold text-amber-950">{pmCount}</div>
            <div className="text-xs text-amber-700">Out-of-state &amp; absentee homeowners</div>
          </div>
        </div>

        {/* Quick BPO Order Catcher */}
        <form
          onSubmit={handleCatchQuickBpo}
          className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4"
        >
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-indigo-900">
            <Zap className="h-3.5 w-3.5 text-amber-500" />
            Instant BPO Order Catcher (Drop Any Address → Auto-Pull Parcel &amp; Comps)
          </div>
          <div className="grid gap-2 sm:grid-cols-6">
            <input
              type="text"
              required
              value={quickAddress}
              onChange={(e) => setQuickAddress(e.target.value)}
              placeholder="Subject Street Address *"
              className="rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none sm:col-span-3"
            />
            <input
              type="text"
              value={quickZip}
              onChange={(e) => setQuickZip(e.target.value)}
              placeholder="ZIP (for comps)"
              className="rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              value={quickClient}
              onChange={(e) => setQuickClient(e.target.value)}
              placeholder="Client / Panel (e.g. ClearCapital)"
              className="rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={isCatchingBpo || !quickAddress.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700 disabled:opacity-50"
            >
              {isCatchingBpo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardList className="h-3.5 w-3.5" />}
              Catch &amp; Prep BPO
            </button>
          </div>
        </form>
      </section>

      {/* REMP Leads Table */}
      <section className="rounded-2xl border border-indigo-200 bg-white/95 p-6 shadow-sm backdrop-blur-sm">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-indigo-600" />
            <h3 className="text-base font-extrabold text-slate-900">
              REMP Internal Leads ({filteredRecords.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={compsInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                handleImportHcpaComps(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={!isSupabaseConfigured || isImportingComps}
              onClick={() => compsInputRef.current?.click()}
              title="Upload Hillsborough allsales CSV from downloads.hcpafl.org to power Hillsborough BPO comps"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {isImportingComps ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
              Import HCPA Comps CSV
            </button>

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
              onClick={() => setShowIceBreaker(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              <Flame className="h-3.5 w-3.5" />
              Ice Breaker Warm-Up ({filteredRecords.length})
            </button>

            <button
              type="button"
              disabled={filteredRecords.length === 0}
              onClick={() => {
                if (activeTab === 'realtors') {
                  const csv = Papa.unparse(
                    filteredRecords.map((r) => ({
                      Realtor_Name: r.extracted_entities?.target_person?.full_name || '',
                      Brokerage: r.extracted_entities?.professional_affiliation?.brokerage_or_entity || '',
                      Phone: r.extracted_entities?.target_person?.phone || '',
                      Email: r.extracted_entities?.target_person?.email || '',
                    }))
                  );
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `licensed-realtors-pm-referral-${new Date().toISOString().slice(0, 10)}.csv`;
                  link.click();
                  URL.revokeObjectURL(url);
                } else {
                  exportRecordsToCsv(filteredRecords, customFieldNames);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {activeTab === 'realtors' ? `Export Realtors CSV (${filteredRecords.length})` : `Export REMP CSV (${filteredRecords.length})`}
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

        {/* Sub-tabs */}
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
          <button
            type="button"
            onClick={() => setActiveTab('multi_owner')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'multi_owner'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'border border-amber-200 bg-amber-50/70 text-amber-900 hover:bg-amber-100'
            }`}
          >
            Multi-Property / 2+ Units ({multiOwnerCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('commercial')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'commercial'
                ? 'bg-violet-600 text-white shadow-xs'
                : 'border border-violet-200 bg-violet-50/70 text-violet-900 hover:bg-violet-100'
            }`}
          >
            Commercial Owners ({commercialCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('investment_co')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'investment_co'
                ? 'bg-teal-600 text-white shadow-xs'
                : 'border border-teal-200 bg-teal-50/70 text-teal-900 hover:bg-teal-100'
            }`}
          >
            Investment Cos 2+ ({investmentCoCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('realtors')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
              activeTab === 'realtors'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'border border-rose-200 bg-rose-50/70 text-rose-900 hover:bg-rose-100'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Licensed Realtors (PM Referral) ({licensedRealtors.length})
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
            placeholder="Search REMP owners, asset companies, foreclosure firms, or addresses..."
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
                <th className="px-3 py-3">BPO Status</th>
                <th className="px-3 py-3 text-right">REMP Tools</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-400">
                    No REMP internal leads loaded yet. Click <strong>Load 8AM REMP Leads</strong> above or use the <strong>Instant BPO Order Catcher</strong>!
                  </td>
                </tr>
              ) : (
                filteredRecords.slice(0, 200).map((record, idx) => {
                  const uid = record.meta_data?.lead_uid;
                  const person = record.extracted_entities?.target_person ?? {};
                  const prop = record.extracted_entities?.associated_property ?? {};
                  const aff = record.extracted_entities?.professional_affiliation ?? {};
                  const pId = record.meta_data?.profile_id || 'REMP Lead';
                  const needsEnrich = !person.email || !person.phone;
                  const rowStatus = bpoStatuses[uid] || 'new';
                  const portfolioCount = getPortfolioCount(record);

                  return (
                    <tr key={uid || idx} className="hover:bg-indigo-50/30">
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            pId === 'BPO & REO Sources'
                              ? 'bg-indigo-100 text-indigo-800'
                              : pId === 'REMP PM Referral'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {pId === 'BPO & REO Sources'
                            ? 'BPO / REO'
                            : pId === 'REMP PM Referral'
                            ? 'Licensed Realtor'
                            : 'Property Mgmt'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        <div>{person.full_name || <span className="text-slate-300">—</span>}</div>
                        {portfolioCount >= 2 && (
                          <span className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            {portfolioCount} Properties
                          </span>
                        )}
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
                          <TpsQuickLookup record={record} setRecords={setAllRecords} />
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
                      <td className="px-3 py-2.5">
                        <select
                          value={rowStatus}
                          onChange={(e) => setRowBpoStatus(uid, e.target.value)}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold focus:outline-none ${
                            rowStatus === 'done'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : rowStatus === 'accepted'
                                ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                                : 'border-slate-200 bg-slate-50 text-slate-700'
                          }`}
                        >
                          <option value="new">New Lead</option>
                          <option value="accepted">BPO Accepted</option>
                          <option value="done">BPO Done ✓</option>
                        </select>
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
                            onClick={() => openPitchModal(record)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Mail className="h-3 w-3" />
                            Pitch
                          </button>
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
                            Worksheet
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

      {/* Pitch Modal */}
      {pitchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-2xl border border-emerald-200 bg-white p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">{pitchModal.title}</h3>
              <button type="button" onClick={() => setPitchModal(null)} className="rounded p-1 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 font-sans text-xs leading-relaxed text-slate-800">
              {pitchModal.text}
            </pre>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(pitchModal.text);
                  setCopiedPitch(true);
                  setTimeout(() => setCopiedPitch(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                {copiedPitch ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedPitch ? 'Copied!' : 'Copy Outreach Script'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BPO Worksheet Modal */}
      {bpoWorksheet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-indigo-200 bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                  Real Estate Management Partners (REMP) • Licensed FL Brokerage
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Broker Price Opinion (BPO) &amp; Comp Worksheet
                </h3>
                <p className="text-xs text-slate-500">
                  Subject: {bpoWorksheet.data.subject?.street_address} {bpoWorksheet.data.subject?.zip_code} • Comps Source: {bpoWorksheet.data.comps_source || 'County GIS'}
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
                      <li key={i} className="rounded border border-slate-200 bg-white p-2">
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
                <p className="text-slate-500">No nearby county sales returned for this ZIP (click Import HCPA Comps CSV on /remp for Hillsborough sales comps).</p>
              )}
            </div>

            {/* Editable Broker Valuation Summary (Printable) */}
            <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 text-xs">
              <div className="mb-2 font-bold uppercase text-indigo-900">
                REMP Broker Opinion of Value &amp; Pricing Strategy
              </div>
              <div className="grid gap-2 sm:grid-cols-5">
                <input
                  type="text"
                  value={bpoValuations.asIs}
                  onChange={(e) => setBpoValuations((v) => ({ ...v, asIs: e.target.value }))}
                  placeholder="As-Is Value ($)"
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                />
                <input
                  type="text"
                  value={bpoValuations.arv}
                  onChange={(e) => setBpoValuations((v) => ({ ...v, arv: e.target.value }))}
                  placeholder="Repaired ARV ($)"
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                />
                <input
                  type="text"
                  value={bpoValuations.repairs}
                  onChange={(e) => setBpoValuations((v) => ({ ...v, repairs: e.target.value }))}
                  placeholder="Est. Repairs ($)"
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                />
                <input
                  type="text"
                  value={bpoValuations.list30}
                  onChange={(e) => setBpoValuations((v) => ({ ...v, list30: e.target.value }))}
                  placeholder="30-Day Quick Sale ($)"
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                />
                <input
                  type="text"
                  value={bpoValuations.list90}
                  onChange={(e) => setBpoValuations((v) => ({ ...v, list90: e.target.value }))}
                  placeholder="90-Day Market List ($)"
                  className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                />
              </div>
              <textarea
                rows={2}
                value={bpoValuations.notes}
                onChange={(e) => setBpoValuations((v) => ({ ...v, notes: e.target.value }))}
                placeholder="Condition / neighborhood notes for lender or asset manager..."
                className="mt-2 w-full rounded-lg border border-indigo-200 bg-white p-2 text-xs text-slate-900"
              />
            </div>
          </div>
        </div>
      )}
      <IceBreakerModal
        isOpen={showIceBreaker}
        onClose={() => setShowIceBreaker(false)}
        deskKey="remp"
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
        onStatusMessage={setStatusBanner}
      />
    </div>
  );
}
