import { useRef, useState } from 'react';
import { Building2, Database, FileSpreadsheet, Sparkles, Zap } from 'lucide-react';
import ExtractionConfig from './components/ExtractionConfig';
import BatchUploader from './components/BatchUploader';
import ResultsTable from './components/ResultsTable';
import SkipTracerPanel from './components/SkipTracerPanel';
import { isSupabaseConfigured } from './lib/supabaseClient';
import { processPdfBatch } from './utils/batchProcessor';

const MAX_BATCH_FILES = 1000;

export default function App() {
  const [profileMode, setProfileMode] = useState('Realtor / Stale Listing');
  const [customProfileName, setCustomProfileName] = useState('');
  const [customFields, setCustomFields] = useState([]);

  const [queue, setQueue] = useState([]);
  const [results, setResults] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [batchWarning, setBatchWarning] = useState('');

  const abortRef = useRef(null);

  const activeProfile =
    profileMode === 'Custom'
      ? customProfileName.trim() || 'Custom Extraction'
      : profileMode;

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

    await processPdfBatch({
      items: pendingItems,
      profile: activeProfile,
      customFields: customFields.map(({ name, description }) => ({
        name,
        description,
      })),
      signal: controller.signal,
      onItemStatus: (id, status, error) => {
        setQueue((prev) =>
          prev.map((item) =>
            item.id === id ? { ...item, status, error } : item
          )
        );
      },
      onResults: (batchRecords) => {
        setResults((prev) => [...prev, ...batchRecords]);
      },
    });

    abortRef.current = null;
    setIsProcessing(false);
  };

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
      {/* Decorative colorful background blobs */}
      <div className="pointer-events-none fixed -top-24 -left-24 h-96 w-96 rounded-full bg-indigo-300/25 blur-3xl" />
      <div className="pointer-events-none fixed top-1/3 -right-24 h-96 w-96 rounded-full bg-fuchsia-300/20 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-24 left-1/3 h-96 w-96 rounded-full bg-amber-300/20 blur-3xl" />

      {/* Top Bar */}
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
                  REMP PDF Command Center
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                  <Zap className="h-3 w-3 fill-amber-500 text-amber-600" />
                  AI Powered
                </span>
              </div>
              <p className="text-xs font-medium text-slate-500">
                Real Estate Management Partners • Turn messy PDFs into clean leads &amp; deals ✨
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 font-semibold text-indigo-700">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
              {results.length.toLocaleString()} Leads Extracted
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

      {/* Main Content */}
      <main className="relative mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
        <ExtractionConfig
          profileMode={profileMode}
          setProfileMode={setProfileMode}
          customProfileName={customProfileName}
          setCustomProfileName={setCustomProfileName}
          customFields={customFields}
          setCustomFields={setCustomFields}
          disabled={isProcessing}
        />

        <BatchUploader
          queue={queue}
          onAddFiles={handleAddFiles}
          onClearQueue={handleClearQueue}
          onStartBatch={handleStartBatch}
          onCancelBatch={handleCancelBatch}
          isProcessing={isProcessing}
          batchWarning={batchWarning}
        />

        <ResultsTable
          records={results}
          setRecords={setResults}
          customFields={customFields}
          activeProfile={activeProfile}
          onClearResults={() => setResults([])}
        />

        <SkipTracerPanel records={results} setRecords={setResults} />
      </main>
    </div>
  );
}
