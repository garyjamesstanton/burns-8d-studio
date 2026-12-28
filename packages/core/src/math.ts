/**
 * Core 3D math and Web Audio right-handed coordinate utilities.
 *
 * Coordinate convention:
 * - Listener sits at origin (0, 0, 0) facing -Z.
 * - azimuthDeg = 0°   -> directly ahead  (0, 0, -r)
 * - azimuthDeg = +90° -> directly right  (+r, 0, 0)
 * - azimuthDeg = -90° -> directly left   (-r, 0, 0)
 * - azimuthDeg = ±180°-> directly behind (0, 0, +r)
 * - elevationDeg ∈ [-60°, 60°]: positive = above ear level (+Y), negative = below (-Y).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SphericalCoord {
  /** Horizontal angle in degrees. 0 = front (-Z), +90 = right (+X), -90 = left (-X), ±180 = rear (+Z). */
  azimuthDeg: number;
  /** Vertical angle in degrees. Positive = above listener (+Y). */
  elevationDeg: number;
  /** Distance from listener in meters. */
  radius: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    z: lerp(a.z, b.z, t),
  };
}

export function distanceVec3(a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function vec3Length(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

export function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return Object.is(a, -0) ? 0 : a;
}

export function sphericalToCartesian(s: SphericalCoord): Vec3 {
  const r = Math.max(0, s.radius);
  const az = s.azimuthDeg * DEG_TO_RAD;
  const el = clamp(s.elevationDeg, -89.9, 89.9) * DEG_TO_RAD;
  const cosEl = Math.cos(el);
  return {
    x: r * cosEl * Math.sin(az),
    y: r * Math.sin(el),
    z: -r * cosEl * Math.cos(az),
  };
}

export function cartesianToSpherical(v: Vec3): SphericalCoord {
  const radius = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (radius < 1e-8) {
    return { azimuthDeg: 0, elevationDeg: 0, radius: 0 };
  }
  const azimuthDeg = normalizeAngleDeg(Math.atan2(v.x, -v.z) * RAD_TO_DEG);
  const elevationDeg = Math.asin(clamp(v.y / radius, -1, 1)) * RAD_TO_DEG;
  return { azimuthDeg, elevationDeg, radius };
}

/**
 * Deterministic Mulberry32 PRNG for reproducible procedural reverb impulse responses.
 */
export function seededPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Normalizes a random uniform draw in [0,1) to zero-mean noise in [-1,1].
 */
export function nextSignedNoise(rng: () => number): number {
  return rng() * 2 - 1;
}
