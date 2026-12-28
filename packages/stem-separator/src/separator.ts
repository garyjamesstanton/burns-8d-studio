import * as ort from 'onnxruntime-web';
import {
  MDXSeparator,
  SeparationStage,
  type SeparationProgress as LibSeparationProgress,
} from 'web-audio-separation';
import type { SeparationModelId, SeparationQuality, StemRole } from '@burns-8d/core';
import {
  clearJobCheckpoints,
  fetchModelWithCache,
  loadChunkResult,
  loadJobMeta,
  saveChunkResult,
  saveJobMeta,
} from './checkpoint-store';
import {
  buildChunkWeightWindow,
  classifyHtDemucsOutputs,
  computeChunkOffsets,
  demucsTriangularWindow,
  extractHtDemucsTrackWaveform,
  HTDEMUCS_SAMPLE_RATE,
  HTDEMUCS_SEGMENT_SAMPLES,
  HTDEMUCS_SPEC_BINS,
  HTDEMUCS_SPEC_FRAMES,
  prepareHtDemucsInputs,
  validateStemChunkFinite,
} from './htdemucs-dsp';
import { MDX_KARAOKE_PARAMS, SEPARATION_MODELS } from './models';

export class SeparationAbortedError extends Error {
  public readonly reason: 'pause' | 'cancel';
  constructor(reason: 'pause' | 'cancel' = 'cancel') {
    super(reason === 'pause' ? 'Stem separation paused.' : 'Stem separation stopped.');
    this.name = 'SeparationAbortedError';
    this.reason = reason;
  }
}

export interface SeparationProgress {
  stage: 'downloading-model' | 'initializing' | 'separating' | 'splitting-vocals' | 'done';
  message: string;
  percent: number | null;
  detail?: string;
  completedChunks?: number;
  totalChunks?: number;
  etaSeconds?: number;
}

export interface SeparatedStemEntry {
  role: StemRole;
  name: string;
  buffer: AudioBuffer;
}

export interface SeparateOptions {
  audioBuffer: AudioBuffer;
  audioCtx: AudioContext;
  modelId: Exclude<SeparationModelId, 'mdx_karaoke_2'>;
  splitLeadBacking?: boolean;
  quality?: SeparationQuality;
  jobId?: string;
  resumeFromCheckpoint?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: SeparationProgress) => void;
}

const ROLE_DISPLAY_NAMES: Record<StemRole, string> = {
  full_mix: 'Full Mix',
  vocals: 'Vocals',
  lead_vocals: 'Lead Vocal',
  backing_vocals: 'Backing Harmonies',
  drums: 'Drums',
  bass: 'Bass',
  guitar: 'Guitar',
  piano: 'Piano',
  other: 'Other / Synth',
  custom: 'Custom',
};

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'almost done';
  const s = Math.ceil(seconds);
  if (s < 60) return `~${s}s left`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `~${m}m ${rem}s left` : `~${m}m left`;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const r = signal.reason === 'pause' ? 'pause' : 'cancel';
    throw new SeparationAbortedError(r);
  }
}

