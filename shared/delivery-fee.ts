/**
 * Delivery charges (owner can change them in Admin → Settings; saved in appSettings → "delivery_fee"):
 *
 *   First order of a customer ............ FREE delivery
 *   Basket ₹0 – ₹99 ....................... ₹25
 *   Basket ₹100 – ₹149 .................... ₹20
 *   Basket ₹150 – ₹198 .................... ₹15
 *   Basket ₹199 and above ................. FREE delivery (regular customers too)
 *
 * Each slab means "basket below `below` pays `fee`". The last slab's `below` is where delivery becomes free.
 */
export const DELIVERY_FEE_SETTING_KEY = "delivery_fee";

export type DeliveryFeeSlab = { below: number; fee: number };
export type DeliveryFeeRule = {
  /** Ascending by `below`. A basket below `below` pays `fee` (the first slab that matches). */
  slabs: DeliveryFeeSlab[];
  /** A customer's first order is delivered free. */
  firstOrderFree: boolean;
};

export const DEFAULT_DELIVERY_FEE_RULE: DeliveryFeeRule = {
  slabs: [
    { below: 100, fee: 25 },
    { below: 150, fee: 20 },
    { below: 199, fee: 15 },
  ],
  firstOrderFree: true,
};

export const MAX_DELIVERY_FEE_SLABS = 6;

const money = (value: number) => Math.round(value * 100) / 100;

/** Cleans a rule: drops bad slabs, sorts them, and removes duplicates. Returns null if nothing valid is left. */
export function normalizeDeliveryFeeRule(input: { slabs?: unknown; firstOrderFree?: unknown }): DeliveryFeeRule | null {
  if (!Array.isArray(input.slabs)) return null;
  const slabs = input.slabs
    .map(slab => ({ below: Number((slab as DeliveryFeeSlab)?.below), fee: Number((slab as DeliveryFeeSlab)?.fee) }))
    .filter(slab => Number.isFinite(slab.below) && Number.isFinite(slab.fee) && slab.below > 0 && slab.below <= 100000 && slab.fee >= 0 && slab.fee <= 500)
    .map(slab => ({ below: money(slab.below), fee: money(slab.fee) }))
    .sort((a, b) => a.below - b.below)
    .filter((slab, index, list) => index === 0 || slab.below !== list[index - 1]!.below)
    .slice(0, MAX_DELIVERY_FEE_SLABS);
  if (!slabs.length) return null;
  return { slabs, firstOrderFree: typeof input.firstOrderFree === "boolean" ? input.firstOrderFree : DEFAULT_DELIVERY_FEE_RULE.firstOrderFree };
}

/** Reads the saved setting. Old saved rules ({ fee, freeAbove }) and broken values fall back to the default slabs. */
export function parseDeliveryFeeRule(value: string | null | undefined): DeliveryFeeRule {
  if (!value) return DEFAULT_DELIVERY_FEE_RULE;
  try {
    return normalizeDeliveryFeeRule(JSON.parse(value)) ?? DEFAULT_DELIVERY_FEE_RULE;
  } catch {
    return DEFAULT_DELIVERY_FEE_RULE;
  }
}

/** Basket value from which delivery is free (₹199 by default). */
export function freeDeliveryFrom(rule: DeliveryFeeRule = DEFAULT_DELIVERY_FEE_RULE): number {
  return rule.slabs[rule.slabs.length - 1]?.below ?? 0;
}

export type DeliveryFeeOptions = { firstOrder?: boolean };

/** Fee for this basket. An empty basket has no fee. Exactly ₹199 counts as free. */
export function computeDeliveryFee(subtotal: number, rule: DeliveryFeeRule = DEFAULT_DELIVERY_FEE_RULE, options: DeliveryFeeOptions = {}): number {
  if (!(subtotal > 0)) return 0;
  if (options.firstOrder && rule.firstOrderFree) return 0;
  const slab = rule.slabs.find(item => subtotal < item.below);
  return slab ? slab.fee : 0;
}

/** "Add ₹30 more for free delivery" — or null when delivery is already free. */
export function amountForFreeDelivery(subtotal: number, rule: DeliveryFeeRule = DEFAULT_DELIVERY_FEE_RULE, options: DeliveryFeeOptions = {}): number | null {
  if (computeDeliveryFee(subtotal, rule, options) <= 0) return null;
  return money(freeDeliveryFrom(rule) - subtotal);
}

/** Lines for the customer and the Admin Panel, e.g. "₹0 – ₹99: ₹25". */
export function describeDeliveryFeeRule(rule: DeliveryFeeRule = DEFAULT_DELIVERY_FEE_RULE): string[] {
  const lines: string[] = [];
  if (rule.firstOrderFree) lines.push("First order: FREE delivery");
  let from = 0;
  for (const slab of rule.slabs) {
    const to = Math.ceil(slab.below) - 1;
    lines.push(`₹${from} – ₹${to}: ${slab.fee > 0 ? `₹${slab.fee}` : "FREE"}`);
    from = Math.ceil(slab.below);
  }
  lines.push(`₹${from} and above: FREE delivery`);
  return lines;
}