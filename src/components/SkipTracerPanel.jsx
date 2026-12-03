import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Mail,
  Phone,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Zap,
} from 'lucide-react';

export default function SkipTracerPanel({
  records,
  completedCount = 0,
  setRecords,
  activeIndustryId = 'real_estate',
  activeProfileId = 'Absentee Homeowner',
}) {
  const [traceLimit, setTraceLimit] = useState(25);
  const [isBatchTracing, setIsBatchTracing] = useState(false);
  const [isBgRunning, setIsBgRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ done: 0, total: 0, hits: 0 });
  const [batchMessage, setBatchMessage] = useState(null);

  // Quick manual lookup state
  const [fullName, setFullName] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('FL');
  const [zipCode, setZipCode] = useState('');
  const [isManualTracing, setIsManualTracing] = useState(false);
  const [manualResult, setManualResult] = useState(null);
  const [manualError, setManualError] = useState('');

  // Auto Lead Feeder state
  const [feedUrl, setFeedUrl] = useState('');
  const [isFeeding, setIsFeeding] = useState(false);
  const [feedStatus, setFeedStatus] = useState(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedGmailScript, setCopiedGmailScript] = useState(false);

  const ingestWebhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/.netlify/functions/ingest-lead`
      : 'https://remp-pdf-extractor.netlify.app/.netlify/functions/ingest-lead';

  const traceStats = useMemo(() => {
    let missing = 0;
    let complete = 0;
    let dncClear = 0;
    for (const r of records) {
      const p = r.extracted_entities?.target_person ?? {};
      if (!p.email || !p.phone) missing += 1;
      else complete += 1;
      if (r.meta_data?.dnc_status === 'clear') dncClear += 1;
    }
    return { total: records.length, missing, complete, dncClear };
  }, [records]);

  const handleBatchSkipTrace = async () => {
    const eligible = records
      .filter((r) => {
        const p = r.extracted_entities?.target_person ?? {};
        const prop = r.extracted_entities?.associated_property ?? {};
        return (!p.email || !p.phone) && Boolean(prop.street_address);
      })
      .sort((a, b) => Number(b.meta_data?.lead_score ?? 50) - Number(a.meta_data?.lead_score ?? 50));

    const limitNum = Number(traceLimit);
    const targets =
      limitNum > 0 && Number.isFinite(limitNum) ? eligible.slice(0, limitNum) : eligible;

    if (targets.length === 0) {
      setBatchMessage({
        type: 'info',
        text: 'No incomplete leads with a street address need skip-tracing.',
      });
      return;
    }

    setIsBatchTracing(true);
    setBatchMessage(null);
    setBatchProgress({ done: 0, total: targets.length, hits: 0 });

    let hits = 0;
    let done = 0;

    for (const r of targets) {
      const uid = r.meta_data?.lead_uid;
      const p = r.extracted_entities?.target_person ?? {};
      const prop = r.extracted_entities?.associated_property ?? {};

      try {
        const res = await fetch('/.netlify/functions/enrich-lead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: r.meta_data?.from_supabase ? uid : undefined,
            full_name: p.full_name || '',
            street_address: prop.street_address || '',
            city: prop.city || '',
            state: prop.state || '',
            zip_code: prop.zip_code || '',
          }),
        });
        const data = await res.json();

        if (res.ok && (data.email || data.phone)) {
          hits += 1;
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
      } catch {
        // Continue batch even if a single lookup fails
      } finally {
        done += 1;
        setBatchProgress({ done, total: targets.length, hits });
      }
    }

    setIsBatchTracing(false);
    setBatchMessage({
      type: hits > 0 ? 'success' : 'info',
      text: `Batch skip-trace finished: ${hits} of ${targets.length} leads enriched with non-DNC contact info.`,
    });
  };

  const handleBackgroundBatch = async () => {
    setIsBgRunning(true);
    setBatchMessage(null);
    try {
      const limitNum = Math.max(1, Math.min(500, Number(traceLimit) || 50));
      const res = await fetch('/.netlify/functions/batch-enrich-background', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: limitNum }),
      });
      if (!res.ok && res.status !== 202) {
        throw new Error(`Background job failed (${res.status})`);
      }
      setBatchMessage({
        type: 'success',
        text: `Background 15-min skip-trace job started for up to ${limitNum} pending Supabase leads (non-person/gov rows auto-skipped). Click "Load 8AM Leads" in Section 5 in ~1–2 minutes to see results!`,
      });
    } catch (err) {
      setBatchMessage({
        type: 'info',
        text: err instanceof Error ? err.message : 'Could not start background batch.',
      });
    } finally {
      setIsBgRunning(false);
    }
  };

  const handleManualTrace = async (e) => {
    e.preventDefault();
    if (!streetAddress.trim()) return;

    setIsManualTracing(true);
    setManualError('');
    setManualResult(null);

    try {
      const res = await fetch('/.netlify/functions/enrich-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim(),
          street_address: streetAddress.trim(),
          city: city.trim(),
          state: stateCode.trim(),
          zip_code: zipCode.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Lookup failed (${res.status})`);
      }
      setManualResult(data);
    } catch (err) {
      setManualError(err instanceof Error ? err.message : 'Skip-trace lookup failed.');
    } finally {
      setIsManualTracing(false);
    }
  };

  const handleAddManualToTable = () => {
    if (!manualResult) return;
    setRecords((prev) => [
      ...prev,
      {
        document_type: 'Manual Skip-Trace',
        extracted_entities: {
          target_person: {
            full_name: fullName.trim(),
            email: manualResult.email || '',
            phone: manualResult.phone || '',
          },
          associated_property: {
            street_address: streetAddress.trim(),
            city: city.trim(),
            state: stateCode.trim(),
            zip_code: zipCode.trim(),
          },
          professional_affiliation: {
            brokerage_or_entity: '',
            role: 'Property Owner',
          },
        },
        meta_data: {
          lead_uid: crypto.randomUUID(),
          industry_id: activeIndustryId,
          profile_id: activeProfileId,
          source_file: 'Manual Skip-Trace Lookup',
          processing_timestamp: new Date().toISOString(),
          enrichment_provider: manualResult.provider,
          dnc_status: manualResult.dnc_status,
        },
      },
    ]);
    setManualResult(null);
  };

  const handleCopyWebhook = async () => {
    await navigator.clipboard.writeText(ingestWebhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 1800);
  };

  const handleCopyGmailScript = async () => {
    const script = `function forwardLeadEmailsToRemp() {
  var threads = GmailApp.search('label:REMP-Leads is:unread');
  for (var i = 0; i < threads.length; i++) {
    var msgs = threads[i].getMessages();
    for (var j = 0; j < msgs.length; j++) {
      UrlFetchApp.fetch('${ingestWebhookUrl}', {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({
          rawText: msgs[j].getPlainBody(),
          sourceName: 'Gmail Alert: ' + msgs[j].getSubject(),
          profile: 'Realtor / Stale Listing'
        })
      });
    }
    threads[i].markRead();
  }
}`;
    await navigator.clipboard.writeText(script);
    setCopiedGmailScript(true);
    setTimeout(() => setCopiedGmailScript(false), 2000);
  };

  const handleRunFeedNow = async (e) => {
    e.preventDefault();
    if (!feedUrl.trim() || isFeeding) return;
    setIsFeeding(true);
    setFeedStatus(null);
    try {
      const res = await fetch('/.netlify/functions/ingest-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feedUrl: feedUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Feed ingest failed (${res.status})`);
      }
      setFeedStatus({
        type: 'success',
        message: `Fed ${data.inserted} new lead(s) into scraped_leads (skipped ${data.skippedDuplicates} duplicates). Auto skip-trace triggered!`,
      });
    } catch (err) {
      setFeedStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Feed ingest failed.',
      });
    } finally {
      setIsFeeding(false);
    }
  };

  const pct =
    batchProgress.total > 0
      ? Math.round((batchProgress.done / batchProgress.total) * 100)
      : 0;

  return (
    <section className="rounded-2xl border border-amber-200/80 bg-white/90 p-6 shadow-sm backdrop-blur-sm">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 text-xs font-bold text-white">
              4
            </span>
            Skip-Tracer &amp; Lead Enrichment
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Append DNC-scrubbed cell numbers &amp; personal emails via Tracerfy / BatchData — in bulk or single lookup.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs">
            <label htmlFor="skip-trace-limit" className="font-semibold text-amber-900">
              Top:
            </label>
            <input
              id="skip-trace-limit"
              type="number"
              min={1}
              max={1000}
              disabled={isBatchTracing}
              value={traceLimit}
              onChange={(e) => setTraceLimit(e.target.value)}
              className="w-16 rounded-lg border border-amber-200 bg-white px-2 py-1 text-center font-bold text-slate-900 focus:border-amber-500 focus:outline-none"
            />
            {[10, 25, 30, 50].map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isBatchTracing}
                onClick={() => setTraceLimit(preset)}
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold transition ${
                  Number(traceLimit) === preset
                    ? 'bg-amber-600 text-white'
                    : 'bg-white text-amber-800 hover:bg-amber-100'
                }`}
              >
                {preset}
              </button>
            ))}
            <button
              type="button"
              disabled={isBatchTracing}
              onClick={() => setTraceLimit(traceStats.missing || 100)}
              className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold transition ${
                Number(traceLimit) >= traceStats.missing && traceStats.missing > 0
                  ? 'bg-amber-600 text-white'
                  : 'bg-white text-amber-800 hover:bg-amber-100'
              }`}
            >
              All
            </button>
          </div>

          <button
            type="button"
            disabled={isBatchTracing || traceStats.missing === 0}
            onClick={handleBatchSkipTrace}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-4 py-2 text-sm font-bold text-white shadow-md shadow-amber-500/20 transition hover:scale-[1.02] hover:shadow-lg disabled:cursor-not-allowed disabled:from-slate-300 disabled:via-slate-300 disabled:to-slate-300 disabled:shadow-none disabled:hover:scale-100"
          >
            {isBatchTracing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Zap className="h-4 w-4 fill-current" />
            )}
            Skip-Trace Top {Math.min(Number(traceLimit) || traceStats.missing, traceStats.missing)} of {traceStats.missing}
          </button>

          <button
            type="button"
            disabled={isBgRunning || isBatchTracing}
            onClick={handleBackgroundBatch}
            title="Run up to 500 pending Supabase leads in a 15-minute Netlify Background Function"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            {isBgRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-amber-600" />}
            Run Background (15m)
          </button>
        </div>
      </div>

      {/* Live enrichment stats */}
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-amber-200/70 bg-gradient-to-br from-amber-50/70 to-orange-50/40 p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-amber-800">
            Needs Enrichment
          </div>
          <div className="mt-1 text-2xl font-extrabold text-amber-950">
            {traceStats.missing.toLocaleString()}
          </div>
          <div className="text-xs text-amber-700">Missing email or phone</div>
        </div>

        <div className="rounded-xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50/70 to-teal-50/40 p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
            In Section 5 (Completed)
          </div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-950">
            {completedCount.toLocaleString()}
          </div>
          <div className="text-xs text-emerald-700">Ready to export or push</div>
        </div>

        <div className="rounded-xl border border-indigo-200/70 bg-gradient-to-br from-indigo-50/70 to-sky-50/40 p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wide text-indigo-800">
            Auto-Webhook Pipeline
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-sm font-bold text-indigo-950">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Active on <code className="font-mono text-xs">scraped_leads</code>
          </div>
          <div className="mt-0.5 text-xs text-indigo-700">
            DNC-scrubbed • {traceStats.dncClear} verified clear
          </div>
        </div>
      </div>

      {/* Batch skip-trace progress */}
      {(isBatchTracing || batchMessage) && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-xs">
          {isBatchTracing && (
            <>
              <div className="mb-1.5 flex items-center justify-between font-semibold text-amber-900">
                <span>
                  Skip-tracing {batchProgress.done} / {batchProgress.total}...
                </span>
                <span>{batchProgress.hits} hits</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-amber-200/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </>
          )}
          {batchMessage && (
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>{batchMessage.text}</span>
            </div>
          )}
        </div>
      )}

      {/* Quick single-property skip-trace lookup */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Search className="h-4 w-4 text-amber-600" />
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
            Quick Single-Property Skip-Trace Lookup
          </h3>
        </div>

        <form onSubmit={handleManualTrace} className="grid gap-2 sm:grid-cols-6">
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Owner Name or LLC"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none sm:col-span-2"
          />
          <input
            type="text"
            required
            value={streetAddress}
            onChange={(e) => setStreetAddress(e.target.value)}
            placeholder="Street Address *"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none sm:col-span-2"
          />
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="City"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              placeholder="FL"
              maxLength={2}
              className="w-14 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-center text-xs uppercase text-slate-900 focus:border-amber-500 focus:outline-none"
            />
            <input
              type="text"
              value={zipCode}
              onChange={(e) => setZipCode(e.target.value)}
              placeholder="ZIP"
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-6 flex justify-end pt-1">
            <button
              type="submit"
              disabled={isManualTracing || !streetAddress.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {isManualTracing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              )}
              Run Skip-Trace
            </button>
          </div>
        </form>

        {manualError && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{manualError}</span>
          </div>
        )}

        {manualResult && (
          <div className="mt-3 flex flex-col gap-3 rounded-xl border border-emerald-200 bg-white p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Mail className="h-3.5 w-3.5 text-indigo-600" />
                {manualResult.email || 'No email found'}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Phone className="h-3.5 w-3.5 text-emerald-600" />
                {manualResult.phone || 'No non-DNC phone found'}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                DNC: {manualResult.dnc_status} ({manualResult.provider})
              </span>
            </div>

            <button
              type="button"
              onClick={handleAddManualToTable}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
            >
              <UserCheck className="h-3.5 w-3.5" />
              Add to Leads Table
            </button>
          </div>
        )}
      </div>

      {/* Auto Lead Feeder & Inbound Webhook */}
      <div className="mt-4 rounded-xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/50 to-fuchsia-50/40 p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-indigo-600" />
            <h3 className="text-xs font-bold uppercase tracking-wide text-indigo-950">
              Auto Lead Feeder (Background Cron + Inbound Webhook)
            </h3>
          </div>
          <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
            Daily Cron: 8:00 AM EST
          </span>
        </div>

        <p className="mb-3 text-xs text-slate-600">
          Send leads from Zapier, Make, n8n, or Gmail to your inbound webhook below—or add public JSON/Socrata/ArcGIS open-data URLs to{' '}
          <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] text-indigo-700">
            AUTO_FEED_URLS
          </code>{' '}
          in Netlify to feed &amp; auto-skip-trace silently every morning.
        </p>

        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <code className="flex-1 truncate rounded-lg border border-indigo-200 bg-white px-3 py-2 font-mono text-xs text-slate-700">
            {ingestWebhookUrl}
          </code>
          <button
            type="button"
            onClick={handleCopyWebhook}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            {copiedWebhook ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied!
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Webhook URL
              </>
            )}
          </button>
        </div>

        <form onSubmit={handleRunFeedNow} className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={feedUrl}
            onChange={(e) => setFeedUrl(e.target.value)}
            placeholder="Test an Open-Data JSON / ArcGIS / Socrata Feed URL now..."
            className="flex-1 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!feedUrl.trim() || isFeeding}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isFeeding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            Run Feed Now
          </button>
        </form>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-indigo-800">
            Tampa / Hillsborough POC Feeds:
          </span>
          {[
            {
              label: '📱 Verizon B2C: Pasco 2025+ New Movers',
              url: "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=SALE_YEAR%3E%3D2025+AND+SALE_AMT%3E100000+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=50&f=json",
            },
            {
              label: '📱 Verizon B2C: Hillsborough Finaled Homes',
              url: "https://maps.hillsboroughcounty.org/arcgis/rest/services/PermitsPlus/ResidentialCommericalIssuedPermitsCertOccMapService/FeatureServer/0/query?where=PERMIT_TYPE%3D'Residential'+AND+STATUS_1%3D'FINAL'&outFields=*&orderByFields=Issued+DESC&resultRecordCount=50&f=json",
            },
            {
              label: '📱 Verizon B2B: Tampa Multi-Truck Fleets (3+)',
              url: "https://data.transportation.gov/resource/az4n-8mr2.json?phy_city=TAMPA&$where=status_code='A'%20AND%20power_units%3E%3D3&$limit=50",
            },
            {
              label: '🏦🏠 Hillsborough Surplus/REO & BPO Properties',
              url: 'https://maps.hillsboroughcounty.org/arcgis/rest/services/ExcessSurplusPropViewer/REFS_Surplus_Property_Public/FeatureServer/0/query?where=SITE_ADDR+IS+NOT+NULL&outFields=*&resultRecordCount=25&f=json',
            },
            {
              label: '🏥💳📣 Tampa Medical & Dental Practices (NPI)',
              url: 'https://npiregistry.cms.hhs.gov/api/?version=2.1&city=TAMPA&state=FL&enumeration_type=NPI-2&limit=25',
            },
            {
              label: '🏘️ Hillsborough HOAs & CAMs (Fiber/Roofing/Insurance)',
              url: 'https://maps.hillsboroughcounty.org/arcgis/rest/services/HOA/HOANOA/FeatureServer/0/query?where=Contact_Address+IS+NOT+NULL&outFields=*&resultRecordCount=15&f=json',
            },
            {
              label: '📱💰🚗🛡️ Tampa Active Businesses (DOT/FMCSA)',
              url: "https://data.transportation.gov/resource/az4n-8mr2.json?phy_city=TAMPA&$where=status_code='A'&$limit=15",
            },
            {
              label: '🏠🛠️💰 Hillsborough Issued Permits',
              url: 'https://maps.hillsboroughcounty.org/arcgis/rest/services/PermitsPlus/ResidentialCommericalIssuedPermitsCertOccMapService/FeatureServer/0/query?where=1%3D1&outFields=*&orderByFields=Issued+DESC&resultRecordCount=15&f=json',
            },
            {
              label: '🏠📱 Hillsborough Properties (PAO)',
              url: "https://maps.hillsboroughcounty.org/arcgis/rest/services/PAO/HC_Properties/FeatureServer/0/query?where=MUNICIPALITY%3D'T'&outFields=*&resultRecordCount=15&f=json",
            },
            {
              label: '🏠 Pasco Out-of-State Absentee',
              url: "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=HAS_HX%3D'No'+AND+NAD_STATE%3C%3E'FL'+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=15&f=json",
            },
            {
              label: '💰 Pasco 2023+ High-Rate Refi',
              url: "https://mapping.pascopa.com/arcgis/rest/services/Parcels/MapServer/3/query?where=SALE_YEAR%3E%3D2023+AND+SALE_AMT%3E150000+AND+PHYS_STREET%3C%3E'+ '&outFields=*&resultRecordCount=15&f=json",
            },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => setFeedUrl(preset.url)}
              className="rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-medium text-indigo-800 hover:bg-indigo-100"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* 5 Tampa Bay Lead Sources & Gmail Auto-Forwarder */}
        <div className="mt-4 border-t border-indigo-200/60 pt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-indigo-900">
              5 Tampa Bay Lead Sources (Drop CSV/PDF into Step 2 or Auto-Forward)
            </span>
            <button
              type="button"
              onClick={handleCopyGmailScript}
              className="inline-flex items-center gap-1 rounded-lg border border-fuchsia-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-fuchsia-800 hover:bg-fuchsia-50"
            >
              {copiedGmailScript ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  Gmail Script Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy Free Gmail Auto-Forwarder Script
                </>
              )}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {[
              { label: 'Propwire Free CSVs', url: 'https://propwire.com/search' },
              { label: 'DBPR License CSVs (Realtors/Contractors)', url: 'https://www.myfloridalicense.com/datamart/cosmetologyPublicLists.asp' },
              { label: 'FL Sunbiz New LLCs', url: 'https://dos.fl.gov/sunbiz/' },
              { label: 'Hillsborough PAO Bulk', url: 'https://downloads.hcpafl.org/' },
              { label: 'Pinellas PAO Bulk', url: 'https://www.pcpao.gov/tools-data/data-downloads' },
              { label: 'Hillsborough Clerk (Lis Pendens / Probate)', url: 'https://publicrecord.hillsclerk.com/orbs/search' },
            ].map((src) => (
              <a
                key={src.label}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
              >
                {src.label} ↗
              </a>
            ))}
          </div>
        </div>

        {feedStatus && (
          <div
            className={`mt-2.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
              feedStatus.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {feedStatus.message}
          </div>
        )}
      </div>
    </section>
  );
}
