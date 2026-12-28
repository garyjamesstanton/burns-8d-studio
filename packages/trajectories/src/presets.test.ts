import { describe, expect, it } from 'vitest';
import { createDefaultMotion, validateSpatialPreset, type StemSpatialConfig } from '@burns-8d/core';
import { applyPresetToStems, BUILTIN_PRESETS, getPresetById } from './presets';

describe('trajectories/presets', () => {
  it('all built-in presets pass schemaVersion 1 validation', () => {
    expect(BUILTIN_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of BUILTIN_PRESETS) {
      const res = validateSpatialPreset(preset);
      expect(res.valid, `${preset.id}: ${res.errors.join(', ')}`).toBe(true);
    }
  });

  it('applies Pentatonix Vocal Circle preset to multi-stem session', () => {
    const preset = getPresetById('pentatonix-vocal-circle');
    expect(preset).toBeDefined();

    const stems: StemSpatialConfig[] = [
      {
        id: 'lead',
        name: 'Lead Vocal',
        role: 'lead_vocals',
        color: '#f472b6',
        gain: 1,
        muted: false,
        solo: false,
        spreadDeg: 20,
        bassAnchor: false,
        position: { x: 0, y: 0, z: -2 },
        motion: createDefaultMotion(),
        automation: [],
      },
      {
        id: 'bgv',
        name: 'Backing Vocals',
        role: 'backing_vocals',
        color: '#c084fc',
        gain: 1,
        muted: false,
        solo: false,
        spreadDeg: 20,
        bassAnchor: false,
        position: { x: 0, y: 0, z: 2 },
        motion: createDefaultMotion(),
        automation: [],
      },
      {
        id: 'bass',
        name: 'Bass',
        role: 'bass',
        color: '#22c55e',
        gain: 1,
        muted: false,
        solo: false,
        spreadDeg: 20,
        bassAnchor: false,
        position: { x: 0, y: 0, z: -2 },
        motion: createDefaultMotion(),
        automation: [],
      },
    ];

    const applied = applyPresetToStems(stems, preset!);
    expect(applied[0].motion.type).toBe('breathe');
    expect(applied[1].motion.type).toBe('orbit');
    expect(applied[1].spreadDeg).toBeGreaterThan(60);
    expect(applied[2].motion.type).toBe('static');
    expect(applied[2].bassAnchor).toBe(true);
  });
});
