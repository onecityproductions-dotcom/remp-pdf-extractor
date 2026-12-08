import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  CloudDownload,
  Cookie,
  Copy,
  Download,
  Eye,
  Flame,
  Loader2,
  Mail,
  Send,
  Square,
  UploadCloud,
  X,
} from 'lucide-react';
import Papa from 'papaparse';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';

const STATUS_META = {
  new: { label: 'New', badge: 'bg-slate-100 text-slate-700' },
  queued_icebreaker: { label: 'Queued', badge: 'bg-amber-100 text-amber-800' },
  sent: { label: 'Sent', badge: 'bg-indigo-100 text-indigo-800' },
  replied: { label: 'Replied', badge: 'bg-sky-100 text-sky-800' },
  booked: { label: 'Booked', badge: 'bg-emerald-100 text-emerald-800' },
  cold_archive: { label: 'Archived', badge: 'bg-slate-200 text-slate-600' },
};

function pickField(row, candidates) {
  const keys = Object.keys(row || {});
  for (const cand of candidates) {
    const match = keys.find(
      (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === cand.toLowerCase().replace(/[^a-z0-9]/g, '')
    );
    if (match && String(row[match] || '').trim()) return String(row[match]).trim();
  }
  return '';
}

function getWeekendWindow() {
  const now = new Date();
  const day = now.getUTCDay();
  const daysToFriday = (5 - day + 7) % 7;
  const fri = new Date(now);
  fri.setUTCDate(now.getUTCDate() + daysToFriday);
  const sun = new Date(fri);
  sun.setUTCDate(fri.getUTCDate() + 2);
  return {
    start: fri.toISOString().slice(0, 10),
    end: sun.toISOString().slice(0, 10),
  };
}

export default function OpenHousePage() {
  const [leads, setLeads] = useState([]);
  const [dayFilter, setDayFilter] = useState('all'); // 'all' | 'Friday' | 'Saturday' | 'Sunday'
  const [radiusFilter, setRadiusFilter] = useState('all'); // 'all' | 'core'
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isLoading, setIsLoading] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const [banner, setBanner] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  // Import Modal
  const [showImport, setShowImport] = useState(false);
  const [previewRows, setPreviewRows] = useState([]);
  const [importFileName, setImportFileName] = useState('');

  // Icebreaker Preview & Send Modal
  const [showIcebreaker, setShowIcebreaker] = useState(false);
  const [packagePrice, setPackagePrice] = useState('[INSERT_PRICE]');

  const loadLeads = async () => {
    if (!supabase) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('open_house_leads')
        .select('*')
        .order('open_house_date', { ascending: true })
        .limit(500);
      if (error) throw new Error(error.message);
      setLeads(data || []);
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Run Section 7 of supabase/schema.sql first to create open_house_leads.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLeads();
  }, []);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (dayFilter !== 'all' && String(l.open_house_day || '').toLowerCase() !== dayFilter.toLowerCase()) {
        return false;
      }
      if (radiusFilter === 'core' && l.distance_tier !== 'Core South Tampa') {
        return false;
      }
      if (statusFilter === 'replied_booked') {
        if (l.outreach_status !== 'replied' && l.outreach_status !== 'booked') return false;
      } else if (statusFilter !== 'all' && l.outreach_status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [leads, dayFilter, radiusFilter, statusFilter]);

  const kpis = useMemo(() => {
    const weekend = getWeekendWindow();
    let thisWeekend = 0;
    let coreSouthTampa = 0;
    let queuedOrSent = 0;
    let booked = 0;
    for (const l of leads) {
      if (
        (l.open_house_date >= weekend.start && l.open_house_date <= weekend.end) ||
        ['Friday', 'Saturday', 'Sunday'].includes(l.open_house_day)
      ) {
        thisWeekend += 1;
      }
      if (l.distance_tier === 'Core South Tampa') coreSouthTampa += 1;
      if (l.outreach_status === 'queued_icebreaker' || l.outreach_status === 'sent') queuedOrSent += 1;
      if (l.outreach_status === 'booked') booked += 1;
    }
    return { thisWeekend, coreSouthTampa, queuedOrSent, booked };
  }, [leads]);

  const targetList = useMemo(() => {
    if (selectedIds.size > 0) {
      return filteredLeads.filter((l) => selectedIds.has(l.id));
    }
    return filteredLeads;
  }, [filteredLeads, selectedIds]);

  // Consolidate multiple open houses hosted by the same agent_email
  const consolidatedAgents = useMemo(() => {
    const map = new Map();
    for (const row of targetList) {
      const key = String(row.agent_email || '').toLowerCase();
      if (!key) continue;
      if (!map.has(key)) {
        map.set(key, {
          agent_email: row.agent_email,
          agent_first_name: row.agent_first_name,
          agent_full_name: row.agent_full_name,
          agent_phone: row.agent_phone,
          listings: [],
        });
      }
      map.get(key).listings.push(row);
    }
    return Array.from(map.values());
  }, [targetList]);

  const buildJacquiEmail = (agentGroup) => {
    const first = agentGroup.listings[0];
    if (agentGroup.listings.length === 1) {
      return {
        subject: `Make ${first.property_address} smell like fresh-baked cookies this ${first.open_house_day}?`,
        body: `Hi ${agentGroup.agent_first_name},\n\nI saw you're hosting an open house at ${first.property_address} this ${first.open_house_day} (${first.start_time || '1:00 PM'} - ${first.end_time || '4:00 PM'}) and wanted to reach out with a quick way to make your showing unforgettable.\n\nWith The Jacqui Cakes (https://jacquicakes.netlify.app/), we arrive about an hour before your open house starts, warm fresh brown butter on the stovetop so the entire home smells like a bakery for hours, and leave behind a ready-to-serve tray of a baker's dozen of our signature brown butter chocolate chip cookies—with full prep and cleanup done in 20 minutes before buyers walk in.\n\nPackages start at ${packagePrice} per open house. You can lock in your slot for ${first.property_address} directly here:\n${first.booking_url}\n\nOr just reply to this email / text me at 813-507-6963!\n\nBest,\nJacqueline Martinez\nThe Jacqui Cakes | South Tampa\nhttps://jacquicakes.netlify.app/`,
      };
    }

    const propLines = agentGroup.listings
      .map(
        (l) =>
          `• ${l.property_address} — ${l.open_house_day} (${l.start_time || '1:00 PM'} - ${l.end_time || '4:00 PM'})\n  Book: ${l.booking_url}`
      )
      .join('\n');

    return {
      subject: `Make your ${agentGroup.listings.length} open houses smell like fresh-baked cookies this weekend?`,
      body: `Hi ${agentGroup.agent_first_name},\n\nI saw you're hosting ${agentGroup.listings.length} open houses this weekend and wanted to share a quick way to make every showing unforgettable:\n\n${propLines}\n\nWith The Jacqui Cakes (https://jacquicakes.netlify.app/), we arrive about an hour before your open house starts, warm fresh brown butter on the stovetop so the entire home smells like a bakery for hours, and leave behind a ready-to-serve tray of a baker's dozen of our signature brown butter chocolate chip cookies—with full prep and cleanup done in 20 minutes before buyers walk in.\n\nPackages start at ${packagePrice} per open house. Click any link above to lock in your slot, or reply to this email / text me at 813-507-6963!\n\nBest,\nJacqueline Martinez\nThe Jacqui Cakes | South Tampa\nhttps://jacquicakes.netlify.app/`,
    };
  };

  const handleParseImportFile = async (file) => {
    if (!file) return;
    setImportFileName(file.name);
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.json')) {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : parsed.results || parsed.records || [];
      setPreviewRows(arr);
      return;
    }

    const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
    const mapped = (parsed.data || []).map((row) => ({
      mls_number: pickField(row, ['mlsnumber', 'mls', 'listingid', 'mlsid']),
      agent_full_name: pickField(row, ['agentfullname', 'agentname', 'listingagent', 'fullname', 'name']),
      agent_email: pickField(row, ['agentemail', 'email', 'listingagentemail']),
      agent_phone: pickField(row, ['agentphone', 'phone', 'mobile', 'cell', 'listingagentphone']),
      brokerage: pickField(row, ['brokerage', 'officename', 'company', 'firm']),
      property_address: pickField(row, ['propertyaddress', 'address', 'streetaddress', 'situsaddress']),
      city: pickField(row, ['city', 'sitecity']) || 'Tampa',
      zip_code: pickField(row, ['zipcode', 'zip', 'postalcode']),
      open_house_date: pickField(row, ['openhousedate', 'date', 'eventdate']),
      open_house_day: pickField(row, ['openhouseday', 'day']),
      start_time: pickField(row, ['starttime', 'start']),
      end_time: pickField(row, ['endtime', 'end']),
    }));
    setPreviewRows(mapped.filter((r) => r.agent_email && r.property_address));
  };

  const handleConfirmImport = async () => {
    if (previewRows.length === 0) return;
    setIsWorking(true);
    setBanner(null);
    try {
      const res = await fetch('/.netlify/functions/ingest-open-houses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records: previewRows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Ingestion failed.');
      setShowImport(false);
      setPreviewRows([]);
      setImportFileName('');
      setBanner({
        type: 'success',
        message: `Imported ${data.ingestedCount} open house lead(s) into Pillar 6.`,
      });
      await loadLeads();
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Import failed.' });
    } finally {
      setIsWorking(false);
    }
  };

  const handleQueueForIcebreaker = async () => {
    if (targetList.length === 0 || !supabase) return;
    setIsWorking(true);
    setBanner(null);
    try {
      const ids = targetList.map((l) => l.id);
      const { error } = await supabase
        .from('open_house_leads')
        .update({ outreach_status: 'queued_icebreaker', updated_at: new Date().toISOString() })
        .in('id', ids);
      if (error) throw new Error(error.message);
      setLeads((prev) =>
        prev.map((l) => (ids.includes(l.id) ? { ...l, outreach_status: 'queued_icebreaker' } : l))
      );
      setBanner({
        type: 'success',
        message: `Queued ${ids.length} open house(s) across ${consolidatedAgents.length} unique agent(s) (auto-deduplicated by email).`,
      });
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Queue failed.' });
    } finally {
      setIsWorking(false);
    }
  };

  const handleSendConsolidatedIcebreaker = async () => {
    if (consolidatedAgents.length === 0) return;
    setIsWorking(true);
    setBanner(null);
    try {
      const messages = consolidatedAgents.map((group) => {
        const { subject, body } = buildJacquiEmail(group);
        return {
          full_name: group.agent_full_name,
          email: group.agent_email,
          phone: group.agent_phone || '',
          subject,
          email_message: body,
          sms_message: `Hi ${group.agent_first_name}, Jacqueline w/ The Jacqui Cakes! Saw your open house at ${group.listings[0].property_address} this ${group.listings[0].open_house_day}. Want fresh-baked brown butter cookies + warm bakery aroma before buyers walk in? Book here: ${group.listings[0].booking_url}`,
        };
      });

      const res = await fetch('/.netlify/functions/send-icebreaker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          sender_gmail: 'thejacquicakes@gmail.com',
          messages,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Icebreaker send failed.');

      const ids = targetList.map((l) => l.id);
      if (supabase && ids.length > 0) {
        await supabase
          .from('open_house_leads')
          .update({ outreach_status: 'sent', updated_at: new Date().toISOString() })
          .in('id', ids);
      }
      setLeads((prev) =>
        prev.map((l) => (ids.includes(l.id) ? { ...l, outreach_status: 'sent' } : l))
      );
      setShowIcebreaker(false);
      setBanner({
        type: 'success',
        message: `Processed ${consolidatedAgents.length} unique agent(s) (${data.emailsSent || 0} emails auto-sent) and marked ${ids.length} open house(s) Sent.`,
      });
    } catch (err) {
      setBanner({ type: 'error', message: err instanceof Error ? err.message : 'Send failed.' });
    } finally {
      setIsWorking(false);
    }
  };

  const handleUpdateStatus = async (id, nextStatus) => {
    setLeads((prev) =>
      prev.map((l) => (l.id === id ? { ...l, outreach_status: nextStatus } : l))
    );
    if (supabase) {
      await supabase
        .from('open_house_leads')
        .update({ outreach_status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', id);
    }
  };

  const handleExportJacquiCsv = () => {
    if (filteredLeads.length === 0) return;
    const rows = filteredLeads.map((l) => ({
      'Agent Name': l.agent_full_name,
      'Agent Email': l.agent_email,
      'Property Address': l.property_address,
      'Day & Time': `${l.open_house_day || ''} (${l.start_time || ''} - ${l.end_time || ''})`.trim(),
    }));
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jacqui-cakes-open-houses-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    const allIds = filteredLeads.map((l) => l.id);
    const allChecked = allIds.length > 0 && allIds.every((id) => selectedIds.has(id));
    setSelectedIds(allChecked ? new Set() : new Set(allIds));
  };

  return (
    <div className="space-y-6">
      {/* Header & KPIs */}
      <section className="rounded-3xl border border-pink-200/90 bg-white/95 p-6 shadow-xl shadow-pink-500/10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-500 to-rose-600 text-white shadow-md">
              <Cookie className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-extrabold text-slate-900">
                  Pillar 6: Open House Hospitality — The Jacqui Cakes
                </h2>
                <span className="rounded-full bg-pink-100 px-2.5 py-0.5 text-[11px] font-bold text-pink-800">
                  South Tampa &amp; Tampa Bay
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Ingest Stellar MLS Open House Hot Sheets, auto-deduplicate by agent email, pre-fill <span className="font-semibold">jacquicakes.netlify.app</span> booking links, and warm up weekend listing agents.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadLeads}
              disabled={isLoading || !isSupabaseConfigured}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              <CloudDownload className="h-4 w-4" />
              {isLoading ? 'Syncing...' : 'Refresh Open Houses'}
            </button>
            <button
              type="button"
              onClick={() => setShowImport(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-pink-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-pink-700"
            >
              <UploadCloud className="h-4 w-4" />
              Import MLS CSV / Extractor JSON
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-slate-500">This Weekend&apos;s Open Houses</div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{kpis.thisWeekend}</div>
          </div>
          <div className="rounded-2xl border border-pink-200 bg-pink-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-pink-800">Core South Tampa Matches</div>
            <div className="mt-1 text-2xl font-extrabold text-pink-900">{kpis.coreSouthTampa}</div>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-amber-800">Icebreakers Queued / Sent</div>
            <div className="mt-1 text-2xl font-extrabold text-amber-900">{kpis.queuedOrSent}</div>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase text-emerald-800">Booked Showings</div>
            <div className="mt-1 text-2xl font-extrabold text-emerald-900">{kpis.booked}</div>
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

      {/* Filter & Action Toolbar */}
      <section className="rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-lg">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
            {['all', 'Friday', 'Saturday', 'Sunday'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDayFilter(d)}
                className={`rounded-xl px-3 py-1.5 capitalize ${
                  dayFilter === d ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {d === 'all' ? 'All Days' : d}
              </button>
            ))}
            <select
              value={radiusFilter}
              onChange={(e) => setRadiusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <option value="all">All Tampa Bay</option>
              <option value="core">Core South Tampa (33606, 33609, 33611, 33616, 33621, 33629)</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800"
            >
              <option value="all">All Statuses</option>
              <option value="new">New</option>
              <option value="queued_icebreaker">Queued</option>
              <option value="sent">Sent</option>
              <option value="replied_booked">Replied / Booked</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleQueueForIcebreaker}
              disabled={isWorking || targetList.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              <Calendar className="h-3.5 w-3.5" />
              Queue Selected for Icebreaker ({consolidatedAgents.length} Agents)
            </button>
            <button
              type="button"
              onClick={() => setShowIcebreaker(true)}
              disabled={targetList.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs hover:opacity-95 disabled:opacity-50"
            >
              <Flame className="h-3.5 w-3.5" />
              Preview &amp; Send Icebreaker
            </button>
            <button
              type="button"
              onClick={handleExportJacquiCsv}
              disabled={filteredLeads.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export Clean CSV for Jacqui
            </button>
          </div>
        </div>

        {/* Table */}
        {filteredLeads.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-10 text-center">
            <Cookie className="mx-auto mb-2 h-8 w-8 text-pink-400" />
            <p className="text-sm font-bold text-slate-700">No Open House leads loaded yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Click <span className="font-semibold">Import MLS CSV / Extractor JSON</span> to upload Thursday&apos;s Stellar MLS Open House Hot Sheet.
            </p>
          </div>
        ) : (
          <div className="mt-4 max-h-[460px] overflow-auto rounded-xl border border-slate-100">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50">
                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 pr-3 pl-3">
                    <button type="button" onClick={toggleSelectAll} className="text-slate-500 hover:text-pink-600">
                      {filteredLeads.every((l) => selectedIds.has(l.id)) ? (
                        <CheckSquare className="h-4 w-4 text-pink-600" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 pr-4">Agent Name &amp; Brokerage</th>
                  <th className="py-2.5 pr-4">Email &amp; Phone</th>
                  <th className="py-2.5 pr-4">Property Address &amp; Zip</th>
                  <th className="py-2.5 pr-4">Day &amp; Time</th>
                  <th className="py-2.5 pr-4">Tier</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLeads.map((l) => {
                  const checked = selectedIds.has(l.id);
                  const st = STATUS_META[l.outreach_status] || STATUS_META.new;
                  return (
                    <tr key={l.id} className={checked ? 'bg-pink-50/40' : 'hover:bg-slate-50/70'}>
                      <td className="py-3 pr-3 pl-3 align-top">
                        <button type="button" onClick={() => toggleSelect(l.id)} className="text-slate-400 hover:text-pink-600">
                          {checked ? <CheckSquare className="h-4 w-4 text-pink-600" /> : <Square className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-bold text-slate-900">{l.agent_full_name}</div>
                        <div className="text-[11px] text-slate-500">{l.brokerage || '—'}</div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-medium text-indigo-700">
                          {l.agent_email || <span className="text-amber-700">Needs MLS Email</span>}
                        </div>
                        <div className="text-[11px] text-slate-600">{l.agent_phone || '—'}</div>
                      </td>
                      <td className="py-3 pr-4 align-top text-slate-800">
                        <div className="font-semibold">{l.property_address}</div>
                        <div className="text-[11px] text-slate-500">
                          {l.city} {l.zip_code}
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <div className="font-bold text-slate-800">{l.open_house_day}</div>
                        <div className="text-[11px] text-slate-500">
                          {l.open_house_date} • {l.start_time}–{l.end_time}
                        </div>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            l.distance_tier === 'Core South Tampa'
                              ? 'bg-pink-100 text-pink-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {l.distance_tier}
                        </span>
                      </td>
                      <td className="py-3 pr-4 align-top">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${st.badge}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-right align-top">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Copy Pre-Filled Booking Link"
                            onClick={async () => {
                              await navigator.clipboard.writeText(l.booking_url || '');
                              setCopiedId(l.id);
                              setTimeout(() => setCopiedId(null), 1500);
                            }}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            {copiedId === l.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            title="Preview Icebreaker"
                            onClick={() => {
                              setSelectedIds(new Set([l.id]));
                              setShowIcebreaker(true);
                            }}
                            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Mark Booked"
                            onClick={() => handleUpdateStatus(l.id, 'booked')}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Import Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl rounded-3xl border border-pink-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                Import Stellar MLS CSV / Extractor JSON
              </h3>
              <button type="button" onClick={() => setShowImport(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-pink-300 bg-pink-50/40 p-6 text-center hover:bg-pink-50/70">
              <UploadCloud className="mb-2 h-8 w-8 text-pink-500" />
              <span className="text-xs font-bold text-slate-800">
                {importFileName || 'Drop Stellar MLS Open House CSV or Extractor JSON'}
              </span>
              <input
                type="file"
                accept=".csv,.json"
                className="hidden"
                onChange={(e) => handleParseImportFile(e.target.files?.[0])}
              />
            </label>
            {previewRows.length > 0 && (
              <div className="mt-4 max-h-48 overflow-auto rounded-xl border border-slate-200 p-3 text-xs">
                <div className="mb-2 font-bold text-slate-800">
                  Preview: {previewRows.length} valid open house row(s) ready
                </div>
                {previewRows.slice(0, 5).map((r, idx) => (
                  <div key={idx} className="border-t border-slate-100 py-1 text-slate-600">
                    {r.agent_full_name} ({r.agent_email}) — {r.property_address} [{r.zip_code}]
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setShowImport(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700">
                Cancel
              </button>
              <button
                type="button"
                disabled={isWorking || previewRows.length === 0}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 rounded-xl bg-pink-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {isWorking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
                Save {previewRows.length} Open Houses
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Jacqui Cakes Icebreaker Modal */}
      {showIcebreaker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-pink-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  The Jacqui Cakes Icebreaker ({consolidatedAgents.length} Unique Agent{consolidatedAgents.length === 1 ? '' : 's'})
                </h3>
                <p className="text-xs text-slate-500">
                  Reply-To: thejacquicakes@gmail.com • Auto-consolidated per agent email
                </p>
              </div>
              <button type="button" onClick={() => setShowIcebreaker(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-2 text-xs">
              <label className="font-bold text-slate-700">Package Price:</label>
              <input
                type="text"
                value={packagePrice}
                onChange={(e) => setPackagePrice(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-900"
              />
            </div>

            {consolidatedAgents[0] && (
              <div className="mt-4 rounded-2xl border border-pink-100 bg-pink-50/40 p-4 text-xs">
                <div className="mb-1 flex items-center gap-1.5 font-bold text-pink-900">
                  <Mail className="h-3.5 w-3.5" />
                  Preview for {consolidatedAgents[0].agent_full_name} ({consolidatedAgents[0].agent_email})
                </div>
                <div className="mb-2 font-semibold text-slate-800">
                  Subject: {buildJacquiEmail(consolidatedAgents[0]).subject}
                </div>
                <pre className="whitespace-pre-wrap font-sans text-slate-700">
                  {buildJacquiEmail(consolidatedAgents[0]).body}
                </pre>
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setShowIcebreaker(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700">
                Close
              </button>
              <button
                type="button"
                disabled={isWorking || consolidatedAgents.length === 0}
                onClick={handleSendConsolidatedIcebreaker}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm disabled:opacity-50"
              >
                {isWorking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Send Consolidated Icebreaker ({consolidatedAgents.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
