import { describe, expect, it } from 'vitest';
import {
  buildChunkWeightWindow,
  classifyHtDemucsOutputs,
  computeChunkOffsets,
  computeIstft,
  computeStft,
  demucsTriangularWindow,
  reflectPad,
  validateStemChunkFinite,
} from './htdemucs-dsp';

describe('stem-separator/htdemucs-dsp', () => {
  it('reconstructs a sine wave accurately through STFT -> iSTFT round-trip', () => {
    const n = 4096;
    const fftSize = 1024;
    const hopSize = 256;
    const signal = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      signal[i] = Math.sin((2 * Math.PI * 12 * i) / n);
    }

    const padded = reflectPad(signal, fftSize / 2, fftSize / 2);
    const stft = computeStft(padded, fftSize, hopSize);
    const recon = computeIstft(stft.real, stft.imag, stft.numFrames, stft.numBins, fftSize, hopSize, padded.length);

    let maxErr = 0;
    for (let i = 0; i < n; i++) {
      maxErr = Math.max(maxErr, Math.abs(recon[fftSize / 2 + i] - signal[i]));
    }
    expect(maxErr).toBeLessThan(1e-4);
  });

  it('computes overlap-add chunk offsets covering full signal length', () => {
    const offsets = computeChunkOffsets(1000, 300, 0.25);
    expect(offsets[0]).toBe(0);
    expect(offsets[offsets.length - 1] + 300).toBe(1000);
    for (let i = 1; i < offsets.length; i++) {
      expect(offsets[i]).toBeGreaterThan(offsets[i - 1]);
      expect(offsets[i]).toBeLessThan(offsets[i - 1] + 300);
    }
  });

  it('builds symmetric overlap crossfade weights in (0, 1]', () => {
    const w = buildChunkWeightWindow(200, 0.25);
    expect(w.length).toBe(200);
    expect(w[0]).toBeGreaterThan(0);
    expect(w[0]).toBeLessThan(0.1);
    expect(w[100]).toBe(1);
    expect(w[199]).toBeCloseTo(w[0], 5);
  });

  it('classifies HT-Demucs outputs strictly by tensor dims regardless of key order', () => {
    const timeArr = new Float32Array([0.1, -0.2]);
    const freqArr = new Float32Array([0.5, 0.6]);

    // Order 1: [time, freq]
    const res1 = classifyHtDemucsOutputs({
      out_a: { dims: [1, 4, 2, 10], data: timeArr },
      out_b: { dims: [1, 4, 4, 2048, 336], data: freqArr },
    });
    expect(res1.timeData).toBe(timeArr);
    expect(res1.freqData).toBe(freqArr);

    // Order 2: [freq, time] (reversed)
    const res2 = classifyHtDemucsOutputs({
      out_a: { dims: [1, 4, 4, 2048, 336], data: freqArr },
      out_b: { dims: [1, 4, 2, 10], data: timeArr },
    });
    expect(res2.timeData).toBe(timeArr);
    expect(res2.freqData).toBe(freqArr);
  });

  it('builds a valid Demucs triangular crossfade window peaking at 1.0', () => {
    const w = demucsTriangularWindow(200);
    expect(w.length).toBe(200);
    expect(w[0]).toBeGreaterThan(0);
    expect(w[99]).toBeCloseTo(1.0, 5);
    expect(w[100]).toBeCloseTo(1.0, 5);
    expect(w[199]).toBeGreaterThan(0);
    expect(w[199]).toBeCloseTo(w[0], 5);
  });

  it('rejects NaN, Infinity, and exploding stem values while accepting normal audio', () => {
    expect(validateStemChunkFinite([new Float32Array([0, -0.8, 1.2, -1.5])])).toBe(true);
    expect(validateStemChunkFinite([new Float32Array([0, Number.NaN, 0.1])])).toBe(false);
    expect(validateStemChunkFinite([new Float32Array([0, Number.POSITIVE_INFINITY])])).toBe(false);
    expect(validateStemChunkFinite([new Float32Array([0, 42.5])])).toBe(false);
    expect(validateStemChunkFinite([])).toBe(false);
  });
});
