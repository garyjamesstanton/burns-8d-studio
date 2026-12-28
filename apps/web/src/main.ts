import './style.css';
import {
  cartesianToSpherical,
  createDefaultMotion,
  createDefaultRoomAcoustics,
  parsePresetJson,
  serializePreset,
  sphericalToCartesian,
  STEM_ROLE_COLORS,
  STEM_ROLE_LABELS,
  type ExportFormat,
  type MotionType,
  type RoomAcousticsConfig,
  type RoomPresetId,
  type SeparationModelId,
  type SeparationQuality,
  type SpatialPreset,
  type StemRole,
  type StemSpatialConfig,
  type Vec3,
} from '@burns-8d/core';
import {
  applyPresetToStems,
  BUILTIN_PRESETS,
  insertKeyframe,
  simplifyKeyframes,
} from '@burns-8d/trajectories';
import {
  BinauralAudioEngine,
  buildSpatialExportFilename,
  createDemoStemBuffers,
  exportSpatialAudio,
  ROOM_IR_PROFILES,
  ROOM_PRESET_LIST,
} from '@burns-8d/binaural-engine';
import {
  clearModelCache,
  getCachedModelsSummary,
  importMultiTrackFiles,
  SEPARATION_MODELS,
  SeparationAbortedError,
  StemSeparator,
} from '@burns-8d/stem-separator';
import { SoundstageCanvas } from '@burns-8d/soundstage-ui';
import {
  createFolder,
  createProjectFromMultiTrack,
  createProjectFromSingleFile,
  deleteFolder,
  deleteProject,
  deleteProjectStemVersion,
  formatBytes,
  getLastOpenProjectId,
  getLibraryStorageStats,
  getProject,
  listFolders,
  listProjects,
  loadCustomPresets,
  loadProjectVersionAudio,
  renameFolder,
  saveCustomPreset,
  saveLastOpenProjectId,
  saveProjectStemVersion,
  updateProjectMeta,
  type FolderRecord,
  type SpatialProjectRecord,
} from './storage';

// --- App State ---
let projectTitle = 'No Track Loaded';
let currentProject: SpatialProjectRecord | null = null;
let activeVersionId = 'original';
let folders: FolderRecord[] = [];
let projects: SpatialProjectRecord[] = [];
let currentFolderId: string | null = null;
let librarySearchQuery = '';
let saveDebounceTimer: number | null = null;

let bpm = 120;
let room: RoomAcousticsConfig = createDefaultRoomAcoustics();
let stems: StemSpatialConfig[] = [];
let buffers = new Map<string, AudioBuffer>();
let fullMixSourceBuffer: AudioBuffer | null = null;
let selectedStemId: string | null = null;
let activePresetId: string | null = BUILTIN_PRESETS[1].id; // Default to Pentatonix Vocal Circle
let customPresets: SpatialPreset[] = [];
let currentTimeSec = 0;
let isRecordingAuto = false;
let livePositions: Record<string, Vec3> = {};
let waveformPeaks: number[] = [];

let aiAbortController: AbortController | null = null;
let isAiRunning = false;
let isAiPaused = false;
const separator = new StemSeparator();

// --- DOM Helper ---
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  projectTitle: $('projectTitle'),
  saveStatus: $('saveStatus'),
  btnOpenLibrary: $<HTMLButtonElement>('btnOpenLibrary'),
  libraryCountBadge: $('libraryCountBadge'),
  inputTrack: $<HTMLInputElement>('inputTrack'),
  inputStems: $<HTMLInputElement>('inputStems'),
  btnLoadDemo: $<HTMLButtonElement>('btnLoadDemo'),
  btnStop: $<HTMLButtonElement>('btnStop'),
  btnPlayPause: $<HTMLButtonElement>('btnPlayPause'),
  btnLoop: $<HTMLButtonElement>('btnLoop'),
  timeReadout: $('timeReadout'),
  btnBypass: $<HTMLButtonElement>('btnBypass'),
  bypassLabel: $('bypassLabel'),
  btnRecordAuto: $<HTMLButtonElement>('btnRecordAuto'),
  btnOpenExport: $<HTMLButtonElement>('btnOpenExport'),

  presetList: $('presetList'),
  btnSavePreset: $<HTMLButtonElement>('btnSavePreset'),
  btnExportPreset: $<HTMLButtonElement>('btnExportPreset'),
  inputPresetJson: $<HTMLInputElement>('inputPresetJson'),

  selectAiModel: $<HTMLSelectElement>('selectAiModel'),
  selectAiQuality: $<HTMLSelectElement>('selectAiQuality'),
  chkSplitLeadBacking: $<HTMLInputElement>('chkSplitLeadBacking'),
  btnRunAi: $<HTMLButtonElement>('btnRunAi'),
  btnPauseAi: $<HTMLButtonElement>('btnPauseAi'),
  btnStopAi: $<HTMLButtonElement>('btnStopAi'),
  aiProgressBox: $('aiProgressBox'),
  aiStatusMsg: $('aiStatusMsg'),
  aiPercent: $('aiPercent'),
  aiProgressFill: $('aiProgressFill'),
  aiProgressDetail: $('aiProgressDetail'),
  savedStemsCount: $('savedStemsCount'),
  savedStemsList: $('savedStemsList'),
  cacheStatusText: $('cacheStatusText'),
  btnClearCache: $<HTMLButtonElement>('btnClearCache'),

  libraryModal: $('libraryModal'),
  btnCloseLibrary: $<HTMLButtonElement>('btnCloseLibrary'),
  inputLibrarySearch: $<HTMLInputElement>('inputLibrarySearch'),
  btnNewFolder: $<HTMLButtonElement>('btnNewFolder'),
  libraryBreadcrumbs: $('libraryBreadcrumbs'),
  libraryFolders: $('libraryFolders'),
  libraryProjects: $('libraryProjects'),
  libraryStorageText: $('libraryStorageText'),
  inputLibTrack: $<HTMLInputElement>('inputLibTrack'),
  inputLibStems: $<HTMLInputElement>('inputLibStems'),

  selectRoomPreset: $<HTMLSelectElement>('selectRoomPreset'),
  roomPresetDesc: $('roomPresetDesc'),
  rangeWetMix: $<HTMLInputElement>('rangeWetMix'),
  valWetMix: $('valWetMix'),
  rangeEarlyMix: $<HTMLInputElement>('rangeEarlyMix'),
  valEarlyMix: $('valEarlyMix'),
  rangeRoomSize: $<HTMLInputElement>('rangeRoomSize'),
  valRoomSize: $('valRoomSize'),
  rangeBassHz: $<HTMLInputElement>('rangeBassHz'),
  valBassHz: $('valBassHz'),
  chkAirAbsorption: $<HTMLInputElement>('chkAirAbsorption'),
  rangeBpm: $<HTMLInputElement>('rangeBpm'),
  valBpm: $('valBpm'),

  btnViewPolar: $<HTMLButtonElement>('btnViewPolar'),
  btnViewDome: $<HTMLButtonElement>('btnViewDome'),
  btnToolSelect: $<HTMLButtonElement>('btnToolSelect'),
  btnToolDraw: $<HTMLButtonElement>('btnToolDraw'),
  btnResetTrails: $<HTMLButtonElement>('btnResetTrails'),
  soundstageMount: $('soundstageMount'),
  timelineCanvas: $<HTMLCanvasElement>('timelineCanvas'),
  timelineStemLabel: $('timelineStemLabel'),
  keyframeCountBadge: $('keyframeCountBadge'),
  btnSimplifyAuto: $<HTMLButtonElement>('btnSimplifyAuto'),
  btnClearAuto: $<HTMLButtonElement>('btnClearAuto'),

  stemList: $('stemList'),
  stemCountBadge: $('stemCountBadge'),
  inspRoleBadge: $('inspRoleBadge'),
  inspEmpty: $('inspEmpty'),
  inspControls: $('inspControls'),
  selectMotionType: $<HTMLSelectElement>('selectMotionType'),
  selectDirection: $<HTMLSelectElement>('selectDirection'),
  chkSyncBpm: $<HTMLInputElement>('chkSyncBpm'),
  rowSpeedHz: $('rowSpeedHz'),
  rangeSpeedHz: $<HTMLInputElement>('rangeSpeedHz'),
  valSpeedHz: $('valSpeedHz'),
  rowBarsPerCycle: $('rowBarsPerCycle'),
  rangeBarsPerCycle: $<HTMLInputElement>('rangeBarsPerCycle'),
  valBarsPerCycle: $('valBarsPerCycle'),
  rangeRadius: $<HTMLInputElement>('rangeRadius'),
  valRadius: $('valRadius'),
  rangeElevation: $<HTMLInputElement>('rangeElevation'),
  valElevation: $('valElevation'),
  rangeSpread: $<HTMLInputElement>('rangeSpread'),
  valSpread: $('valSpread'),
  rangeTilt: $<HTMLInputElement>('rangeTilt'),
  valTilt: $('valTilt'),
  chkBassAnchor: $<HTMLInputElement>('chkBassAnchor'),

  exportModal: $('exportModal'),
  btnCloseExport: $<HTMLButtonElement>('btnCloseExport'),
  btnCancelExport: $<HTMLButtonElement>('btnCancelExport'),
  btnStartExport: $<HTMLButtonElement>('btnStartExport'),
  exportProgressBox: $('exportProgressBox'),
  exportStatusMsg: $('exportStatusMsg'),
  exportPercent: $('exportPercent'),
  exportProgressFill: $('exportProgressFill'),
  toast: $('toast'),
};

