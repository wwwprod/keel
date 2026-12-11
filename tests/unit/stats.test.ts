import { describe, expect, it } from 'vitest';
import { normCdf, percentile, sampleSizePerArm, twoProportion, welch, wilson } from '@/lib/stats';

describe('stats', () => {
  it('normal CDF matches known values', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normCdf(-1.96)).toBeCloseTo(0.025, 3);
  });

  it('two-proportion z-test detects a large difference', () => {
    const t = twoProportion(40, 100, 60, 100)!;
    expect(t.diff).toBeCloseTo(0.2, 6);
    expect(t.pValue).toBeLessThan(0.01);
    expect(t.ciLow).toBeGreaterThan(0);
  });

  it('two-proportion z-test is not significant for equal rates', () => {
    const t = twoProportion(50, 100, 50, 100)!;
    expect(t.pValue).toBeCloseTo(1, 6);
    expect(t.ciLow).toBeLessThan(0);
    expect(t.ciHigh).toBeGreaterThan(0);
  });

  it('returns null when an arm is empty', () => {
    expect(twoProportion(0, 0, 5, 10)).toBeNull();
    expect(welch([1], [2, 3])).toBeNull();
  });

  it('Welch test compares means', () => {
    const t = welch([3, 3, 4, 3, 2, 3, 4, 3], [4, 5, 4, 5, 4, 5, 5, 4])!;
    expect(t.diff).toBeGreaterThan(1);
    expect(t.pValue).toBeLessThan(0.01);
  });

  it('Wilson interval stays within [0,1]', () => {
    const w = wilson(0, 10);
    expect(w.lo).toBe(0);
    expect(w.hi).toBeGreaterThan(0);
    const all = wilson(10, 10);
    expect(all.hi).toBeLessThanOrEqual(1);
  });

  it('sample size grows as the effect shrinks', () => {
    expect(sampleSizePerArm(0.5, 0.1)).toBeGreaterThan(300);
    expect(sampleSizePerArm(0.5, 0.2)).toBeLessThan(sampleSizePerArm(0.5, 0.1));
  });

  it('percentile interpolates', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([], 0.5)).toBe(0);
  });
});

import { firstJson } from '@/lib/llm';
describe('model output parsing', () => {
  it('takes the first JSON object when a model emits two', () => {
    expect(firstJson<{ a: number }>('{"a":1}{"a":2}')).toEqual({ a: 1 });
    expect(firstJson<{ s: string }>('{"s":"has } and \\" inside"}')).toEqual({ s: 'has } and " inside' });
  });
});

import { series } from '@/lib/queries';
describe('time buckets', () => {
  it('produces one bucket per calendar day across a DST change', () => {
    const { buckets } = series([], '7d');
    const days = buckets.map((b) => new Date(b.t).toDateString());
    expect(new Set(days).size).toBe(days.length);
    expect(days[days.length - 1]).toBe(new Date().toDateString());
  });
});
