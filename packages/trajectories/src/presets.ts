import {
  createDefaultMotion,
  createDefaultRoomAcoustics,
  type SpatialPreset,
  type StemSpatialConfig,
} from '@burns-8d/core';

export const BUILTIN_PRESETS: readonly SpatialPreset[] = [
  {
    schemaVersion: 1,
    id: 'classic-8d-hall',
    name: 'Classic 8D Concert Hall',
    description:
      'Smooth slow 360° orbit in a lush concert hall with sub-bass anchored tightly at center for punchy headphones listening.',
    category: 'classic',
    tags: ['8d', 'orbit', 'hall', 'beginner'],
    room: createDefaultRoomAcoustics({
      preset: 'hall',
      wetMix: 0.34,
      earlyReflectionsMix: 0.28,
      airAbsorption: true,
      roomSize: 1.15,
      bassAnchorHz: 110,
    }),
    defaultMotion: {
      type: 'orbit',
      speedHz: 0.085,
      radius: 2.35,
      ellipticity: 0.92,
      direction: 1,
      elevationDeg: 4,
      tiltDeg: 5,
    },
    roleMappings: {
      full_mix: {
        spreadDeg: 26,
        bassAnchor: true,
        motion: { type: 'orbit', speedHz: 0.085, radius: 2.35, ellipticity: 0.92, direction: 1, tiltDeg: 5 },
      },
      vocals: {
        spreadDeg: 18,
        motion: { type: 'orbit', speedHz: 0.08, radius: 1.9, direction: 1, elevationDeg: 6 },
      },
      lead_vocals: {
        spreadDeg: 14,
        motion: { type: 'orbit', speedHz: 0.075, radius: 1.75, direction: 1, elevationDeg: 5 },
      },
      backing_vocals: {
        spreadDeg: 68,
        motion: { type: 'orbit', speedHz: 0.07, radius: 2.8, direction: -1, elevationDeg: 12 },
      },
      drums: {
        spreadDeg: 54,
        bassAnchor: true,
        motion: { type: 'pendulum', speedHz: 0.06, radius: 2.9, startAzimuthDeg: -135, endAzimuthDeg: 135, elevationDeg: -4 },
      },
      bass: {
        spreadDeg: 8,
        bassAnchor: true,
        position: { x: 0, y: -0.25, z: -1.4 },
        motion: { type: 'static' },
      },
      guitar: {
        spreadDeg: 38,
        motion: { type: 'orbit', speedHz: 0.095, radius: 2.6, direction: 1, phaseDeg: 90 },
      },
      piano: {
        spreadDeg: 52,
        motion: { type: 'orbit', speedHz: 0.075, radius: 2.5, direction: -1, phaseDeg: -90 },
      },
      other: {
        spreadDeg: 60,
        motion: { type: 'orbit', speedHz: 0.065, radius: 3.1, direction: 1, phaseDeg: 180, elevationDeg: 10 },
      },
    },
  },
  {
    schemaVersion: 1,
    id: 'pentatonix-vocal-circle',
    name: 'Pentatonix Vocal Circle',
    description:
      'Designed for layered a cappella & harmony mixes: lead vocal glides close in front while backing harmonies wrap in an enveloping choir circle behind you.',
    category: 'vocal',
    tags: ['a cappella', 'harmonies', 'choir', 'binaural'],
    room: createDefaultRoomAcoustics({
      preset: 'hall',
      wetMix: 0.36,
      earlyReflectionsMix: 0.32,
      airAbsorption: true,
      roomSize: 1.25,
      bassAnchorHz: 115,
    }),
    defaultMotion: {
      type: 'pendulum',
      speedHz: 0.065,
      radius: 2.3,
      startAzimuthDeg: -110,
      endAzimuthDeg: 110,
    },
    roleMappings: {
      full_mix: {
        spreadDeg: 32,
        bassAnchor: true,
        motion: { type: 'figure8', speedHz: 0.075, radius: 2.2, ellipticity: 1.0, elevationDeg: 8, tiltDeg: 6 },
      },
      lead_vocals: {
        gain: 1.08,
        spreadDeg: 12,
        bassAnchor: false,
        motion: {
          type: 'breathe',
          speedHz: 0.07,
          minRadius: 0.85,
          maxRadius: 1.75,
          swayDeg: 32,
          phaseDeg: 0,
          elevationDeg: 4,
        },
      },
      vocals: {
        gain: 1.05,
        spreadDeg: 22,
        motion: {
          type: 'breathe',
          speedHz: 0.07,
          minRadius: 0.95,
          maxRadius: 1.9,
          swayDeg: 45,
          elevationDeg: 5,
        },
      },
      backing_vocals: {
        gain: 1.06,
        spreadDeg: 84,
        motion: {
          type: 'orbit',
          speedHz: 0.055,
          radius: 2.65,
          ellipticity: 0.88,
          direction: -1,
          phaseDeg: 180,
          elevationDeg: 16,
          tiltDeg: 10,
        },
      },
      drums: {
        spreadDeg: 58,
        bassAnchor: true,
        motion: {
          type: 'pendulum',
          speedHz: 0.08,
          radius: 2.8,
          startAzimuthDeg: 125,
          endAzimuthDeg: -125,
          elevationDeg: -6,
        },
      },
      bass: {
        spreadDeg: 6,
        bassAnchor: true,
        position: { x: 0, y: -0.35, z: -1.6 },
        motion: { type: 'static' },
      },
      piano: {
        spreadDeg: 62,
        motion: {
          type: 'pendulum',
          speedHz: 0.05,
          radius: 2.9,
          startAzimuthDeg: -100,
          endAzimuthDeg: -20,
          elevationDeg: 6,
        },
      },
      guitar: {
        spreadDeg: 44,
        motion: {
          type: 'pendulum',
          speedHz: 0.055,
          radius: 2.7,
          startAzimuthDeg: 25,
          endAzimuthDeg: 105,
          elevationDeg: 6,
        },
      },
      other: {
        spreadDeg: 76,
        motion: {
          type: 'helix',
          speedHz: 0.06,
          radius: 3.1,
          elevationMinDeg: 0,
          elevationMaxDeg: 32,
          direction: 1,
        },
      },
    },
  },
  {
    schemaVersion: 1,
    id: 'billie-whisper-room',
    name: 'Billie Eilish Whisper Room',
    description:
      'Dark, intimate close-up studio space: whispered lead vocal leans in close near your ears while sub-bass stays dead-center and pads float behind you.',
    category: 'intimate',
    tags: ['intimate', 'whisper', 'close', 'studio'],
    room: createDefaultRoomAcoustics({
      preset: 'studio',
      wetMix: 0.2,
      earlyReflectionsMix: 0.26,
      airAbsorption: true,
      roomSize: 0.72,
      bassAnchorHz: 120,
    }),
    defaultMotion: {
      type: 'breathe',
      speedHz: 0.06,
      minRadius: 0.85,
      maxRadius: 2.0,
      swayDeg: 45,
    },
    roleMappings: {
      full_mix: {
        spreadDeg: 20,
        bassAnchor: true,
        motion: { type: 'pendulum', speedHz: 0.065, radius: 1.5, startAzimuthDeg: -85, endAzimuthDeg: 85, elevationDeg: 0 },
      },
      lead_vocals: {
        gain: 1.1,
        spreadDeg: 6,
        bassAnchor: false,
        motion: {
          type: 'breathe',
          speedHz: 0.065,
          minRadius: 0.65,
          maxRadius: 1.35,
          swayDeg: 58,
          phaseDeg: 0,
          elevationDeg: -2,
        },
      },
      vocals: {
        gain: 1.08,
        spreadDeg: 10,
        motion: {
          type: 'breathe',
          speedHz: 0.065,
          minRadius: 0.7,
          maxRadius: 1.45,
          swayDeg: 55,
          elevationDeg: 0,
        },
      },
      backing_vocals: {
        spreadDeg: 90,
        motion: {
          type: 'figure8',
          speedHz: 0.045,
          radius: 2.3,
          ellipticity: 0.9,
          elevationDeg: 14,
          tiltDeg: 12,
        },
      },
      bass: {
        gain: 1.08,
        spreadDeg: 0,
        bassAnchor: true,
        position: { x: 0, y: -0.2, z: -1.1 },
        motion: { type: 'static' },
      },
      drums: {
        spreadDeg: 48,
        bassAnchor: true,
        position: { x: 0, y: -0.1, z: 2.1 },
        motion: { type: 'pendulum', speedHz: 0.045, radius: 2.2, startAzimuthDeg: 145, endAzimuthDeg: -145, elevationDeg: -4 },
      },
      piano: {
        spreadDeg: 58,
        motion: { type: 'orbit', speedHz: 0.04, radius: 2.3, direction: -1, phaseDeg: 120, elevationDeg: 8 },
      },
      guitar: {
        spreadDeg: 36,
        motion: { type: 'pendulum', speedHz: 0.05, radius: 1.85, startAzimuthDeg: 55, endAzimuthDeg: 145, elevationDeg: 2 },
      },
      other: {
        spreadDeg: 88,
        motion: { type: 'orbit', speedHz: 0.038, radius: 2.8, direction: 1, phaseDeg: 180, elevationDeg: 18 },
      },
    },
  },
  {
    schemaVersion: 1,
    id: 'live-stage-front-row',
    name: 'Live Stage Front Row',
    description:
      'Natural front-row concert seating with instruments arranged realistically across the stage and subtle organic movement.',
    category: 'stage',
    tags: ['live', 'realistic', 'concert', 'natural'],
    room: createDefaultRoomAcoustics({
      preset: 'club',
      wetMix: 0.28,
      earlyReflectionsMix: 0.34,
      airAbsorption: true,
      roomSize: 1.05,
      bassAnchorHz: 100,
    }),
    defaultMotion: {
      type: 'static',
      radius: 2.8,
    },
    roleMappings: {
      full_mix: {
        spreadDeg: 56,
        position: { x: 0, y: 0.1, z: -2.6 },
        motion: { type: 'breathe', speedHz: 0.05, minRadius: 2.2, maxRadius: 2.9, swayDeg: 12 },
      },
      lead_vocals: {
        spreadDeg: 12,
        position: { x: 0, y: 0.15, z: -2.1 },
        motion: { type: 'breathe', speedHz: 0.06, minRadius: 1.9, maxRadius: 2.3, swayDeg: 8, elevationDeg: 4 },
      },
      vocals: {
        spreadDeg: 18,
        position: { x: 0, y: 0.15, z: -2.1 },
        motion: { type: 'breathe', speedHz: 0.06, minRadius: 1.9, maxRadius: 2.3, swayDeg: 10, elevationDeg: 4 },
      },
      backing_vocals: {
        spreadDeg: 64,
        position: { x: 0, y: 0.35, z: -3.2 },
        motion: { type: 'pendulum', speedHz: 0.04, radius: 3.2, startAzimuthDeg: -50, endAzimuthDeg: 50, elevationDeg: 6 },
      },
      drums: {
        spreadDeg: 58,
        bassAnchor: true,
        position: { x: 0, y: 0.0, z: -3.6 },
        motion: { type: 'static' },
      },
      bass: {
        spreadDeg: 10,
        bassAnchor: true,
        position: { x: -0.7, y: -0.2, z: -2.9 },
        motion: { type: 'static' },
      },
      guitar: {
        spreadDeg: 32,
        position: { x: -2.1, y: 0.1, z: -2.3 },
        motion: { type: 'pendulum', speedHz: 0.035, radius: 3.1, startAzimuthDeg: -60, endAzimuthDeg: -28, elevationDeg: 2 },
      },
      piano: {
        spreadDeg: 48,
        position: { x: 2.1, y: 0.15, z: -2.3 },
        motion: { type: 'pendulum', speedHz: 0.035, radius: 3.1, startAzimuthDeg: 28, endAzimuthDeg: 62, elevationDeg: 3 },
      },
      other: {
        spreadDeg: 70,
        position: { x: 1.2, y: 0.4, z: -3.3 },
        motion: { type: 'pendulum', speedHz: 0.03, radius: 3.5, startAzimuthDeg: -65, endAzimuthDeg: 65, elevationDeg: 8 },
      },
    },
  },
  {
    schemaVersion: 1,
    id: 'counter-orbit-vortex',
    name: 'Counter-Orbit Vortex',
    description:
      'High-energy 3D choreography: vocals spiral clockwise overhead while keys, guitar, and synths weave counter-clockwise in a cinematic cathedral.',
    category: 'creative',
    tags: ['3d', 'helix', 'cathedral', 'dramatic'],
    room: createDefaultRoomAcoustics({
      preset: 'cathedral',
      wetMix: 0.42,
      earlyReflectionsMix: 0.28,
      airAbsorption: true,
      roomSize: 1.55,
      bassAnchorHz: 115,
    }),
    defaultMotion: {
      type: 'helix',
      speedHz: 0.12,
      radius: 2.6,
      elevationMinDeg: -12,
      elevationMaxDeg: 38,
    },
    roleMappings: {
      full_mix: {
        spreadDeg: 30,
        motion: { type: 'helix', speedHz: 0.11, radius: 2.5, elevationMinDeg: -12, elevationMaxDeg: 36, direction: 1 },
      },
      lead_vocals: {
        spreadDeg: 14,
        motion: { type: 'orbit', speedHz: 0.12, radius: 1.75, direction: 1, elevationDeg: 8, tiltDeg: 18 },
      },
      vocals: {
        spreadDeg: 20,
        motion: { type: 'orbit', speedHz: 0.12, radius: 1.85, direction: 1, elevationDeg: 8, tiltDeg: 16 },
      },
      backing_vocals: {
        spreadDeg: 82,
        motion: { type: 'helix', speedHz: 0.1, radius: 2.9, elevationMinDeg: 5, elevationMaxDeg: 42, direction: -1, phaseDeg: 180 },
      },
      drums: {
        spreadDeg: 56,
        bassAnchor: true,
        motion: { type: 'figure8', speedHz: 0.08, radius: 2.7, ellipticity: 1.0, elevationDeg: -6 },
      },
      bass: {
        spreadDeg: 6,
        bassAnchor: true,
        position: { x: 0, y: -0.35, z: -1.4 },
        motion: { type: 'static' },
      },
      guitar: {
        spreadDeg: 42,
        motion: { type: 'helix', speedHz: 0.13, radius: 2.8, elevationMinDeg: -15, elevationMaxDeg: 30, direction: -1, phaseDeg: 60 },
      },
      piano: {
        spreadDeg: 58,
        motion: { type: 'orbit', speedHz: 0.11, radius: 2.6, direction: -1, phaseDeg: -120, tiltDeg: -18 },
      },
      other: {
        spreadDeg: 78,
        motion: { type: 'figure8', speedHz: 0.095, radius: 3.3, ellipticity: 1.1, elevationDeg: 22, tiltDeg: -14 },
      },
    },
  },
  {
    schemaVersion: 1,
    id: 'intimate-studio-surround',
    name: 'Intimate Studio Surround',
    description:
      'Clean dry-forward mix with minimal reverb, placing each isolated instrument in a calm, non-fatiguing 360° surround bubble for long listening sessions.',
    category: 'intimate',
    tags: ['clean', 'subtle', 'surround', 'studio'],
    room: createDefaultRoomAcoustics({
      preset: 'studio',
      wetMix: 0.12,
      earlyReflectionsMix: 0.18,
      airAbsorption: true,
      roomSize: 0.8,
      bassAnchorHz: 105,
    }),
    defaultMotion: {
      type: 'pendulum',
      speedHz: 0.04,
      radius: 2.0,
      startAzimuthDeg: -50,
      endAzimuthDeg: 50,
    },
    roleMappings: {
      full_mix: {
        spreadDeg: 36,
        motion: { type: 'pendulum', speedHz: 0.045, radius: 2.0, startAzimuthDeg: -65, endAzimuthDeg: 65, elevationDeg: 0 },
      },
      lead_vocals: {
        spreadDeg: 10,
        position: { x: 0, y: 0.1, z: -1.6 },
        motion: { type: 'breathe', speedHz: 0.04, minRadius: 1.4, maxRadius: 1.85, swayDeg: 14 },
      },
      vocals: {
        spreadDeg: 16,
        position: { x: 0, y: 0.1, z: -1.6 },
        motion: { type: 'breathe', speedHz: 0.04, minRadius: 1.4, maxRadius: 1.85, swayDeg: 16 },
      },
      backing_vocals: {
        spreadDeg: 72,
        position: { x: 0, y: 0.4, z: 2.1 },
        motion: { type: 'pendulum', speedHz: 0.035, radius: 2.2, startAzimuthDeg: 110, endAzimuthDeg: -110, elevationDeg: 10 },
      },
      drums: {
        spreadDeg: 54,
        bassAnchor: true,
        position: { x: 0, y: -0.1, z: -2.4 },
        motion: { type: 'static' },
      },
      bass: {
        spreadDeg: 4,
        bassAnchor: true,
        position: { x: 0, y: -0.25, z: -1.7 },
        motion: { type: 'static' },
      },
      guitar: {
        spreadDeg: 36,
        position: { x: -1.9, y: 0.05, z: -0.7 },
        motion: { type: 'pendulum', speedHz: 0.032, radius: 2.1, startAzimuthDeg: -105, endAzimuthDeg: -45 },
      },
      piano: {
        spreadDeg: 48,
        position: { x: 1.9, y: 0.1, z: -0.7 },
        motion: { type: 'pendulum', speedHz: 0.032, radius: 2.1, startAzimuthDeg: 45, endAzimuthDeg: 105 },
      },
      other: {
        spreadDeg: 66,
        position: { x: 0, y: 0.5, z: 2.4 },
        motion: { type: 'orbit', speedHz: 0.025, radius: 2.5, direction: 1, elevationDeg: 14 },
      },
    },
  },
];

