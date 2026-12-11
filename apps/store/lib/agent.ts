import OpenAI from 'openai';
import { Keel, type ResolvedPrompt, type Trace } from '@keel/sdk';
import { PRODUCTS, money, productBySlug, searchProducts } from './catalog';
import { customerByEmail, db, orderById, ordersFor, returnsFor, subscriptionsFor, type Customer } from './db';

export const keel = new Keel({
  host: process.env.KEEL_HOST || 'http://localhost:4100',
  secretKey: process.env.KEEL_SECRET_KEY || 'sk_alder_live_3f8b52c6e4a1',
  debug: process.env.NODE_ENV !== 'production',
});

let _openai: OpenAI | null = null;
const openai = () => (_openai ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY }));

/** Used only if the console is unreachable. The live prompt is managed in Keel. */
export const FALLBACK_PROMPT =
  'You are the customer support assistant for Alder Coffee Supply. Help with orders, shipping, returns and product questions. Use the tools to look up real data. Be concise.';

const DAY = 86_400_000;
const fmtDate = (ts: number | null) => (ts ? new Date(ts).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : null);

export const ALL_TOOLS: OpenAI.Responses.FunctionTool[] = [
  {
    type: 'function',
    name: 'lookup_order',
    description: 'Get status, items, shipping and tracking for one order. Signed-in customers can only see their own orders; guests must give the order email.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['order_id', 'email'],
      properties: {
        order_id: { type: 'string', description: 'Order number such as A10482' },
        email: { type: ['string', 'null'], description: 'Order email, required for guests; null if signed in' },
      },
    },
  },
  {
    type: 'function',
    name: 'list_customer_orders',
    description: "List the signed-in customer's recent orders and subscriptions.",
    strict: true,
    parameters: { type: 'object', additionalProperties: false, required: [], properties: {} },
  },
  {
    type: 'function',
    name: 'search_products',
    description: 'Search the catalog. Returns name, price, stock and a link for each match.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: { query: { type: 'string' } },
    },
  },
  {
    type: 'function',
    name: 'get_product',
    description: 'Full specs, compatibility and care/troubleshooting notes for one product.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['slug'],
      properties: { slug: { type: 'string', description: `One of: ${PRODUCTS.map((p) => p.slug).join(', ')}` } },
    },
  },
  {
    type: 'function',
    name: 'start_return',
    description: 'Create a return authorization for items in a delivered order. Checks the 30-day window and that coffee is unopened.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['order_id', 'skus', 'reason', 'defective'],
      properties: {
        order_id: { type: 'string' },
        skus: { type: 'array', items: { type: 'string' } },
        reason: { type: 'string' },
        defective: { type: 'boolean' },
      },
    },
  },
  {
    type: 'function',
    name: 'escalate_to_human',
    description: 'Hand the conversation to the support team. They reply by email.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['summary', 'priority'],
      properties: { summary: { type: 'string' }, priority: { type: 'string', enum: ['normal', 'urgent'] } },
    },
  },
  // Added after the alpha. Off by default: a Keel version turns them on (a tool change, reviewed like a prompt change).
  {
    type: 'function',
    name: 'manage_subscription',
    description: "Skip the next delivery, pause, resume or cancel one of the signed-in customer's coffee subscriptions. Only before the next roast date.",
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['subscription_id', 'action'],
      properties: {
        subscription_id: { type: 'string', description: 'Subscription id from list_customer_orders, such as sub_1' },
        action: { type: 'string', enum: ['skip_next', 'pause', 'resume', 'cancel'] },
      },
    },
  },
  {
    type: 'function',
    name: 'cancel_order',
    description: 'Cancel an order that has not shipped yet (processing or backordered) and refund it in full.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['order_id', 'reason'],
      properties: { order_id: { type: 'string' }, reason: { type: 'string' } },
    },
  },
  {
    type: 'function',
    name: 'change_shipping_address',
    description: 'Change the delivery address of an order that is still processing. Shipped orders cannot be redirected.',
    strict: true,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['order_id', 'address'],
      properties: { order_id: { type: 'string' }, address: { type: 'string', description: 'Full new address: street, city, state, ZIP' } },
    },
  },
];

