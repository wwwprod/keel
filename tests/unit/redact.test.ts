import { describe, expect, it } from 'vitest';
import { emptyCounts, redactDeep, redactText } from '../../packages/sdk/src/redact';

describe('redaction', () => {
  it('redacts emails, phones, SSNs, cards and street addresses', () => {
    const counts = emptyCounts();
    const out = redactText(
      'Email maya.chen@fastmail.com or call (510) 555-0147. Card 4242 4242 4242 4242, SSN 123-45-6789. Ship to 1450 Grand Ave Apt 3, Oakland.',
      counts,
    );
    expect(out).not.toMatch(/fastmail|555-0147|4242|6789|Grand/);
    expect(out).toContain('[email]');
    expect(out).toContain('[phone]');
    expect(out).toContain('[card]');
    expect(out).toContain('[ssn]');
    expect(out).toContain('[street address]');
    expect(counts).toEqual({ email: 1, phone: 1, card: 1, ssn: 1, address: 1 });
  });

  it('keeps what support analysis needs: order and tracking numbers, SKUs, prices, dates', () => {
    const text = 'Order A10517 shipped via USPS, tracking 9400 1118 99105170 22 (or 940011189910517022). SKU GR-S1, $249.00, ETA Thu, Dec 10, ZIP 94612.';
    expect(redactText(text)).toBe(text);
  });

  it('only treats Luhn-valid digit runs as cards', () => {
    expect(redactText('ref 1234 5678 9012 3456')).toBe('ref 1234 5678 9012 3456');
    expect(redactText('card 4111111111111111')).toBe('card [card]');
  });

  it('redacts nested strings and leaves keys and numbers alone', () => {
    const out = redactDeep({ args: { email: 'a@b.co', order_id: 'A10482' }, result: [{ label: 'Prepaid label emailed to maya.chen@fastmail.com' }], total: 249 });
    expect(out).toEqual({ args: { email: '[email]', order_id: 'A10482' }, result: [{ label: 'Prepaid label emailed to [email]' }], total: 249 });
  });
});
