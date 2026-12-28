import type {
  RoomAcousticsConfig,
  SeparationModelId,
  SeparationQuality,
  SpatialPreset,
  StemRole,
  StemSpatialConfig,
} from '@burns-8d/core';
import { clearJobCheckpoints } from '@burns-8d/stem-separator';

export interface FolderRecord {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SavedStemEntryMeta {
  id: string;
  name: string;
  role: StemRole;
  storageBytes: number;
}

export interface SavedStemVersionMeta {
  versionId: string;
  label: string;
  modelId: SeparationModelId | 'multitrack' | null;
  quality: SeparationQuality | null;
  splitLeadBacking: boolean;
  stems: SavedStemEntryMeta[];
  storageBytes: number;
  createdAt: number;
  updatedAt: number;
}

export interface SpatialProjectRecord {
  id: string;
  name: string;
  folderId: string | null;
  sourceType: 'single' | 'multitrack';
  fileName: string;
  durationSec: number;
  sampleRate: number;
  bpm: number;
  activePresetId: string | null;
  room: RoomAcousticsConfig;
  /** Currently active stem version id, or 'original' for raw stereo mix */
  activeVersionId: string;
  stemVersions: Record<string, SavedStemVersionMeta>;
  spatialConfigsByVersion: Record<string, StemSpatialConfig[]>;
  storageBytes: number;
  createdAt: number;
  updatedAt: number;
}

interface OriginalBlobRecord {
  key: string;
  projectId: string;
  kind: 'original';
  blob: Blob;
  fileName: string;
  mimeType: string;
}

interface F32StemBlobRecord {
  key: string;
  projectId: string;
  kind: 'f32';
  versionId: string;
  stemId: string;
  blob: Blob;
  sampleRate: number;
  numberOfChannels: number;
  length: number;
}

type AudioBlobRecord = OriginalBlobRecord | F32StemBlobRecord;

export interface LoadedVersionAudio {
  versionId: string;
  entries: Array<{ id: string; name: string; role: StemRole; buffer: AudioBuffer }>;
  originalBuffer: AudioBuffer | null;
  originalFile: File | null;
}

export interface LibraryStorageStats {
  projectCount: number;
  separatedCount: number;
  folderCount: number;
  totalBytes: number;
  quotaBytes: number | null;
  usageBytes: number | null;
  persisted: boolean;
}

const DB_NAME = 'burns_8d_library_v2';
const DB_VERSION = 1;
const STORE_FOLDERS = 'folders';
const STORE_PROJECTS = 'projects';
const STORE_BLOBS = 'audio_blobs';
const STORE_PRESETS = 'customPresets';
const STORE_STATE = 'appState';

let dbPromise: Promise<IDBDatabase> | null = null;
let persistRequested = false;

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function defaultProjectName(fileName: string): string {
  const trimmed = fileName.trim();
  const base = trimmed.replace(/\.[^/.]+$/, '').trim();
  return base || trimmed || 'Untitled Project';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (persistRequested) {
    try {
      return Boolean(await navigator.storage?.persisted?.());
    } catch {
      return false;
    }
  }
  persistRequested = true;
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // Unsupported
  }
  return false;
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        const fs = db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
        fs.createIndex('by_parent', 'parentId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        const ps = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        ps.createIndex('by_folder', 'folderId', { unique: false });
        ps.createIndex('by_updated', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        const bs = db.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
        bs.createIndex('by_project', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PRESETS)) {
        db.createObjectStore(STORE_PRESETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open local project database.'));
    };
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

function originalBlobKey(projectId: string): string {
  return `${projectId}:original`;
}

function versionStemBlobKey(projectId: string, versionId: string, stemId: string): string {
  return `${projectId}:ver:${versionId}:stem:${stemId}`;
}

// --- Bit-exact 32-bit IEEE Float Planar Stereo Encoding ---
export function encodeAudioBufferToF32Blob(buffer: AudioBuffer): {
  blob: Blob;
  sampleRate: number;
  numberOfChannels: number;
  length: number;
} {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const length = buffer.length;
  const parts: BlobPart[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const channelCopy = new Float32Array(length);
    channelCopy.set(buffer.getChannelData(ch));
    parts.push(channelCopy.buffer);
  }
  return {
    blob: new Blob(parts, { type: 'application/octet-stream' }),
    sampleRate: buffer.sampleRate,
    numberOfChannels: numChannels,
    length,
  };
}

export async function decodeF32BlobToAudioBuffer(
  record: F32StemBlobRecord,
  audioCtx: BaseAudioContext
): Promise<AudioBuffer> {
  const arrayBuf = await record.blob.arrayBuffer();
  const floats = new Float32Array(arrayBuf);
  const length = record.length;
  const numChannels = Math.min(2, Math.max(1, record.numberOfChannels));
  const out = audioCtx.createBuffer(numChannels, length, record.sampleRate);
  for (let ch = 0; ch < numChannels; ch++) {
    const slice = floats.subarray(ch * length, (ch + 1) * length);
    out.copyToChannel(slice.slice(), ch);
  }
  return out;
}

async function computeProjectStorageBytes(projectId: string): Promise<number> {
  const db = await openDb();
  const tx = db.transaction(STORE_BLOBS, 'readonly');
  const idx = tx.objectStore(STORE_BLOBS).index('by_project');
  const records = (await reqToPromise(idx.getAll(projectId))) as AudioBlobRecord[];
  return records.reduce((sum, r) => sum + (r.blob?.size ?? 0), 0);
}

// --- Folder CRUD ---
export async function listFolders(): Promise<FolderRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_FOLDERS, 'readonly');
    const all = (await reqToPromise(tx.objectStore(STORE_FOLDERS).getAll())) as FolderRecord[];
    return all.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function createFolder(name: string, parentId: string | null): Promise<FolderRecord> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Folder name cannot be empty.');
  const now = Date.now();
  const folder: FolderRecord = {
    id: generateId('fld'),
    name: trimmed,
    parentId,
    createdAt: now,
    updatedAt: now,
  };
  const db = await openDb();
  const tx = db.transaction(STORE_FOLDERS, 'readwrite');
  tx.objectStore(STORE_FOLDERS).put(folder);
  await txDone(tx);
  return folder;
}

export async function renameFolder(id: string, newName: string): Promise<FolderRecord> {
  const trimmed = newName.trim();
  if (!trimmed) throw new Error('Folder name cannot be empty.');
  const db = await openDb();
  const tx = db.transaction(STORE_FOLDERS, 'readwrite');
  const store = tx.objectStore(STORE_FOLDERS);
  const existing = (await reqToPromise(store.get(id))) as FolderRecord | undefined;
  if (!existing) throw new Error('Folder not found.');
  existing.name = trimmed;
  existing.updatedAt = Date.now();
  store.put(existing);
  await txDone(tx);
  return existing;
}

export async function deleteFolder(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_FOLDERS, STORE_PROJECTS], 'readwrite');
  const folderStore = tx.objectStore(STORE_FOLDERS);
  const projectStore = tx.objectStore(STORE_PROJECTS);

  const target = (await reqToPromise(folderStore.get(id))) as FolderRecord | undefined;
  if (!target) return;
  const fallbackParent = target.parentId;

  const childFolders = (await reqToPromise(
    folderStore.index('by_parent').getAll(id)
  )) as FolderRecord[];
  for (const f of childFolders) {
    f.parentId = fallbackParent;
    f.updatedAt = Date.now();
    folderStore.put(f);
  }

  const childProjects = (await reqToPromise(
    projectStore.index('by_folder').getAll(id)
  )) as SpatialProjectRecord[];
  for (const p of childProjects) {
    p.folderId = fallbackParent;
    p.updatedAt = Date.now();
    projectStore.put(p);
  }

  folderStore.delete(id);
  await txDone(tx);
}

