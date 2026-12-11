/** FNV-1a 32-bit. Stable across processes and platforms. */
export function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** MurmurHash3 finalizer: spreads FNV's weak high bits so similar ids land in different buckets. */
export function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic bucket in [0, 1) for a session within an experiment. */
export function bucket(sessionId: string, experimentId: string): number {
  return fmix32(fnv1a(`${experimentId}:${sessionId}`)) / 0x1_0000_0000;
}

export function assignVariant(sessionId: string, experimentId: string, treatmentShare: number): 'control' | 'treatment' {
  return bucket(sessionId, experimentId) < treatmentShare ? 'treatment' : 'control';
}
