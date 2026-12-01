import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  FileText,
  Loader2,
  PartyPopper,
  Play,
  Sparkles,
  Square,
  Trash2,
  UploadCloud,
} from 'lucide-react';

const MAX_BATCH_FILES = 1000;
const PAGE_SIZE = 10;

const ACCEPTED_EXTENSIONS = ['.pdf', '.csv', '.xlsx', '.xls', '.png', '.jpg', '.jpeg', '.webp'];

const DEMO_SCENARIOS = [
  {
    label: '💰 Sample Mortgage / Refi',
    sourceName: 'Sample Mortgage Statement (Tampa, FL)',
    text: `MORTGAGE SERVICING STATEMENT — STATEMENT DATE: 11/15/2026
Lender / Servicer: Flagstar Home Lending LLC
Borrower: Marcus J. Vance
Property Address: 4118 W Bay Vista Ave, Tampa, FL 33611
Original Loan Date: 08/14/2023 | Current Unpaid Principal Balance: $482,500
Current Interest Rate: 7.375% Fixed (30-Yr) | Estimated Market Value: $665,000
Escrow Balance: $4,120 | Monthly P&I Payment: $3,332.40`,
  },
  {
    label: '🏠 Sample Stale Listing',
    sourceName: 'Sample Expired MLS Sheet (Tampa, FL)',
    text: `MLS EXPIRED / WITHDRAWN LISTING REPORT
Listing Agent: Elena Rostova | Email: erostova@tampabayrealty.example.com | Phone: (813) 555-0194
Brokerage: Tampa Bay Premier Realty Group | Role: Listing Agent
Subject Property: 1904 E Osborne Ave, Tampa, FL 33610
List Price: $389,000 | Days on Market (DOM): 118 | Status: Expired`,
  },
  {
    label: '📱 Sample B2B Wireless / Fiber',
    sourceName: 'Sample Commercial Telecom Bill',
    text: `COMMERCIAL WIRELESS & FIBER INVOICE
Account Holder: Suncoast Mechanical & HVAC LLC
Contact / Operations Mgr: David Morales
Service Address: 5210 W Hillsborough Ave, Tampa, FL 33634
Current Carrier: Verizon Business | Wireless Lines: 14 | Business Fiber: 500 Mbps
Monthly Recurring Charge (MRC): $1,420.00 | Contract End Date: 01/31/2027`,
  },
  {
    label: '🏦 Sample Lis Pendens / BPO Source',
    sourceName: 'Hillsborough Lis Pendens Case #26-CA-004812',
    text: `IN THE CIRCUIT COURT OF THE THIRTEENTH JUDICIAL CIRCUIT IN AND FOR HILLSBOROUGH COUNTY, FLORIDA
CASE NO.: 26-CA-004812 | NOTICE OF LIS PENDENS
PLAINTIFF / SERVICER: Bayview Loan Servicing, LLC (REO & Collateral Valuation Dept.)
PLAINTIFF LAW FIRM: Kass Shuler, P.A. | Lead Attorney: Jordan Ellis, Esq.
FIRM ADDRESS: 1505 N Florida Ave, Tampa, FL 33602 | Phone: (813) 555-0148 | Email: jellis@kasslaw-example.com
DEFENDANT / BORROWER: Robert K. Holloway
SUBJECT PROPERTY: 8412 N Armenia Ave, Tampa, FL 33604 | Estimated Market Value: $415,000`,
  },
];

