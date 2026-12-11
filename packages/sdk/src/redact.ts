/**
 * Redaction applied before anything leaves the product for Keel, and again at Keel's ingest.
 * Dependency-free so it can run in the server SDK, the console and tests.
 *
 * Covers emails, phone numbers, payment card numbers (Luhn-checked), US SSNs and street addresses.
 * Order numbers, tracking numbers, SKUs, prices and ZIP codes are left alone because support
 * analysis needs them. Personal names are NOT detected; see docs for this limitation.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SSN = /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/g;
// 4-4-4-4 (spaces or dashes), Amex 4-6-5, or 15-16 contiguous digits. Checked with Luhn below.
const CARD = /(?<![\d-])(?:\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}|\d{4}[ -]\d{6}[ -]\d{5}|\d{15,16})(?![\d-])/g;
// US-style phone numbers with separators: (510) 555-0147, 510-555-0147, +1 510 555 0147.
const PHONE = /(?<![\d\w])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\d\w])/g;
const STREET_TYPES =
  'St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Ct|Court|Pl|Place|Ter|Terrace|Pkwy|Parkway|Hwy|Highway|Cir|Circle|Sq|Square';
const STREET = new RegExp(
  `(?<![\\w])\\d{1,6}\\s+(?:[NSEW]\\.?\\s+)?(?:[A-Z][\\w'-]*\\.?\\s+){1,4}(?:${STREET_TYPES})\\b\\.?(?:,?\\s*(?:Apt|Apartment|Unit|Suite|Ste|#)\\.?\\s*[\\w-]+)?`,
  'g',
);

function luhn(digits: string): boolean {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

export interface RedactionCount {
  email: number;
  phone: number;
  card: number;
  ssn: number;
  address: number;
}

/** Replaces sensitive substrings with typed placeholders such as [email]. */
export function redactText(input: string, counts?: RedactionCount): string {
  if (!input) return input;
  const bump = (k: keyof RedactionCount) => {
    if (counts) counts[k]++;
  };
  let s = input.replace(EMAIL, () => (bump('email'), '[email]'));
  s = s.replace(SSN, () => (bump('ssn'), '[ssn]'));
  s = s.replace(CARD, (m) => (luhn(m.replace(/\D/g, '')) ? (bump('card'), '[card]') : m));
  s = s.replace(PHONE, () => (bump('phone'), '[phone]'));
  s = s.replace(STREET, () => (bump('address'), '[street address]'));
  return s;
}

/** Redacts every string inside a JSON-like value. Keys are kept as they are. */
export function redactDeep<T>(value: T, counts?: RedactionCount, depth = 0): T {
  if (depth > 8 || value == null) return value;
  if (typeof value === 'string') return redactText(value, counts) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, counts, depth + 1)) as unknown as T;
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redactDeep(v, counts, depth + 1);
    return out as T;
  }
  return value;
}

export function emptyCounts(): RedactionCount {
  return { email: 0, phone: 0, card: 0, ssn: 0, address: 0 };
}