// --- Project CRUD ---
export async function listProjects(): Promise<SpatialProjectRecord[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const all = (await reqToPromise(tx.objectStore(STORE_PROJECTS).getAll())) as SpatialProjectRecord[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function getProject(id: string): Promise<SpatialProjectRecord | null> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_PROJECTS, 'readonly');
    const rec = (await reqToPromise(tx.objectStore(STORE_PROJECTS).get(id))) as
      | SpatialProjectRecord
      | undefined;
    return rec ?? null;
  } catch {
    return null;
  }
}

export async function createProjectFromSingleFile(params: {
  file: File;
  folderId: string | null;
  durationSec: number;
  sampleRate: number;
  bpm: number;
  activePresetId: string | null;
  room: RoomAcousticsConfig;
  initialSpatialConfigs: StemSpatialConfig[];
}): Promise<SpatialProjectRecord> {
  await requestPersistentStorage();
  const id = generateId('prj');
  const now = Date.now();
  const project: SpatialProjectRecord = {
    id,
    name: defaultProjectName(params.file.name),
    folderId: params.folderId,
    sourceType: 'single',
    fileName: params.file.name,
    durationSec: params.durationSec,
    sampleRate: params.sampleRate,
    bpm: params.bpm,
    activePresetId: params.activePresetId,
    room: { ...params.room },
    activeVersionId: 'original',
    stemVersions: {},
    spatialConfigsByVersion: {
      original: params.initialSpatialConfigs.map((s) => ({
        ...s,
        position: { ...s.position },
        motion: { ...s.motion },
      })),
    },
    storageBytes: params.file.size,
    createdAt: now,
    updatedAt: now,
  };

  const blobRec: OriginalBlobRecord = {
    key: originalBlobKey(id),
    projectId: id,
    kind: 'original',
    blob: params.file,
    fileName: params.file.name,
    mimeType: params.file.type || 'audio/octet-stream',
  };

  const db = await openDb();
  const tx = db.transaction([STORE_PROJECTS, STORE_BLOBS], 'readwrite');
  tx.objectStore(STORE_PROJECTS).put(project);
  tx.objectStore(STORE_BLOBS).put(blobRec);
  await txDone(tx);
  return project;
}

