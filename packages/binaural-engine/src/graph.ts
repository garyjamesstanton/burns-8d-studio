import {
  cartesianToSpherical,
  clamp,
  sphericalToCartesian,
  type RoomAcousticsConfig,
  type StemSpatialConfig,
  type Vec3,
} from '@burns-8d/core';
import { createRoomIrAudioBuffer } from './reverb';

export interface StemSpatialChain {
  stemId: string;
  inputGain: GainNode;
  bypassGain: GainNode;
  spatialSendGain: GainNode;
  lowpass1: BiquadFilterNode;
  lowpass2: BiquadFilterNode;
  bassBusGain: GainNode;
  highpass1: BiquadFilterNode;
  highpass2: BiquadFilterNode;
  splitter: ChannelSplitterNode;
  pannerL: PannerNode;
  pannerR: PannerNode;
  airFilter: BiquadFilterNode;
  dryGain: GainNode;
  wetSend: GainNode;
  analyser?: AnalyserNode;
}

export interface RoomAcousticsBus {
  input: GainNode;
  reverbConvolver: ConvolverNode;
  reverbWetGain: GainNode;
  earlyDelayL: DelayNode;
  earlyDelayR: DelayNode;
  earlyGainL: GainNode;
  earlyGainR: GainNode;
  earlyMerger: ChannelMergerNode;
  earlyWetGain: GainNode;
  output: GainNode;
}

export interface SpatialMasterGraph {
  spatialDryBus: GainNode;
  bassAnchorBus: GainNode;
  bypassBus: GainNode;
  roomBus: RoomAcousticsBus;
  spatialMasterGain: GainNode;
  bypassMasterGain: GainNode;
  limiter: DynamicsCompressorNode;
  output: GainNode;
}

export function computeAirAbsorptionCutoffHz(distanceMeters: number, enabled: boolean): number {
  if (!enabled) return 20000;
  const excess = Math.max(0, distanceMeters - 0.85);
  return clamp(20000 * Math.exp(-0.2 * excess), 2200, 20000);
}

export function computeDistanceWetSend(distanceMeters: number): number {
  return clamp(0.18 + Math.max(0, distanceMeters - 0.6) * 0.14, 0.15, 0.95);
}

/**
 * Computes left/right virtual sub-source coordinates around an anchor position
 * for natural stereo width without collapsing stereo stems to a thin mono point.
 */
export function computeSpreadSubSources(
  position: Vec3,
  spreadDeg: number
): { left: Vec3; right: Vec3; radius: number } {
  const sph = cartesianToSpherical(position);
  const r = Math.max(0.25, sph.radius);
  const halfSpread = clamp(spreadDeg, 0, 120) * 0.5;
  if (halfSpread < 0.25) {
    return { left: position, right: position, radius: r };
  }
  return {
    left: sphericalToCartesian({
      azimuthDeg: sph.azimuthDeg - halfSpread,
      elevationDeg: sph.elevationDeg,
      radius: r,
    }),
    right: sphericalToCartesian({
      azimuthDeg: sph.azimuthDeg + halfSpread,
      elevationDeg: sph.elevationDeg,
      radius: r,
    }),
    radius: r,
  };
}

function createHrtfPanner(ctx: BaseAudioContext): PannerNode {
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = 1.0;
  p.maxDistance = 20.0;
  p.rolloffFactor = 0.85;
  p.coneInnerAngle = 360;
  p.coneOuterAngle = 360;
  p.coneOuterGain = 0;
  return p;
}

export function setPannerPositionAtTime(
  panner: PannerNode,
  pos: Vec3,
  time: number,
  smoothTimeConstSec: number
): void {
  if (smoothTimeConstSec > 0) {
    panner.positionX.setTargetAtTime(pos.x, time, smoothTimeConstSec);
    panner.positionY.setTargetAtTime(pos.y, time, smoothTimeConstSec);
    panner.positionZ.setTargetAtTime(pos.z, time, smoothTimeConstSec);
  } else {
    panner.positionX.setValueAtTime(pos.x, time);
    panner.positionY.setValueAtTime(pos.y, time);
    panner.positionZ.setValueAtTime(pos.z, time);
  }
}

