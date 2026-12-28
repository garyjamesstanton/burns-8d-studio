import { describe, expect, it } from 'vitest';
import { createDefaultMotion, type StemSpatialConfig } from '@burns-8d/core';
import { evaluateMotion, getEffectiveSpeedHz, sampleTrajectoryPreview } from './evaluators';
import { simplifyKeyframes, simplifyPolyline3D } from './automation';

function makeStem(overrides?: Partial<StemSpatialConfig>): StemSpatialConfig {
  return {
    id: 's1',
    name: 'Test Stem',
    role: 'vocals',
    color: '#fff',
    gain: 1,
    muted: false,
    solo: false,
    spreadDeg: 10,
    bassAnchor: false,
    position: { x: 0, y: 0, z: -2 },
    motion: createDefaultMotion(),
    automation: [],
    ...overrides,
  };
}

describe('trajectories/evaluators', () => {
  it('evaluates static position identically across time', () => {
    const stem = makeStem({ position: { x: 1, y: 0.5, z: -3 }, motion: createDefaultMotion({ type: 'static' }) });
    expect(evaluateMotion(stem, 0)).toEqual({ x: 1, y: 0.5, z: -3 });
    expect(evaluateMotion(stem, 12.5)).toEqual({ x: 1, y: 0.5, z: -3 });
  });

  it('evaluates clockwise orbit correctly at quarter turns', () => {
    const stem = makeStem({
      motion: createDefaultMotion({ type: 'orbit', speedHz: 0.25, radius: 2, ellipticity: 1, direction: 1, phaseDeg: 0 }),
    });
    const t0 = evaluateMotion(stem, 0);
    expect(t0.x).toBeCloseTo(0, 4);
    expect(t0.z).toBeCloseTo(-2, 4);

    const t1 = evaluateMotion(stem, 1); // 90 deg -> right (+X)
    expect(t1.x).toBeCloseTo(2, 4);
    expect(t1.z).toBeCloseTo(0, 4);

    const t2 = evaluateMotion(stem, 2); // 180 deg -> rear (+Z)
    expect(t2.x).toBeCloseTo(0, 4);
    expect(t2.z).toBeCloseTo(2, 4);
  });

  it('computes BPM-synced speed Hz accurately', () => {
    const m = createDefaultMotion({ syncBpm: true, barsPerCycle: 4 });
    // At 120 BPM, 1 bar = 2 sec, 4 bars = 8 sec -> 0.125 Hz
    expect(getEffectiveSpeedHz(m, 120)).toBeCloseTo(0.125, 6);
  });

  it('evaluates figure8, pendulum, helix, and breathe without NaN', () => {
    const types = ['figure8', 'pendulum', 'helix', 'breathe'] as const;
    for (const type of types) {
      const stem = makeStem({ motion: createDefaultMotion({ type }) });
      const pts = sampleTrajectoryPreview(stem, 0, 10, 20);
      expect(pts).toHaveLength(20);
      for (const p of pts) {
        expect(Number.isFinite(p.x)).toBe(true);
        expect(Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(p.z)).toBe(true);
      }
    }
  });

  it('interpolates automation keyframes smoothly via Catmull-Rom', () => {
    const stem = makeStem({
      motion: createDefaultMotion({ type: 'automation' }),
      automation: [
        { time: 0, position: { x: -2, y: 0, z: -2 } },
        { time: 2, position: { x: 0, y: 1, z: -1 } },
        { time: 4, position: { x: 2, y: 0, z: -2 } },
      ],
    });
    expect(evaluateMotion(stem, 0)).toEqual({ x: -2, y: 0, z: -2 });
    const mid = evaluateMotion(stem, 2);
    expect(mid.x).toBeCloseTo(0, 4);
    expect(mid.y).toBeCloseTo(1, 4);
    expect(evaluateMotion(stem, 10)).toEqual({ x: 2, y: 0, z: -2 });
  });

  it('simplifies collinear keyframes and freehand polylines', () => {
    const kfs = [
      { time: 0, position: { x: 0, y: 0, z: 0 } },
      { time: 1, position: { x: 1, y: 0.01, z: 0 } },
      { time: 2, position: { x: 2, y: 0, z: 0 } },
    ];
    expect(simplifyKeyframes(kfs, 0.05)).toHaveLength(2);

    const pts = [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0.01, z: 0 },
      { x: 2, y: 0, z: 0 },
    ];
    expect(simplifyPolyline3D(pts, 0.05)).toHaveLength(2);
  });
});
