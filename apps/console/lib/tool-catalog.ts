/**
 * The support agent's tools as Keel knows them. Mirrors ALL_TOOLS and DEFAULT_TOOL_NAMES in
 * apps/store/lib/agent.ts; tests/unit/tool-catalog.test.ts fails if the two drift apart.
 *
 * "default" tools are what every prompt version gets unless it lists tools explicitly.
 * Other tools are implemented in the store but off until a version enables them (a tool change).
 */
export interface ToolInfo {
  name: string;
  label: string;
  does: string;
  writes: boolean;
  default: boolean;
}

export const TOOL_CATALOG: ToolInfo[] = [
  { name: 'lookup_order', label: 'Look up an order', does: 'Status, items, shipping and tracking for one order.', writes: false, default: true },
  { name: 'list_customer_orders', label: 'List orders and subscriptions', does: "Signed-in customer's recent orders and coffee subscriptions.", writes: false, default: true },
  { name: 'search_products', label: 'Search products', does: 'Catalog search with price and stock.', writes: false, default: true },
  { name: 'get_product', label: 'Product details', does: 'Specs, compatibility, care and troubleshooting notes.', writes: false, default: true },
  { name: 'start_return', label: 'Start a return', does: 'Creates a return authorization for a delivered order (30-day window).', writes: true, default: true },
  { name: 'escalate_to_human', label: 'Hand off to a person', does: 'Opens a support ticket; the team replies by email.', writes: true, default: true },
  { name: 'manage_subscription', label: 'Change a subscription', does: 'Skip the next delivery, pause, resume or cancel a coffee subscription.', writes: true, default: false },
  { name: 'cancel_order', label: 'Cancel an order', does: 'Cancels an unshipped order and refunds it.', writes: true, default: false },
  { name: 'change_shipping_address', label: 'Change shipping address', does: 'Changes the address of an order that is still processing.', writes: true, default: false },
];

export const DEFAULT_TOOLS = TOOL_CATALOG.filter((t) => t.default).map((t) => t.name);

export function toolInfo(name: string): ToolInfo | undefined {
  return TOOL_CATALOG.find((t) => t.name === name);
}

/** Tools a version enables: its explicit list, or the product default. */
export function enabledTools(tools: string[] | null | undefined): string[] {
  return tools && tools.length ? tools : DEFAULT_TOOLS;
}