export function buildRoomAcousticsBus(
  ctx: BaseAudioContext,
  room: RoomAcousticsConfig
): RoomAcousticsBus {
  const input = ctx.createGain();
  input.gain.value = 1.0;

  // Diffuse procedural HRTF-friendly convolution reverb
  const reverbConvolver = ctx.createConvolver();
  reverbConvolver.normalize = false;
  reverbConvolver.buffer = createRoomIrAudioBuffer(ctx, room.preset, room.roomSize);
  const reverbWetGain = ctx.createGain();
  reverbWetGain.gain.value = clamp(room.wetMix, 0, 1);

  input.connect(reverbConvolver);
  reverbConvolver.connect(reverbWetGain);

  // Subtle decorrelated early wall reflections for immediate out-of-head externalization
  const earlyDelayL = ctx.createDelay(0.15);
  const earlyDelayR = ctx.createDelay(0.15);
  earlyDelayL.delayTime.value = clamp(0.013 * room.roomSize, 0.005, 0.08);
  earlyDelayR.delayTime.value = clamp(0.019 * room.roomSize, 0.007, 0.11);

  const earlyTone = ctx.createBiquadFilter();
  earlyTone.type = 'lowpass';
  earlyTone.frequency.value = 5200;

  const earlyGainL = ctx.createGain();
  const earlyGainR = ctx.createGain();
  earlyGainL.gain.value = 0.45;
  earlyGainR.gain.value = 0.42;

  const earlyMerger = ctx.createChannelMerger(2);
  const earlyWetGain = ctx.createGain();
  earlyWetGain.gain.value = clamp(room.earlyReflectionsMix, 0, 1);

  input.connect(earlyTone);
  earlyTone.connect(earlyDelayL);
  earlyTone.connect(earlyDelayR);
  earlyDelayL.connect(earlyGainL);
  earlyDelayR.connect(earlyGainR);
  earlyGainL.connect(earlyMerger, 0, 0);
  earlyGainR.connect(earlyMerger, 0, 1);
  earlyMerger.connect(earlyWetGain);

  const output = ctx.createGain();
  output.gain.value = 1.0;
  reverbWetGain.connect(output);
  earlyWetGain.connect(output);

  return {
    input,
    reverbConvolver,
    reverbWetGain,
    earlyDelayL,
    earlyDelayR,
    earlyGainL,
    earlyGainR,
    earlyMerger,
    earlyWetGain,
    output,
  };
}

/**
 * Creates the shared master bus used identically by both live AudioContext and OfflineAudioContext.
 */
export function buildSpatialMasterGraph(
  ctx: BaseAudioContext,
  room: RoomAcousticsConfig
): SpatialMasterGraph {
  // Ensure listener sits at origin facing -Z
  const listener = ctx.listener;
  if (listener.positionX) {
    listener.positionX.value = 0;
    listener.positionY.value = 0;
    listener.positionZ.value = 0;
    listener.forwardX.value = 0;
    listener.forwardY.value = 0;
    listener.forwardZ.value = -1;
    listener.upX.value = 0;
    listener.upY.value = 1;
    listener.upZ.value = 0;
  } else {
    listener.setPosition(0, 0, 0);
    listener.setOrientation(0, 0, -1, 0, 1, 0);
  }

  const spatialDryBus = ctx.createGain();
  const bassAnchorBus = ctx.createGain();
  const bypassBus = ctx.createGain();
  const roomBus = buildRoomAcousticsBus(ctx, room);

  const spatialMasterGain = ctx.createGain();
  spatialMasterGain.gain.value = 1.0;
  const bypassMasterGain = ctx.createGain();
  bypassMasterGain.gain.value = 0.0;

  spatialDryBus.connect(spatialMasterGain);
  bassAnchorBus.connect(spatialMasterGain);
  roomBus.output.connect(spatialMasterGain);
  bypassBus.connect(bypassMasterGain);

  // Clean protective ceiling limiter to prevent clipping when multiple stems + reverb sum
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 3;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.08;

  const output = ctx.createGain();
  output.gain.value = 1.0;

  spatialMasterGain.connect(limiter);
  bypassMasterGain.connect(limiter);
  limiter.connect(output);

  return {
    spatialDryBus,
    bassAnchorBus,
    bypassBus,
    roomBus,
    spatialMasterGain,
    bypassMasterGain,
    limiter,
    output,
  };
}

/**
 * Builds the per-stem spatial DSP chain:
 * - Input gain (volume + mute/solo)
 * - Optional 4th-order Linkwitz-Riley crossover for sub-bass anchor (< bassAnchorHz stays centered mono)
 * - Dual-sub-source stereo spread HRTF PannerNodes
 * - Distance-linked air-absorption lowpass filter
 * - Distance-linked wet send to shared room acoustics bus
 */
