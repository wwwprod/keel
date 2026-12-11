'use client';

import { useEffect } from 'react';
import { identify } from '@/lib/analytics';

/** Tells Keel which (pseudonymous) customer this session belongs to. Never pass an email or a name. */
export function Identify({ id }: { id: string }) {
  useEffect(() => {
    identify(id);
  }, [id]);
  return null;
}
