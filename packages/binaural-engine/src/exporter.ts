import * as lamejs from '@breezystack/lamejs';
import type {
  ExportFormat,
  RoomAcousticsConfig,
  StemSpatialConfig,
} from '@burns-8d/core';
import { evaluateMotion } from '@burns-8d/trajectories';
import {
  applyStemPositionToChain,
  buildSpatialMasterGraph,
  buildStemSpatialChain,
} from './graph';
import { ROOM_IR_PROFILES } from './reverb';

export interface StereoChannelData {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

export interface OfflineExportOptions {
  stems: StemSpatialConfig[];
  buffers: Map<string, AudioBuffer>;
  room: RoomAcousticsConfig;
  bpm: number;
  format: ExportFormat;
  sampleRate?: number;
  controlRateHz?: number;
  onStatus?: (msg: string, percent?: number) => void;
}

function floatToInt16Dithered(sample: number): number {
  // Triangular PDF (TPDF) dithering eliminates low-level quantization distortion
  const tpdf = (Math.random() - Math.random()) / 32768;
  const s = Math.max(-1, Math.min(1, sample + tpdf));
  const scaled = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  return Math.max(-32768, Math.min(32767, scaled));
}

function floatToInt24(sample: number): number {
  const s = Math.max(-1, Math.min(1, sample));
  const scaled = s < 0 ? Math.round(s * 0x800000) : Math.round(s * 0x7fffff);
  return Math.max(-0x800000, Math.min(0x7fffff, scaled));
}

function writeWavHeader(
  view: DataView,
  audioFormat: 1 | 3,
  numChannels: number,
  sampleRate: number,
  bitsPerSample: 16 | 24 | 32,
  dataSize: number
): void {
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  const bytesPerSample = bitsPerSample / 8;

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
}

function normalizePeakIfNeeded(left: Float32Array, right: Float32Array): { l: Float32Array; r: Float32Array } {
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    const p = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (p > peak) peak = p;
  }
  if (peak <= 0.999) return { l: left, r: right };
  const scale = 0.995 / peak;
  const l = new Float32Array(left.length);
  const r = new Float32Array(right.length);
  for (let i = 0; i < left.length; i++) {
    l[i] = left[i] * scale;
    r[i] = right[i] * scale;
  }
  return { l, r };
}

export function encodeWav24FromChannels(data: StereoChannelData): Uint8Array {
  const { l, r } = normalizePeakIfNeeded(data.left, data.right);
  const length = l.length;
  const dataSize = length * 2 * 3;
  const arrayBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuf);
  writeWavHeader(view, 1, 2, data.sampleRate, 24, dataSize);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    const v0 = floatToInt24(l[i]);
    view.setUint8(offset, v0 & 0xff);
    view.setUint8(offset + 1, (v0 >> 8) & 0xff);
    view.setUint8(offset + 2, (v0 >> 16) & 0xff);
    const v1 = floatToInt24(r[i]);
    view.setUint8(offset + 3, v1 & 0xff);
    view.setUint8(offset + 4, (v1 >> 8) & 0xff);
    view.setUint8(offset + 5, (v1 >> 16) & 0xff);
    offset += 6;
  }
  return new Uint8Array(arrayBuf);
}

export function encodeWav32FloatFromChannels(data: StereoChannelData): Uint8Array {
  const length = data.left.length;
  const dataSize = length * 2 * 4;
  const arrayBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuf);
  writeWavHeader(view, 3, 2, data.sampleRate, 32, dataSize);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    view.setFloat32(offset, data.left[i], true);
    view.setFloat32(offset + 4, data.right[i], true);
    offset += 8;
  }
  return new Uint8Array(arrayBuf);
}

export function encodeWav16DitheredFromChannels(data: StereoChannelData): Uint8Array {
  const { l, r } = normalizePeakIfNeeded(data.left, data.right);
  const length = l.length;
  const dataSize = length * 2 * 2;
  const arrayBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuf);
  writeWavHeader(view, 1, 2, data.sampleRate, 16, dataSize);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    view.setInt16(offset, floatToInt16Dithered(l[i]), true);
    view.setInt16(offset + 2, floatToInt16Dithered(r[i]), true);
    offset += 4;
  }
  return new Uint8Array(arrayBuf);
}

export function encodeMp3FromChannels(data: StereoChannelData, kbps = 320): Uint8Array[] {
  const { l, r } = normalizePeakIfNeeded(data.left, data.right);
  const encoder = new lamejs.Mp3Encoder(2, data.sampleRate, kbps);
  const left16 = new Int16Array(l.length);
  const right16 = new Int16Array(r.length);
  for (let i = 0; i < l.length; i++) {
    left16[i] = floatToInt16Dithered(l[i]);
    right16[i] = floatToInt16Dithered(r[i]);
  }

  const chunks: Uint8Array[] = [];
  const blockSize = 1152;
  for (let i = 0; i < l.length; i += blockSize) {
    const encoded = encoder.encodeBuffer(
      left16.subarray(i, i + blockSize),
      right16.subarray(i, i + blockSize)
    );
    if (encoded.length > 0) chunks.push(new Uint8Array(encoded));
  }
  const flushed = encoder.flush();
  if (flushed.length > 0) chunks.push(new Uint8Array(flushed));
  return chunks;
}

