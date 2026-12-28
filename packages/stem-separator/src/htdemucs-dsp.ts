/**
 * Hybrid Transformer Demucs (HT-Demucs) STFT / iSTFT pre/post-processing and
 * multi-stem overlap-add chunking utilities.
 */

export const HTDEMUCS_SAMPLE_RATE = 44100;
export const HTDEMUCS_FFT_SIZE = 4096;
export const HTDEMUCS_HOP_SIZE = 1024;
export const HTDEMUCS_SEGMENT_SAMPLES = 343980; // 7.8s @ 44.1 kHz
export const HTDEMUCS_SPEC_BINS = 2048;
export const HTDEMUCS_SPEC_FRAMES = 336;

interface Twiddles {
  real: Float32Array;
  imag: Float32Array;
}

const fftTwiddlesCache = new Map<number, Twiddles>();
const ifftTwiddlesCache = new Map<number, Twiddles>();
const hannWindowCache = new Map<number, Float32Array>();

function getFFTTwiddles(n: number): Twiddles {
  const existing = fftTwiddlesCache.get(n);
  if (existing) return existing;
  const real = new Float32Array(n / 2);
  const imag = new Float32Array(n / 2);
  for (let k = 0; k < n / 2; k++) {
    const angle = (-2 * Math.PI * k) / n;
    real[k] = Math.cos(angle);
    imag[k] = Math.sin(angle);
  }
  const tw = { real, imag };
  fftTwiddlesCache.set(n, tw);
  return tw;
}

function getIFFTTwiddles(n: number): Twiddles {
  const existing = ifftTwiddlesCache.get(n);
  if (existing) return existing;
  const real = new Float32Array(n / 2);
  const imag = new Float32Array(n / 2);
  for (let k = 0; k < n / 2; k++) {
    const angle = (2 * Math.PI * k) / n;
    real[k] = Math.cos(angle);
    imag[k] = Math.sin(angle);
  }
  const tw = { real, imag };
  ifftTwiddlesCache.set(n, tw);
  return tw;
}

function getPeriodicHannWindow(size: number): Float32Array {
  const existing = hannWindowCache.get(size);
  if (existing) return existing;
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / size));
  }
  hannWindowCache.set(size, win);
  return win;
}

function bitReverse(n: number, bits: number): number {
  let result = 0;
  for (let i = 0; i < bits; i++) {
    result = (result << 1) | (n & 1);
    n >>= 1;
  }
  return result;
}

export function fftReal(
  realOut: Float32Array,
  imagOut: Float32Array,
  realIn: Float32Array,
  n: number
): void {
  const bits = Math.log2(n) | 0;
  const tw = getFFTTwiddles(n);

  for (let i = 0; i < n; i++) {
    const j = bitReverse(i, bits);
    realOut[i] = realIn[j];
    imagOut[i] = 0;
  }

  for (let size = 2; size <= n; size *= 2) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const tReal = tw.real[k];
        const tImag = tw.imag[k];
        const idx1 = i + j;
        const idx2 = idx1 + half;
        const eReal = realOut[idx1];
        const eImag = imagOut[idx1];
        const oReal = realOut[idx2] * tReal - imagOut[idx2] * tImag;
        const oImag = realOut[idx2] * tImag + imagOut[idx2] * tReal;
        realOut[idx1] = eReal + oReal;
        imagOut[idx1] = eImag + oImag;
        realOut[idx2] = eReal - oReal;
        imagOut[idx2] = eImag - oImag;
      }
    }
  }
}

export function ifftComplex(
  realOut: Float32Array,
  imagOut: Float32Array,
  realIn: Float32Array,
  imagIn: Float32Array,
  n: number
): void {
  const bits = Math.log2(n) | 0;
  const tw = getIFFTTwiddles(n);

  for (let i = 0; i < n; i++) {
    const j = bitReverse(i, bits);
    realOut[i] = realIn[j];
    imagOut[i] = imagIn[j];
  }

  for (let size = 2; size <= n; size *= 2) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const tReal = tw.real[k];
        const tImag = tw.imag[k];
        const idx1 = i + j;
        const idx2 = idx1 + half;
        const eReal = realOut[idx1];
        const eImag = imagOut[idx1];
        const oReal = realOut[idx2] * tReal - imagOut[idx2] * tImag;
        const oImag = realOut[idx2] * tImag + imagOut[idx2] * tReal;
        realOut[idx1] = eReal + oReal;
        imagOut[idx1] = eImag + oImag;
        realOut[idx2] = eReal - oReal;
        imagOut[idx2] = eImag - oImag;
      }
    }
  }

  const invN = 1 / n;
  for (let i = 0; i < n; i++) {
    realOut[i] *= invN;
    imagOut[i] *= invN;
  }
}

