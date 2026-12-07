/**
 * Delivery fee: ₹20 for orders below ₹150, free delivery from ₹150.
 * The owner can change both numbers in the Admin Panel (saved in appSettings → "delivery_fee").
 */
export const DELIVERY_FEE_SETTING_KEY = "delivery_fee";

export type DeliveryFeeRule = { fee: number; freeAbove: number };

export const DEFAULT_DELIVERY_FEE_RULE: DeliveryFeeRule = { fee: 20, freeAbove: 150 };

export function parseDeliveryFeeRule(value: string | null | undefined): DeliveryFeeRule {
  if (!value) return DEFAULT_DELIVERY_FEE_RULE;
  try {
    const parsed = JSON.parse(value) as Partial<DeliveryFeeRule>;
    const fee = Number(parsed.fee);
    const freeAbove = Number(parsed.freeAbove);
    return {
      fee: Number.isFinite(fee) && fee >= 0 && fee <= 500 ? Math.round(fee * 100) / 100 : DEFAULT_DELIVERY_FEE_RULE.fee,
      freeAbove: Number.isFinite(freeAbove) && freeAbove >= 0 && freeAbove <= 100000 ? Math.round(freeAbove * 100) / 100 : DEFAULT_DELIVERY_FEE_RULE.freeAbove,
    };
  } catch {
    return DEFAULT_DELIVERY_FEE_RULE;
  }
}

/** Fee for this basket. An empty basket has no fee. Exactly ₹150 counts as free. */
export function computeDeliveryFee(subtotal: number, rule: DeliveryFeeRule = DEFAULT_DELIVERY_FEE_RULE): number {
  if (!(subtotal > 0)) return 0;
  return subtotal >= rule.freeAbove ? 0 : rule.fee;
}

/** "Add ₹30 more for free delivery" — or null when delivery is already free. */
export function amountForFreeDelivery(subtotal: number, rule: DeliveryFeeRule = DEFAULT_DELIVERY_FEE_RULE): number | null {
  if (rule.fee <= 0 || subtotal >= rule.freeAbove) return null;
  return Math.round((rule.freeAbove - subtotal) * 100) / 100;
}