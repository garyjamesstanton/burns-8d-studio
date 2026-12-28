import { clamp, lerpVec3, type AutomationKeyframe, type Vec3 } from '@burns-8d/core';

/**
 * Inserts a keyframe sorted by time, replacing any existing keyframe within mergeWindowSec.
 */
export function insertKeyframe(
  keyframes: readonly AutomationKeyframe[],
  newKf: AutomationKeyframe,
  mergeWindowSec = 0.03
): AutomationKeyframe[] {
  const filtered = keyframes.filter((k) => Math.abs(k.time - newKf.time) > mergeWindowSec);
  filtered.push({
    time: Math.max(0, newKf.time),
    position: { ...newKf.position },
  });
  filtered.sort((a, b) => a.time - b.time);
  return filtered;
}

/**
 * Clears keyframes within [startSec, endSec].
 */
export function clearKeyframeRange(
  keyframes: readonly AutomationKeyframe[],
  startSec: number,
  endSec: number
): AutomationKeyframe[] {
  return keyframes.filter((k) => k.time < startSec || k.time > endSec);
}

/**
 * Evaluates a Catmull-Rom spline position across time-coded keyframes.
 */
export function evaluateKeyframesCatmullRom(
  keyframes: readonly AutomationKeyframe[],
  timeSec: number,
  fallback: Vec3
): Vec3 {
  const n = keyframes.length;
  if (n === 0) return fallback;
  if (n === 1) return keyframes[0].position;
  if (timeSec <= keyframes[0].time) return keyframes[0].position;
  if (timeSec >= keyframes[n - 1].time) return keyframes[n - 1].position;

  // Binary search segment index i where keyframes[i].time <= timeSec <= keyframes[i+1].time
  let lo = 0;
  let hi = n - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (keyframes[mid + 1].time < timeSec) {
      lo = mid + 1;
    } else if (keyframes[mid].time > timeSec) {
      hi = mid - 1;
    } else {
      lo = mid;
      break;
    }
  }
  const i = clamp(lo, 0, n - 2);
  const k1 = keyframes[i];
  const k2 = keyframes[i + 1];
  const span = k2.time - k1.time;
  if (span <= 1e-6) return k2.position;

  const t = clamp((timeSec - k1.time) / span, 0, 1);
  if (n === 2) {
    return lerpVec3(k1.position, k2.position, t);
  }

  const p0 = keyframes[Math.max(0, i - 1)].position;
  const p1 = k1.position;
  const p2 = k2.position;
  const p3 = keyframes[Math.min(n - 1, i + 2)].position;

  const t2 = t * t;
  const t3 = t2 * t;

  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    z:
      0.5 *
      (2 * p1.z +
        (-p0.z + p2.z) * t +
        (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
        (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  };
}

function perpendicularDist3D(pt: AutomationKeyframe, start: AutomationKeyframe, end: AutomationKeyframe): number {
  const dt = end.time - start.time;
  if (Math.abs(dt) < 1e-8) {
    const dx = pt.position.x - start.position.x;
    const dy = pt.position.y - start.position.y;
    const dz = pt.position.z - start.position.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  const u = clamp((pt.time - start.time) / dt, 0, 1);
  const interp = lerpVec3(start.position, end.position, u);
  const dx = pt.position.x - interp.x;
  const dy = pt.position.y - interp.y;
  const dz = pt.position.z - interp.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Simplifies recorded keyframe drags using Ramer-Douglas-Peucker in 3D space over time.
 */
export function simplifyKeyframes(
  keyframes: readonly AutomationKeyframe[],
  toleranceMeters = 0.08
): AutomationKeyframe[] {
  if (keyframes.length <= 2) return keyframes.map((k) => ({ time: k.time, position: { ...k.position } }));

  const first = keyframes[0];
  const last = keyframes[keyframes.length - 1];
  let maxDist = -1;
  let splitIdx = 0;

  for (let i = 1; i < keyframes.length - 1; i++) {
    const d = perpendicularDist3D(keyframes[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }

  if (maxDist > toleranceMeters) {
    const left = simplifyKeyframes(keyframes.slice(0, splitIdx + 1), toleranceMeters);
    const right = simplifyKeyframes(keyframes.slice(splitIdx), toleranceMeters);
    return [...left.slice(0, -1), ...right];
  }

  return [
    { time: first.time, position: { ...first.position } },
    { time: last.time, position: { ...last.position } },
  ];
}

/**
 * Simplifies a freehand 3D polyline (for custom path drawing) via Ramer-Douglas-Peucker.
 */
export function simplifyPolyline3D(points: readonly Vec3[], toleranceMeters = 0.12): Vec3[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));

  const first = points[0];
  const last = points[points.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const dz = last.z - first.z;
  const segLenSq = dx * dx + dy * dy + dz * dz;

  let maxDist = -1;
  let splitIdx = 0;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    let dist: number;
    if (segLenSq < 1e-10) {
      dist = Math.hypot(p.x - first.x, p.y - first.y, p.z - first.z);
    } else {
      const t = clamp(
        ((p.x - first.x) * dx + (p.y - first.y) * dy + (p.z - first.z) * dz) / segLenSq,
        0,
        1
      );
      dist = Math.hypot(
        p.x - (first.x + t * dx),
        p.y - (first.y + t * dy),
        p.z - (first.z + t * dz)
      );
    }
    if (dist > maxDist) {
      maxDist = dist;
      splitIdx = i;
    }
  }

  if (maxDist > toleranceMeters) {
    const left = simplifyPolyline3D(points.slice(0, splitIdx + 1), toleranceMeters);
    const right = simplifyPolyline3D(points.slice(splitIdx), toleranceMeters);
    return [...left.slice(0, -1), ...right];
  }

  return [{ ...first }, { ...last }];
}
