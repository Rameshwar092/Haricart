/**
 * Customer order journey (blueprint): Order Placed → Payment → Order Accepted → Processing → Out for Delivery → Delivered.
 */
export type TrackableOrder = {
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  placedAt?: Date | string | null;
  confirmedAt?: Date | string | null;
  packedAt?: Date | string | null;
  outForDeliveryAt?: Date | string | null;
  deliveredAt?: Date | string | null;
};

export type TrackingStep = { key: string; label: string; detail: string; done: boolean; current: boolean; at: Date | string | null };

const RANK: Record<string, number> = { placed: 0, confirmed: 1, packed: 2, out_for_delivery: 3, delivered: 4 };

function paymentStep(order: TrackableOrder): { label: string; detail: string; done: boolean } {
  if (order.paymentStatus === "paid") return { label: "Payment done", detail: "Payment received", done: true };
  if (order.paymentStatus === "refunded") return { label: "Payment refunded", detail: "Refunded", done: true };
  if (order.paymentMethod === "cash_on_delivery") return { label: "Cash on Delivery", detail: "Pay the delivery partner at your door", done: true };
  if (order.paymentMethod === "pay_after_delivery") return { label: "Pay after delivery", detail: "Pay by UPI or cash after delivery", done: true };
  if (order.paymentMethod === "upi_qr") return { label: "Payment", detail: "Waiting for your UPI payment", done: false };
  return { label: "Payment", detail: "Waiting for payment", done: false };
}

export function buildTrackingSteps(order: TrackableOrder): TrackingStep[] {
  const rank = RANK[order.status] ?? 0;
  const payment = paymentStep(order);
  const steps: Array<Omit<TrackingStep, "current">> = [
    { key: "placed", label: "Order placed", detail: "We have your order", done: true, at: order.placedAt ?? null },
    { key: "payment", label: payment.label, detail: payment.detail, done: payment.done, at: null },
    { key: "accepted", label: "Order accepted", detail: "The shop confirmed your order", done: rank >= 1, at: order.confirmedAt ?? null },
    { key: "processing", label: "Processing", detail: "Your items are being packed", done: rank >= 2, at: order.packedAt ?? null },
    { key: "out_for_delivery", label: "Out for delivery", detail: "On the way to you", done: rank >= 3, at: order.outForDeliveryAt ?? null },
    { key: "delivered", label: "Delivered", detail: "Enjoy your order!", done: rank >= 4, at: order.deliveredAt ?? null },
  ];
  if (order.status === "cancelled") return steps.map(step => ({ ...step, current: false }));
  // The current step is the first one in the order flow (not payment) that is not done yet.
  const currentIndex = steps.findIndex(step => step.key !== "payment" && !step.done);
  return steps.map((step, index) => ({ ...step, current: index === currentIndex }));
}

/** OpenStreetMap view centred on the delivery partner (no API key needed). */
export function mapEmbedUrl(latitude: number, longitude: number): string {
  const dLat = 0.004;
  const dLng = 0.006;
  const bbox = [longitude - dLng, latitude - dLat, longitude + dLng, latitude + dLat].map(value => value.toFixed(6)).join(",");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}

export function minutesAgo(value: Date | string, now = Date.now()): number {
  return Math.max(0, Math.round((now - new Date(value).getTime()) / 60000));
}