export function reflectPad(signal: Float32Array, padLeft: number, padRight: number): Float32Array {
  const len = signal.length;
  const out = new Float32Array(padLeft + len + padRight);
  for (let i = 0; i < padLeft; i++) {
    out[i] = signal[Math.min(padLeft - i, len - 1)];
  }
  out.set(signal, padLeft);
  for (let i = 0; i < padRight; i++) {
    out[padLeft + len + i] = signal[Math.max(0, len - 2 - i)];
  }
  return out;
}

export function computeStft(signal: Float32Array, fftSize: number, hopSize: number) {
  const numFrames = Math.floor((signal.length - fftSize) / hopSize) + 1;
  const numBins = fftSize / 2 + 1;
  const win = getPeriodicHannWindow(fftSize);
  const scale = 1.0 / Math.sqrt(fftSize);

  const real = new Float32Array(numFrames * numBins);
  const imag = new Float32Array(numFrames * numBins);
  const frameReal = new Float32Array(fftSize);
  const frameImag = new Float32Array(fftSize);
  const windowed = new Float32Array(fftSize);

  for (let frame = 0; frame < numFrames; frame++) {
    const start = frame * hopSize;
    for (let i = 0; i < fftSize; i++) {
      windowed[i] = signal[start + i] * win[i];
    }
    fftReal(frameReal, frameImag, windowed, fftSize);
    const outOffset = frame * numBins;
    for (let k = 0; k < numBins; k++) {
      real[outOffset + k] = frameReal[k] * scale;
      imag[outOffset + k] = frameImag[k] * scale;
    }
  }
  return { real, imag, numFrames, numBins };
}

export function computeIstft(
  specReal: Float32Array,
  specImag: Float32Array,
  numFrames: number,
  numBins: number,
  fftSize: number,
  hopSize: number,
  outputLength: number
): Float32Array {
  const output = new Float32Array(outputLength);
  const windowSum = new Float32Array(outputLength);
  const win = getPeriodicHannWindow(fftSize);
  const scale = Math.sqrt(fftSize);

  const fullReal = new Float32Array(fftSize);
  const fullImag = new Float32Array(fftSize);
  const outReal = new Float32Array(fftSize);
  const outImag = new Float32Array(fftSize);

  for (let frame = 0; frame < numFrames; frame++) {
    fullReal.fill(0);
    fullImag.fill(0);
    const frameOffset = frame * numBins;
    for (let k = 0; k < numBins; k++) {
      fullReal[k] = specReal[frameOffset + k];
      fullImag[k] = specImag[frameOffset + k];
    }
    for (let k = 1; k < numBins - 1; k++) {
      fullReal[fftSize - k] = fullReal[k];
      fullImag[fftSize - k] = -fullImag[k];
    }

    ifftComplex(outReal, outImag, fullReal, fullImag, fftSize);

    const start = frame * hopSize;
    for (let i = 0; i < fftSize && start + i < outputLength; i++) {
      output[start + i] += outReal[i] * win[i] * scale;
      windowSum[start + i] += win[i] * win[i];
    }
  }

  for (let i = 0; i < outputLength; i++) {
    if (windowSum[i] > 1e-8) {
      output[i] /= windowSum[i];
    }
  }
  return output;
}

/**
 * Prepares dual-branch HT-Demucs 4-stem inputs (waveform [1,2,343980] + complex spec [1,4,2048,336]).
 */
