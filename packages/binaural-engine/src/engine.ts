import {
  clamp,
  type RoomAcousticsConfig,
  type StemSpatialConfig,
  type Vec3,
} from '@burns-8d/core';
import { evaluateMotion } from '@burns-8d/trajectories';
import {
  applyBassAnchorToChain,
  applyStemPositionToChain,
  buildSpatialMasterGraph,
  buildStemSpatialChain,
  type SpatialMasterGraph,
  type StemSpatialChain,
} from './graph';
import { createRoomIrAudioBuffer } from './reverb';

export interface LoadedStemBuffer {
  id: string;
  buffer: AudioBuffer;
}

export interface EngineCallbacks {
  onTimeUpdate?: (timeSec: number, isPlaying: boolean) => void;
  onStemPositions?: (positions: Record<string, Vec3>) => void;
  onEnded?: () => void;
}

/**
 * Real-time Web Audio HRTF binaural engine with per-stem motion scheduling,
 * stereo spread, sub-bass anchoring, procedural room acoustics, A/B bypass,
 * and RMS metering.
 */
export class BinauralAudioEngine {
  private ctx: AudioContext | null = null;
  private master: SpatialMasterGraph | null = null;
  private chains = new Map<string, StemSpatialChain>();
  private buffers = new Map<string, AudioBuffer>();
  private stemConfigs = new Map<string, StemSpatialConfig>();
  private sources: AudioBufferSourceNode[] = [];

  private room: RoomAcousticsConfig;
  private bpm = 120;
  private bypass = false;
  private loop = true;
  private isPlaying = false;
  private pausedAtSec = 0;
  private startedAtCtxTime = 0;
  private durationSec = 0;
  private rafId: number | null = null;
  private rmsScratch = new Float32Array(256);
  private callbacks: EngineCallbacks;

  private lastReverbKey = '';

  constructor(room: RoomAcousticsConfig, callbacks: EngineCallbacks = {}) {
    this.room = { ...room };
    this.callbacks = callbacks;
  }

