import { describe, expect, it } from 'vitest';
import { generateProceduralRoomIR, ROOM_PRESET_LIST } from './reverb';

describe('binaural-engine/reverb', () => {
  it('generates deterministic impulse responses without NaN or clipping', () => {
    const a = generateProceduralRoomIR(44100, 'hall', 1.0);
    const b = generateProceduralRoomIR(44100, 'hall', 1.0);
    expect(a.left.length).toBe(b.left.length);
    expect(a.left.slice(0, 100)).toEqual(b.left.slice(0, 100));

    for (const profile of ROOM_PRESET_LIST) {
      const ir = generateProceduralRoomIR(22050, profile.id, 1.0);
      expect(ir.left.length).toBeGreaterThan(1000);
      let peak = 0;
      for (let i = 0; i < ir.left.length; i++) {
        expect(Number.isFinite(ir.left[i])).toBe(true);
        expect(Number.isFinite(ir.right[i])).toBe(true);
        peak = Math.max(peak, Math.abs(ir.left[i]), Math.abs(ir.right[i]));
      }
      expect(peak).toBeLessThanOrEqual(0.96);
      expect(peak).toBeGreaterThan(0.05);
    }
  });
});