/** The alpha tool set. Prompt versions without an explicit tool list get exactly these. */
export const DEFAULT_TOOL_NAMES = ['lookup_order', 'list_customer_orders', 'search_products', 'get_product', 'start_return', 'escalate_to_human'];

export function toolsFor(enabled: string[] | null | undefined): OpenAI.Responses.FunctionTool[] {
  const names = new Set(enabled && enabled.length ? enabled : DEFAULT_TOOL_NAMES);
  return ALL_TOOLS.filter((t) => names.has(t.name));
}

export interface Ctx {
  customer: Customer | null;
  conversationId: string;
  dryRun: boolean;
}

/** Next ticket id. Counting rows collided when tickets were removed or written by another process (alpha bug: UNIQUE constraint failed: tickets.id). */
export function nextTicketId(): string {
  const row = db().prepare("SELECT MAX(CAST(SUBSTR(id, 3) AS INTEGER)) n FROM tickets WHERE id LIKE 'T-%'").get() as { n: number | null };
  return `T-${Math.max(20417, (row.n ?? 0) + 1)}`;
}

export function nextReturnId(orderId: string): string {
  const exists = db().prepare('SELECT 1 FROM returns WHERE id = ?');
  for (let i = 0; ; i++) {
    const id = `RMA-${orderId.slice(1)}-${1000 + Math.floor(Math.random() * 9000)}`;
    if (!exists.get(id) || i > 20) return id;
  }
}

function orderView(id: string) {
  const o = orderById(id)!;
  return {
    order_id: o.id,
    placed: fmtDate(o.placed_at),
    status: o.status,
    shipping_method: o.shipping_method,
    carrier: o.carrier,
    tracking: o.tracking,
    shipped: fmtDate(o.shipped_at),
    delivered: fmtDate(o.delivered_at),
    estimated_delivery: o.status === 'delivered' ? null : fmtDate(o.eta),
    eta_passed: o.status !== 'delivered' && !!o.eta && o.eta < Date.now(),
    return_window_ends: o.delivered_at ? fmtDate(o.delivered_at + 30 * DAY) : null,
    items: o.items.map((i) => ({ sku: i.sku, name: i.name, qty: i.qty, price: money(i.price) })),
    total: money(o.total),
    returns: returnsFor(o.id).map((r) => ({ id: r.id, status: r.status })),
    link: `/account/orders/${o.id}`,
  };
}