  public getAudioContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = buildSpatialMasterGraph(this.ctx, this.room);
      this.master.output.connect(this.ctx.destination);
      this.lastReverbKey = `${this.room.preset}:${this.room.roomSize.toFixed(2)}`;
      this.applyBypassState();
    }
    return this.ctx;
  }

  public async resumeContext(): Promise<void> {
    const ctx = this.getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getDuration(): number {
    return this.durationSec;
  }

  public getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) {
      return this.pausedAtSec;
    }
    const elapsed = this.ctx.currentTime - this.startedAtCtxTime;
    const raw = this.pausedAtSec + elapsed;
    if (this.durationSec <= 0) return raw;
    if (this.loop) {
      return raw % this.durationSec;
    }
    return Math.min(this.durationSec, raw);
  }

  public setBpm(bpm: number): void {
    this.bpm = clamp(bpm, 30, 260);
  }

  public setLoop(loop: boolean): void {
    this.loop = loop;
    for (const src of this.sources) {
      src.loop = loop;
    }
  }

  public setBypass(bypass: boolean): void {
    this.bypass = bypass;
    this.applyBypassState();
  }

  public getBypass(): boolean {
    return this.bypass;
  }

  private applyBypassState(): void {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.spatialMasterGain.gain.setTargetAtTime(this.bypass ? 0.0 : 1.0, now, 0.015);
    this.master.bypassMasterGain.gain.setTargetAtTime(this.bypass ? 1.0 : 0.0, now, 0.015);
  }

  /**
   * Loads stems and their spatial configs into the engine, replacing any previous session.
   */
  public loadSession(stems: StemSpatialConfig[], buffers: Map<string, AudioBuffer>): void {
    const wasPlaying = this.isPlaying;
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.pausedAtSec = 0;

    // Tear down old chains
    for (const chain of this.chains.values()) {
      chain.inputGain.disconnect();
      chain.dryGain.disconnect();
      chain.wetSend.disconnect();
      chain.bassBusGain.disconnect();
      chain.bypassGain.disconnect();
    }
    this.chains.clear();
    this.buffers.clear();
    this.stemConfigs.clear();

    const ctx = this.getAudioContext();
    const master = this.master!;

    let maxDur = 0;
    for (const stem of stems) {
      const buf = buffers.get(stem.id);
      if (!buf) continue;
      this.buffers.set(stem.id, buf);
      this.stemConfigs.set(stem.id, { ...stem, motion: { ...stem.motion }, position: { ...stem.position } });
      if (buf.duration > maxDur) maxDur = buf.duration;

      const chain = buildStemSpatialChain(ctx, master, stem, this.room, true);
      this.chains.set(stem.id, chain);
    }

    this.durationSec = maxDur;
    this.recomputeMuteSoloGains();
    this.updateSpatialPositions(0, 0);
    this.callbacks.onTimeUpdate?.(0, false);

    if (wasPlaying && maxDur > 0) {
      void this.play();
    }
  }

  public updateStemConfig(stem: StemSpatialConfig): void {
    const prev = this.stemConfigs.get(stem.id);
    this.stemConfigs.set(stem.id, {
      ...stem,
      motion: { ...stem.motion },
      position: { ...stem.position },
    });

    const chain = this.chains.get(stem.id);
    if (!chain || !this.ctx) return;

    const now = this.ctx.currentTime;
    if (!prev || prev.bassAnchor !== stem.bassAnchor) {
      applyBassAnchorToChain(chain, stem.bassAnchor, this.room.bassAnchorHz, now);
    }
    this.recomputeMuteSoloGains();

    // Update position immediately even while paused so dragging gives live visual feedback
    const pos = evaluateMotion(stem, this.getCurrentTime(), this.bpm);
    applyStemPositionToChain(chain, pos, stem.spreadDeg, this.room.airAbsorption, now, 0.015);
  }

  public updateAllStemConfigs(stems: StemSpatialConfig[]): void {
    for (const s of stems) {
      this.updateStemConfig(s);
    }
    this.pushPositionsSnapshot(this.getCurrentTime());
  }

  public updateRoomConfig(room: RoomAcousticsConfig): void {
    this.room = { ...room };
    if (!this.ctx || !this.master) return;

    const now = this.ctx.currentTime;
    this.master.roomBus.reverbWetGain.gain.setTargetAtTime(clamp(room.wetMix, 0, 1), now, 0.03);
    this.master.roomBus.earlyWetGain.gain.setTargetAtTime(
      clamp(room.earlyReflectionsMix, 0, 1),
      now,
      0.03
    );
    this.master.roomBus.earlyDelayL.delayTime.setTargetAtTime(
      clamp(0.013 * room.roomSize, 0.005, 0.08),
      now,
      0.03
    );
    this.master.roomBus.earlyDelayR.delayTime.setTargetAtTime(
      clamp(0.019 * room.roomSize, 0.007, 0.11),
      now,
      0.03
    );

    const reverbKey = `${room.preset}:${room.roomSize.toFixed(2)}`;
    if (reverbKey !== this.lastReverbKey) {
      this.lastReverbKey = reverbKey;
      this.master.roomBus.reverbConvolver.buffer = createRoomIrAudioBuffer(
        this.ctx,
        room.preset,
        room.roomSize
      );
    }

    for (const [id, chain] of this.chains.entries()) {
      const cfg = this.stemConfigs.get(id);
      if (cfg) {
        applyBassAnchorToChain(chain, cfg.bassAnchor, room.bassAnchorHz, now);
      }
    }
    this.updateSpatialPositions(this.getCurrentTime(), 0.02);
  }

  private recomputeMuteSoloGains(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const anySolo = Array.from(this.stemConfigs.values()).some((s) => s.solo);
    for (const [id, cfg] of this.stemConfigs.entries()) {
      const chain = this.chains.get(id);
      if (!chain) continue;
      const audible = !cfg.muted && (!anySolo || cfg.solo);
      const targetGain = audible ? clamp(cfg.gain, 0, 1.5) : 0;
      chain.inputGain.gain.setTargetAtTime(targetGain, now, 0.012);
    }
  }

  public async play(): Promise<void> {
    if (this.durationSec <= 0) return;
    await this.resumeContext();
    if (this.isPlaying) return;

    const ctx = this.getAudioContext();
    this.stopSourcesOnly();

    const offset = clamp(this.pausedAtSec, 0, Math.max(0, this.durationSec - 0.01));
    this.pausedAtSec = offset;
    this.startedAtCtxTime = ctx.currentTime;

    const newSources: AudioBufferSourceNode[] = [];
    for (const [id, buf] of this.buffers.entries()) {
      const chain = this.chains.get(id);
      if (!chain) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = this.loop;
      src.connect(chain.inputGain);
      const stemOffset = offset < buf.duration ? offset : 0;
      src.start(0, stemOffset);
      newSources.push(src);
    }

    this.sources = newSources;
    this.isPlaying = true;
    this.updateSpatialPositions(offset, 0);
    this.callbacks.onTimeUpdate?.(offset, true);
    this.startLoop();
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.pausedAtSec = this.getCurrentTime();
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.stopLoop();
    this.callbacks.onTimeUpdate?.(this.pausedAtSec, false);
  }

  public stop(): void {
    this.stopSourcesOnly();
    this.isPlaying = false;
    this.pausedAtSec = 0;
    this.stopLoop();
    this.updateSpatialPositions(0, 0);
    this.callbacks.onTimeUpdate?.(0, false);
  }

  public seek(timeSec: number): void {
    const clamped = clamp(timeSec, 0, Math.max(0, this.durationSec));
    const wasPlaying = this.isPlaying;
    if (wasPlaying) {
      this.stopSourcesOnly();
      this.isPlaying = false;
    }
    this.pausedAtSec = clamped;
    this.updateSpatialPositions(clamped, 0.008);
    this.callbacks.onTimeUpdate?.(clamped, wasPlaying);
    if (wasPlaying) {
      void this.play();
    }
  }

  public getStemLevels(): Record<string, number> {
    const levels: Record<string, number> = {};
    if (!this.isPlaying) return levels;
    for (const [id, chain] of this.chains.entries()) {
      const analyser = chain.analyser;
      if (!analyser) continue;
      analyser.getFloatTimeDomainData(this.rmsScratch);
      let sumSq = 0;
      for (let i = 0; i < this.rmsScratch.length; i++) {
        const s = this.rmsScratch[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / this.rmsScratch.length);
      levels[id] = clamp(rms * 2.8, 0, 1);
    }
    return levels;
  }

  public getCurrentPositions(timeSec = this.getCurrentTime()): Record<string, Vec3> {
    const out: Record<string, Vec3> = {};
    for (const [id, cfg] of this.stemConfigs.entries()) {
      out[id] = evaluateMotion(cfg, timeSec, this.bpm);
    }
    return out;
  }

  private pushPositionsSnapshot(timeSec: number): void {
    this.callbacks.onStemPositions?.(this.getCurrentPositions(timeSec));
  }

  private updateSpatialPositions(timeSec: number, smoothSec: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const positions: Record<string, Vec3> = {};
    for (const [id, cfg] of this.stemConfigs.entries()) {
      const pos = evaluateMotion(cfg, timeSec, this.bpm);
      positions[id] = pos;
      const chain = this.chains.get(id);
      if (chain) {
        applyStemPositionToChain(chain, pos, cfg.spreadDeg, this.room.airAbsorption, now, smoothSec);
      }
    }
    this.callbacks.onStemPositions?.(positions);
  }

  private stopSourcesOnly(): void {
    for (const src of this.sources) {
      try {
        src.stop();
      } catch {
        // Ignore if already stopped
      }
      src.disconnect();
    }
    this.sources = [];
  }

  private startLoop(): void {
    this.stopLoop();
    const tick = () => {
      if (!this.isPlaying || !this.ctx) return;
      const elapsed = this.ctx.currentTime - this.startedAtCtxTime;
      const raw = this.pausedAtSec + elapsed;
      if (!this.loop && this.durationSec > 0 && raw >= this.durationSec) {
        this.stop();
        this.callbacks.onEnded?.();
        return;
      }
      const timeSec = this.durationSec > 0 ? raw % this.durationSec : raw;
      this.updateSpatialPositions(timeSec, 0.018);
      this.callbacks.onTimeUpdate?.(timeSec, true);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.master = null;
    }
  }
}
