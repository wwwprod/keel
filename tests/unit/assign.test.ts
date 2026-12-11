import { describe, expect, it } from 'vitest';
import { assignVariant, bucket, fnv1a } from '@/lib/assign';

describe('experiment assignment', () => {
  it('is deterministic per session and experiment', () => {
    expect(assignVariant('se_abc', 'ex_1', 0.5)).toBe(assignVariant('se_abc', 'ex_1', 0.5));
    expect(fnv1a('hello')).toBe(fnv1a('hello'));
  });

  it('respects the treatment share', () => {
    let treated = 0;
    for (let i = 0; i < 10_000; i++) if (assignVariant(`se_${i}`, 'ex_split', 0.3) === 'treatment') treated++;
    expect(treated / 10_000).toBeGreaterThan(0.27);
    expect(treated / 10_000).toBeLessThan(0.33);
  });

  it('buckets differ across experiments for the same session', () => {
    const diffs = Array.from({ length: 200 }, (_, i) => bucket(`se_${i}`, 'ex_a') !== bucket(`se_${i}`, 'ex_b')).filter(Boolean).length;
    expect(diffs).toBeGreaterThan(190);
  });

  it('splits sequential ids evenly for any experiment id', () => {
    // Regression: raw FNV-1a put se_0..se_39 all in one arm for some experiment ids.
    for (const ex of ['ex_4e5f467136374856', 'ex_a', 'ex_zz9', 'ex_0000']) {
      const treated = Array.from({ length: 40 }, (_, i) => assignVariant(`se_${i}`, ex, 0.5)).filter((v) => v === 'treatment').length;
      expect(treated).toBeGreaterThan(10);
      expect(treated).toBeLessThan(30);
    }
  });

  it('share 0 and 1 are absolute', () => {
    expect(assignVariant('se_x', 'ex', 0)).toBe('control');
    expect(assignVariant('se_x', 'ex', 1)).toBe('treatment');
  });
});