let toastTimer: number | null = null;
function showToast(msg: string, ms = 3200): void {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    els.toast.hidden = true;
  }, ms);
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

function getAllPresets(): SpatialPreset[] {
  return [...BUILTIN_PRESETS, ...customPresets];
}

function getSelectedStem(): StemSpatialConfig | undefined {
  return stems.find((s) => s.id === selectedStemId);
}

// --- Engine & Soundstage ---
const engine = new BinauralAudioEngine(room, {
  onTimeUpdate: (timeSec, playing) => {
    currentTimeSec = timeSec;
    els.btnPlayPause.textContent = playing ? '❚❚' : '▶';
    els.timeReadout.textContent = `${formatTime(timeSec)} / ${formatTime(engine.getDuration())}`;
    renderTimeline();
    updateMixerMeters();
  },
  onStemPositions: (positions) => {
    livePositions = positions;
    soundstage.setState({
      stems,
      selectedStemId,
      livePositions,
      liveLevels: engine.getStemLevels(),
      currentTimeSec,
      bpm,
    });
  },
  onEnded: () => {
    els.btnPlayPause.textContent = '▶';
  },
});

const soundstage = new SoundstageCanvas(els.soundstageMount, {
  onStemSelect: (id) => {
    selectedStemId = id;
    renderStemList();
    renderInspector();
    renderTimeline();
    pushStageState();
  },
  onStemMove: (id, pos, isFinal) => {
    const stem = stems.find((s) => s.id === id);
    if (!stem) return;
    stem.position = { ...pos };

    if (isRecordingAuto && engine.getIsPlaying()) {
      stem.motion.type = 'automation';
      stem.automation = insertKeyframe(stem.automation, { time: currentTimeSec, position: pos }, 0.04);
      if (isFinal) {
        stem.automation = simplifyKeyframes(stem.automation, 0.06);
        showToast(`Recorded ${stem.automation.length} automation keyframes for ${stem.name}`);
      }
    } else if (stem.motion.type !== 'static') {
      stem.motion.type = 'static';
    }

    const sph = cartesianToSpherical(pos);
    stem.motion.radius = Math.max(0.4, Math.min(5.0, sph.radius));
    stem.motion.elevationDeg = Math.round(sph.elevationDeg);

    livePositions[id] = { ...pos };
    engine.updateStemConfig(stem);
    renderInspector();
    renderTimeline();
    pushStageState();
    if (isFinal) persistManifest();
  },
  onStemElevation: (id, elevationDeg) => {
    const stem = stems.find((s) => s.id === id);
    if (!stem) return;
    stem.motion.elevationDeg = Math.round(elevationDeg);
    const sph = cartesianToSpherical(stem.position);
    stem.position = sphericalToCartesian({
      azimuthDeg: sph.azimuthDeg,
      elevationDeg,
      radius: Math.max(0.4, sph.radius),
    });
    engine.updateStemConfig(stem);
    renderInspector();
    pushStageState();
    persistManifest();
  },
  onCustomPathDrawn: (id, points) => {
    const stem = stems.find((s) => s.id === id);
    if (!stem) return;
    stem.customPath = {
      points,
      closed: true,
      durationSec: Math.max(4, Math.min(20, points.length * 0.45)),
      reverse: false,
    };
    stem.motion.type = 'customPath';
    soundstage.setToolMode('select');
    els.btnToolSelect.classList.add('active');
    els.btnToolDraw.classList.remove('active');
    engine.updateStemConfig(stem);
    renderInspector();
    pushStageState();
    persistManifest();
    showToast(`Custom path saved (${points.length} points) for ${stem.name}`);
  },
});

function pushStageState(): void {
  soundstage.setState({
    stems,
    selectedStemId,
    livePositions,
    liveLevels: engine.getStemLevels(),
    currentTimeSec,
    bpm,
  });
}

function setSaveStatus(text: string | null): void {
  if (!text) {
    els.saveStatus.hidden = true;
    return;
  }
  els.saveStatus.textContent = text;
  els.saveStatus.hidden = false;
}

function persistManifest(): void {
  if (!currentProject) return;
  const projectId = currentProject.id;
  setSaveStatus('Saving…');
  if (saveDebounceTimer !== null) window.clearTimeout(saveDebounceTimer);
  saveDebounceTimer = window.setTimeout(() => {
    void (async () => {
      try {
        const latest = await getProject(projectId);
        if (!latest) return;
        const nextSpatial = {
          ...latest.spatialConfigsByVersion,
          [activeVersionId]: stems.map((s) => ({
            ...s,
            position: { ...s.position },
            motion: { ...s.motion },
          })),
        };
        const updated = await updateProjectMeta(projectId, {
          bpm,
          activePresetId,
          room: { ...room },
          activeVersionId,
          spatialConfigsByVersion: nextSpatial,
        });
        if (updated && currentProject?.id === projectId) {
          currentProject = updated;
          setSaveStatus('Saved locally');
        }
      } catch (err) {
        console.warn('Auto-save failed:', err);
        setSaveStatus('Save failed');
      }
    })();
  }, 400);
}

async function refreshLibraryData(): Promise<void> {
  const [f, p, stats] = await Promise.all([
    listFolders(),
    listProjects(),
    getLibraryStorageStats(),
  ]);
  folders = f;
  projects = p;
  els.libraryCountBadge.textContent = String(projects.length);
  const persistLabel = stats.persisted ? 'Persistent storage active' : 'Browser local storage';
  const quotaPart =
    stats.quotaBytes && stats.quotaBytes > 0
      ? ` • ${formatBytes(stats.usageBytes ?? stats.totalBytes)} / ${formatBytes(stats.quotaBytes)}`
      : '';
  els.libraryStorageText.textContent = `${stats.projectCount} project${stats.projectCount === 1 ? '' : 's'} (${stats.separatedCount} with AI stems) • Library: ${formatBytes(stats.totalBytes)}${quotaPart} • ${persistLabel}`;
  if (!els.libraryModal.hidden) {
    renderLibraryModal();
  }
}