export async function createProjectFromMultiTrack(params: {
  name: string;
  folderId: string | null;
  entries: Array<{ id: string; name: string; role: StemRole; buffer: AudioBuffer }>;
  durationSec: number;
  sampleRate: number;
  bpm: number;
  activePresetId: string | null;
  room: RoomAcousticsConfig;
  initialSpatialConfigs: StemSpatialConfig[];
}): Promise<SpatialProjectRecord> {
  await requestPersistentStorage();
  const id = generateId('prj');
  const versionId = 'multitrack';
  const now = Date.now();

  const stemMeta: SavedStemEntryMeta[] = [];
  const blobRecords: F32StemBlobRecord[] = [];
  let totalBytes = 0;

  for (const e of params.entries) {
    const encoded = encodeAudioBufferToF32Blob(e.buffer);
    totalBytes += encoded.blob.size;
    stemMeta.push({ id: e.id, name: e.name, role: e.role, storageBytes: encoded.blob.size });
    blobRecords.push({
      key: versionStemBlobKey(id, versionId, e.id),
      projectId: id,
      kind: 'f32',
      versionId,
      stemId: e.id,
      ...encoded,
    });
  }

  const project: SpatialProjectRecord = {
    id,
    name: params.name.trim() || `Multi-Track (${params.entries.length} stems)`,
    folderId: params.folderId,
    sourceType: 'multitrack',
    fileName: params.name,
    durationSec: params.durationSec,
    sampleRate: params.sampleRate,
    bpm: params.bpm,
    activePresetId: params.activePresetId,
    room: { ...params.room },
    activeVersionId: versionId,
    stemVersions: {
      [versionId]: {
        versionId,
        label: `Imported Multi-Track (${params.entries.length} stems)`,
        modelId: 'multitrack',
        quality: null,
        splitLeadBacking: false,
        stems: stemMeta,
        storageBytes: totalBytes,
        createdAt: now,
        updatedAt: now,
      },
    },
    spatialConfigsByVersion: {
      [versionId]: params.initialSpatialConfigs.map((s) => ({
        ...s,
        position: { ...s.position },
        motion: { ...s.motion },
      })),
    },
    storageBytes: totalBytes,
    createdAt: now,
    updatedAt: now,
  };

  const db = await openDb();
  const tx = db.transaction([STORE_PROJECTS, STORE_BLOBS], 'readwrite');
  tx.objectStore(STORE_PROJECTS).put(project);
  const blobStore = tx.objectStore(STORE_BLOBS);
  for (const br of blobRecords) blobStore.put(br);
  await txDone(tx);
  return project;
}

export async function updateProjectMeta(
  id: string,
  patch: Partial<
    Pick<
      SpatialProjectRecord,
      | 'name'
      | 'folderId'
      | 'bpm'
      | 'activePresetId'
      | 'room'
      | 'activeVersionId'
      | 'spatialConfigsByVersion'
    >
  >
): Promise<SpatialProjectRecord | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  const store = tx.objectStore(STORE_PROJECTS);
  const existing = (await reqToPromise(store.get(id))) as SpatialProjectRecord | undefined;
  if (!existing) return null;
  const updated: SpatialProjectRecord = {
    ...existing,
    ...patch,
    updatedAt: Date.now(),
  };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_PROJECTS, STORE_BLOBS], 'readwrite');
  tx.objectStore(STORE_PROJECTS).delete(id);
  const blobStore = tx.objectStore(STORE_BLOBS);
  const keys = await reqToPromise(blobStore.index('by_project').getAllKeys(id));
  for (const k of keys) blobStore.delete(k);
  await txDone(tx);

  // Also clear any partial AI checkpoints scoped to this project
  try {
    await clearJobCheckpoints(`${id}:htdemucs_4s:balanced`);
    await clearJobCheckpoints(`${id}:htdemucs_4s:high`);
    await clearJobCheckpoints(`${id}:htdemucs_6s:balanced`);
    await clearJobCheckpoints(`${id}:htdemucs_6s:high`);
  } catch {
    // Non-fatal
  }
}