function configureOrtWasm(): void {
  const ortVersion = ort.env.versions.web;
  if (ortVersion) {
    ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ortVersion}/dist/`;
  }
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  if (isolated) {
    ort.env.wasm.numThreads = Math.min(navigator.hardwareConcurrency || 1, 4);
  }
}

async function detectWebGpuAvailable(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) return false;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    return Boolean(await gpu?.requestAdapter());
  } catch {
    return false;
  }
}

async function createOrtSession(
  modelBytes: Uint8Array,
  preferWebGpu = true
): Promise<{ session: ort.InferenceSession; usedWebGpu: boolean; backendLabel: string }> {
  configureOrtWasm();
  if (preferWebGpu) {
    const hasWebGpu = await detectWebGpuAvailable();
    if (hasWebGpu) {
      try {
        const session = await ort.InferenceSession.create(modelBytes, {
          executionProviders: ['webgpu', 'wasm'],
          graphOptimizationLevel: 'basic',
          logSeverityLevel: 3,
        });
        return { session, usedWebGpu: true, backendLabel: 'WebGPU' };
      } catch (err) {
        console.warn('WebGPU session init failed, falling back to CPU WASM:', err);
      }
    }
  }
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'basic',
    logSeverityLevel: 3,
  });
  const threads =
    typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? 'Multi-Thread WASM' : 'WASM CPU';
  return { session, usedWebGpu: false, backendLabel: threads };
}

async function resampleToStereo44k(input: AudioBuffer): Promise<{ left: Float32Array; right: Float32Array }> {
  const targetSr = HTDEMUCS_SAMPLE_RATE;
  if (input.sampleRate === targetSr && input.numberOfChannels >= 2) {
    return {
      left: input.getChannelData(0).slice(),
      right: input.getChannelData(1).slice(),
    };
  }
  const outLength = Math.max(1, Math.round((input.duration * targetSr)));
  const offline = new OfflineAudioContext(2, outLength, targetSr);
  const src = offline.createBufferSource();
  src.buffer = input;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return {
    left: rendered.getChannelData(0).slice(),
    right: rendered.getChannelData(1).slice(),
  };
}

function encodeFloatStereoWavBlob(left: Float32Array, right: Float32Array, sampleRate: number): Blob {
  const length = left.length;
  const dataSize = length * 2 * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < length; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff), true);
    view.setInt16(offset + 2, r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff), true);
    offset += 4;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

interface WakeLockLike {
  release: () => Promise<void>;
}

async function acquireWakeLock(): Promise<WakeLockLike | null> {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockLike> } };
    if (nav.wakeLock) {
      return await nav.wakeLock.request('screen');
    }
  } catch {
    // Non-fatal
  }
  return null;
}

/**
 * 100% browser-local AI stem separator supporting HT-Demucs 4-stem,
 * HT-Demucs 6-stem WebGPU (adds guitar + piano), optional 2nd-stage
 * lead/backing vocal split via UVR_MDXNET_KARA_2, and resumable checkpoints.
 */
export class StemSeparator {
  public async separateAudioBuffer(opts: SeparateOptions): Promise<SeparatedStemEntry[]> {
    const spec = SEPARATION_MODELS[opts.modelId];
    const quality: SeparationQuality = opts.quality ?? 'balanced';
    const overlapRatio = quality === 'high' ? 0.5 : 0.25;
    const jobId = opts.jobId ?? `job-${opts.modelId}-${Math.round(opts.audioBuffer.duration * 1000)}`;
    const resume = opts.resumeFromCheckpoint !== false;

    const wakeLock = await acquireWakeLock();
    let session: ort.InferenceSession | null = null;

    try {
      throwIfAborted(opts.signal);
      opts.onProgress?.({
        stage: 'downloading-model',
        message: `Loading ${spec.shortLabel} model…`,
        percent: 2,
        detail: `~${spec.sizeMb} MB (cached locally after first download)`,
      });

      let modelBytes: Uint8Array | null = await fetchModelWithCache(
        spec.downloadUrl,
        spec.sizeMb,
        (pct, detail) => {
          const scaled = pct === null ? null : Math.round(2 + pct * 0.22);
          opts.onProgress?.({
            stage: 'downloading-model',
            message: `Downloading ${spec.shortLabel}…`,
            percent: scaled,
            detail,
          });
        },
        opts.signal
      );

      throwIfAborted(opts.signal);
      opts.onProgress?.({
        stage: 'initializing',
        message: `Initializing ${spec.shortLabel} inference engine…`,
        percent: 25,
      });

      const created = await createOrtSession(modelBytes, true);
      session = created.session;
      let usedWebGpu = created.usedWebGpu;
      let backendLabel = created.backendLabel;
      let webGpuVerified = !usedWebGpu;
      if (!usedWebGpu) {
        modelBytes = null;
      }

      const { left, right } = await resampleToStereo44k(opts.audioBuffer);
      const totalSamples = left.length;
      const offsets = computeChunkOffsets(totalSamples, HTDEMUCS_SEGMENT_SAMPLES, overlapRatio);
      const stemRoles = spec.stems;
      const stemCount = stemRoles.length;

      const weights =
        spec.architecture === 'htdemucs_6s_webgpu'
          ? buildChunkWeightWindow(HTDEMUCS_SEGMENT_SAMPLES, overlapRatio)
          : demucsTriangularWindow(HTDEMUCS_SEGMENT_SAMPLES);
      const outLefts = stemRoles.map(() => new Float32Array(totalSamples));
      const outRights = stemRoles.map(() => new Float32Array(totalSamples));
      const weightSum = new Float32Array(totalSamples);

      // Prepare checkpoint metadata
      let canResume = false;
      if (resume) {
        const meta = await loadJobMeta(jobId);
        if (
          meta &&
          meta.modelId === opts.modelId &&
          meta.totalSamples === totalSamples &&
          meta.totalChunks === offsets.length &&
          meta.overlapRatio === overlapRatio &&
          meta.stemCount === stemCount
        ) {
          canResume = true;
        }
      }
      if (!canResume) {
        await clearJobCheckpoints(jobId);
        await saveJobMeta({
          jobId,
          modelId: opts.modelId,
          overlapRatio,
          totalSamples,
          totalChunks: offsets.length,
          stemCount,
          updatedAt: Date.now(),
        });
      }

      const runSingleChunk = async (stereoFlat: Float32Array): Promise<Float32Array[]> => {
        const activeSession = session!;
        const createdInputs: ort.Tensor[] = [];
        let results: ort.InferenceSession.OnnxValueMapType | null = null;

        try {
          if (spec.architecture === 'htdemucs_6s_webgpu') {
            const inputName = activeSession.inputNames[0] ?? 'mix';
            const inputTensor = new ort.Tensor('float32', stereoFlat, [1, 2, HTDEMUCS_SEGMENT_SAMPLES]);
            createdInputs.push(inputTensor);
            results = await activeSession.run({ [inputName]: inputTensor });
            const outName = activeSession.outputNames[0] ?? Object.keys(results)[0];
            const outTensor = results[outName];
            if (
              !outTensor ||
              outTensor.dims.length !== 4 ||
              outTensor.dims[1] !== 6 ||
              outTensor.dims[2] !== 2
            ) {
              throw new Error(
                `Unexpected HT-Demucs 6-stem output shape: [${outTensor?.dims?.join(', ') ?? 'missing'}]`
              );
            }
            const outData = outTensor.data as Float32Array;
            const stems: Float32Array[] = [];
            for (let s = 0; s < stemCount; s++) {
              const base = s * 2 * HTDEMUCS_SEGMENT_SAMPLES;
              stems.push(outData.slice(base, base + 2 * HTDEMUCS_SEGMENT_SAMPLES));
            }
            return stems;
          } else {
            const { waveform, magSpec } = prepareHtDemucsInputs(stereoFlat);
            const waveformTensor = new ort.Tensor('float32', waveform, [1, 2, HTDEMUCS_SEGMENT_SAMPLES]);
            createdInputs.push(waveformTensor);
            const feeds: Record<string, ort.Tensor> = {
              [activeSession.inputNames[0]]: waveformTensor,
            };
            if (activeSession.inputNames.length > 1) {
              const magSpecTensor = new ort.Tensor('float32', magSpec, [
                1,
                4,
                HTDEMUCS_SPEC_BINS,
                HTDEMUCS_SPEC_FRAMES,
              ]);
              createdInputs.push(magSpecTensor);
              feeds[activeSession.inputNames[1]] = magSpecTensor;
            }
            results = await activeSession.run(feeds);

            // Classify strictly by tensor dims — never assume outputNames order
            const classifiedInput: Record<string, { dims: readonly number[]; data: Float32Array }> = {};
            for (const outName of activeSession.outputNames) {
              const t = results[outName];
              if (t) {
                classifiedInput[outName] = { dims: t.dims, data: t.data as Float32Array };
              }
            }
            const { timeData, freqData } = classifyHtDemucsOutputs(classifiedInput);
            if (!timeData) {
              throw new Error('HT-Demucs did not return expected 4D stereo waveform output tensor.');
            }
            const stems: Float32Array[] = [];
            for (let s = 0; s < stemCount; s++) {
              stems.push(extractHtDemucsTrackWaveform(timeData, freqData, s));
            }
            return stems;
          }
        } finally {
          for (const t of createdInputs) {
            t.dispose?.();
          }
          if (results) {
            for (const outName of Object.keys(results)) {
              results[outName]?.dispose?.();
            }
          }
        }
      };

      const startedAt = performance.now();
      let processedNewChunks = 0;

      for (let c = 0; c < offsets.length; c++) {
        throwIfAborted(opts.signal);
        const start = offsets[c];
        let chunkStems: Float32Array[] | null = canResume ? await loadChunkResult(jobId, c) : null;

        if (!chunkStems) {
          const stereoFlat = new Float32Array(2 * HTDEMUCS_SEGMENT_SAMPLES);
          const copyLen = Math.min(HTDEMUCS_SEGMENT_SAMPLES, totalSamples - start);
          for (let i = 0; i < copyLen; i++) {
            stereoFlat[i] = left[start + i];
            stereoFlat[HTDEMUCS_SEGMENT_SAMPLES + i] = right[start + i];
          }

          try {
            chunkStems = await runSingleChunk(stereoFlat);
            if (usedWebGpu && !webGpuVerified && !validateStemChunkFinite(chunkStems)) {
              throw new Error('WebGPU produced non-finite or clipped stem output.');
            }
          } catch (runErr) {
            if (usedWebGpu && !webGpuVerified && modelBytes) {
              console.warn('WebGPU chunk failed validation/inference; switching to CPU WASM:', runErr);
              try {
                await session?.release?.();
              } catch {
                // Ignore
              }
              const fallback = await createOrtSession(modelBytes, false);
              session = fallback.session;
              usedWebGpu = false;
              webGpuVerified = true;
              modelBytes = null;
              backendLabel = fallback.backendLabel;
              chunkStems = await runSingleChunk(stereoFlat);
            } else {
              throw runErr;
            }
          }

          if (usedWebGpu && !webGpuVerified) {
            webGpuVerified = true;
            modelBytes = null;
          }

          if (!validateStemChunkFinite(chunkStems)) {
            throw new Error('AI model produced corrupted (NaN/clipped) audio samples on this device.');
          }

          await saveChunkResult(jobId, c, chunkStems);
          processedNewChunks++;
        }

        // Overlap-add into output accumulators
        const validLen = Math.min(HTDEMUCS_SEGMENT_SAMPLES, totalSamples - start);
        for (let i = 0; i < validLen; i++) {
          const w = weights[i];
          weightSum[start + i] += w;
          for (let s = 0; s < stemCount; s++) {
            const flat = chunkStems[s];
            outLefts[s][start + i] += flat[i] * w;
            outRights[s][start + i] += flat[HTDEMUCS_SEGMENT_SAMPLES + i] * w;
          }
        }

        const doneChunks = c + 1;
        const maxPct = opts.splitLeadBacking ? 82 : 98;
        const frac = doneChunks / offsets.length;
        let etaSec: number | undefined;
        let detail = `Chunk ${doneChunks}/${offsets.length}`;
        if (processedNewChunks > 0 && doneChunks < offsets.length) {
          const elapsedSec = (performance.now() - startedAt) / 1000;
          etaSec = (elapsedSec / processedNewChunks) * (offsets.length - doneChunks);
          detail += ` • ${formatEta(etaSec)}`;
        }
        opts.onProgress?.({
          stage: 'separating',
          message: `Separating ${stemCount} stems (${backendLabel})…`,
          percent: Math.round(26 + frac * (maxPct - 26)),
          detail,
          completedChunks: doneChunks,
          totalChunks: offsets.length,
          etaSeconds: etaSec,
        });
      }

      // Normalize by overlap window weights
      for (let i = 0; i < totalSamples; i++) {
        const w = weightSum[i];
        if (w > 1e-6) {
          const inv = 1 / w;
          for (let s = 0; s < stemCount; s++) {
            outLefts[s][i] *= inv;
            outRights[s][i] *= inv;
          }
        }
      }

      await clearJobCheckpoints(jobId);

      // Build AudioBuffer entries
      const entries: SeparatedStemEntry[] = [];
      for (let s = 0; s < stemCount; s++) {
        const role = stemRoles[s];
        const buffer = opts.audioCtx.createBuffer(2, totalSamples, HTDEMUCS_SAMPLE_RATE);
        buffer.copyToChannel(outLefts[s], 0);
        buffer.copyToChannel(outRights[s], 1);
        entries.push({ role, name: ROLE_DISPLAY_NAMES[role], buffer });
      }

      // Optional 2nd-stage lead/backing vocal split via UVR_MDXNET_KARA_2
      if (opts.splitLeadBacking) {
        const vocalIdx = entries.findIndex((e) => e.role === 'vocals');
        if (vocalIdx !== -1) {
          throwIfAborted(opts.signal);
          const karaokeResult = await this.splitLeadAndBackingVocals(
            entries[vocalIdx].buffer,
            opts.audioCtx,
            opts.onProgress
          );
          if (karaokeResult) {
            entries.splice(vocalIdx, 1, karaokeResult.lead, karaokeResult.backing);
          }
        }
      }

      opts.onProgress?.({
        stage: 'done',
        message: `Isolated ${entries.length} stems locally.`,
        percent: 100,
      });

      return entries;
    } finally {
      if (session) {
        try {
          await session.release();
        } catch {
          // Ignore release error
        }
      }
      if (wakeLock) {
        try {
          await wakeLock.release();
        } catch {
          // Ignore
        }
      }
    }
  }

  private async splitLeadAndBackingVocals(
    vocalBuffer: AudioBuffer,
    audioCtx: AudioContext,
    onProgress?: (progress: SeparationProgress) => void
  ): Promise<{ lead: SeparatedStemEntry; backing: SeparatedStemEntry } | null> {
    const karaokeSpec = SEPARATION_MODELS.mdx_karaoke_2;
    onProgress?.({
      stage: 'splitting-vocals',
      message: 'Splitting Lead Vocal & Backing Harmonies…',
      percent: 84,
      detail: 'Running UVR Karaoke 2 cascade (~50 MB)',
    });

    const wavBlob = encodeFloatStereoWavBlob(
      vocalBuffer.getChannelData(0),
      vocalBuffer.numberOfChannels > 1 ? vocalBuffer.getChannelData(1) : vocalBuffer.getChannelData(0),
      vocalBuffer.sampleRate
    );
    const wavUrl = URL.createObjectURL(wavBlob);

    let mdxSeparator: MDXSeparator | null = null;
    try {
      configureOrtWasm();
      const hasWebGpu = await detectWebGpuAvailable();
      const executionProviders: ('webgpu' | 'wasm')[] = hasWebGpu ? ['webgpu', 'wasm'] : ['wasm'];
      mdxSeparator = new MDXSeparator(
        {
          modelPath: karaokeSpec.downloadUrl,
          modelName: karaokeSpec.id,
          modelUrl: karaokeSpec.downloadUrl,
          modelData: {
            ...MDX_KARAOKE_PARAMS,
            primary_stem: 'Instrumental',
            is_karaoke: true,
          },
          primaryStemName: 'backing_vocals',
          secondaryStemName: 'lead_vocals',
          logLevel: 'warn',
          onProgress: (prog: LibSeparationProgress) => {
            if (prog.stage === SeparationStage.Demixing) {
              const pct = Math.round(85 + Math.max(0, Math.min(1, prog.fraction)) * 12);
              onProgress?.({
                stage: 'splitting-vocals',
                message: 'Splitting Lead Vocal & Backing Harmonies…',
                percent: pct,
                detail: `${Math.round(prog.fraction * 100)}%`,
              });
            }
          },
        },
        {
          segmentSize: 256,
          overlap: 0.25,
          batchSize: 1,
          hopLength: 1024,
          executionProviders,
        }
      );

      await mdxSeparator.loadModel();
      const stemUrls = await mdxSeparator.separate(wavUrl);
      if (!Array.isArray(stemUrls) || stemUrls.length < 2) {
        return null;
      }

      const decodeUrl = async (url: string): Promise<AudioBuffer> => {
        const res = await fetch(url);
        const ab = await res.arrayBuffer();
        return audioCtx.decodeAudioData(ab.slice(0));
      };

      try {
        const [backingBuf, leadBuf] = await Promise.all([
          decodeUrl(stemUrls[0]),
          decodeUrl(stemUrls[1]),
        ]);
        return {
          lead: { role: 'lead_vocals', name: 'Lead Vocal', buffer: leadBuf },
          backing: { role: 'backing_vocals', name: 'Backing Harmonies', buffer: backingBuf },
        };
      } finally {
        for (const u of stemUrls) {
          if (u.startsWith('blob:')) URL.revokeObjectURL(u);
        }
      }
    } catch (err) {
      console.warn('Karaoke 2 vocal split skipped:', err);
      return null;
    } finally {
      try {
        const internal = mdxSeparator as unknown as { model?: { release?: () => Promise<void> | void } } | null;
        await internal?.model?.release?.();
      } catch {
        // Ignore cleanup errors
      }
      URL.revokeObjectURL(wavUrl);
    }
  }
}
