import {
  distanceVec3,
  lerpVec3,
  sphericalToCartesian,
  type CustomPathConfig,
  type MotionConfig,
  type StemSpatialConfig,
  type Vec3,
} from '@burns-8d/core';
import { evaluateKeyframesCatmullRom } from './automation';

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

export function getEffectiveSpeedHz(motion: MotionConfig, bpm = 120): number {
  if (motion.syncBpm && bpm > 20 && motion.barsPerCycle > 0) {
    const secondsPerBar = (60 / bpm) * 4;
    return 1 / (secondsPerBar * motion.barsPerCycle);
  }
  return motion.speedHz;
}

function applyOrbitalTilt(v: Vec3, tiltDeg: number): Vec3 {
  if (Math.abs(tiltDeg) < 0.01) return v;
  const rad = tiltDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  // Tilt around Z axis so left/right sides rise and dip smoothly
  return {
    x: v.x * c - v.y * s,
    y: v.x * s + v.y * c,
    z: v.z,
  };
}

function evaluateCustomPath(path: CustomPathConfig, timeSec: number, fallback: Vec3): Vec3 {
  const pts = path.points;
  if (pts.length === 0) return fallback;
  if (pts.length === 1) return pts[0];

  const duration = Math.max(0.25, path.durationSec || 8);
  let u = (timeSec % duration) / duration;
  if (u < 0) u += 1;
  if (path.reverse) u = 1 - u;

  // Build cumulative arc-length table
  const segCount = path.closed ? pts.length : pts.length - 1;
  const cumLen: number[] = [0];
  let totalLen = 0;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    totalLen += distanceVec3(a, b);
    cumLen.push(totalLen);
  }

  if (totalLen < 1e-6) return pts[0];

  // Ping-pong for open paths
  let normalized = u;
  if (!path.closed) {
    normalized = u < 0.5 ? u * 2 : (1 - u) * 2;
  }

  const targetDist = normalized * totalLen;
  let seg = 0;
  while (seg < segCount - 1 && cumLen[seg + 1] < targetDist) {
    seg++;
  }

  const segStart = cumLen[seg];
  const segLen = cumLen[seg + 1] - segStart;
  const localT = segLen > 1e-6 ? (targetDist - segStart) / segLen : 0;

  const p0 = pts[(seg - 1 + pts.length) % pts.length];
  const p1 = pts[seg];
  const p2 = pts[(seg + 1) % pts.length];
  const p3 = pts[(seg + 2) % pts.length];

  if (pts.length < 3) {
    return lerpVec3(p1, p2, localT);
  }

  // Smooth closed/clamped Catmull-Rom along drawn path
  const t = localT;
  const t2 = t * t;
  const t3 = t2 * t;
  const c0 = path.closed || seg > 0 ? p0 : p1;
  const c3 = path.closed || seg < pts.length - 2 ? p3 : p2;

  return {
    x:
      0.5 *
      (2 * p1.x +
        (-c0.x + p2.x) * t +
        (2 * c0.x - 5 * p1.x + 4 * p2.x - c3.x) * t2 +
        (-c0.x + 3 * p1.x - 3 * p2.x + c3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-c0.y + p2.y) * t +
        (2 * c0.y - 5 * p1.y + 4 * p2.y - c3.y) * t2 +
        (-c0.y + 3 * p1.y - 3 * p2.y + c3.y) * t3),
    z:
      0.5 *
      (2 * p1.z +
        (-c0.z + p2.z) * t +
        (2 * c0.z - 5 * p1.z + 4 * p2.z - c3.z) * t2 +
        (-c0.z + 3 * p1.z - 3 * p2.z + c3.z) * t3),
  };
}

/**
 * Evaluates a stem's 3D world position at timeSec (right-handed Web Audio coordinates).
 */
export function evaluateMotion(
  config: Pick<StemSpatialConfig, 'position' | 'motion' | 'automation' | 'customPath'>,
  timeSec: number,
  bpm = 120
): Vec3 {
  const m = config.motion;
  const speedHz = getEffectiveSpeedHz(m, bpm);
  const phaseRad = m.phaseDeg * DEG_TO_RAD;
  const omegaT = TWO_PI * speedHz * timeSec * m.direction + phaseRad;

  switch (m.type) {
    case 'static':
      return { ...config.position };

    case 'orbit': {
      const r = Math.max(0.2, m.radius);
      const elRad = m.elevationDeg * DEG_TO_RAD;
      const cosEl = Math.cos(elRad);
      const base: Vec3 = {
        x: r * cosEl * Math.sin(omegaT),
        y: r * Math.sin(elRad),
        z: -r * m.ellipticity * cosEl * Math.cos(omegaT),
      };
      return applyOrbitalTilt(base, m.tiltDeg);
    }

    case 'figure8': {
      const r = Math.max(0.2, m.radius);
      const elRad = m.elevationDeg * DEG_TO_RAD;
      const cosEl = Math.cos(elRad);
      const base: Vec3 = {
        x: r * cosEl * Math.sin(omegaT),
        y: r * Math.sin(elRad),
        z: -r * 0.78 * m.ellipticity * cosEl * Math.sin(2 * omegaT),
      };
      return applyOrbitalTilt(base, m.tiltDeg);
    }

    case 'pendulum': {
      const tNorm = 0.5 - 0.5 * Math.cos(omegaT);
      const az = m.startAzimuthDeg + (m.endAzimuthDeg - m.startAzimuthDeg) * tNorm;
      const base = sphericalToCartesian({
        azimuthDeg: az,
        elevationDeg: m.elevationDeg,
        radius: Math.max(0.2, m.radius),
      });
      return applyOrbitalTilt(base, m.tiltDeg);
    }

    case 'helix': {
      const r = Math.max(0.2, m.radius);
      const elWave = 0.5 + 0.5 * Math.sin(omegaT * 0.5);
      const elDeg = m.elevationMinDeg + (m.elevationMaxDeg - m.elevationMinDeg) * elWave;
      return sphericalToCartesian({
        azimuthDeg: (omegaT * 180) / Math.PI,
        elevationDeg: elDeg,
        radius: r,
      });
    }

    case 'breathe': {
      const breath = 0.5 - 0.5 * Math.cos(omegaT);
      const r = m.minRadius + (m.maxRadius - m.minRadius) * breath;
      const swayAz = m.phaseDeg + Math.sin(omegaT * 0.5) * m.swayDeg;
      return sphericalToCartesian({
        azimuthDeg: swayAz,
        elevationDeg: m.elevationDeg,
        radius: Math.max(0.2, r),
      });
    }

    case 'customPath': {
      if (!config.customPath || config.customPath.points.length === 0) {
        return { ...config.position };
      }
      return evaluateCustomPath(config.customPath, timeSec, config.position);
    }

    case 'automation':
      return evaluateKeyframesCatmullRom(config.automation, timeSec, config.position);
  }
}

/**
 * Samples a trajectory path over [currentTimeSec, currentTimeSec + windowSec] for canvas trail rendering.
 */
export function sampleTrajectoryPreview(
  config: Pick<StemSpatialConfig, 'position' | 'motion' | 'automation' | 'customPath'>,
  currentTimeSec: number,
  windowSec = 10,
  samples = 72,
  bpm = 120
): Vec3[] {
  if (config.motion.type === 'static') {
    return [{ ...config.position }];
  }
  const count = Math.max(2, samples);
  const pts: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const t = currentTimeSec + (i / (count - 1)) * windowSec;
    pts.push(evaluateMotion(config, t, bpm));
  }
  return pts;
}
