import { describe, expect, it } from 'vitest';
import {
  buildChunkWeightWindow,
  computeChunkOffsets,
  computeIstft,
  computeStft,
  reflectPad,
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
});
