import type { Vec3 } from './math';

export type StemRole =
  | 'full_mix'
  | 'vocals'
  | 'lead_vocals'
  | 'backing_vocals'
  | 'drums'
  | 'bass'
  | 'guitar'
  | 'piano'
  | 'other'
  | 'custom';

export type MotionType =
  | 'static'
  | 'orbit'
  | 'figure8'
  | 'pendulum'
  | 'helix'
  | 'breathe'
  | 'customPath'
  | 'automation';

export type RoomPresetId = 'studio' | 'club' | 'hall' | 'cathedral' | 'open_air';

export type ExportFormat = 'wav24' | 'wav32f' | 'wav16' | 'mp3';

export type SeparationModelId = 'htdemucs_4s' | 'htdemucs_6s' | 'mdx_karaoke_2';

export type SeparationQuality = 'balanced' | 'high';

export interface MotionConfig {
  type: MotionType;
  /** Cycles per second when syncBpm is false. Typical 8D range: 0.04 – 0.35 Hz. */
  speedHz: number;
  /** When true, speed derives from project BPM and barsPerCycle. */
  syncBpm: boolean;
  /** Number of 4/4 bars per full cycle when syncBpm is true. */
  barsPerCycle: number;
  /** Orbit / sweep distance from listener in meters (0.4 – 8.0). */
  radius: number;
  /** Ratio of Z radius to X radius for elliptical orbits (0.4 – 1.5). */
  ellipticity: number;
  /** 1 = clockwise (front -> right -> rear -> left), -1 = counter-clockwise. */
  direction: 1 | -1;
  /** Starting phase angle in degrees (-180..180). */
  phaseDeg: number;
  /** Baseline vertical elevation in degrees (-45..45). */
  elevationDeg: number;
  /** Orbital plane tilt angle in degrees (-30..30). */
  tiltDeg: number;
  /** Start azimuth in degrees for pendulum arcs. */
  startAzimuthDeg: number;
  /** End azimuth in degrees for pendulum arcs. */
  endAzimuthDeg: number;
  /** Minimum elevation in degrees for helix motion. */
  elevationMinDeg: number;
  /** Maximum elevation in degrees for helix motion. */
  elevationMaxDeg: number;
  /** Inner radius in meters for breathe motion. */
  minRadius: number;
  /** Outer radius in meters for breathe motion. */
  maxRadius: number;
  /** Gentle horizontal sway amplitude in degrees for breathe motion. */
  swayDeg: number;
}

export interface AutomationKeyframe {
  time: number;
  position: Vec3;
}

export interface CustomPathConfig {
  points: Vec3[];
  closed: boolean;
  durationSec: number;
  reverse: boolean;
}

export interface StemSpatialConfig {
  id: string;
  name: string;
  role: StemRole;
  color: string;
  /** Linear gain multiplier (0.0 – 1.5). */
  gain: number;
  muted: boolean;
  solo: boolean;
  /** Angular stereo spread in degrees between virtual L and R HRTF sources (0 – 120). */
  spreadDeg: number;
  /** Keep low-frequency sub-bass (< bassAnchorHz) anchored centered in mono. */
  bassAnchor: boolean;
  /** Anchor / static position in listener coordinates. */
  position: Vec3;
  motion: MotionConfig;
  automation: AutomationKeyframe[];
  customPath?: CustomPathConfig;
}

export interface RoomAcousticsConfig {
  preset: RoomPresetId;
  /** Wet reverb bus mix (0.0 – 1.0). */
  wetMix: number;
  /** Early reflections level (0.0 – 1.0). */
  earlyReflectionsMix: number;
  /** Distance-linked high-frequency air absorption strength (0.0 – 1.0). */
  airAbsorption: boolean;
  /** Virtual room size scalar (0.5 – 2.0). */
  roomSize: number;
  /** Sub-bass crossover cutoff frequency in Hz (60 – 180). */
  bassAnchorHz: number;
}

export interface RoleSpatialMapping {
  gain?: number;
  spreadDeg?: number;
  bassAnchor?: boolean;
  position?: Vec3;
  motion: Partial<MotionConfig> & { type: MotionType };
}

export interface SpatialPreset {
  schemaVersion: 1;
  id: string;
  name: string;
  description: string;
  category: 'classic' | 'vocal' | 'intimate' | 'stage' | 'creative' | 'custom';
  tags: string[];
  room: RoomAcousticsConfig;
  defaultMotion: Partial<MotionConfig> & { type: MotionType };
  roleMappings: Partial<Record<StemRole, RoleSpatialMapping>>;
}

export interface SpatialProjectManifest {
  schemaVersion: 1;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  bpm: number;
  durationSec: number;
  activePresetId: string | null;
  room: RoomAcousticsConfig;
  stems: StemSpatialConfig[];
  separationModel?: SeparationModelId | null;
}

export function createDefaultMotion(overrides?: Partial<MotionConfig>): MotionConfig {
  return {
    type: 'orbit',
    speedHz: 0.09,
    syncBpm: false,
    barsPerCycle: 8,
    radius: 2.2,
    ellipticity: 1.0,
    direction: 1,
    phaseDeg: 0,
    elevationDeg: 0,
    tiltDeg: 0,
    startAzimuthDeg: -75,
    endAzimuthDeg: 75,
    elevationMinDeg: -10,
    elevationMaxDeg: 32,
    minRadius: 0.9,
    maxRadius: 2.4,
    swayDeg: 22,
    ...overrides,
  };
}

export function createDefaultRoomAcoustics(
  overrides?: Partial<RoomAcousticsConfig>
): RoomAcousticsConfig {
  return {
    preset: 'hall',
    wetMix: 0.28,
    earlyReflectionsMix: 0.24,
    airAbsorption: true,
    roomSize: 1.0,
    bassAnchorHz: 110,
    ...overrides,
  };
}
