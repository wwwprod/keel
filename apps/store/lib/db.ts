import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { productBySku } from './catalog';

const ROOT = path.resolve(process.cwd(), process.cwd().includes(`${path.sep}apps${path.sep}`) ? '../..' : '.');
const DB_PATH = process.env.STORE_DB_PATH || path.join(ROOT, 'data', 'store.db');

export interface Customer {
  id: string;
  email: string;
  name: string;
  city: string;
  member_since: string;
}

export interface OrderItem {
  sku: string;
  name: string;
  qty: number;
  price: number;
}

export interface Order {
  id: string;
  customer_id: string;
  placed_at: number;
  status: 'processing' | 'shipped' | 'delivered' | 'backordered' | 'cancelled';
  shipping_method: 'standard' | 'express';
  carrier: string | null;
  tracking: string | null;
  shipped_at: number | null;
  delivered_at: number | null;
  eta: number | null;
  total: number;
  address: string;
  items: OrderItem[];
}

let _db: Database.Database | null = null;

export function db() {
  if (_db) return _db;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const d = new Database(DB_PATH);
  d.pragma('journal_mode = WAL');
  d.pragma('busy_timeout = 5000');
  d.exec(`
    CREATE TABLE IF NOT EXISTS customers (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, city TEXT NOT NULL, member_since TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, placed_at INTEGER NOT NULL, status TEXT NOT NULL,
      shipping_method TEXT NOT NULL, carrier TEXT, tracking TEXT, shipped_at INTEGER, delivered_at INTEGER, eta INTEGER,
      total REAL NOT NULL, address TEXT NOT NULL, items TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS returns (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, skus TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, status TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, customer_email TEXT, summary TEXT NOT NULL, priority TEXT NOT NULL, created_at INTEGER NOT NULL, conversation_id TEXT);
    CREATE TABLE IF NOT EXISTS subscriptions (id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, sku TEXT NOT NULL, every_days INTEGER NOT NULL, next_roast INTEGER NOT NULL, status TEXT NOT NULL);
  `);
  seed(d);
  _db = d;
  return d;
}

const DAY = 86_400_000;

function seed(d: Database.Database) {
  if ((d.prepare('SELECT COUNT(*) c FROM customers').get() as { c: number }).c > 0) return;
  const now = Date.now();
  const customers: Customer[] = [
    { id: 'cu_maya', email: 'maya.chen@fastmail.com', name: 'Maya Chen', city: 'Oakland, CA', member_since: '2024' },
    { id: 'cu_dev', email: 'dev.patel@gmail.com', name: 'Dev Patel', city: 'Austin, TX', member_since: '2025' },
    { id: 'cu_sofia', email: 'sofia.r@outlook.com', name: 'Sofia Ramirez', city: 'Denver, CO', member_since: '2023' },
    { id: 'cu_jon', email: 'jon.okafor@icloud.com', name: 'Jon Okafor', city: 'Chicago, IL', member_since: '2026' },
    { id: 'cu_lena', email: 'lena.fischer@proton.me', name: 'Lena Fischer', city: 'Seattle, WA', member_since: '2022' },
    { id: 'cu_sam', email: 'sam.whitaker@yahoo.com', name: 'Sam Whitaker', city: 'Brooklyn, NY', member_since: '2025' },
    { id: 'cu_priya', email: 'priya.n@gmail.com', name: 'Priya Natarajan', city: 'San Jose, CA', member_since: '2024' },
    { id: 'cu_marcus', email: 'marcus.lee@hey.com', name: 'Marcus Lee', city: 'Portland, OR', member_since: '2023' },
  ];
  const ins = d.prepare('INSERT INTO customers VALUES (?,?,?,?,?)');
  for (const c of customers) ins.run(c.id, c.email, c.name, c.city, c.member_since);

  type Seed = [id: string, cust: string, daysAgo: number, status: Order['status'], method: Order['shipping_method'], skus: Array<[string, number]>, extra?: Partial<Order>];
  const orders: Seed[] = [
    ['A10482', 'cu_maya', 13, 'delivered', 'standard', [['GR-S1', 1], ['FL-CONE02', 2]]],
    ['A10517', 'cu_maya', 4, 'shipped', 'standard', [['KT-EL09', 1]]],
    ['A10391', 'cu_maya', 41, 'delivered', 'standard', [['CF-GUJI', 2]]],
    ['A10544', 'cu_maya', 0, 'processing', 'standard', [['BR-CONE02', 1], ['FL-CONE02', 1]]],
    ['A10533', 'cu_dev', 2, 'backordered', 'express', [['ES-DUO', 1], ['TL-SCALE', 1]]],
    ['A10456', 'cu_dev', 22, 'delivered', 'standard', [['GR-S1', 1]]],
    ['A10541', 'cu_sofia', 1, 'processing', 'standard', [['BR-CONE02', 1], ['FL-CONE02', 1], ['CF-HOUSE', 2]]],
    ['A10398', 'cu_sofia', 36, 'delivered', 'standard', [['KT-EL09', 1]]],
    ['A10520', 'cu_jon', 5, 'shipped', 'express', [['GR-PRO', 1]], { eta: now - 1 * DAY }],
    ['A10475', 'cu_lena', 16, 'delivered', 'standard', [['ES-DUO', 1]]],
    ['A10529', 'cu_lena', 3, 'shipped', 'standard', [['CF-DECAF', 3]]],
    ['A10502', 'cu_sam', 8, 'delivered', 'standard', [['BR-PRESS', 1], ['CF-HOUSE', 1]], { delivered_at: now - 2 * DAY }],
    ['A10537', 'cu_priya', 2, 'processing', 'express', [['GR-RIDGE', 1], ['TL-SCALE', 1]]],
    ['A10466', 'cu_priya', 19, 'delivered', 'standard', [['KT-ST10', 1], ['BR-FLAT', 1]]],
    ['A10511', 'cu_marcus', 6, 'delivered', 'express', [['BR-COLD', 1], ['CF-HOUSE', 2]]],
  ];
  const insO = d.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  for (const [id, cust, daysAgo, status, method, skus, extra] of orders) {
    const placed = now - daysAgo * DAY - 3 * 3600_000;
    const items = skus.map(([sku, qty]) => {
      const p = productBySku(sku)!;
      return { sku, name: p.name, qty, price: p.price };
    });
    const sub = items.reduce((a, i) => a + i.price * i.qty, 0);
    const ship = method === 'express' ? 14 : sub >= 60 ? 0 : 6.95;
    const shipped = status === 'shipped' || status === 'delivered' ? placed + 1 * DAY : null;
    const transit = method === 'express' ? 2 : 4;
    const delivered = status === 'delivered' ? (extra?.delivered_at ?? shipped! + transit * DAY) : null;
    const eta = extra?.eta ?? (status === 'shipped' ? shipped! + transit * DAY : status === 'processing' ? now + (transit + 1) * DAY : status === 'backordered' ? now + 7 * DAY : null);
    const c = customers.find((x) => x.id === cust)!;
    insO.run(
      id,
      cust,
      placed,
      status,
      method,
      shipped ? (method === 'express' ? 'UPS' : 'USPS') : null,
      shipped ? (method === 'express' ? `1Z84A${id.slice(1)}0391` : `9400 1118 99${id.slice(1)}0 22`) : null,
      shipped,
      delivered,
      eta,
      Math.round((sub + ship) * 100) / 100,
      `${c.name}, ${c.city}`,
      JSON.stringify(items),
    );
  }
  const insS = d.prepare('INSERT INTO subscriptions VALUES (?,?,?,?,?,?)');
  insS.run('sub_1', 'cu_maya', 'CF-HOUSE', 14, now + 4 * DAY, 'active');
  insS.run('sub_2', 'cu_marcus', 'CF-GUJI', 28, now + 9 * DAY, 'active');
  insS.run('sub_3', 'cu_lena', 'CF-DECAF', 14, now + 2 * DAY, 'paused');
}