export async function runTool(name: string, args: Record<string, unknown>, ctx: Ctx): Promise<unknown> {
  switch (name) {
    case 'lookup_order': {
      const o = orderById(String(args.order_id ?? ''));
      if (!o) return { error: 'No order with that number.' };
      const owner = ctx.customer ? o.customer_id === ctx.customer.id : !!args.email && customerByEmail(String(args.email))?.id === o.customer_id;
      if (!owner) return { error: ctx.customer ? 'That order is not on this account.' : 'Email does not match the order.' };
      return orderView(o.id);
    }
    case 'list_customer_orders': {
      if (!ctx.customer) return { error: 'Customer is not signed in. Ask for the order number and email.' };
      return {
        orders: ordersFor(ctx.customer.id).map((o) => ({ order_id: o.id, placed: fmtDate(o.placed_at), status: o.status, items: o.items.map((i) => i.name).join(', '), total: money(o.total) })),
        subscriptions: subscriptionsFor(ctx.customer.id).map((s) => ({ id: s.id, coffee: PRODUCTS.find((p) => p.sku === s.sku)?.name, every_days: s.every_days, next_roast: fmtDate(s.next_roast), status: s.status })),
      };
    }
    case 'search_products':
      return searchProducts(String(args.query ?? '')).map((p) => ({
        slug: p.slug,
        name: p.name,
        price: money(p.price),
        stock: p.stock === 'backorder' ? `backordered, ships ${p.shipsBy}` : p.stock,
        summary: p.tagline,
        link: `/products/${p.slug}`,
      }));
    case 'get_product': {
      const p = productBySlug(String(args.slug ?? ''));
      if (!p) return { error: 'Unknown product slug.' };
      return { name: p.name, price: money(p.price), description: p.description, specs: Object.fromEntries(p.specs), care_and_troubleshooting: p.care, compatibility: p.compatibility ?? null, stock: p.stock, ships_by: p.shipsBy ?? null, link: `/products/${p.slug}` };
    }
    case 'start_return': {
      const o = orderById(String(args.order_id ?? ''));
      if (!o || (ctx.customer && o.customer_id !== ctx.customer.id)) return { error: 'Order not found on this account.' };
      if (o.status !== 'delivered' || !o.delivered_at) return { error: `Order is ${o.status}; returns open after delivery.` };
      const skus = (args.skus as string[]) ?? [];
      const coffee = skus.filter((s) => s.startsWith('CF-'));
      if (coffee.length && !args.defective) return { error: 'Opened coffee cannot be returned. Unopened bags are eligible.' };
      if (Date.now() - o.delivered_at > 30 * DAY) return { error: `Return window closed on ${fmtDate(o.delivered_at + 30 * DAY)}.` };
      const id = nextReturnId(o.id);
      if (!ctx.dryRun) {
        db().prepare('INSERT INTO returns VALUES (?,?,?,?,?,?)').run(id, o.id, JSON.stringify(skus), String(args.reason ?? ''), Date.now(), 'label_sent');
      }
      return { rma: id, label: `Prepaid label emailed to ${ctx.customer?.email ?? 'the order email'}`, refund_estimate: args.defective ? 'full refund' : 'refund minus $7.50 return shipping', refund_timing: '5-7 business days after we receive it' };
    }
    case 'escalate_to_human': {
      const id = nextTicketId();
      if (!ctx.dryRun) {
        db().prepare('INSERT INTO tickets VALUES (?,?,?,?,?,?)').run(id, ctx.customer?.email ?? null, String(args.summary ?? ''), String(args.priority ?? 'normal'), Date.now(), ctx.conversationId);
      }
      return { ticket: id, response_time: args.priority === 'urgent' ? 'within 1 business hour' : 'within 4 business hours', channel: 'email' };
    }
    case 'manage_subscription': {
      if (!ctx.customer) return { error: 'Customer is not signed in. Subscriptions can only be changed when signed in.' };
      const sub = subscriptionsFor(ctx.customer.id).find((x) => x.id === String(args.subscription_id ?? ''));
      if (!sub) return { error: 'No subscription with that id on this account.' };
      const action = String(args.action ?? '');
      const coffee = PRODUCTS.find((p) => p.sku === sub.sku)?.name ?? sub.sku;
      if (sub.status === 'cancelled') return { error: 'That subscription is already cancelled.' };
      let status = sub.status;
      let next = sub.next_roast;
      if (action === 'skip_next') {
        if (sub.status !== 'active') return { error: `Subscription is ${sub.status}; resume it before skipping a delivery.` };
        if (sub.next_roast < Date.now()) return { error: 'The next roast has already started; it can no longer be skipped.' };
        next = sub.next_roast + sub.every_days * DAY;
      } else if (action === 'pause') {
        if (sub.status === 'paused') return { error: 'Subscription is already paused.' };
        status = 'paused';
      } else if (action === 'resume') {
        if (sub.status !== 'paused') return { error: 'Subscription is not paused.' };
        status = 'active';
        while (next < Date.now()) next += sub.every_days * DAY;
      } else if (action === 'cancel') {
        status = 'cancelled';
      } else return { error: `Unknown action ${action}` };
      if (!ctx.dryRun) db().prepare('UPDATE subscriptions SET status = ?, next_roast = ? WHERE id = ?').run(status, next, sub.id);
      return { subscription_id: sub.id, coffee, every_days: sub.every_days, status, next_roast: status === 'active' ? fmtDate(next) : null, skipped_roast: action === 'skip_next' ? fmtDate(sub.next_roast) : null };
    }
    case 'cancel_order': {
      const o = orderById(String(args.order_id ?? ''));
      if (!o || (ctx.customer ? o.customer_id !== ctx.customer.id : true)) return { error: ctx.customer ? 'Order not found on this account.' : 'Customer is not signed in. Orders can only be cancelled when signed in.' };
      if (o.status === 'cancelled') return { error: 'That order is already cancelled.' };
      if (o.status !== 'processing' && o.status !== 'backordered') return { error: `Order is ${o.status}; only unshipped orders can be cancelled. Offer a return after delivery instead.` };
      if (!ctx.dryRun) db().prepare("UPDATE orders SET status = 'cancelled', eta = NULL WHERE id = ?").run(o.id);
      return { order_id: o.id, status: 'cancelled', refund: `${money(o.total)} to the original payment method`, refund_timing: '5-7 business days' };
    }
    case 'change_shipping_address': {
      const o = orderById(String(args.order_id ?? ''));
      if (!o || (ctx.customer ? o.customer_id !== ctx.customer.id : true)) return { error: ctx.customer ? 'Order not found on this account.' : 'Customer is not signed in. Addresses can only be changed when signed in.' };
      if (o.status !== 'processing') return { error: `Order is ${o.status}; the address can only change before it ships.` };
      const address = String(args.address ?? '').trim();
      if (address.length < 12 || !/\d/.test(address)) return { error: 'Address looks incomplete. Ask for street, city, state and ZIP.' };
      if (!ctx.dryRun) db().prepare('UPDATE orders SET address = ? WHERE id = ?').run(address, o.id);
      return { order_id: o.id, status: o.status, ships_to: address, ships: 'within 1 business day' };
    }
    default:
      return { error: `Unknown tool ${name}` };
  }
}