export function prepareHtDemucsInputs(stereoFlat: Float32Array): {
  waveform: Float32Array;
  magSpec: Float32Array;
} {
  const inputLength = HTDEMUCS_SEGMENT_SAMPLES;
  const left = stereoFlat.subarray(0, inputLength);
  const right = stereoFlat.subarray(inputLength, 2 * inputLength);

  const le = Math.ceil(inputLength / HTDEMUCS_HOP_SIZE);
  const pad = Math.floor(HTDEMUCS_HOP_SIZE / 2) * 3;
  const padRight = pad + le * HTDEMUCS_HOP_SIZE - inputLength;
  const centerPad = HTDEMUCS_FFT_SIZE / 2;

  const centeredLeft = reflectPad(reflectPad(left, pad, padRight), centerPad, centerPad);
  const centeredRight = reflectPad(reflectPad(right, pad, padRight), centerPad, centerPad);

  const stftLeft = computeStft(centeredLeft, HTDEMUCS_FFT_SIZE, HTDEMUCS_HOP_SIZE);
  const stftRight = computeStft(centeredRight, HTDEMUCS_FFT_SIZE, HTDEMUCS_HOP_SIZE);

  const numBins = HTDEMUCS_SPEC_BINS;
  const numFrames = HTDEMUCS_SPEC_FRAMES;
  const planeSize = numBins * numFrames;
  const frameOffset = 2;

  const magSpec = new Float32Array(4 * planeSize);
  for (let f = 0; f < numFrames; f++) {
    const srcFrameOffset = (f + frameOffset) * stftLeft.numBins;
    for (let b = 0; b < numBins; b++) {
      const srcIdx = srcFrameOffset + b;
      const dstIdx = b * numFrames + f;
      magSpec[dstIdx] = stftLeft.real[srcIdx];
      magSpec[planeSize + dstIdx] = stftLeft.imag[srcIdx];
      magSpec[2 * planeSize + dstIdx] = stftRight.real[srcIdx];
      magSpec[3 * planeSize + dstIdx] = stftRight.imag[srcIdx];
    }
  }

  return { waveform: stereoFlat, magSpec };
}

/**
 * Reconstructs one stereo stem (flat [2 * 343980]) from HT-Demucs dual time + frequency branches.
 */
export function extractHtDemucsTrackWaveform(
  timeData: Float32Array,
  freqData: Float32Array | null,
  trackIndex: number
): Float32Array {
  const samples = HTDEMUCS_SEGMENT_SAMPLES;
  const out = new Float32Array(2 * samples);
  const timeTrackBase = trackIndex * 2 * samples;
  out.set(timeData.subarray(timeTrackBase, timeTrackBase + 2 * samples));

  if (!freqData) return out;

  const numBins = HTDEMUCS_SPEC_BINS;
  const numFrames = HTDEMUCS_SPEC_FRAMES;
  const planeSize = numBins * numFrames;
  const paddedBins = numBins + 1;
  const paddedFrames = numFrames + 4;
  const trackBase = trackIndex * 4 * planeSize;

  const leftPadReal = new Float32Array(paddedFrames * paddedBins);
  const leftPadImag = new Float32Array(paddedFrames * paddedBins);
  const rightPadReal = new Float32Array(paddedFrames * paddedBins);
  const rightPadImag = new Float32Array(paddedFrames * paddedBins);

  for (let f = 0; f < numFrames; f++) {
    const dstFrameOffset = (f + 2) * paddedBins;
    for (let b = 0; b < numBins; b++) {
      const srcOffset = b * numFrames + f;
      const dstIdx = dstFrameOffset + b;
      leftPadReal[dstIdx] = freqData[trackBase + srcOffset];
      leftPadImag[dstIdx] = freqData[trackBase + planeSize + srcOffset];
      rightPadReal[dstIdx] = freqData[trackBase + 2 * planeSize + srcOffset];
      rightPadImag[dstIdx] = freqData[trackBase + 3 * planeSize + srcOffset];
    }
  }

  const centerPad = HTDEMUCS_FFT_SIZE / 2;
  const pad = Math.floor(HTDEMUCS_HOP_SIZE / 2) * 3;
  const istftLength = (paddedFrames - 1) * HTDEMUCS_HOP_SIZE + HTDEMUCS_FFT_SIZE;
  const totalOffset = centerPad + pad;

  const freqLeft = computeIstft(
    leftPadReal,
    leftPadImag,
    paddedFrames,
    paddedBins,
    HTDEMUCS_FFT_SIZE,
    HTDEMUCS_HOP_SIZE,
    istftLength
  );
  const freqRight = computeIstft(
    rightPadReal,
    rightPadImag,
    paddedFrames,
    paddedBins,
    HTDEMUCS_FFT_SIZE,
    HTDEMUCS_HOP_SIZE,
    istftLength
  );

  for (let i = 0; i < samples; i++) {
    out[i] += freqLeft[totalOffset + i];
    out[samples + i] += freqRight[totalOffset + i];
  }
  return out;
}