function getFolderBreadcrumbChain(folderId: string | null): FolderRecord[] {
  const chain: FolderRecord[] = [];
  let cursor = folderId;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const f = folders.find((item) => item.id === cursor);
    if (!f) break;
    chain.unshift(f);
    cursor = f.parentId;
  }
  return chain;
}

function renderLibraryModal(): void {
  // Breadcrumbs
  els.libraryBreadcrumbs.innerHTML = '';
  const rootBtn = document.createElement('button');
  rootBtn.type = 'button';
  rootBtn.className = `crumb-btn ${currentFolderId === null ? 'current' : ''}`;
  rootBtn.textContent = 'All Projects';
  rootBtn.addEventListener('click', () => {
    currentFolderId = null;
    renderLibraryModal();
  });
  els.libraryBreadcrumbs.appendChild(rootBtn);

  const chain = getFolderBreadcrumbChain(currentFolderId);
  for (const fld of chain) {
    const sep = document.createElement('span');
    sep.textContent = '/';
    els.libraryBreadcrumbs.appendChild(sep);

    const b = document.createElement('button');
    b.type = 'button';
    b.className = `crumb-btn ${fld.id === currentFolderId ? 'current' : ''}`;
    b.textContent = fld.name;
    b.addEventListener('click', () => {
      currentFolderId = fld.id;
      renderLibraryModal();
    });
    els.libraryBreadcrumbs.appendChild(b);
  }

  const q = librarySearchQuery.trim().toLowerCase();
  const visibleFolders = folders.filter((f) =>
    q ? f.name.toLowerCase().includes(q) : f.parentId === currentFolderId
  );
  const visibleProjects = projects.filter((p) =>
    q
      ? p.name.toLowerCase().includes(q) || p.fileName.toLowerCase().includes(q)
      : p.folderId === currentFolderId
  );

  // Folders list
  els.libraryFolders.innerHTML = '';
  for (const fld of visibleFolders) {
    const count = projects.filter((p) => p.folderId === fld.id).length;
    const row = document.createElement('div');
    row.className = 'folder-row';
    row.innerHTML = `
      <div class="folder-info">
        <div class="folder-name">📁 ${escapeHtml(fld.name)}</div>
        <div class="project-meta">${count} project${count === 1 ? '' : 's'}</div>
      </div>
      <div class="mini-actions">
        <button type="button" class="mini-btn" data-act="open">Open</button>
        <button type="button" class="mini-btn" data-act="rename">Rename</button>
        <button type="button" class="mini-btn danger-btn" data-act="delete">Delete</button>
      </div>
    `;
    const openFn = () => {
      currentFolderId = fld.id;
      librarySearchQuery = '';
      els.inputLibrarySearch.value = '';
      renderLibraryModal();
    };
    row.querySelector('.folder-info')?.addEventListener('click', openFn);
    row.querySelector('[data-act="open"]')?.addEventListener('click', openFn);
    row.querySelector('[data-act="rename"]')?.addEventListener('click', async () => {
      const next = window.prompt('Rename folder:', fld.name);
      if (!next?.trim()) return;
      await renameFolder(fld.id, next);
      await refreshLibraryData();
    });
    row.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
      if (!window.confirm(`Delete folder "${fld.name}"? Its projects will move up one level.`)) return;
      await deleteFolder(fld.id);
      if (currentFolderId === fld.id) currentFolderId = fld.parentId;
      await refreshLibraryData();
    });
    els.libraryFolders.appendChild(row);
  }

  // Projects list
  els.libraryProjects.innerHTML = '';
  if (visibleFolders.length === 0 && visibleProjects.length === 0) {
    els.libraryProjects.innerHTML = `<div class="empty-state">${
      q
        ? 'No matching projects or folders.'
        : 'No saved projects in this folder yet. Click <strong>New Track</strong> or <strong>Import Stems</strong> below.'
    }</div>`;
    return;
  }

  for (const proj of visibleProjects) {
    const versionKeys = Object.keys(proj.stemVersions);
    const activeMeta = proj.stemVersions[proj.activeVersionId];
    const badgeLabel = activeMeta
      ? `${activeMeta.stems.length} Stems • ${activeMeta.modelId === 'multitrack' ? 'Multi-Track' : activeMeta.modelId ?? 'AI'}`
      : versionKeys.length > 0
        ? `${versionKeys.length} AI version${versionKeys.length === 1 ? '' : 's'} saved`
        : 'Original Stereo';

    const card = document.createElement('div');
    card.className = `project-card ${currentProject?.id === proj.id ? 'active' : ''}`;
    card.innerHTML = `
      <div class="project-info">
        <div class="project-name">${escapeHtml(proj.name)}</div>
        <div class="project-meta">
          <span class="badge ${activeMeta ? '' : 'subtle'}">${escapeHtml(badgeLabel)}</span>
          <span>${formatTime(proj.durationSec)}</span>
          <span>${formatBytes(proj.storageBytes)}</span>
        </div>
      </div>
      <div class="mini-actions">
        <button type="button" class="mini-btn" data-act="open">${currentProject?.id === proj.id ? 'Loaded' : 'Open'}</button>
        <button type="button" class="mini-btn" data-act="rename">Rename</button>
        <button type="button" class="mini-btn" data-act="move">Move</button>
        <button type="button" class="mini-btn danger-btn" data-act="delete">Delete</button>
      </div>
    `;
    const openFn = () => {
      void openProjectById(proj.id);
      els.libraryModal.hidden = true;
    };
    card.querySelector('.project-info')?.addEventListener('click', openFn);
    card.querySelector('[data-act="open"]')?.addEventListener('click', openFn);
    card.querySelector('[data-act="rename"]')?.addEventListener('click', async () => {
      const next = window.prompt('Rename project:', proj.name);
      if (!next?.trim()) return;
      const updated = await updateProjectMeta(proj.id, { name: next.trim() });
      if (updated && currentProject?.id === proj.id) {
        currentProject = updated;
        projectTitle = updated.name;
        els.projectTitle.textContent = projectTitle;
      }
      await refreshLibraryData();
    });
    card.querySelector('[data-act="move"]')?.addEventListener('click', async () => {
      const options = ['0: All Projects (Root)', ...folders.map((f, i) => `${i + 1}: ${f.name}`)].join('\n');
      const choice = window.prompt(`Move "${proj.name}" to folder number:\n${options}`, '0');
      if (choice === null) return;
      const idx = parseInt(choice.trim(), 10);
      const targetFolderId = idx > 0 && idx <= folders.length ? folders[idx - 1].id : null;
      const updated = await updateProjectMeta(proj.id, { folderId: targetFolderId });
      if (updated && currentProject?.id === proj.id) currentProject = updated;
      await refreshLibraryData();
    });
    card.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
      if (!window.confirm(`Delete "${proj.name}" and all its saved AI stems from this device?`)) return;
      await deleteProject(proj.id);
      if (currentProject?.id === proj.id) {
        currentProject = null;
        await saveLastOpenProjectId(null);
        setSaveStatus(null);
      }
      await refreshLibraryData();
      renderSavedStemsList();
    });
    els.libraryProjects.appendChild(card);
  }
}