export function getPresetById(id: string): SpatialPreset | undefined {
  return BUILTIN_PRESETS.find((p) => p.id === id);
}

/**
 * Applies a SpatialPreset cleanly to an array of stems (single full_mix or 4/6/7-stem multitrack).
 */
export function applyPresetToStems(
  stems: readonly StemSpatialConfig[],
  preset: SpatialPreset
): StemSpatialConfig[] {
  return stems.map((stem, idx) => {
    const mapping =
      preset.roleMappings[stem.role] ??
      (stem.role === 'lead_vocals' ? preset.roleMappings.vocals : undefined);

    if (mapping) {
      return {
        ...stem,
        gain: mapping.gain ?? stem.gain,
        spreadDeg: mapping.spreadDeg ?? stem.spreadDeg,
        bassAnchor: mapping.bassAnchor ?? stem.bassAnchor,
        position: mapping.position ? { ...mapping.position } : { ...stem.position },
        motion: createDefaultMotion({
          ...preset.defaultMotion,
          ...mapping.motion,
        }),
      };
    }

    // Fallback: spread unmatched custom stems evenly around the listener
    const phaseOffset = (idx * 360) / Math.max(1, stems.length);
    return {
      ...stem,
      motion: createDefaultMotion({
        ...preset.defaultMotion,
        phaseDeg: phaseOffset,
      }),
    };
  });
}