/**
 * Generates triangular crossfade weights for overlap-add chunk stitching.
 */
export function buildChunkWeightWindow(segmentSamples: number, overlapRatio: number): Float32Array {
  const weights = new Float32Array(segmentSamples);
  const fade = Math.max(1, Math.min(Math.floor(segmentSamples / 2), Math.floor(segmentSamples * overlapRatio)));
  for (let i = 0; i < segmentSamples; i++) {
    if (i < fade) {
      weights[i] = (i + 1) / fade;
    } else if (i >= segmentSamples - fade) {
      weights[i] = (segmentSamples - i) / fade;
    } else {
      weights[i] = 1.0;
    }
  }
  return weights;
}

/**
 * Computes chunk start offsets covering totalSamples with the requested overlap ratio (0.25 or 0.5).
 */
export function computeChunkOffsets(
  totalSamples: number,
  segmentSamples: number,
  overlapRatio: number
): number[] {
  if (totalSamples <= segmentSamples) return [0];
  const step = Math.max(1, Math.floor(segmentSamples * (1 - overlapRatio)));
  const offsets: number[] = [];
  let pos = 0;
  while (pos + segmentSamples < totalSamples) {
    offsets.push(pos);
    pos += step;
  }
  offsets.push(Math.max(0, totalSamples - segmentSamples));
  return offsets;
}

/**
 * Classifies HT-Demucs 4-stem ONNX output tensors strictly by shape rather than
 * assuming outputNames[0]/[1] order (prevents feeding 5D spectrogram bins as raw PCM audio).
 */
export function classifyHtDemucsOutputs(
  outputs: Record<string, { dims: readonly number[]; data: Float32Array }>
): { timeData: Float32Array | null; freqData: Float32Array | null } {
  let timeData: Float32Array | null = null;
  let freqData: Float32Array | null = null;
  for (const tensor of Object.values(outputs)) {
    if (!tensor) continue;
    if (tensor.dims.length === 4 && tensor.dims[2] === 2) {
      timeData = tensor.data;
    } else if (tensor.dims.length === 5 && tensor.dims[2] === 4) {
      freqData = tensor.data;
    }
  }
  return { timeData, freqData };
}

/**
 * Classic Demucs triangular crossfade window peaking at 1.0 in the midpoint and
 * tapering smoothly to > 0 at segment boundaries for overlap-add reconstruction.
 */
export function demucsTriangularWindow(segmentSamples: number): Float32Array {
  const weights = new Float32Array(segmentSamples);
  const half = Math.floor(segmentSamples / 2);
  for (let i = 0; i < half; i++) {
    weights[i] = (i + 1) / half;
  }
  for (let i = half; i < segmentSamples; i++) {
    weights[i] = (segmentSamples - i) / (segmentSamples - half);
  }
  return weights;
}

/**
 * Verifies every sample across all stems in a chunk is finite and within plausible audio bounds.
 * Catches corrupted mobile WebGPU shader outputs (NaN/Inf/exploding values) so we can fall back to WASM.
 */
export function validateStemChunkFinite(chunkStems: Float32Array[], maxAbs = 15): boolean {
  if (chunkStems.length === 0) return false;
  for (const stem of chunkStems) {
    if (stem.length === 0) return false;
    for (let i = 0; i < stem.length; i++) {
      const v = stem[i];
      if (!Number.isFinite(v) || Math.abs(v) > maxAbs) {
        return false;
      }
    }
  }
  return true;
}
