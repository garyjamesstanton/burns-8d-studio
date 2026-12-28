import { describe, expect, it } from 'vitest';
import {
  createDefaultRoomAcoustics,
  inferStemRoleFromFilename,
  parsePresetJson,
  serializePreset,
  validateSpatialPreset,
  type SpatialPreset,
} from './index';

describe('core/presets-schema', () => {
  const validPreset: SpatialPreset = {
    schemaVersion: 1,
    id: 'test-preset',
    name: 'Test Preset',
    description: 'Unit test spatial preset',
    category: 'custom',
    tags: ['test'],
    room: createDefaultRoomAcoustics(),
    defaultMotion: { type: 'orbit', speedHz: 0.1 },
    roleMappings: {
      vocals: {
        spreadDeg: 10,
        motion: { type: 'breathe' },
      },
    },
  };

  it('validates and round-trips a valid preset JSON', () => {
    const json = serializePreset(validPreset);
    const result = parsePresetJson(json);
    expect(result.valid).toBe(true);
    expect(result.value).toEqual(validPreset);
    expect(result.errors).toEqual([]);
  });

  it('rejects invalid schema version and malformed room fields', () => {
    const res = validateSpatialPreset({
      ...validPreset,
      schemaVersion: 2,
      room: { ...validPreset.room, wetMix: 1.8 },
    });
    expect(res.valid).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('infers stem roles accurately from filenames', () => {
    expect(inferStemRoleFromFilename('01_Lead_Vox.wav')).toBe('lead_vocals');
    expect(inferStemRoleFromFilename('harmony_bgv.flac')).toBe('backing_vocals');
    expect(inferStemRoleFromFilename('drums_kit.mp3')).toBe('drums');
    expect(inferStemRoleFromFilename('sub_bass.wav')).toBe('bass');
    expect(inferStemRoleFromFilename('acoustic_guitar.wav')).toBe('guitar');
    expect(inferStemRoleFromFilename('grand_piano.wav')).toBe('piano');
    expect(inferStemRoleFromFilename('random_track.wav')).toBe('custom');
  });
});