/**
 * Renders the spatial mix offline using the identical HRTF DSP graph as live playback.
 */
export async function renderSpatialMixOffline(opts: OfflineExportOptions): Promise<AudioBuffer> {
  const activeBuffers = opts.stems
    .map((s) => opts.buffers.get(s.id))
    .filter((b): b is AudioBuffer => Boolean(b));
  if (activeBuffers.length === 0) {
    throw new Error('No audio stems loaded to export.');
  }

  const sampleRate = opts.sampleRate ?? activeBuffers[0].sampleRate ?? 44100;
  const maxDuration = Math.max(...activeBuffers.map((b) => b.duration));
  const tailSec =
    opts.room.wetMix > 0.02
      ? Math.min(3.5, (ROOM_IR_PROFILES[opts.room.preset]?.rt60Sec ?? 1.5) * 0.75 * opts.room.roomSize)
      : 0.1;
  const totalDuration = maxDuration + tailSec;
  const totalFrames = Math.max(1, Math.ceil(totalDuration * sampleRate));

  opts.onStatus?.('Building offline HRTF spatial graph…', 10);
  const offlineCtx = new OfflineAudioContext(2, totalFrames, sampleRate);
  const master = buildSpatialMasterGraph(offlineCtx, opts.room);
  master.output.connect(offlineCtx.destination);

  const anySolo = opts.stems.some((s) => s.solo);
  const controlRate = opts.controlRateHz ?? 50;
  const dt = 1 / controlRate;

  opts.onStatus?.('Scheduling 3D trajectories & automation…', 25);
  for (const stem of opts.stems) {
    const buf = opts.buffers.get(stem.id);
    if (!buf) continue;
    const audible = !stem.muted && (!anySolo || stem.solo);
    if (!audible || stem.gain <= 0.0001) continue;

    const chain = buildStemSpatialChain(offlineCtx, master, stem, opts.room, false);
    chain.inputGain.gain.setValueAtTime(stem.gain, 0);

    // Pre-schedule every control step across the entire track + reverb tail
    for (let t = 0; t <= totalDuration; t += dt) {
      const pos = evaluateMotion(stem, Math.min(t, maxDuration), opts.bpm);
      applyStemPositionToChain(chain, pos, stem.spreadDeg, opts.room.airAbsorption, t, 0);
    }

    const src = offlineCtx.createBufferSource();
    src.buffer = buf;
    src.connect(chain.inputGain);
    src.start(0);
  }

  opts.onStatus?.('Rendering binaural audio offline…', 45);
  return offlineCtx.startRendering();
}

export async function exportSpatialAudio(opts: OfflineExportOptions): Promise<Blob> {
  const rendered = await renderSpatialMixOffline(opts);
  const channelData: StereoChannelData = {
    left: rendered.getChannelData(0),
    right: rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : rendered.getChannelData(0),
    sampleRate: rendered.sampleRate,
  };

  switch (opts.format) {
    case 'wav32f':
      opts.onStatus?.('Encoding 32-bit IEEE Float WAV…', 85);
      return new Blob([encodeWav32FloatFromChannels(channelData).slice()], { type: 'audio/wav' });
    case 'wav16':
      opts.onStatus?.('Encoding 16-bit TPDF-dithered WAV…', 85);
      return new Blob([encodeWav16DitheredFromChannels(channelData).slice()], { type: 'audio/wav' });
    case 'mp3': {
      opts.onStatus?.('Encoding 320 kbps MP3…', 85);
      const chunks = encodeMp3FromChannels(channelData, 320);
      return new Blob(chunks.map((c) => c.slice()), { type: 'audio/mpeg' });
    }
    case 'wav24':
    default:
      opts.onStatus?.('Encoding 24-bit Lossless WAV…', 85);
      return new Blob([encodeWav24FromChannels(channelData).slice()], { type: 'audio/wav' });
  }
}

export function buildSpatialExportFilename(
  projectTitle: string,
  presetName: string | null,
  format: ExportFormat
): string {
  const cleanTitle =
    projectTitle
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Burns8D_Track';
  const cleanPreset = presetName
    ? '_' + presetName.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')
    : '_8D';
  const ext = format === 'mp3' ? 'mp3' : 'wav';
  const suffix = format === 'wav32f' ? '_32f' : format === 'wav16' ? '_16bit' : '';
  return `${cleanTitle}${cleanPreset}${suffix}.${ext}`;
}
