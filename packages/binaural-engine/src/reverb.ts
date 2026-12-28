import { clamp, nextSignedNoise, seededPrng, type RoomPresetId } from '@burns-8d/core';

export interface RoomIrProfile {
  id: RoomPresetId;
  label: string;
  description: string;
  rt60Sec: number;
  preDelayMs: number;
  dampingCoeff: number; // higher = darker/warmer room
  earlyTapMs: readonly number[];
  seed: number;
  gainScale: number;
}

export const ROOM_IR_PROFILES: Record<RoomPresetId, RoomIrProfile> = {
  studio: {
    id: 'studio',
    label: 'Whisper Studio',
    description: 'Tight warm acoustic room — ideal for intimate Billie Eilish-style close vocals.',
    rt60Sec: 0.72,
    preDelayMs: 9,
    dampingCoeff: 0.68,
    earlyTapMs: [6.5, 11.2, 16.8, 22.1, 29.4, 37.0],
    seed: 104729,
    gainScale: 0.62,
  },
  club: {
    id: 'club',
    label: 'Live Club',
    description: 'Natural wood-walled venue with clear early reflections and punchy midrange.',
    rt60Sec: 1.35,
    preDelayMs: 16,
    dampingCoeff: 0.54,
    earlyTapMs: [10.4, 17.6, 25.1, 34.8, 44.2, 56.5, 68.1],
    seed: 22193,
    gainScale: 0.56,
  },
  hall: {
    id: 'hall',
    label: 'Concert Hall',
    description: 'Spacious binaural concert hall — classic viral 8D & Pentatonix choir externalization.',
    rt60Sec: 2.35,
    preDelayMs: 28,
    dampingCoeff: 0.45,
    earlyTapMs: [14.2, 23.8, 35.1, 47.9, 61.2, 74.5, 89.3, 106.0],
    seed: 77319,
    gainScale: 0.48,
  },
  cathedral: {
    id: 'cathedral',
    label: 'Cathedral',
    description: 'Vast reverberant stone dome with lush sweeping tails for cinematic 3D mixes.',
    rt60Sec: 4.1,
    preDelayMs: 42,
    dampingCoeff: 0.36,
    earlyTapMs: [18.5, 31.2, 46.7, 65.0, 84.3, 108.5, 134.2, 162.8],
    seed: 99137,
    gainScale: 0.4,
  },
  open_air: {
    id: 'open_air',
    label: 'Open Air',
    description: 'Subtle crisp outdoor ambience with quick decay and minimal buildup.',
    rt60Sec: 0.45,
    preDelayMs: 12,
    dampingCoeff: 0.72,
    earlyTapMs: [18.0, 32.5, 51.0],
    seed: 55109,
    gainScale: 0.38,
  },
};

export const ROOM_PRESET_LIST: readonly RoomIrProfile[] = [
  ROOM_IR_PROFILES.studio,
  ROOM_IR_PROFILES.club,
  ROOM_IR_PROFILES.hall,
  ROOM_IR_PROFILES.cathedral,
  ROOM_IR_PROFILES.open_air,
];

/**
 * Pure deterministic stereo impulse response generator (runs identically in browser & Node tests).
 */
export function generateProceduralRoomIR(
  sampleRate: number,
  preset: RoomPresetId,
  roomSize = 1.0
): { left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer>; tailSec: number } {
  const profile = ROOM_IR_PROFILES[preset] ?? ROOM_IR_PROFILES.hall;
  const sizeScale = clamp(roomSize, 0.5, 2.0);
  const rt60 = clamp(profile.rt60Sec * sizeScale, 0.25, 6.5);
  const preDelaySamples = Math.round((profile.preDelayMs * sizeScale * sampleRate) / 1000);
  const length = Math.max(1024, Math.ceil((rt60 + profile.preDelayMs / 1000) * sampleRate));

  const left = new Float32Array(length);
  const right = new Float32Array(length);

  const rngL = seededPrng(profile.seed);
  const rngR = seededPrng(profile.seed ^ 0x9e3779b9);

  // Early reflection spike cluster (decorrelated L/R wall taps for externalization)
  profile.earlyTapMs.forEach((tapMs, idx) => {
    const baseSample = Math.round((tapMs * sizeScale * sampleRate) / 1000);
    const amp = 0.55 * Math.pow(0.82, idx);
    const offsetL = baseSample + Math.round((rngL() - 0.5) * 0.0025 * sampleRate);
    const offsetR = baseSample + Math.round((rngR() - 0.5) * 0.0035 * sampleRate);
    const polarityL = idx % 2 === 0 ? 1 : -1;
    const polarityR = idx % 3 === 0 ? -1 : 1;

    if (offsetL >= 0 && offsetL < length) left[offsetL] += polarityL * amp;
    if (offsetR >= 0 && offsetR < length) right[offsetR] += polarityR * amp * 0.96;
  });

  // Diffuse exponentially decaying noise tail with gentle one-pole damping (warmer late tail)
  const decayRate = Math.log(1000) / rt60; // -60 dB at rt60
  let lpL = 0;
  let lpR = 0;
  const damp = clamp(profile.dampingCoeff, 0.15, 0.92);
  const oneMinusDamp = 1 - damp;
  const fadeInSamples = Math.max(1, Math.round(0.018 * sampleRate));

  for (let i = preDelaySamples; i < length; i++) {
    const tSec = (i - preDelaySamples) / sampleRate;
    const env = Math.exp(-decayRate * tSec);
    const fadeIn = i - preDelaySamples < fadeInSamples ? (i - preDelaySamples) / fadeInSamples : 1;

    // Slight frequency-dependent darkening over time for natural air damping
    const dynamicDamp = clamp(damp + (1 - damp) * Math.min(0.65, tSec / rt60) * 0.55, 0.1, 0.95);
    const k = i % 2 === 0 ? dynamicDamp : damp;
    const w = i % 2 === 0 ? 1 - dynamicDamp : oneMinusDamp;

    const rawL = nextSignedNoise(rngL);
    const rawR = nextSignedNoise(rngR);

    lpL = lpL * k + rawL * w;
    lpR = lpR * k + rawR * w;

    left[i] += lpL * env * fadeIn * 0.52;
    right[i] += lpR * env * fadeIn * 0.52;
  }

  // Normalize RMS energy so switching rooms stays loudness-consistent
  let energy = 0;
  for (let i = 0; i < length; i++) {
    energy += 0.5 * (left[i] * left[i] + right[i] * right[i]);
  }
  const rmsNorm = energy > 1e-9 ? profile.gainScale / Math.sqrt(energy * 0.08 + 1e-6) : 1;
  const clampedScale = clamp(rmsNorm, 0.08, 1.4);

  let peak = 0;
  for (let i = 0; i < length; i++) {
    left[i] *= clampedScale;
    right[i] *= clampedScale;
    const p = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (p > peak) peak = p;
  }
  if (peak > 0.95) {
    const down = 0.95 / peak;
    for (let i = 0; i < length; i++) {
      left[i] *= down;
      right[i] *= down;
    }
  }

  return { left, right, tailSec: rt60 };
}

/**
 * Generates a Web Audio API AudioBuffer impulse response for ConvolverNode.
 */
export function createRoomIrAudioBuffer(
  ctx: BaseAudioContext,
  preset: RoomPresetId,
  roomSize = 1.0
): AudioBuffer {
  const { left, right } = generateProceduralRoomIR(ctx.sampleRate, preset, roomSize);
  const buffer = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buffer.copyToChannel(left, 0);
  buffer.copyToChannel(right, 1);
  return buffer;
}