function renderSavedStemsList(): void {
  if (!currentProject) {
    els.savedStemsCount.textContent = '0 saved';
    els.savedStemsList.innerHTML = `<div class="helper-copy">Load a track or import stems to save audio &amp; separated 32-bit float stems locally.</div>`;
    return;
  }

  const versions = Object.values(currentProject.stemVersions).sort((a, b) => b.updatedAt - a.updatedAt);
  const totalCount = versions.length + (currentProject.sourceType === 'single' ? 1 : 0);
  els.savedStemsCount.textContent = `${versions.length} AI / multi`;
  els.savedStemsList.innerHTML = '';

  if (totalCount === 0) {
    els.savedStemsList.innerHTML = `<div class="helper-copy">No stems saved yet.</div>`;
    return;
  }

  if (currentProject.sourceType === 'single') {
    const isActive = activeVersionId === 'original';
    const card = document.createElement('div');
    card.className = `saved-stem-card ${isActive ? 'active' : ''}`;
    card.innerHTML = `
      <div class="saved-stem-meta">
        <div class="saved-stem-title">Original Stereo Mix</div>
        <div class="saved-stem-sub">Untouched source file</div>
      </div>
      <div class="mini-actions">
        <button type="button" class="mini-btn" data-act="switch" ${isActive ? 'disabled' : ''}>${isActive ? 'Active' : 'Use'}</button>
      </div>
    `;
    card.querySelector('[data-act="switch"]')?.addEventListener('click', () => {
      void switchStemVersion('original');
    });
    els.savedStemsList.appendChild(card);
  }

  for (const ver of versions) {
    const isActive = activeVersionId === ver.versionId;
    const card = document.createElement('div');
    card.className = `saved-stem-card ${isActive ? 'active' : ''}`;
    const qLabel = ver.quality === 'high' ? 'High 50%' : ver.quality === 'balanced' ? 'Balanced' : '';
    const subParts = [`${ver.stems.length} stems`, formatBytes(ver.storageBytes)];
    if (qLabel) subParts.push(qLabel);
    card.innerHTML = `
      <div class="saved-stem-meta">
        <div class="saved-stem-title">${escapeHtml(ver.label)}</div>
        <div class="saved-stem-sub">${escapeHtml(subParts.join(' • '))}</div>
      </div>
      <div class="mini-actions">
        <button type="button" class="mini-btn" data-act="switch" ${isActive ? 'disabled' : ''}>${isActive ? 'Active' : 'Use'}</button>
        <button type="button" class="mini-btn danger-btn" data-act="delete" title="Delete stem version">×</button>
      </div>
    `;
    card.querySelector('[data-act="switch"]')?.addEventListener('click', () => {
      void switchStemVersion(ver.versionId);
    });
    card.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
      if (!currentProject) return;
      if (!window.confirm(`Delete saved stems "${ver.label}"?`)) return;
      const updated = await deleteProjectStemVersion(currentProject.id, ver.versionId);
      if (updated) {
        currentProject = updated;
        if (activeVersionId === ver.versionId) {
          await switchStemVersion(updated.activeVersionId);
        } else {
          renderSavedStemsList();
        }
        await refreshLibraryData();
      }
    });
    els.savedStemsList.appendChild(card);
  }
}

async function openProjectById(projectId: string, overrideVersionId?: string): Promise<boolean> {
  const proj = await getProject(projectId);
  if (!proj) return false;
  const targetVer = overrideVersionId ?? proj.activeVersionId;
  const ctx = engine.getAudioContext();
  const loaded = await loadProjectVersionAudio(proj.id, targetVer, ctx);
  if (!loaded) {
    showToast(`Could not load audio for "${proj.name}".`);
    return false;
  }

  currentProject = proj;
  activeVersionId = loaded.versionId;
  projectTitle = proj.name;
  bpm = proj.bpm;
  room = { ...proj.room };
  activePresetId = proj.activePresetId;
  fullMixSourceBuffer = loaded.originalBuffer ?? loaded.entries[0]?.buffer ?? null;

  const savedConfigs = proj.spatialConfigsByVersion[loaded.versionId];
  loadStemSet(proj.name, loaded.entries, proj.bpm, savedConfigs, proj.room, false);
  await saveLastOpenProjectId(proj.id);
  setSaveStatus('Saved locally');
  renderSavedStemsList();
  await refreshLibraryData();
  showToast(`Loaded "${proj.name}" (${loaded.entries.length} ${loaded.entries.length === 1 ? 'track' : 'stems'}).`);
  return true;
}

async function switchStemVersion(versionId: string): Promise<void> {
  if (!currentProject) return;
  const prevTime = engine.getCurrentTime();
  const wasPlaying = engine.getIsPlaying();
  const ok = await openProjectById(currentProject.id, versionId);
  if (ok) {
    await updateProjectMeta(currentProject.id, { activeVersionId: versionId });
    engine.seek(Math.min(prevTime, engine.getDuration()));
    if (wasPlaying) await engine.play();
  }
}

