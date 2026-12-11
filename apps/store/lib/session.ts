import { cookies } from 'next/headers';
import { db, type Customer } from './db';

export const COOKIE = 'alder_customer';

export async function currentCustomer(): Promise<Customer | null> {
  const id = (await cookies()).get(COOKIE)?.value;
  if (!id) return null;
  return (db().prepare('SELECT * FROM customers WHERE id = ?').get(id) as Customer | undefined) ?? null;
}