function rowToOrder(r: Record<string, unknown>): Order {
  return { ...(r as unknown as Order), items: JSON.parse(String(r.items)) };
}

export function customerByEmail(email: string): Customer | null {
  return (db().prepare('SELECT * FROM customers WHERE lower(email) = lower(?)').get(email.trim()) as Customer | undefined) ?? null;
}

export function customers(): Customer[] {
  return db().prepare('SELECT * FROM customers').all() as Customer[];
}

export function ordersFor(customerId: string): Order[] {
  return (db().prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY placed_at DESC').all(customerId) as Array<Record<string, unknown>>).map(rowToOrder);
}

export function orderById(id: string): Order | null {
  const clean = id.replace(/^#/, '').trim().toUpperCase();
  const r = db().prepare('SELECT * FROM orders WHERE id = ?').get(clean) as Record<string, unknown> | undefined;
  return r ? rowToOrder(r) : null;
}

export function subscriptionsFor(customerId: string) {
  return db().prepare('SELECT * FROM subscriptions WHERE customer_id = ?').all(customerId) as Array<{
    id: string;
    sku: string;
    every_days: number;
    next_roast: number;
    status: string;
  }>;
}

export function returnsFor(orderId: string) {
  return db().prepare('SELECT * FROM returns WHERE order_id = ?').all(orderId) as Array<{ id: string; skus: string; reason: string; created_at: number; status: string }>;
}

export function createOrder(customerId: string, items: OrderItem[], method: Order['shipping_method']): Order {
  const d = db();
  const c = d.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as Customer;
  const last = (d.prepare("SELECT MAX(CAST(substr(id, 2) AS INTEGER)) n FROM orders").get() as { n: number }).n;
  const id = `A${last + 1}`;
  const sub = items.reduce((a, i) => a + i.price * i.qty, 0);
  const ship = method === 'express' ? 14 : sub >= 60 ? 0 : 6.95;
  const backorder = items.some((i) => productBySku(i.sku)?.stock === 'backorder');
  d.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    id,
    customerId,
    Date.now(),
    backorder ? 'backordered' : 'processing',
    method,
    null,
    null,
    null,
    null,
    Date.now() + (method === 'express' ? 3 : 5) * DAY,
    Math.round((sub + ship) * 100) / 100,
    `${c.name}, ${c.city}`,
    JSON.stringify(items),
  );
  return orderById(id)!;
}
