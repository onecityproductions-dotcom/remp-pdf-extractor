import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Flame,
  Gift,
  Link2,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  Webhook,
} from 'lucide-react';
import IceBreakerModal from './IceBreakerModal';

const STORAGE_KEY = 'remp_partner_reps_v1';

function loadSavedReps() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function PartnerHandoffBar({
  deskKey,
  targetRecords,
  selectedCount,
  repName,
  setRepName,
  targetStatus,
  setTargetStatus,
  statusOptions,
  isUpdating,
  onAssignAndUpdate,
  onExportCsv,
  onSelectTopFive,
  formatBatchText,
  onStatusMessage,
}) {
  const [reps, setReps] = useState(() => loadSavedReps());
  const [showAddRep, setShowAddRep] = useState(false);
  const [newRepName, setNewRepName] = useState('');
  const [newRepEmail, setNewRepEmail] = useState('');
  const [newRepWebhook, setNewRepWebhook] = useState('');
  const [copiedBatch, setCopiedBatch] = useState(false);
  const [copiedPartnerLink, setCopiedPartnerLink] = useState(false);
  const [isPushingWebhook, setIsPushingWebhook] = useState(false);
  const [showIceBreaker, setShowIceBreaker] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(reps));
    } catch {
      // ignore storage quota errors
    }
  }, [reps]);

  const deskReps = reps.filter((r) => !r.desk || r.desk === deskKey || r.desk === 'all');
  const activeRepObj = deskReps.find(
    (r) => r.name.toLowerCase() === repName.trim().toLowerCase()
  );

  const handleSaveRep = (e) => {
    e.preventDefault();
    if (!newRepName.trim()) return;
    const entry = {
      id: crypto.randomUUID(),
      name: newRepName.trim(),
      email: newRepEmail.trim(),
      webhook: newRepWebhook.trim(),
      desk: deskKey,
    };
    setReps((prev) => [...prev, entry]);
    setRepName(entry.name);
    setNewRepName('');
    setNewRepEmail('');
    setNewRepWebhook('');
    setShowAddRep(false);
  };

  const handleDeleteRep = (id) => {
    setReps((prev) => prev.filter((r) => r.id !== id));
  };

  const handleCopyBatch = async () => {
    if (targetRecords.length === 0) return;
    const text = formatBatchText(targetRecords, repName.trim());
    await navigator.clipboard.writeText(text);
    setCopiedBatch(true);
    setTimeout(() => setCopiedBatch(false), 2000);
  };

  const handleCopyPartnerLink = async () => {
    const basePath =
      deskKey === 'solar'
        ? '/solar-audit'
        : deskKey === 'merchant'
        ? '/pos-audit'
        : '/verizon-check';
    const repParam = repName.trim() ? `?rep=${encodeURIComponent(repName.trim())}` : '';
    const url = `${window.location.origin}${basePath}${repParam}`;
    await navigator.clipboard.writeText(url);
    setCopiedPartnerLink(true);
    setTimeout(() => setCopiedPartnerLink(false), 2000);
  };

  const handleEmailRep = () => {
    if (targetRecords.length === 0) return;
    const subject = encodeURIComponent(
      `${deskKey.toUpperCase()} Lead Handoff (${targetRecords.length} Leads) — ${repName.trim() || 'Partner Rep'}`
    );
    const body = encodeURIComponent(formatBatchText(targetRecords, repName.trim()));
    const to = activeRepObj?.email ? encodeURIComponent(activeRepObj.email) : '';
    window.open(`mailto:${to}?subject=${subject}&body=${body}`, '_blank');
  };

  const handlePushWebhook = async () => {
    if (!activeRepObj?.webhook || targetRecords.length === 0) return;
    setIsPushingWebhook(true);
    try {
      const res = await fetch(activeRepObj.webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          desk: deskKey,
          partner_rep: activeRepObj.name,
          sent_at: new Date().toISOString(),
          lead_count: targetRecords.length,
          leads: targetRecords,
        }),
      });
      if (!res.ok) {
        throw new Error(`Webhook returned ${res.status}`);
      }
      await onAssignAndUpdate();
      onStatusMessage?.({
        type: 'success',
        message: `Pushed ${targetRecords.length} lead(s) to ${activeRepObj.name}'s webhook and updated status.`,
      });
    } catch (err) {
      onStatusMessage?.({
        type: 'error',
        message: err instanceof Error ? err.message : 'Webhook push failed.',
      });
    } finally {
      setIsPushingWebhook(false);
    }
  };

  return (
    <div className="mt-4 space-y-2.5 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-3.5">
      {/* Saved Partner Reps Quick-Select */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="font-bold text-slate-600">Partner Reps:</span>
        {deskReps.map((rep) => {
          const isActive = rep.name.toLowerCase() === repName.trim().toLowerCase();
          return (
            <span
              key={rep.id}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-bold transition ${
                isActive
                  ? 'border-indigo-600 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-300'
              }`}
            >
              <button type="button" onClick={() => setRepName(rep.name)}>
                {rep.name}
                {rep.webhook ? ' ⚡' : ''}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteRep(rep.id)}
                className="opacity-60 hover:opacity-100"
                title="Remove saved rep"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        <button
          type="button"
          onClick={() => setShowAddRep((v) => !v)}
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-indigo-300 bg-white px-2.5 py-0.5 font-bold text-indigo-700 hover:bg-indigo-50"
        >
          <Plus className="h-3 w-3" />
          Add Partner Rep
        </button>
        {onSelectTopFive && (
          <button
            type="button"
            onClick={onSelectTopFive}
            disabled={targetRecords.length === 0}
            className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-40"
          >
            <Gift className="h-3 w-3" />
            Select Top 5 Sample
          </button>
        )}
        <button
          type="button"
          onClick={handleCopyPartnerLink}
          className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 font-bold text-emerald-800 hover:bg-emerald-100"
        >
          {copiedPartnerLink ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
          {copiedPartnerLink
            ? 'Copied Co-Branded Link!'
            : repName.trim()
            ? `Copy Link (?rep=${repName.trim()})`
            : 'Copy Co-Branded Intake Link'}
        </button>
        <span className="ml-auto hidden items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-600 sm:inline-flex">
          <ShieldCheck className="h-3 w-3 text-emerald-600" />
          Exclusive Lock • Est. {Math.max(1, Math.round(targetRecords.length * 0.05))} Deals @ 5% Close
        </span>
      </div>

      {showAddRep && (
        <form
          onSubmit={handleSaveRep}
          className="grid gap-2 rounded-xl border border-indigo-200 bg-white p-3 sm:grid-cols-4"
        >
          <input
            type="text"
            value={newRepName}
            onChange={(e) => setNewRepName(e.target.value)}
            placeholder="Rep Name (e.g. Mike - Verizon)"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="email"
            value={newRepEmail}
            onChange={(e) => setNewRepEmail(e.target.value)}
            placeholder="Rep Email (optional)"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
          <input
            type="url"
            value={newRepWebhook}
            onChange={(e) => setNewRepWebhook(e.target.value)}
            placeholder="GHL / Zapier / Slack Webhook (optional)"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
          >
            Save Partner Rep
          </button>
        </form>
      )}

      {/* Main Assignment & Handoff Row */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
          <UserCheck className="h-4 w-4 text-indigo-600" />
          <span>
            {selectedCount > 0 ? `${selectedCount} Selected` : `All ${targetRecords.length} Filtered`}:
          </span>
        </div>
        <input
          type="text"
          value={repName}
          onChange={(e) => setRepName(e.target.value)}
          placeholder="Partner Rep Name..."
          className="flex-1 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
        />
        <select
          value={targetStatus}
          onChange={(e) => setTargetStatus(e.target.value)}
          className="rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
        >
          {statusOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowIceBreaker(true)}
            disabled={targetRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:opacity-95 disabled:opacity-50"
          >
            <Flame className="h-3.5 w-3.5" />
            Ice Breaker Warm-Up
          </button>
          <button
            type="button"
            onClick={onAssignAndUpdate}
            disabled={isUpdating || targetRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {isUpdating ? 'Saving...' : 'Assign & Update'}
          </button>
          <button
            type="button"
            onClick={handleCopyBatch}
            disabled={targetRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {copiedBatch ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedBatch ? 'Copied Packet' : 'Copy Packet'}
          </button>
          <button
            type="button"
            onClick={handleEmailRep}
            disabled={targetRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            <Mail className="h-3.5 w-3.5" />
            Email Rep
          </button>
          {activeRepObj?.webhook && (
            <button
              type="button"
              onClick={handlePushWebhook}
              disabled={isPushingWebhook || targetRecords.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-violet-700 disabled:opacity-50"
            >
              <Webhook className="h-3.5 w-3.5" />
              {isPushingWebhook ? 'Pushing...' : 'Push Webhook'}
            </button>
          )}
          <button
            type="button"
            onClick={onExportCsv}
            disabled={targetRecords.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <IceBreakerModal
        isOpen={showIceBreaker}
        onClose={() => setShowIceBreaker(false)}
        deskKey={deskKey}
        records={targetRecords}
        onMarkWarmed={async () => {
          setTargetStatus('audit_invited');
          await onAssignAndUpdate();
        }}
        onStatusMessage={onStatusMessage}
      />
    </div>
  );
}
