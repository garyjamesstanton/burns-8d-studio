import type {
  MotionType,
  RoomPresetId,
  SpatialPreset,
  StemRole,
} from './types';

export const STEM_ROLE_COLORS: Record<StemRole, string> = {
  full_mix: '#38bdf8',
  vocals: '#f472b6',
  lead_vocals: '#fb7185',
  backing_vocals: '#c084fc',
  drums: '#f59e0b',
  bass: '#22c55e',
  guitar: '#fb923c',
  piano: '#60a5fa',
  other: '#2dd4bf',
  custom: '#94a3b8',
};

export const STEM_ROLE_LABELS: Record<StemRole, string> = {
  full_mix: 'Full Mix',
  vocals: 'Vocals',
  lead_vocals: 'Lead Vocal',
  backing_vocals: 'Backing Vox',
  drums: 'Drums',
  bass: 'Bass',
  guitar: 'Guitar',
  piano: 'Piano / Keys',
  other: 'Other / Synth',
  custom: 'Custom',
};

const VALID_MOTION_TYPES = new Set<MotionType>([
  'static',
  'orbit',
  'figure8',
  'pendulum',
  'helix',
  'breathe',
  'customPath',
  'automation',
]);

const VALID_ROOM_PRESETS = new Set<RoomPresetId>([
  'studio',
  'club',
  'hall',
  'cathedral',
  'open_air',
]);

const VALID_CATEGORIES = new Set<SpatialPreset['category']>([
  'classic',
  'vocal',
  'intimate',
  'stage',
  'creative',
  'custom',
]);

export interface ValidationResult<T> {
  valid: boolean;
  value?: T;
  errors: string[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Validates a spatial preset object against schemaVersion 1.
 */
export function validateSpatialPreset(input: unknown): ValidationResult<SpatialPreset> {
  const errors: string[] = [];

  if (!isObject(input)) {
    return { valid: false, errors: ['Preset must be a JSON object.'] };
  }

  if (input.schemaVersion !== 1) {
    errors.push('schemaVersion must be 1.');
  }
  if (typeof input.id !== 'string' || input.id.trim().length === 0) {
    errors.push('id must be a non-empty string.');
  }
  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    errors.push('name must be a non-empty string.');
  }
  if (typeof input.description !== 'string') {
    errors.push('description must be a string.');
  }
  if (typeof input.category !== 'string' || !VALID_CATEGORIES.has(input.category as SpatialPreset['category'])) {
    errors.push(`category must be one of: ${Array.from(VALID_CATEGORIES).join(', ')}.`);
  }
  if (!Array.isArray(input.tags) || !input.tags.every((t) => typeof t === 'string')) {
    errors.push('tags must be an array of strings.');
  }

  if (!isObject(input.room)) {
    errors.push('room must be an object.');
  } else {
    if (typeof input.room.preset !== 'string' || !VALID_ROOM_PRESETS.has(input.room.preset as RoomPresetId)) {
      errors.push(`room.preset must be one of: ${Array.from(VALID_ROOM_PRESETS).join(', ')}.`);
    }
    if (!isFiniteNumber(input.room.wetMix) || input.room.wetMix < 0 || input.room.wetMix > 1) {
      errors.push('room.wetMix must be a number in [0, 1].');
    }
    if (
      !isFiniteNumber(input.room.earlyReflectionsMix) ||
      input.room.earlyReflectionsMix < 0 ||
      input.room.earlyReflectionsMix > 1
    ) {
      errors.push('room.earlyReflectionsMix must be a number in [0, 1].');
    }
    if (typeof input.room.airAbsorption !== 'boolean') {
      errors.push('room.airAbsorption must be a boolean.');
    }
    if (!isFiniteNumber(input.room.roomSize) || input.room.roomSize < 0.25 || input.room.roomSize > 4) {
      errors.push('room.roomSize must be a number in [0.25, 4].');
    }
    if (
      !isFiniteNumber(input.room.bassAnchorHz) ||
      input.room.bassAnchorHz < 20 ||
      input.room.bassAnchorHz > 300
    ) {
      errors.push('room.bassAnchorHz must be a number in [20, 300].');
    }
  }

  if (!isObject(input.defaultMotion)) {
    errors.push('defaultMotion must be an object.');
  } else if (
    typeof input.defaultMotion.type !== 'string' ||
    !VALID_MOTION_TYPES.has(input.defaultMotion.type as MotionType)
  ) {
    errors.push(`defaultMotion.type must be one of: ${Array.from(VALID_MOTION_TYPES).join(', ')}.`);
  }

  if (!isObject(input.roleMappings)) {
    errors.push('roleMappings must be an object.');
  } else {
    for (const [role, mapping] of Object.entries(input.roleMappings)) {
      if (!isObject(mapping)) {
        errors.push(`roleMappings.${role} must be an object.`);
        continue;
      }
      if (!isObject(mapping.motion) || typeof mapping.motion.type !== 'string' || !VALID_MOTION_TYPES.has(mapping.motion.type as MotionType)) {
        errors.push(`roleMappings.${role}.motion.type must be a valid MotionType.`);
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, value: input as unknown as SpatialPreset, errors: [] };
}

export function serializePreset(preset: SpatialPreset): string {
  return JSON.stringify(preset, null, 2);
}

export function parsePresetJson(json: string): ValidationResult<SpatialPreset> {
  try {
    const parsed: unknown = JSON.parse(json);
    return validateSpatialPreset(parsed);
  } catch (err) {
    return {
      valid: false,
      errors: [`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
}

/**
 * Infers a StemRole from an imported audio filename (e.g. "01_lead_vox.wav" -> "lead_vocals").
 */
export function inferStemRoleFromFilename(filename: string): StemRole {
  const lower = filename.toLowerCase();
  if (/(lead[_\s-]?voc|main[_\s-]?vox|solo[_\s-]?vox|lead)/.test(lower)) return 'lead_vocals';
  if (/(back[_\s-]?voc|bgv|harm|choir|chorus[_\s-]?vox|backing|ooh|aah)/.test(lower)) {
    return 'backing_vocals';
  }
  if (/(vocal|vox|voice|acapella|sing)/.test(lower)) return 'vocals';
  if (/(drum|perc|kick|snare|hat|beatbox|cymbal|kit)/.test(lower)) return 'drums';
  if (/(bass|sub|808)/.test(lower)) return 'bass';
  if (/(guitar|gtr|acoustic|electric)/.test(lower)) return 'guitar';
  if (/(piano|key|rhodes|synth|pad|organ|ep)/.test(lower)) return 'piano';
  if (/(other|inst|music|strings|brass|horn|fx)/.test(lower)) return 'other';
  if (/(mix|master|full)/.test(lower)) return 'full_mix';
  return 'custom';
}