export function buildStemSpatialChain(
  ctx: BaseAudioContext,
  master: SpatialMasterGraph,
  stem: StemSpatialConfig,
  room: RoomAcousticsConfig,
  includeAnalyser = false
): StemSpatialChain {
  const inputGain = ctx.createGain();
  inputGain.gain.value = stem.gain;

  // Direct bypass feed for lossless A/B comparison
  const bypassGain = ctx.createGain();
  bypassGain.gain.value = 1.0;
  inputGain.connect(bypassGain);
  bypassGain.connect(master.bypassBus);

  const spatialSendGain = ctx.createGain();
  spatialSendGain.gain.value = 1.0;
  inputGain.connect(spatialSendGain);

  // 4th-order Linkwitz-Riley crossover (two cascaded 2nd-order Butterworth Q=0.7071)
  const cutoff = clamp(room.bassAnchorHz, 40, 220);

  const lowpass1 = ctx.createBiquadFilter();
  lowpass1.type = 'lowpass';
  lowpass1.frequency.value = cutoff;
  lowpass1.Q.value = Math.SQRT1_2;

  const lowpass2 = ctx.createBiquadFilter();
  lowpass2.type = 'lowpass';
  lowpass2.frequency.value = cutoff;
  lowpass2.Q.value = Math.SQRT1_2;

  const bassBusGain = ctx.createGain();
  bassBusGain.gain.value = stem.bassAnchor ? 1.0 : 0.0;

  const highpass1 = ctx.createBiquadFilter();
  highpass1.type = 'highpass';
  highpass1.frequency.value = stem.bassAnchor ? cutoff : 12;
  highpass1.Q.value = Math.SQRT1_2;

  const highpass2 = ctx.createBiquadFilter();
  highpass2.type = 'highpass';
  highpass2.frequency.value = stem.bassAnchor ? cutoff : 12;
  highpass2.Q.value = Math.SQRT1_2;

  spatialSendGain.connect(lowpass1);
  lowpass1.connect(lowpass2);
  lowpass2.connect(bassBusGain);
  bassBusGain.connect(master.bassAnchorBus);

  spatialSendGain.connect(highpass1);
  highpass1.connect(highpass2);

  // Stereo dual-panner spread HRTF spatializer
  const splitter = ctx.createChannelSplitter(2);
  const pannerL = createHrtfPanner(ctx);
  const pannerR = createHrtfPanner(ctx);

  highpass2.connect(splitter);
  splitter.connect(pannerL, 0);
  splitter.connect(pannerR, 1);

  const airFilter = ctx.createBiquadFilter();
  airFilter.type = 'lowpass';
  airFilter.frequency.value = 20000;
  airFilter.Q.value = 0.5;

  const dryGain = ctx.createGain();
  dryGain.gain.value = 0.92;

  const wetSend = ctx.createGain();
  wetSend.gain.value = 0.3;

  pannerL.connect(airFilter);
  pannerR.connect(airFilter);
  airFilter.connect(dryGain);
  dryGain.connect(master.spatialDryBus);
  airFilter.connect(wetSend);
  wetSend.connect(master.roomBus.input);

  let analyser: AnalyserNode | undefined;
  if (includeAnalyser) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    inputGain.connect(analyser);
  }

  return {
    stemId: stem.id,
    inputGain,
    bypassGain,
    spatialSendGain,
    lowpass1,
    lowpass2,
    bassBusGain,
    highpass1,
    highpass2,
    splitter,
    pannerL,
    pannerR,
    airFilter,
    dryGain,
    wetSend,
    analyser,
  };
}

export function applyStemPositionToChain(
  chain: StemSpatialChain,
  position: Vec3,
  spreadDeg: number,
  airAbsorptionEnabled: boolean,
  time: number,
  smoothTimeConstSec: number
): void {
  const { left, right, radius } = computeSpreadSubSources(position, spreadDeg);
  setPannerPositionAtTime(chain.pannerL, left, time, smoothTimeConstSec);
  setPannerPositionAtTime(chain.pannerR, right, time, smoothTimeConstSec);

  const cutoffHz = computeAirAbsorptionCutoffHz(radius, airAbsorptionEnabled);
  const wetAmount = computeDistanceWetSend(radius);

  if (smoothTimeConstSec > 0) {
    chain.airFilter.frequency.setTargetAtTime(cutoffHz, time, smoothTimeConstSec);
    chain.wetSend.gain.setTargetAtTime(wetAmount, time, smoothTimeConstSec);
  } else {
    chain.airFilter.frequency.setValueAtTime(cutoffHz, time);
    chain.wetSend.gain.setValueAtTime(wetAmount, time);
  }
}

export function applyBassAnchorToChain(
  chain: StemSpatialChain,
  enabled: boolean,
  bassAnchorHz: number,
  time: number
): void {
  const cutoff = clamp(bassAnchorHz, 40, 220);
  chain.lowpass1.frequency.setTargetAtTime(cutoff, time, 0.02);
  chain.lowpass2.frequency.setTargetAtTime(cutoff, time, 0.02);
  chain.bassBusGain.gain.setTargetAtTime(enabled ? 1.0 : 0.0, time, 0.02);
  chain.highpass1.frequency.setTargetAtTime(enabled ? cutoff : 12, time, 0.02);
  chain.highpass2.frequency.setTargetAtTime(enabled ? cutoff : 12, time, 0.02);
}
