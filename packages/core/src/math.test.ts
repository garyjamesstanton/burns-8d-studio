import { describe, expect, it } from 'vitest';
import {
  cartesianToSpherical,
  clamp,
  distanceVec3,
  normalizeAngleDeg,
  seededPrng,
  sphericalToCartesian,
} from './math';

describe('core/math', () => {
  it('converts cardinal spherical directions to Web Audio coordinates', () => {
    const front = sphericalToCartesian({ azimuthDeg: 0, elevationDeg: 0, radius: 2 });
    expect(front.x).toBeCloseTo(0, 5);
    expect(front.y).toBeCloseTo(0, 5);
    expect(front.z).toBeCloseTo(-2, 5);

    const right = sphericalToCartesian({ azimuthDeg: 90, elevationDeg: 0, radius: 3 });
    expect(right.x).toBeCloseTo(3, 5);
    expect(right.z).toBeCloseTo(0, 5);

    const left = sphericalToCartesian({ azimuthDeg: -90, elevationDeg: 0, radius: 3 });
    expect(left.x).toBeCloseTo(-3, 5);
    expect(left.z).toBeCloseTo(0, 5);

    const rear = sphericalToCartesian({ azimuthDeg: 180, elevationDeg: 0, radius: 4 });
    expect(rear.x).toBeCloseTo(0, 5);
    expect(rear.z).toBeCloseTo(4, 5);
  });

  it('round-trips spherical <-> cartesian coordinates accurately', () => {
    const samples = [
      { azimuthDeg: 0, elevationDeg: 0, radius: 1.5 },
      { azimuthDeg: 45, elevationDeg: 25, radius: 3.2 },
      { azimuthDeg: -135, elevationDeg: -20, radius: 5.0 },
      { azimuthDeg: 179, elevationDeg: 40, radius: 2.0 },
    ];
    for (const s of samples) {
      const c = sphericalToCartesian(s);
      const back = cartesianToSpherical(c);
      expect(back.azimuthDeg).toBeCloseTo(s.azimuthDeg, 3);
      expect(back.elevationDeg).toBeCloseTo(s.elevationDeg, 3);
      expect(back.radius).toBeCloseTo(s.radius, 3);
    }
  });

  it('handles zero vector in cartesianToSpherical', () => {
    expect(cartesianToSpherical({ x: 0, y: 0, z: 0 })).toEqual({
      azimuthDeg: 0,
      elevationDeg: 0,
      radius: 0,
    });
  });

  it('normalizes angles into (-180, 180]', () => {
    expect(normalizeAngleDeg(0)).toBe(0);
    expect(normalizeAngleDeg(270)).toBe(-90);
    expect(normalizeAngleDeg(-270)).toBe(90);
    expect(normalizeAngleDeg(540)).toBe(180);
  });

  it('computes distance and clamp properly', () => {
    expect(distanceVec3({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBe(5);
    expect(clamp(12, 0, 10)).toBe(10);
    expect(clamp(-2, 0, 10)).toBe(0);
  });

  it('produces deterministic seeded PRNG sequences', () => {
    const a = seededPrng(12345);
    const b = seededPrng(12345);
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());
    expect(seqA).toEqual(seqB);
  });
});
