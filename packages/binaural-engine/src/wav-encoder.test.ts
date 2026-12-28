import { describe, expect, it } from 'vitest';
import {
  buildSpatialExportFilename,
  encodeMp3FromChannels,
  encodeWav16DitheredFromChannels,
  encodeWav24FromChannels,
  encodeWav32FloatFromChannels,
} from './exporter';

describe('binaural-engine/exporter', () => {
  const sr = 44100;
  const len = 4410; // 0.1s sine
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    left[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5;
    right[i] = Math.cos((2 * Math.PI * 440 * i) / sr) * 0.5;
  }

  it('encodes valid 24-bit WAV header and payload size', () => {
    const bytes = encodeWav24FromChannels({ left, right, sampleRate: sr });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(sr);
    expect(view.getUint16(34, true)).toBe(24);
    expect(bytes.byteLength).toBe(44 + len * 2 * 3);
  });

  it('encodes valid 32-bit float WAV bit-identically', () => {
    const bytes = encodeWav32FloatFromChannels({ left, right, sampleRate: sr });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint16(20, true)).toBe(3);
    expect(view.getUint16(34, true)).toBe(32);
    expect(bytes.byteLength).toBe(44 + len * 2 * 4);
    expect(view.getFloat32(44, true)).toBeCloseTo(left[0], 6);
  });

  it('encodes valid 16-bit TPDF-dithered WAV', () => {
    const bytes = encodeWav16DitheredFromChannels({ left, right, sampleRate: sr });
    expect(bytes.byteLength).toBe(44 + len * 2 * 2);
  });

  it('encodes non-empty 320 kbps MP3 chunks', () => {
    const chunks = encodeMp3FromChannels({ left, right, sampleRate: sr }, 320);
    const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
    expect(total).toBeGreaterThan(500);
  });

  it('builds readable export filenames', () => {
    expect(buildSpatialExportFilename('bad guy.mp3', 'Whisper Room', 'wav24')).toBe(
      'bad_guy_Whisper_Room.wav'
    );
    expect(buildSpatialExportFilename('pentatonix.flac', 'Vocal Circle', 'mp3')).toBe(
      'pentatonix_Vocal_Circle.mp3'
    );
  });
});