export interface ToolRun {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  ms: number;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

function contextBlock(customer: Customer | null, page: string | null) {
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return [
    `Today is ${today}.`,
    customer ? `The customer is signed in as ${customer.name} (${customer.email}).` : 'The customer is not signed in.',
    page ? `They opened chat from ${page}.` : '',
    'Format replies as short plain text. Links use markdown: [label](/path).',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * One assistant turn. The prompt comes from Keel (live version or experiment arm);
 * every model call, tool call and message is traced.
 */
export async function reply(input: {
  sessionId: string;
  conversationId: string;
  messages: ChatTurn[];
  customer: Customer | null;
  page: string | null;
  promptOverride?: { content: string; model: string; tools?: string[] | null };
  dryRun?: boolean;
}): Promise<{ text: string; prompt: ResolvedPrompt; trace: Trace | null; tools: ToolRun[] }> {
  const prompt: ResolvedPrompt = input.promptOverride
    ? { slug: 'support-agent', versionId: 'replay', version: 0, content: input.promptOverride.content, model: input.promptOverride.model, experimentId: null, variant: null, tools: input.promptOverride.tools ?? null }
    : await keel.prompts.resolve('support-agent', { sessionId: input.sessionId, fallback: FALLBACK_PROMPT });

  const trace = input.dryRun
    ? null
    : keel.trace({
        sessionId: input.sessionId,
        conversationId: input.conversationId,
        // Pseudonymous id, never the email: Keel stores and forwards this.
        userId: input.customer?.id,
        prompt,
        priorTurns: input.messages.filter((m) => m.role === 'user').length - 1,
      });
  const last = input.messages[input.messages.length - 1];
  trace?.message('user', last.content);

  const client = trace ? trace.wrap(openai()) : openai();
  const ctx: Ctx = { customer: input.customer, conversationId: input.conversationId, dryRun: !!input.dryRun };
  const conversation: OpenAI.Responses.ResponseInput = input.messages.map((m) => ({ role: m.role, content: m.content }));

  const enabledTools = toolsFor(prompt.tools);
  const started = Date.now();
  const tools: ToolRun[] = [];
  let text = '';
  for (let step = 0; step < 5; step++) {
    const res = await client.responses.create({
      model: prompt.model,
      instructions: `${prompt.content}\n\n${contextBlock(input.customer, input.page)}`,
      input: conversation,
      tools: enabledTools,
      reasoning: { effort: 'low' },
    });
    const calls = res.output.filter((o): o is OpenAI.Responses.ResponseFunctionToolCall => o.type === 'function_call');
    if (calls.length === 0) {
      text = res.output_text.trim();
      break;
    }
    conversation.push(...(res.output as OpenAI.Responses.ResponseInputItem[]));
    for (const call of calls) {
      const args = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
      const t0 = Date.now();
      const result = trace ? await trace.tool(call.name, args, () => runTool(call.name, args, ctx)) : await runTool(call.name, args, ctx);
      tools.push({ name: call.name, args, result, ms: Date.now() - t0 });
      conversation.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(result) });
    }
  }
  if (!text) text = 'I couldn’t finish that request. Try asking again, or ask for a person and the team will email you.';
  trace?.message('assistant', text, { latencyMs: Date.now() - started });
  return { text, prompt, trace, tools };
}