// --- Multi-Version Bit-Exact Stem Persistence ---
export async function saveProjectStemVersion(params: {
  projectId: string;
  versionId: string;
  label: string;
  modelId: SeparationModelId;
  quality: SeparationQuality;
  splitLeadBacking: boolean;
  entries: Array<{ id: string; name: string; role: StemRole; buffer: AudioBuffer }>;
  spatialConfigs: StemSpatialConfig[];
}): Promise<SpatialProjectRecord | null> {
  await requestPersistentStorage();
  const db = await openDb();
  const existing = await getProject(params.projectId);
  if (!existing) return null;

  const stemMeta: SavedStemEntryMeta[] = [];
  const newBlobs: F32StemBlobRecord[] = [];
  let versionBytes = 0;

  for (const e of params.entries) {
    const encoded = encodeAudioBufferToF32Blob(e.buffer);
    versionBytes += encoded.blob.size;
    stemMeta.push({ id: e.id, name: e.name, role: e.role, storageBytes: encoded.blob.size });
    newBlobs.push({
      key: versionStemBlobKey(params.projectId, params.versionId, e.id),
      projectId: params.projectId,
      kind: 'f32',
      versionId: params.versionId,
      stemId: e.id,
      ...encoded,
    });
  }

  // Delete old blobs belonging to the same versionId before writing replacements
  const delTx = db.transaction(STORE_BLOBS, 'readwrite');
  const blobStoreDel = delTx.objectStore(STORE_BLOBS);
  const oldBlobs = (await reqToPromise(
    blobStoreDel.index('by_project').getAll(params.projectId)
  )) as AudioBlobRecord[];
  for (const r of oldBlobs) {
    if (r.kind === 'f32' && r.versionId === params.versionId) {
      blobStoreDel.delete(r.key);
    }
  }
  for (const br of newBlobs) {
    blobStoreDel.put(br);
  }
  await txDone(delTx);

  const now = Date.now();
  const totalBytes = await computeProjectStorageBytes(params.projectId);

  const writeTx = db.transaction(STORE_PROJECTS, 'readwrite');
  const projStore = writeTx.objectStore(STORE_PROJECTS);
  const latest = (await reqToPromise(projStore.get(params.projectId))) as
    | SpatialProjectRecord
    | undefined;
  if (!latest) return null;

  latest.stemVersions = {
    ...latest.stemVersions,
    [params.versionId]: {
      versionId: params.versionId,
      label: params.label,
      modelId: params.modelId,
      quality: params.quality,
      splitLeadBacking: params.splitLeadBacking,
      stems: stemMeta,
      storageBytes: versionBytes,
      createdAt: latest.stemVersions[params.versionId]?.createdAt ?? now,
      updatedAt: now,
    },
  };
  latest.spatialConfigsByVersion = {
    ...latest.spatialConfigsByVersion,
    [params.versionId]: params.spatialConfigs.map((s) => ({
      ...s,
      position: { ...s.position },
      motion: { ...s.motion },
    })),
  };
  latest.activeVersionId = params.versionId;
  latest.storageBytes = totalBytes;
  latest.updatedAt = now;
  projStore.put(latest);
  await txDone(writeTx);
  return latest;
}

export async function loadProjectVersionAudio(
  projectId: string,
  versionId: string,
  audioCtx: BaseAudioContext
): Promise<LoadedVersionAudio | null> {
  const project = await getProject(projectId);
  if (!project) return null;

  const db = await openDb();
  const tx = db.transaction(STORE_BLOBS, 'readonly');
  const allBlobs = (await reqToPromise(
    tx.objectStore(STORE_BLOBS).index('by_project').getAll(projectId)
  )) as AudioBlobRecord[];

  const origRec = allBlobs.find((r): r is OriginalBlobRecord => r.kind === 'original') ?? null;
  let originalBuffer: AudioBuffer | null = null;
  let originalFile: File | null = null;

  if (origRec) {
    originalFile = new File([origRec.blob], origRec.fileName, {
      type: origRec.mimeType || 'audio/octet-stream',
    });
    const ab = await origRec.blob.arrayBuffer();
    originalBuffer = await audioCtx.decodeAudioData(ab.slice(0));
  }

  if (versionId === 'original') {
    if (!originalBuffer) return null;
    return {
      versionId: 'original',
      entries: [
        {
          id: `${projectId}-original`,
          name: project.name,
          role: 'full_mix',
          buffer: originalBuffer,
        },
      ],
      originalBuffer,
      originalFile,
    };
  }

  const verMeta = project.stemVersions[versionId];
  if (!verMeta) return null;

  const entries: Array<{ id: string; name: string; role: StemRole; buffer: AudioBuffer }> = [];
  for (const sMeta of verMeta.stems) {
    const rec = allBlobs.find(
      (r): r is F32StemBlobRecord =>
        r.kind === 'f32' && r.versionId === versionId && r.stemId === sMeta.id
    );
    if (!rec) continue;
    const buffer = await decodeF32BlobToAudioBuffer(rec, audioCtx);
    entries.push({ id: sMeta.id, name: sMeta.name, role: sMeta.role, buffer });
  }

  if (entries.length === 0) return null;
  return {
    versionId,
    entries,
    originalBuffer,
    originalFile,
  };
}

