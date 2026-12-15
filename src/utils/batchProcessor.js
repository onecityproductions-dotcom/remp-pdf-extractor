const MAX_FILES_PER_REQUEST = 3;
const MAX_BYTES_PER_REQUEST = 3.5 * 1024 * 1024; // Stay safely under Netlify's 6 MB payload limit
const CONCURRENCY = 3;
const ENDPOINT = '/.netlify/functions/parse-pdfs';

/**
 * Group queued files into chunks that fit within Netlify's payload & timeout limits.
 */
function buildChunks(queueItems) {
  const chunks = [];
  let current = [];
  let currentBytes = 0;

  for (const item of queueItems) {
    const fileSize = item.file.size || 0;
    const wouldExceedCount = current.length >= MAX_FILES_PER_REQUEST;
    const wouldExceedBytes = current.length > 0 && currentBytes + fileSize > MAX_BYTES_PER_REQUEST;

    if (wouldExceedCount || wouldExceedBytes) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }

    current.push(item);
    currentBytes += fileSize;
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

/**
 * Process a batch of PDF queue items with bounded concurrency and real-time callbacks.
 */
export async function processPdfBatch({
  items,
  profile,
  profileGuidance,
  customFields,
  signal,
  onItemStatus,
  onResults,
  accessToken,
}) {
  const chunks = buildChunks(items);
  let chunkIndex = 0;

  async function worker() {
    while (chunkIndex < chunks.length) {
      if (signal?.aborted) return;

      const myIndex = chunkIndex++;
      const chunk = chunks[myIndex];

      for (const item of chunk) {
        onItemStatus(item.id, 'processing', null);
      }

      const formData = new FormData();
      formData.append('profile', profile);
      if (profileGuidance) {
        formData.append('profileGuidance', profileGuidance);
      }
      formData.append('customFields', JSON.stringify(customFields || []));
      for (const item of chunk) {
        formData.append('files', item.file, item.file.name);
      }

      try {
        const response = await fetch(ENDPOINT, {
          method: 'POST',
          body: formData,
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
          signal,
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          const message = data?.error || `Server responded with HTTP ${response.status}`;
          for (const item of chunk) {
            onItemStatus(item.id, 'error', message);
          }
          continue;
        }

        const resultsByFile = new Map();
        for (const res of data.results || []) {
          resultsByFile.set(res.meta_data?.source_file, res);
        }

        const errorsByFile = new Map();
        for (const err of data.errors || []) {
          errorsByFile.set(err.source_file, err.error);
        }

        const batchRecords = [];
        for (const item of chunk) {
          if (resultsByFile.has(item.file.name)) {
            batchRecords.push(resultsByFile.get(item.file.name));
            onItemStatus(item.id, 'completed', null);
          } else if (errorsByFile.has(item.file.name)) {
            onItemStatus(item.id, 'error', errorsByFile.get(item.file.name));
          } else {
            onItemStatus(item.id, 'error', 'File was not returned by extraction service.');
          }
        }

        if (batchRecords.length > 0) {
          onResults(batchRecords);
        }
      } catch (err) {
        if (err?.name === 'AbortError') {
          for (const item of chunk) {
            onItemStatus(item.id, 'queued', 'Cancelled');
          }
          return;
        }
        const message = err instanceof Error ? err.message : 'Network error';
        for (const item of chunk) {
          onItemStatus(item.id, 'error', message);
        }
      }
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, () => worker());
  await Promise.all(workers);
}
