/**
 * Browser-local IndexedDB checkpoint store (for resumable separation) and
 * Cache API manager (for downloaded ONNX models).
 */

export const MODEL_CACHE_NAME = 'burns-8d-models';
const DB_NAME = 'burns-8d-checkpoints';
const DB_VERSION = 1;
const STORE_META = 'jobs';
const STORE_CHUNKS = 'chunks';

export interface CheckpointJobMeta {
  jobId: string;
  modelId: string;
  overlapRatio: number;
  totalSamples: number;
  totalChunks: number;
  stemCount: number;
  updatedAt: number;
}

function openCheckpointDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'jobId' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        db.createObjectStore(STORE_CHUNKS, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open checkpoint IndexedDB.'));
  });
}

export async function saveJobMeta(meta: CheckpointJobMeta): Promise<void> {
  const db = await openCheckpointDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    tx.objectStore(STORE_META).put(meta);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadJobMeta(jobId: string): Promise<CheckpointJobMeta | null> {
  const db = await openCheckpointDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const req = tx.objectStore(STORE_META).get(jobId);
    req.onsuccess = () => resolve((req.result as CheckpointJobMeta | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveChunkResult(
  jobId: string,
  chunkIndex: number,
  stemFlatArrays: Float32Array[]
): Promise<void> {
  const db = await openCheckpointDb();
  const payload = stemFlatArrays.map((arr) => arr.slice().buffer);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CHUNKS, 'readwrite');
    tx.objectStore(STORE_CHUNKS).put({
      key: `${jobId}:${chunkIndex}`,
      jobId,
      chunkIndex,
      payload,
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadChunkResult(
  jobId: string,
  chunkIndex: number
): Promise<Float32Array[] | null> {
  const db = await openCheckpointDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CHUNKS, 'readonly');
    const req = tx.objectStore(STORE_CHUNKS).get(`${jobId}:${chunkIndex}`);
    req.onsuccess = () => {
      const rec = req.result as { payload: ArrayBuffer[] } | undefined;
      if (!rec) return resolve(null);
      resolve(rec.payload.map((buf) => new Float32Array(buf)));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function clearJobCheckpoints(jobId: string): Promise<void> {
  const db = await openCheckpointDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_META, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_META).delete(jobId);
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    const req = chunkStore.getAllKeys();
    req.onsuccess = () => {
      for (const k of req.result) {
        if (typeof k === 'string' && k.startsWith(`${jobId}:`)) {
          chunkStore.delete(k);
        }
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCachedModelsSummary(): Promise<{ count: number; totalMb: number; urls: string[] }> {
  if (typeof caches === 'undefined') return { count: 0, totalMb: 0, urls: [] };
  const cache = await caches.open(MODEL_CACHE_NAME);
  const requests = await cache.keys();
  let totalBytes = 0;
  const urls: string[] = [];
  for (const req of requests) {
    urls.push(req.url);
    const res = await cache.match(req);
    if (res) {
      const lenHeader = res.headers.get('content-length');
      if (lenHeader) {
        totalBytes += parseInt(lenHeader, 10) || 0;
      } else {
        const blob = await res.clone().blob();
        totalBytes += blob.size;
      }
    }
  }
  return { count: urls.length, totalMb: totalBytes / (1024 * 1024), urls };
}

export async function clearModelCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await caches.delete(MODEL_CACHE_NAME);
}

/**
 * Fetches an ONNX model URL with Cache API persistence and streaming MB / % progress updates.
 */
export async function fetchModelWithCache(
  url: string,
  expectedSizeMb: number,
  onProgress?: (percent: number | null, detail: string) => void,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (typeof caches !== 'undefined') {
    const cache = await caches.open(MODEL_CACHE_NAME);
    const cached = await cache.match(url);
    if (cached) {
      onProgress?.(100, 'Loaded from local cache');
      return new Uint8Array(await cached.arrayBuffer());
    }
  }

  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Model download failed (HTTP ${response.status}): ${url}`);
  }

  const totalHeader = parseInt(response.headers.get('content-length') ?? '', 10);
  const totalBytes = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : expectedSizeMb * 1024 * 1024;

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(MODEL_CACHE_NAME);
      await cache.put(url, new Response(buf.slice(), { headers: { 'content-length': String(buf.byteLength) } }));
    }
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      const pct = Math.min(99, Math.round((received / totalBytes) * 100));
      onProgress?.(pct, `${(received / (1024 * 1024)).toFixed(1)} / ${(totalBytes / (1024 * 1024)).toFixed(0)} MB`);
    }
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MODEL_CACHE_NAME);
      await cache.put(
        url,
        new Response(merged.slice(), {
          headers: {
            'content-type': 'application/octet-stream',
            'content-length': String(merged.byteLength),
          },
        })
      );
    } catch {
      // Non-fatal if quota is tight
    }
  }

  onProgress?.(100, `${(received / (1024 * 1024)).toFixed(1)} MB cached locally`);
  return merged;
}