function isSupportedFile(file) {
  const lower = (file.name || '').toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export default function BatchUploader({
  queue,
  onAddFiles,
  onClearQueue,
  onStartBatch,
  onCancelBatch,
  onExtractPastedText,
  isProcessing,
  batchWarning,
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [inputMode, setInputMode] = useState('files'); // 'files' | 'paste'
  const [pastedText, setPastedText] = useState('');
  const [pastedSourceName, setPastedSourceName] = useState('MLS / Email Blast');
  const [isExtractingPaste, setIsExtractingPaste] = useState(false);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');

  const stats = useMemo(() => {
    let queued = 0;
    let processing = 0;
    let completed = 0;
    let error = 0;
    for (const item of queue) {
      if (item.status === 'queued') queued += 1;
      else if (item.status === 'processing') processing += 1;
      else if (item.status === 'completed') completed += 1;
      else if (item.status === 'error') error += 1;
    }
    const total = queue.length;
    const finished = completed + error;
    const percent = total > 0 ? Math.round((finished / total) * 100) : 0;
    return { total, queued, processing, completed, error, finished, percent };
  }, [queue]);

  const filteredQueue = useMemo(() => {
    if (statusFilter === 'all') return queue;
    return queue.filter((item) => item.status === statusFilter);
  }, [queue, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredQueue.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleItems = filteredQueue.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  const handleFilesSelected = (fileList) => {
    if (!fileList || fileList.length === 0) return;
    const supported = Array.from(fileList).filter(isSupportedFile);
    if (supported.length > 0) {
      onAddFiles(supported);
      setPage(1);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (isProcessing) return;
    handleFilesSelected(e.dataTransfer.files);
  };

  const handlePasteSubmit = async (e) => {
    e.preventDefault();
    if (!pastedText.trim() || isExtractingPaste) return;
    setIsExtractingPaste(true);
    try {
      await onExtractPastedText(pastedText.trim(), pastedSourceName.trim() || 'Pasted Lead Text');
      setPastedText('');
    } finally {
      setIsExtractingPaste(false);
    }
  };

  const isAllDone = stats.total > 0 && stats.finished === stats.total && !isProcessing;

  return (
    <section className="rounded-2xl border border-indigo-100 bg-white/90 p-6 shadow-sm backdrop-blur-sm">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-fuchsia-600 text-xs font-bold text-white">
              2
            </span>
            Drop Files or Paste Lead Text
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Supports PDFs (text &amp; scanned Vision OCR), County CSV/Excel sheets, Images, or pasted emails.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setInputMode('files')}
              className={`rounded-lg px-3 py-1.5 transition ${
                inputMode === 'files'
                  ? 'bg-white text-indigo-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bulk Files
            </button>
            <button
              type="button"
              onClick={() => setInputMode('paste')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 transition ${
                inputMode === 'paste'
                  ? 'bg-white text-fuchsia-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              Paste Text
            </button>
          </div>

          {inputMode === 'files' && queue.length > 0 && !isProcessing && (
            <button
              type="button"
              onClick={onClearQueue}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Trash2 className="h-4 w-4 text-slate-500" />
              Clear Queue
            </button>
          )}

          {inputMode === 'files' &&
            (isProcessing ? (
              <button
                type="button"
                onClick={onCancelBatch}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700"
              >
                <Square className="h-4 w-4 fill-current" />
                Stop Batch
              </button>
            ) : (
              <button
                type="button"
                disabled={stats.queued === 0}
                onClick={onStartBatch}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-5 py-2 text-sm font-bold text-white shadow-md shadow-indigo-500/20 transition hover:scale-[1.02] hover:shadow-lg disabled:cursor-not-allowed disabled:from-slate-300 disabled:via-slate-300 disabled:to-slate-300 disabled:shadow-none disabled:hover:scale-100"
              >
                <Play className="h-4 w-4 fill-current" />
                Extract {stats.queued > 0 ? `(${stats.queued})` : 'Batch'} 🚀
              </button>
            ))}
        </div>
      </div>

      {inputMode === 'paste' ? (
        <form
          onSubmit={handlePasteSubmit}
          className="rounded-2xl border border-fuchsia-200 bg-gradient-to-br from-fuchsia-50/40 to-indigo-50/40 p-4"
        >
          <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <label className="text-xs font-bold uppercase tracking-wide text-fuchsia-900">
              Paste MLS Alert, Mortgage Statement, Telecom Bill, or Public Notice
            </label>
            <input
              type="text"
              value={pastedSourceName}
              onChange={(e) => setPastedSourceName(e.target.value)}
              placeholder="Source label"
              className="rounded-lg border border-fuchsia-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-fuchsia-500 focus:outline-none"
            />
          </div>
          <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-fuchsia-800">Try a live demo:</span>
            {DEMO_SCENARIOS.map((demo) => (
              <button
                key={demo.label}
                type="button"
                onClick={() => {
                  setPastedSourceName(demo.sourceName);
                  setPastedText(demo.text);
                }}
                className="rounded-full border border-fuchsia-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-fuchsia-800 hover:bg-fuchsia-100"
              >
                {demo.label}
              </button>
            ))}
          </div>
          <textarea
            rows={5}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            placeholder="Paste raw text here — e.g., listing agent details, property address, probate notice, or tax lien text..."
            className="w-full rounded-xl border border-fuchsia-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-fuchsia-500 focus:outline-none focus:ring-2 focus:ring-fuchsia-500/20"
          />
          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={!pastedText.trim() || isExtractingPaste}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:from-fuchsia-700 hover:to-indigo-700 disabled:cursor-not-allowed disabled:from-slate-300 disabled:to-slate-300"
            >
              {isExtractingPaste ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Extract Pasted Text
            </button>
          </div>
        </form>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isProcessing) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !isProcessing && inputRef.current?.click()}
          className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all duration-200 ${
            isProcessing
              ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
              : isDragging
                ? 'scale-[1.01] border-fuchsia-500 bg-gradient-to-br from-indigo-50 via-fuchsia-50 to-amber-50 shadow-inner'
                : 'border-indigo-200 bg-gradient-to-br from-slate-50/80 via-indigo-50/30 to-fuchsia-50/30 hover:border-indigo-400 hover:from-indigo-50/60 hover:to-fuchsia-50/50'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".pdf,.csv,.xlsx,.xls,.png,.jpg,.jpeg,.webp"
            multiple
            disabled={isProcessing}
            className="hidden"
            onChange={(e) => {
              handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />
          <div
            className={`mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 text-white shadow-md shadow-indigo-500/20 transition-transform duration-200 ${
              isDragging ? 'scale-110 rotate-3' : 'group-hover:scale-105'
            }`}
          >
            <UploadCloud className="h-7 w-7" />
          </div>
          <p className="text-sm font-bold text-slate-900">
            Drop PDFs, County CSV/Excel, or Images here, or{' '}
            <span className="bg-gradient-to-r from-indigo-600 to-fuchsia-600 bg-clip-text text-transparent">
              browse your computer
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Up to {MAX_BATCH_FILES.toLocaleString()} files • Scanned PDF Vision OCR • Instant CSV/Excel County Import
          </p>
        </div>
      )}

      {batchWarning && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>{batchWarning}</span>
        </div>
      )}

      {queue.length > 0 && (
        <div className="mt-5 rounded-xl border border-indigo-100 bg-gradient-to-br from-slate-50 to-indigo-50/40 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
            <div className="flex items-center gap-2 text-slate-800">
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-fuchsia-600" />
                  <span>Crunching files at full speed...</span>
                </>
              ) : isAllDone ? (
                <>
                  <PartyPopper className="h-4 w-4 text-emerald-600" />
                  <span className="text-emerald-700">
                    Boom! Batch complete — {stats.completed} processed!
                  </span>
                </>
              ) : (
                <>
                  <Clock className="h-4 w-4 text-indigo-500" />
                  <span>Locked &amp; loaded — hit Extract to roll!</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-3 text-slate-600">
              <span>
                {stats.finished.toLocaleString()} / {stats.total.toLocaleString()} ({stats.percent}%)
              </span>
              {stats.completed > 0 && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800">
                  {stats.completed} done
                </span>
              )}
              {stats.error > 0 && (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-800">
                  {stats.error} failed
                </span>
              )}
            </div>
          </div>

          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200/80 p-0.5">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                stats.error > 0 && stats.completed === 0
                  ? 'bg-rose-500'
                  : 'bg-gradient-to-r from-indigo-500 via-fuchsia-500 to-amber-500 animate-gradient-x'
              }`}
              style={{ width: `${stats.percent}%` }}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'all', label: `All (${stats.total})` },
                { key: 'queued', label: `Queued (${stats.queued})` },
                { key: 'processing', label: `Processing (${stats.processing})` },
                { key: 'completed', label: `Done (${stats.completed})` },
                { key: 'error', label: `Errors (${stats.error})` },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(tab.key);
                    setPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    statusFilter === tab.key
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-100 disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="font-medium">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-medium hover:bg-slate-100 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>

          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {visibleItems.length === 0 ? (
              <li className="px-4 py-3 text-center text-xs text-slate-400">
                No files match this status filter.
              </li>
            ) : (
              visibleItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50/70"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-indigo-400" />
                    <span className="truncate font-semibold text-slate-800">
                      {item.file.name}
                    </span>
                    <span className="shrink-0 text-slate-400">
                      ({formatBytes(item.file.size)})
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {item.status === 'queued' && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-600">
                        Queued
                      </span>
                    )}
                    {item.status === 'processing' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 font-semibold text-indigo-700">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Extracting
                      </span>
                    )}
                    {item.status === 'completed' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Extracted
                      </span>
                    )}
                    {item.status === 'error' && (
                      <span
                        title={item.error || 'Extraction failed'}
                        className="inline-flex max-w-[240px] items-center gap-1 truncate rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-700"
                      >
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        <span className="truncate">{item.error || 'Error'}</span>
                      </span>
                    )}
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </section>
  );
}