export async function deleteProjectStemVersion(
  projectId: string,
  versionId: string
): Promise<SpatialProjectRecord | null> {
  if (versionId === 'original') return getProject(projectId);
  const db = await openDb();
  const tx = db.transaction(STORE_BLOBS, 'readwrite');
  const blobStore = tx.objectStore(STORE_BLOBS);
  const allBlobs = (await reqToPromise(
    blobStore.index('by_project').getAll(projectId)
  )) as AudioBlobRecord[];
  for (const r of allBlobs) {
    if (r.kind === 'f32' && r.versionId === versionId) {
      blobStore.delete(r.key);
    }
  }
  await txDone(tx);

  const totalBytes = await computeProjectStorageBytes(projectId);
  const pTx = db.transaction(STORE_PROJECTS, 'readwrite');
  const projStore = pTx.objectStore(STORE_PROJECTS);
  const proj = (await reqToPromise(projStore.get(projectId))) as SpatialProjectRecord | undefined;
  if (!proj) return null;

  const nextVersions = { ...proj.stemVersions };
  delete nextVersions[versionId];
  const nextSpatial = { ...proj.spatialConfigsByVersion };
  delete nextSpatial[versionId];

  proj.stemVersions = nextVersions;
  proj.spatialConfigsByVersion = nextSpatial;
  if (proj.activeVersionId === versionId) {
    const remainingKeys = Object.keys(nextVersions);
    proj.activeVersionId =
      proj.sourceType === 'single' ? 'original' : (remainingKeys[0] ?? 'original');
  }
  proj.storageBytes = totalBytes;
  proj.updatedAt = Date.now();
  projStore.put(proj);
  await txDone(pTx);
  return proj;
}

export async function getLibraryStorageStats(): Promise<LibraryStorageStats> {
  const [projects, folders] = await Promise.all([listProjects(), listFolders()]);
  const totalBytes = projects.reduce((sum, p) => sum + (p.storageBytes || 0), 0);
  const separatedCount = projects.filter((p) => Object.keys(p.stemVersions).length > 0).length;
  let quotaBytes: number | null = null;
  let usageBytes: number | null = null;
  let persisted = false;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) {
      quotaBytes = est.quota ?? null;
      usageBytes = est.usage ?? null;
    }
    persisted = Boolean(await navigator.storage?.persisted?.());
  } catch {
    // Ignore
  }
  return {
    projectCount: projects.length,
    separatedCount,
    folderCount: folders.length,
    totalBytes,
    quotaBytes,
    usageBytes,
    persisted,
  };
}

// --- Custom Presets & Last Open Session ---
export async function saveCustomPreset(preset: SpatialPreset): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_PRESETS, 'readwrite');
  tx.objectStore(STORE_PRESETS).put(preset);
  await txDone(tx);
}

export async function loadCustomPresets(): Promise<SpatialPreset[]> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_PRESETS, 'readonly');
    return ((await reqToPromise(tx.objectStore(STORE_PRESETS).getAll())) as SpatialPreset[]) ?? [];
  } catch {
    return [];
  }
}

export async function saveLastOpenProjectId(projectId: string | null): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_STATE, 'readwrite');
    if (projectId) {
      tx.objectStore(STORE_STATE).put({ key: 'lastOpenProjectId', value: projectId });
    } else {
      tx.objectStore(STORE_STATE).delete('lastOpenProjectId');
    }
    await txDone(tx);
  } catch {
    // Non-fatal
  }
}

export async function getLastOpenProjectId(): Promise<string | null> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_STATE, 'readonly');
    const rec = (await reqToPromise(tx.objectStore(STORE_STATE).get('lastOpenProjectId'))) as
      | { value?: string }
      | undefined;
    return rec?.value ?? null;
  } catch {
    return null;
  }
}
