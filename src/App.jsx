import { useRef, useState } from 'react';
import { Building2, Database, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import ExtractionConfig from './components/ExtractionConfig';
import BatchUploader from './components/BatchUploader';
import ResultsTable from './components/ResultsTable';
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
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                REMP Batch PDF Extractor
              </h1>
              <p className="text-xs text-slate-500">
                Real Estate Management Partners • Automated Document Intelligence
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-medium text-slate-700">
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
              Strict JSON Schema
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-medium text-slate-700">
              <FileSpreadsheet className="h-3.5 w-3.5 text-slate-600" />
              CSV Fallback Ready
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium ${
                isSupabaseConfigured
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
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
      <main className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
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
          customFields={customFields}
          activeProfile={activeProfile}
          onClearResults={() => setResults([])}
        />
      </main>
    </div>
  );
}
