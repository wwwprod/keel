/** Standard normal CDF (Abramowitz-Stegun 7.1.26 via erf). */
export function normCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Wilson score interval for a proportion. */
export function wilson(successes: number, n: number, z = 1.96): { p: number; lo: number; hi: number } {
  if (n === 0) return { p: 0, lo: 0, hi: 0 };
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { p, lo: Math.max(0, center - half), hi: Math.min(1, center + half) };
}

export interface ProportionTest {
  control: number;
  treatment: number;
  diff: number;
  ciLow: number;
  ciHigh: number;
  pValue: number;
  z: number;
}

/** Two-sided two-proportion z-test; CI on the difference uses the unpooled SE. */
export function twoProportion(x1: number, n1: number, x2: number, n2: number): ProportionTest | null {
  if (n1 === 0 || n2 === 0) return null;
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const pooled = (x1 + x2) / (n1 + n2);
  const sePooled = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  const z = sePooled === 0 ? 0 : (p2 - p1) / sePooled;
  const se = Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2);
  const diff = p2 - p1;
  return {
    control: p1,
    treatment: p2,
    diff,
    ciLow: diff - 1.96 * se,
    ciHigh: diff + 1.96 * se,
    pValue: sePooled === 0 ? 1 : 2 * (1 - normCdf(Math.abs(z))),
    z,
  };
}

export interface MeanTest {
  control: number;
  treatment: number;
  diff: number;
  ciLow: number;
  ciHigh: number;
  pValue: number;
}

function meanVar(xs: number[]) {
  const n = xs.length;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const v = n > 1 ? xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1) : 0;
  return { n, m, v };
}

/** Welch's t-test with a normal approximation for the p-value (fine for n ≳ 20 per arm). */
export function welch(control: number[], treatment: number[]): MeanTest | null {
  if (control.length < 2 || treatment.length < 2) return null;
  const a = meanVar(control);
  const b = meanVar(treatment);
  const se = Math.sqrt(a.v / a.n + b.v / b.n);
  const diff = b.m - a.m;
  const t = se === 0 ? 0 : diff / se;
  return {
    control: a.m,
    treatment: b.m,
    diff,
    ciLow: diff - 1.96 * se,
    ciHigh: diff + 1.96 * se,
    pValue: se === 0 ? 1 : 2 * (1 - normCdf(Math.abs(t))),
  };
}

/**
 * Sessions needed per arm to detect `mde` (absolute) on a baseline rate
 * with 80% power at alpha 0.05, two-sided.
 */
export function sampleSizePerArm(baseline: number, mde: number): number {
  if (mde <= 0) return Infinity;
  const p1 = Math.min(0.999, Math.max(0.001, baseline));
  const p2 = Math.min(0.999, Math.max(0.001, baseline + mde));
  const zA = 1.959964;
  const zB = 0.841621;
  const pbar = (p1 + p2) / 2;
  const n =
    (zA * Math.sqrt(2 * pbar * (1 - pbar)) + zB * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / (p2 - p1) ** 2;
  return Math.ceil(n);
}

export function percentile(xs: number[], q: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, (s.length - 1) * q));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}
