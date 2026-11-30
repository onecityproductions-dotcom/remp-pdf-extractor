import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Play,
  Square,
  Trash2,
  UploadCloud,
} from 'lucide-react';

const MAX_BATCH_FILES = 1000;
const PAGE_SIZE = 10;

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
  isProcessing,
  batchWarning,
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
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
    const pdfs = Array.from(fileList).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (pdfs.length > 0) {
      onAddFiles(pdfs);
      setPage(1);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (isProcessing) return;
    handleFilesSelected(e.dataTransfer.files);
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            2. Batch PDF Uploader
          </h2>
          <p className="text-sm text-slate-500">
            Drag and drop up to {MAX_BATCH_FILES.toLocaleString()} PDFs per batch. Files are chunked automatically for serverless extraction.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {queue.length > 0 && !isProcessing && (
            <button
              type="button"
              onClick={onClearQueue}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Trash2 className="h-4 w-4 text-slate-500" />
              Clear Queue
            </button>
          )}

          {isProcessing ? (
            <button
              type="button"
              onClick={onCancelBatch}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700"
            >
              <Square className="h-4 w-4 fill-current" />
              Stop Batch
            </button>
          ) : (
            <button
              type="button"
              disabled={stats.queued === 0}
              onClick={onStartBatch}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Play className="h-4 w-4 fill-current" />
              Extract {stats.queued > 0 ? `(${stats.queued})` : 'Batch'}
            </button>
          )}
        </div>
      </div>

      {/* Drag and drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isProcessing) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => !isProcessing && inputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
          isProcessing
            ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
            : isDragging
              ? 'border-indigo-500 bg-indigo-50/70'
              : 'border-slate-300 bg-slate-50/50 hover:border-indigo-400 hover:bg-indigo-50/30'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          disabled={isProcessing}
          className="hidden"
          onChange={(e) => {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
          <UploadCloud className="h-6 w-6" />
        </div>
        <p className="text-sm font-semibold text-slate-900">
          Drop PDF files here, or <span className="text-indigo-600">browse your computer</span>
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Supports bulk selection up to {MAX_BATCH_FILES.toLocaleString()} PDFs per batch • Real-time chunked streaming
        </p>
      </div>

      {batchWarning && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>{batchWarning}</span>
        </div>
      )}

      {/* Real-time progress bar */}
      {queue.length > 0 && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
            <div className="flex items-center gap-2 text-slate-700">
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                  <span>Processing batch...</span>
                </>
              ) : stats.finished === stats.total ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Batch complete</span>
                </>
              ) : (
                <>
                  <Clock className="h-4 w-4 text-slate-500" />
                  <span>Ready to extract</span>
                </>
              )}
            </div>

            <div className="flex items-center gap-3 text-slate-600">
              <span>
                {stats.finished.toLocaleString()} / {stats.total.toLocaleString()} processed ({stats.percent}%)
              </span>
              {stats.completed > 0 && (
                <span className="text-emerald-700">{stats.completed} succeeded</span>
              )}
              {stats.error > 0 && (
                <span className="text-rose-700">{stats.error} failed</span>
              )}
            </div>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full transition-all duration-300 ${
                stats.error > 0 && stats.completed === 0
                  ? 'bg-rose-500'
                  : 'bg-indigo-600'
              }`}
              style={{ width: `${stats.percent}%` }}
            />
          </div>

          {/* Queue filter & paginated list */}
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
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    statusFilter === tab.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100'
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
                  className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100 disabled:opacity-40"
                >
                  Prev
                </button>
                <span>
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded border border-slate-300 bg-white px-2 py-1 hover:bg-slate-100 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>

          <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {visibleItems.length === 0 ? (
              <li className="px-4 py-3 text-center text-xs text-slate-400">
                No files match this status filter.
              </li>
            ) : (
              visibleItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="truncate font-medium text-slate-800">
                      {item.file.name}
                    </span>
                    <span className="shrink-0 text-slate-400">
                      ({formatBytes(item.file.size)})
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {item.status === 'queued' && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                        Queued
                      </span>
                    )}
                    {item.status === 'processing' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Extracting
                      </span>
                    )}
                    {item.status === 'completed' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Extracted
                      </span>
                    )}
                    {item.status === 'error' && (
                      <span
                        title={item.error || 'Extraction failed'}
                        className="inline-flex max-w-[240px] items-center gap-1 truncate rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-700"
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