async function handleSingleTrackFile(file: File): Promise<void> {
  try {
    const ctx = engine.getAudioContext();
    const imported = await importMultiTrackFiles([file], ctx);
    if (imported.length === 0) return;

    fullMixSourceBuffer = imported[0].buffer;
    const basePreset = getAllPresets().find((p) => p.id === activePresetId) ?? BUILTIN_PRESETS[0];
    const initConfigs = buildInitialSpatialConfigs(imported, basePreset);

    const saved = await createProjectFromSingleFile({
      file,
      folderId: currentFolderId,
      durationSec: imported[0].buffer.duration,
      sampleRate: imported[0].buffer.sampleRate,
      bpm,
      activePresetId: basePreset.id,
      room: { ...basePreset.room },
      initialSpatialConfigs: initConfigs,
    });

    currentProject = saved;
    activeVersionId = 'original';
    await saveLastOpenProjectId(saved.id);
    loadStemSet(saved.name, imported, bpm, initConfigs, basePreset.room, false);
    setSaveStatus('Saved locally');
    renderSavedStemsList();
    await refreshLibraryData();
    showToast(`Saved "${saved.name}" locally. Open AI Stems to isolate instruments!`);
  } catch (err) {
    showToast(`Failed to decode audio: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function handleMultiTrackFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  try {
    const ctx = engine.getAudioContext();
    const imported = await importMultiTrackFiles(files, ctx);
    if (imported.length === 0) return;

    fullMixSourceBuffer = imported[0].buffer;
    const maxDur = Math.max(...imported.map((e) => e.buffer.duration));
    const basePreset = getAllPresets().find((p) => p.id === activePresetId) ?? BUILTIN_PRESETS[0];
    const initConfigs = buildInitialSpatialConfigs(imported, basePreset);

    const saved = await createProjectFromMultiTrack({
      name: `Multi-Track (${imported.length} stems)`,
      folderId: currentFolderId,
      entries: imported,
      durationSec: maxDur,
      sampleRate: imported[0].buffer.sampleRate,
      bpm,
      activePresetId: basePreset.id,
      room: { ...basePreset.room },
      initialSpatialConfigs: initConfigs,
    });

    currentProject = saved;
    activeVersionId = 'multitrack';
    await saveLastOpenProjectId(saved.id);
    loadStemSet(saved.name, imported, bpm, initConfigs, basePreset.room, false);
    setSaveStatus('Saved locally');
    renderSavedStemsList();
    await refreshLibraryData();
    showToast(`Saved ${imported.length} stems locally in 32-bit float.`);
  } catch (err) {
    showToast(`Failed to import stems: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// --- Waveform & Timeline Rendering ---
function computeWaveformPeaks(targetBins = 240): number[] {
  const firstBuf = fullMixSourceBuffer ?? buffers.values().next().value;
  if (!firstBuf) return [];
  const ch0 = firstBuf.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(ch0.length / targetBins));
  const peaks: number[] = [];
  let maxPeak = 0.001;
  for (let i = 0; i < targetBins; i++) {
    const start = i * blockSize;
    const end = Math.min(ch0.length, start + blockSize);
    let p = 0;
    for (let j = start; j < end; j += Math.max(1, Math.floor(blockSize / 64))) {
      const a = Math.abs(ch0[j]);
      if (a > p) p = a;
    }
    peaks.push(p);
    if (p > maxPeak) maxPeak = p;
  }
  return peaks.map((p) => p / maxPeak);
}

function renderTimeline(): void {
  const canvas = els.timelineCanvas;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 600;
  const h = canvas.clientHeight || 54;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  // Waveform bars
  if (waveformPeaks.length > 0) {
    const barW = w / waveformPeaks.length;
    const midY = h / 2;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
    for (let i = 0; i < waveformPeaks.length; i++) {
      const amp = waveformPeaks[i] * (h * 0.42);
      ctx.fillRect(i * barW, midY - amp, Math.max(1, barW - 1), amp * 2);
    }
  } else {
    ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Load a track or try the 5-stem demo to scrub the waveform', w / 2, h / 2 + 4);
  }

  const dur = engine.getDuration();
  const sel = getSelectedStem();
  els.timelineStemLabel.textContent = sel ? sel.name : 'No stem';
  els.keyframeCountBadge.textContent = `${sel?.automation.length ?? 0} keyframes`;

  // Keyframe dots for selected stem
  if (sel && dur > 0 && sel.automation.length > 0) {
    ctx.fillStyle = sel.color;
    for (const kf of sel.automation) {
      const kx = (kf.time / dur) * w;
      ctx.beginPath();
      ctx.arc(kx, h - 8, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Playhead line
  if (dur > 0) {
    const px = Math.max(0, Math.min(w, (currentTimeSec / dur) * w));
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }

  ctx.restore();
}

// --- Rendering Panels ---
function renderPresetList(): void {
  const list = getAllPresets();
  els.presetList.innerHTML = '';
  for (const preset of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-card ${preset.id === activePresetId ? 'active' : ''}`;
    btn.innerHTML = `
      <div class="preset-title">
        <span>${escapeHtml(preset.name)}</span>
        <span class="badge subtle">${escapeHtml(preset.category)}</span>
      </div>
      <div class="preset-desc">${escapeHtml(preset.description)}</div>
    `;
    btn.addEventListener('click', () => applyPreset(preset));
    els.presetList.appendChild(btn);
  }
}

function renderRoomControls(): void {
  if (els.selectRoomPreset.options.length === 0) {
    for (const p of ROOM_PRESET_LIST) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      els.selectRoomPreset.appendChild(opt);
    }
  }
  els.selectRoomPreset.value = room.preset;
  els.roomPresetDesc.textContent = ROOM_IR_PROFILES[room.preset]?.description ?? '';
  els.rangeWetMix.value = String(Math.round(room.wetMix * 100));
  els.valWetMix.textContent = `${Math.round(room.wetMix * 100)}%`;
  els.rangeEarlyMix.value = String(Math.round(room.earlyReflectionsMix * 100));
  els.valEarlyMix.textContent = `${Math.round(room.earlyReflectionsMix * 100)}%`;
  els.rangeRoomSize.value = String(Math.round(room.roomSize * 100));
  els.valRoomSize.textContent = `${room.roomSize.toFixed(2)}×`;
  els.rangeBassHz.value = String(Math.round(room.bassAnchorHz));
  els.valBassHz.textContent = `${Math.round(room.bassAnchorHz)} Hz`;
  els.chkAirAbsorption.checked = room.airAbsorption;
  els.rangeBpm.value = String(Math.round(bpm));
  els.valBpm.textContent = `${Math.round(bpm)} BPM`;
}

function renderStemList(): void {
  els.stemCountBadge.textContent = `${stems.length} ${stems.length === 1 ? 'stem' : 'stems'}`;
  if (stems.length === 0) {
    els.stemList.innerHTML = `<div class="empty-state">Load a track, import multi-stems, or click <strong>Try 5-Stem Demo</strong> to start spatializing.</div>`;
    return;
  }
  els.stemList.innerHTML = '';
  for (const stem of stems) {
    const row = document.createElement('div');
    row.className = `stem-row ${stem.id === selectedStemId ? 'selected' : ''}`;
    row.dataset.stemId = stem.id;
    row.innerHTML = `
      <div class="stem-row-top">
        <span class="swatch" style="background:${stem.color}"></span>
        <span class="stem-name">${escapeHtml(stem.name)}</span>
        <button type="button" class="ms-btn ${stem.muted ? 'active-mute' : ''}" data-action="mute" title="Mute">M</button>
        <button type="button" class="ms-btn ${stem.solo ? 'active-solo' : ''}" data-action="solo" title="Solo">S</button>
      </div>
      <div class="meter-track"><div class="meter-fill" id="meter-${stem.id}" style="background:${stem.color}"></div></div>
      <input type="range" min="0" max="150" value="${Math.round(stem.gain * 100)}" data-action="gain" aria-label="${escapeHtml(stem.name)} Volume" />
    `;
    row.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.dataset.action === 'mute') {
        e.stopPropagation();
        stem.muted = !stem.muted;
        engine.updateStemConfig(stem);
        renderStemList();
        pushStageState();
        return;
      }
      if (target.dataset.action === 'solo') {
        e.stopPropagation();
        stem.solo = !stem.solo;
        engine.updateStemConfig(stem);
        renderStemList();
        pushStageState();
        return;
      }
      selectedStemId = stem.id;
      renderStemList();
      renderInspector();
      renderTimeline();
      pushStageState();
    });
    const slider = row.querySelector<HTMLInputElement>('input[data-action="gain"]');
    slider?.addEventListener('input', (e) => {
      e.stopPropagation();
      stem.gain = Number(slider.value) / 100;
      engine.updateStemConfig(stem);
    });
    els.stemList.appendChild(row);
  }
}

function updateMixerMeters(): void {
  const levels = engine.getStemLevels();
  for (const s of stems) {
    const el = document.getElementById(`meter-${s.id}`);
    if (el) {
      el.style.width = `${Math.round((levels[s.id] ?? 0) * 100)}%`;
    }
  }
}

function renderInspector(): void {
  const stem = getSelectedStem();
  if (!stem) {
    els.inspRoleBadge.textContent = '—';
    els.inspEmpty.hidden = false;
    els.inspControls.hidden = true;
    return;
  }
  els.inspRoleBadge.textContent = STEM_ROLE_LABELS[stem.role] ?? stem.role;
  els.inspEmpty.hidden = true;
  els.inspControls.hidden = false;

  els.selectMotionType.value = stem.motion.type;
  els.selectDirection.value = String(stem.motion.direction);
  els.chkSyncBpm.checked = stem.motion.syncBpm;
  els.rowSpeedHz.hidden = stem.motion.syncBpm;
  els.rowBarsPerCycle.hidden = !stem.motion.syncBpm;

  els.rangeSpeedHz.value = String(Math.round(stem.motion.speedHz * 100));
  els.valSpeedHz.textContent = `${stem.motion.speedHz.toFixed(2)} Hz`;
  els.rangeBarsPerCycle.value = String(stem.motion.barsPerCycle);
  els.valBarsPerCycle.textContent = `${stem.motion.barsPerCycle} bars`;
  els.rangeRadius.value = String(Math.round(stem.motion.radius * 100));
  els.valRadius.textContent = `${stem.motion.radius.toFixed(2)} m`;
  els.rangeElevation.value = String(Math.round(stem.motion.elevationDeg));
  els.valElevation.textContent = `${stem.motion.elevationDeg}°`;
  els.rangeSpread.value = String(Math.round(stem.spreadDeg));
  els.valSpread.textContent = `${Math.round(stem.spreadDeg)}°`;
  els.rangeTilt.value = String(Math.round(stem.motion.tiltDeg));
  els.valTilt.textContent = `${Math.round(stem.motion.tiltDeg)}°`;
  els.chkBassAnchor.checked = stem.bassAnchor;
}

function applyPreset(preset: SpatialPreset): void {
  activePresetId = preset.id;
  room = { ...preset.room };
  stems = applyPresetToStems(stems, preset);
  engine.updateRoomConfig(room);
  engine.updateAllStemConfigs(stems);
  soundstage.clearTrails();
  renderPresetList();
  renderRoomControls();
  renderStemList();
  renderInspector();
  pushStageState();
  persistManifest();
  showToast(`Applied "${preset.name}"`);
}

function buildInitialSpatialConfigs(
  entries: Array<{ id: string; name: string; role: StemRole; buffer: AudioBuffer }>,
  preset: SpatialPreset
): StemSpatialConfig[] {
  const baseStems: StemSpatialConfig[] = entries.map((e, i) => {
    const angle = (i * 360) / Math.max(1, entries.length);
    return {
      id: e.id,
      name: e.name,
      role: e.role,
      color: STEM_ROLE_COLORS[e.role] ?? '#38bdf8',
      gain: 1.0,
      muted: false,
      solo: false,
      spreadDeg: e.role === 'bass' ? 4 : e.role === 'backing_vocals' ? 76 : 24,
      bassAnchor: e.role === 'bass' || e.role === 'drums' || e.role === 'full_mix',
      position: sphericalToCartesian({ azimuthDeg: angle, elevationDeg: 0, radius: 2.2 }),
      motion: createDefaultMotion(),
      automation: [],
    };
  });
  return applyPresetToStems(baseStems, preset);
}

function loadStemSet(
  title: string,
  entries: Array<{ id: string; name: string; role: StemRole; buffer: AudioBuffer }>,
  nextBpm = bpm,
  savedConfigs?: StemSpatialConfig[],
  savedRoom?: RoomAcousticsConfig,
  shouldPersist = true
): void {
  projectTitle = title;
  bpm = nextBpm;
  els.projectTitle.textContent = title;
  buffers = new Map(entries.map((e) => [e.id, e.buffer]));

  const activePreset = getAllPresets().find((p) => p.id === activePresetId) ?? BUILTIN_PRESETS[0];
  room = savedRoom ? { ...savedRoom } : { ...activePreset.room };
  stems =
    savedConfigs && savedConfigs.length === entries.length
      ? savedConfigs.map((s) => ({ ...s, position: { ...s.position }, motion: { ...s.motion } }))
      : buildInitialSpatialConfigs(entries, activePreset);
  selectedStemId = stems[0]?.id ?? null;
  waveformPeaks = computeWaveformPeaks(240);

  engine.setBpm(bpm);
  engine.updateRoomConfig(room);
  engine.loadSession(stems, buffers);
  soundstage.clearTrails();

  renderPresetList();
  renderRoomControls();
  renderStemList();
  renderInspector();
  renderTimeline();
  pushStageState();
  if (shouldPersist) persistManifest();
}

async function refreshCacheStatus(): Promise<void> {
  try {
    const info = await getCachedModelsSummary();
    els.cacheStatusText.textContent =
      info.count === 0
        ? 'No AI models cached yet.'
        : `${info.count} model${info.count === 1 ? '' : 's'} cached (${info.totalMb.toFixed(0)} MB)`;
  } catch {
    els.cacheStatusText.textContent = 'Cache info unavailable.';
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- Wire UI Events ---
document.querySelectorAll<HTMLButtonElement>('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    const target = tab.dataset.tab;
    if (target) $(`tab-${target}`).classList.add('active');
  });
});

// Library Modal controls
els.btnOpenLibrary.addEventListener('click', async () => {
  await refreshLibraryData();
  renderLibraryModal();
  els.libraryModal.hidden = false;
});
els.btnCloseLibrary.addEventListener('click', () => {
  els.libraryModal.hidden = true;
});
els.inputLibrarySearch.addEventListener('input', () => {
  librarySearchQuery = els.inputLibrarySearch.value;
  renderLibraryModal();
});
els.btnNewFolder.addEventListener('click', async () => {
  const name = window.prompt('New folder name:', '');
  if (!name?.trim()) return;
  await createFolder(name, currentFolderId);
  await refreshLibraryData();
  showToast(`Created folder "${name.trim()}".`);
});
els.inputLibTrack.addEventListener('change', async () => {
  const file = els.inputLibTrack.files?.[0];
  els.inputLibTrack.value = '';
  if (!file) return;
  els.libraryModal.hidden = true;
  await handleSingleTrackFile(file);
});
els.inputLibStems.addEventListener('change', async () => {
  const files = Array.from(els.inputLibStems.files ?? []);
  els.inputLibStems.value = '';
  if (files.length === 0) return;
  els.libraryModal.hidden = true;
  await handleMultiTrackFiles(files);
});

els.btnLoadDemo.addEventListener('click', async () => {
  const ctx = engine.getAudioContext();
  await engine.resumeContext();
  currentProject = null;
  activeVersionId = 'demo';
  setSaveStatus('Demo (not saved)');
  const demo = createDemoStemBuffers(ctx);
  fullMixSourceBuffer = demo.stems[0].buffer;
  loadStemSet(demo.title, demo.stems, demo.bpm, undefined, undefined, false);
  renderSavedStemsList();
  await engine.play();
  showToast('Playing 5-stem demo! Try switching presets or dragging orbs.');
});

els.inputTrack.addEventListener('change', async () => {
  const file = els.inputTrack.files?.[0];
  els.inputTrack.value = '';
  if (!file) return;
  await handleSingleTrackFile(file);
});

els.inputStems.addEventListener('change', async () => {
  const files = Array.from(els.inputStems.files ?? []);
  els.inputStems.value = '';
  if (files.length === 0) return;
  await handleMultiTrackFiles(files);
});

els.btnPlayPause.addEventListener('click', async () => {
  if (engine.getDuration() <= 0) {
    showToast('Load a track or click "Try 5-Stem Demo" first.');
    return;
  }
  if (engine.getIsPlaying()) {
    engine.pause();
  } else {
    await engine.play();
  }
});

els.btnStop.addEventListener('click', () => {
  engine.stop();
  soundstage.clearTrails();
});

els.btnLoop.addEventListener('click', () => {
  const active = els.btnLoop.classList.toggle('active');
  engine.setLoop(active);
});

els.btnBypass.addEventListener('click', () => {
  const next = !engine.getBypass();
  engine.setBypass(next);
  els.btnBypass.classList.toggle('bypassed', next);
  els.bypassLabel.textContent = next ? 'Original Dry' : '8D Binaural';
});

els.btnRecordAuto.addEventListener('click', () => {
  isRecordingAuto = !isRecordingAuto;
  els.btnRecordAuto.classList.toggle('recording', isRecordingAuto);
  els.btnRecordAuto.textContent = isRecordingAuto ? '● Recording' : '● Rec';
  if (isRecordingAuto) {
    showToast('Automation Rec ON — play and drag any orb to record motion.');
  }
});

els.btnViewPolar.addEventListener('click', () => {
  soundstage.setViewMode('polar');
  els.btnViewPolar.classList.add('active');
  els.btnViewDome.classList.remove('active');
});

els.btnViewDome.addEventListener('click', () => {
  soundstage.setViewMode('dome3d');
  els.btnViewDome.classList.add('active');
  els.btnViewPolar.classList.remove('active');
});

els.btnToolSelect.addEventListener('click', () => {
  soundstage.setToolMode('select');
  els.btnToolSelect.classList.add('active');
  els.btnToolDraw.classList.remove('active');
});

els.btnToolDraw.addEventListener('click', () => {
  if (!selectedStemId) {
    showToast('Select a stem first before drawing a custom path.');
    return;
  }
  soundstage.setToolMode('draw-path');
  els.btnToolDraw.classList.add('active');
  els.btnToolSelect.classList.remove('active');
  showToast('Draw a loop around the head for the selected stem.');
});

els.btnResetTrails.addEventListener('click', () => soundstage.clearTrails());

els.timelineCanvas.addEventListener('pointerdown', (e) => {
  const dur = engine.getDuration();
  if (dur <= 0) return;
  const rect = els.timelineCanvas.getBoundingClientRect();
  const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  engine.seek(frac * dur);
});

els.btnSimplifyAuto.addEventListener('click', () => {
  const sel = getSelectedStem();
  if (!sel || sel.automation.length < 3) return;
  sel.automation = simplifyKeyframes(sel.automation, 0.1);
  renderTimeline();
  pushStageState();
  showToast(`Smoothed to ${sel.automation.length} keyframes.`);
});

els.btnClearAuto.addEventListener('click', () => {
  const sel = getSelectedStem();
  if (!sel) return;
  sel.automation = [];
  if (sel.motion.type === 'automation') sel.motion.type = 'static';
  renderInspector();
  renderTimeline();
  pushStageState();
});

// Room acoustics controls
els.selectRoomPreset.addEventListener('change', () => {
  room.preset = els.selectRoomPreset.value as RoomPresetId;
  engine.updateRoomConfig(room);
  renderRoomControls();
  persistManifest();
});

els.rangeWetMix.addEventListener('input', () => {
  room.wetMix = Number(els.rangeWetMix.value) / 100;
  els.valWetMix.textContent = `${els.rangeWetMix.value}%`;
  engine.updateRoomConfig(room);
});

els.rangeEarlyMix.addEventListener('input', () => {
  room.earlyReflectionsMix = Number(els.rangeEarlyMix.value) / 100;
  els.valEarlyMix.textContent = `${els.rangeEarlyMix.value}%`;
  engine.updateRoomConfig(room);
});

els.rangeRoomSize.addEventListener('input', () => {
  room.roomSize = Number(els.rangeRoomSize.value) / 100;
  els.valRoomSize.textContent = `${room.roomSize.toFixed(2)}×`;
  engine.updateRoomConfig(room);
});

els.rangeBassHz.addEventListener('input', () => {
  room.bassAnchorHz = Number(els.rangeBassHz.value);
  els.valBassHz.textContent = `${Math.round(room.bassAnchorHz)} Hz`;
  engine.updateRoomConfig(room);
});

els.chkAirAbsorption.addEventListener('change', () => {
  room.airAbsorption = els.chkAirAbsorption.checked;
  engine.updateRoomConfig(room);
});

els.rangeBpm.addEventListener('input', () => {
  bpm = Number(els.rangeBpm.value);
  els.valBpm.textContent = `${bpm} BPM`;
  engine.setBpm(bpm);
  pushStageState();
});

// Stem Inspector controls
els.selectMotionType.addEventListener('change', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.motion.type = els.selectMotionType.value as MotionType;
  engine.updateStemConfig(s);
  soundstage.clearTrails();
  pushStageState();
  persistManifest();
});

els.selectDirection.addEventListener('change', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.motion.direction = Number(els.selectDirection.value) === -1 ? -1 : 1;
  engine.updateStemConfig(s);
  pushStageState();
});

els.chkSyncBpm.addEventListener('change', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.motion.syncBpm = els.chkSyncBpm.checked;
  renderInspector();
  engine.updateStemConfig(s);
  pushStageState();
});

els.rangeSpeedHz.addEventListener('input', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.motion.speedHz = Number(els.rangeSpeedHz.value) / 100;
  els.valSpeedHz.textContent = `${s.motion.speedHz.toFixed(2)} Hz`;
  engine.updateStemConfig(s);
  pushStageState();
});

els.rangeBarsPerCycle.addEventListener('input', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.motion.barsPerCycle = Number(els.rangeBarsPerCycle.value);
  els.valBarsPerCycle.textContent = `${s.motion.barsPerCycle} bars`;
  engine.updateStemConfig(s);
  pushStageState();
});

els.rangeRadius.addEventListener('input', () => {
  const s = getSelectedStem();
  if (!s) return;
  const r = Number(els.rangeRadius.value) / 100;
  s.motion.radius = r;
  const sph = cartesianToSpherical(s.position);
  s.position = sphericalToCartesian({ azimuthDeg: sph.azimuthDeg, elevationDeg: sph.elevationDeg, radius: r });
  els.valRadius.textContent = `${r.toFixed(2)} m`;
  engine.updateStemConfig(s);
  pushStageState();
});

els.rangeElevation.addEventListener('input', () => {
  const s = getSelectedStem();
  if (!s) return;
  const el = Number(els.rangeElevation.value);
  s.motion.elevationDeg = el;
  const sph = cartesianToSpherical(s.position);
  s.position = sphericalToCartesian({ azimuthDeg: sph.azimuthDeg, elevationDeg: el, radius: Math.max(0.4, sph.radius) });
  els.valElevation.textContent = `${el}°`;
  engine.updateStemConfig(s);
  pushStageState();
});

els.rangeSpread.addEventListener('input', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.spreadDeg = Number(els.rangeSpread.value);
  els.valSpread.textContent = `${s.spreadDeg}°`;
  engine.updateStemConfig(s);
  pushStageState();
});

els.rangeTilt.addEventListener('input', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.motion.tiltDeg = Number(els.rangeTilt.value);
  els.valTilt.textContent = `${s.motion.tiltDeg}°`;
  engine.updateStemConfig(s);
  pushStageState();
});

els.chkBassAnchor.addEventListener('change', () => {
  const s = getSelectedStem();
  if (!s) return;
  s.bassAnchor = els.chkBassAnchor.checked;
  engine.updateStemConfig(s);
  persistManifest();
});

// Save / Import / Export Preset JSON
els.btnSavePreset.addEventListener('click', async () => {
  const name = window.prompt('Name your custom 8D preset:', `Custom Mix ${customPresets.length + 1}`);
  if (!name?.trim()) return;
  const roleMappings: SpatialPreset['roleMappings'] = {};
  for (const s of stems) {
    roleMappings[s.role] = {
      gain: s.gain,
      spreadDeg: s.spreadDeg,
      bassAnchor: s.bassAnchor,
      position: { ...s.position },
      motion: { ...s.motion },
    };
  }
  const preset: SpatialPreset = {
    schemaVersion: 1,
    id: `custom-${Date.now()}`,
    name: name.trim(),
    description: 'User-saved spatial stage layout & room acoustics.',
    category: 'custom',
    tags: ['custom'],
    room: { ...room },
    defaultMotion: { ...createDefaultMotion() },
    roleMappings,
  };
  await saveCustomPreset(preset);
  customPresets.push(preset);
  activePresetId = preset.id;
  renderPresetList();
  showToast(`Saved preset "${preset.name}" locally.`);
});

els.btnExportPreset.addEventListener('click', () => {
  const active = getAllPresets().find((p) => p.id === activePresetId) ?? BUILTIN_PRESETS[0];
  const blob = new Blob([serializePreset(active)], { type: 'application/json' });
  triggerDownload(blob, `${active.id}.json`);
});

els.inputPresetJson.addEventListener('change', async () => {
  const file = els.inputPresetJson.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const res = parsePresetJson(text);
    if (!res.valid || !res.value) {
      showToast(`Invalid preset: ${res.errors[0]}`);
      return;
    }
    await saveCustomPreset(res.value);
    customPresets.push(res.value);
    applyPreset(res.value);
  } finally {
    els.inputPresetJson.value = '';
  }
});

// AI Stem Separation
els.btnRunAi.addEventListener('click', async () => {
  const srcBuf = fullMixSourceBuffer ?? buffers.values().next().value;
  if (!srcBuf) {
    showToast('Load a track first before running AI stem isolation.');
    return;
  }
  if (isAiRunning) return;

  const modelId = els.selectAiModel.value as Exclude<SeparationModelId, 'mdx_karaoke_2'>;
  const quality = els.selectAiQuality.value as SeparationQuality;
  const splitLeadBacking = els.chkSplitLeadBacking.checked;
  const jobId = currentProject
    ? `${currentProject.id}:${modelId}:${quality}`
    : `adhoc:${modelId}:${quality}:${Math.round(srcBuf.duration * 1000)}`;

  aiAbortController = new AbortController();
  isAiRunning = true;
  isAiPaused = false;
  els.btnRunAi.disabled = true;
  els.btnRunAi.textContent = 'Separating…';
  els.btnPauseAi.hidden = false;
  els.btnStopAi.hidden = false;
  els.aiProgressBox.hidden = false;

  try {
    const entries = await separator.separateAudioBuffer({
      audioBuffer: srcBuf,
      audioCtx: engine.getAudioContext(),
      modelId,
      quality,
      splitLeadBacking,
      jobId,
      resumeFromCheckpoint: true,
      signal: aiAbortController.signal,
      onProgress: (prog) => {
        els.aiStatusMsg.textContent = prog.message;
        els.aiPercent.textContent = prog.percent === null ? '…' : `${prog.percent}%`;
        els.aiProgressFill.style.width = `${prog.percent ?? 50}%`;
        els.aiProgressDetail.textContent = prog.detail ?? '';
      },
    });

    const versionId = splitLeadBacking ? `${modelId}_${quality}_split` : `${modelId}_${quality}`;
    const mapped = entries.map((e, i) => ({
      id: `ai-${versionId}-${e.role}-${i}`,
      name: e.name,
      role: e.role,
      buffer: e.buffer,
    }));

    const activePreset = getAllPresets().find((p) => p.id === activePresetId) ?? BUILTIN_PRESETS[0];
    const nextConfigs = buildInitialSpatialConfigs(mapped, activePreset);

    if (currentProject) {
      const spec = SEPARATION_MODELS[modelId];
      const label = `${spec.shortLabel}${splitLeadBacking ? ' + Vocal Split' : ''}`;
      const updated = await saveProjectStemVersion({
        projectId: currentProject.id,
        versionId,
        label,
        modelId,
        quality,
        splitLeadBacking,
        entries: mapped,
        spatialConfigs: nextConfigs,
      });
      if (updated) {
        currentProject = updated;
        activeVersionId = versionId;
        await saveLastOpenProjectId(updated.id);
        setSaveStatus('Saved locally');
      }
      loadStemSet(currentProject.name, mapped, bpm, nextConfigs, activePreset.room, false);
      renderSavedStemsList();
      await refreshLibraryData();
      showToast(`Isolated & saved ${mapped.length} lossless 32-bit float stems locally!`);
    } else {
      loadStemSet(`${projectTitle} (${mapped.length} AI Stems)`, mapped, bpm, nextConfigs, activePreset.room, false);
      showToast(`Isolated ${mapped.length} stems cleanly on your device!`);
    }
    await refreshCacheStatus();
  } catch (err) {
    if (err instanceof SeparationAbortedError) {
      if (err.reason === 'pause') {
        isAiPaused = true;
        els.aiStatusMsg.textContent = 'Paused — checkpoint saved locally.';
        els.btnRunAi.textContent = 'Resume Separation';
      } else {
        els.aiStatusMsg.textContent = 'Stopped.';
        els.aiProgressBox.hidden = true;
      }
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      els.aiStatusMsg.textContent = `Error: ${msg}`;
      showToast(`AI separation failed: ${msg}`, 5000);
    }
  } finally {
    isAiRunning = false;
    aiAbortController = null;
    els.btnRunAi.disabled = false;
    if (!isAiPaused) els.btnRunAi.textContent = 'Isolate Stems';
    els.btnPauseAi.hidden = true;
    els.btnStopAi.hidden = true;
  }
});

els.btnPauseAi.addEventListener('click', () => {
  aiAbortController?.abort('pause');
});

els.btnStopAi.addEventListener('click', () => {
  isAiPaused = false;
  aiAbortController?.abort('cancel');
});

els.btnClearCache.addEventListener('click', async () => {
  await clearModelCache();
  await refreshCacheStatus();
  showToast('Cleared locally cached AI models.');
});

// Export Modal
els.btnOpenExport.addEventListener('click', () => {
  if (stems.length === 0) {
    showToast('Load a track or try the 5-stem demo before exporting.');
    return;
  }
  els.exportProgressBox.hidden = true;
  els.btnStartExport.disabled = false;
  els.exportModal.hidden = false;
});

const closeExport = () => {
  els.exportModal.hidden = true;
};
els.btnCloseExport.addEventListener('click', closeExport);
els.btnCancelExport.addEventListener('click', closeExport);

els.btnStartExport.addEventListener('click', async () => {
  const checked = document.querySelector<HTMLInputElement>('input[name="exportFmt"]:checked');
  const format = (checked?.value ?? 'wav24') as ExportFormat;
  els.exportProgressBox.hidden = false;
  els.btnStartExport.disabled = true;

  try {
    const blob = await exportSpatialAudio({
      stems,
      buffers,
      room,
      bpm,
      format,
      onStatus: (msg, pct) => {
        els.exportStatusMsg.textContent = msg;
        if (pct !== undefined) {
          els.exportPercent.textContent = `${pct}%`;
          els.exportProgressFill.style.width = `${pct}%`;
        }
      },
    });
    const presetName = getAllPresets().find((p) => p.id === activePresetId)?.name ?? null;
    const filename = buildSpatialExportFilename(projectTitle, presetName, format);
    triggerDownload(blob, filename);
    els.exportProgressFill.style.width = '100%';
    els.exportPercent.textContent = '100%';
    els.exportStatusMsg.textContent = 'Done!';
    showToast(`Exported ${filename}`);
    window.setTimeout(closeExport, 600);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    els.exportStatusMsg.textContent = `Error: ${msg}`;
    showToast(`Export failed: ${msg}`, 5000);
    els.btnStartExport.disabled = false;
  }
});

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Spacebar Play/Pause shortcut
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
    e.preventDefault();
    els.btnPlayPause.click();
  }
});

// Boot
async function init(): Promise<void> {
  customPresets = await loadCustomPresets();
  renderPresetList();
  renderRoomControls();
  renderStemList();
  renderInspector();
  renderTimeline();
  renderSavedStemsList();
  await Promise.all([refreshCacheStatus(), refreshLibraryData()]);

  // Auto-restore the last opened local project (and its saved AI stems) on refresh
  const lastId = await getLastOpenProjectId();
  if (lastId) {
    try {
      await openProjectById(lastId);
    } catch (err) {
      console.warn('Could not auto-restore last project:', err);
    }
  }
}

void init();
