import { randomUUID } from 'node:crypto';

export function uid(prefix = ''): string {
  return prefix + randomUUID().replace(/-/g, '').slice(0, 16);
}
