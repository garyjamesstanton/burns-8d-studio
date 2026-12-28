import { describe, expect, it } from 'vitest';
import { generateDemoStemData } from './demo-synth';

describe('binaural-engine/demo-synth', () => {
  it('generates 5 musical stems with audible energy and zero NaNs', () => {
    const pack = generateDemoStemData(22050, 4);
    expect(pack.stems).toHaveLength(5);
    for (const s of pack.stems) {
      expect(s.left.length).toBe(22050 * 4);
      let peak = 0;
      for (let i = 0; i < s.left.length; i++) {
        expect(Number.isFinite(s.left[i])).toBe(true);
        peak = Math.max(peak, Math.abs(s.left[i]), Math.abs(s.right[i]));
      }
      expect(peak).toBeGreaterThan(0.05);
      expect(peak).toBeLessThan(1.0);
    }
  });
});
