/**
 * Automatic order assignment for Delivery Partners (riders).
 *
 * When a customer places an order:
 *   1. only APPROVED riders (account active) …
 *   2. … who are on DUTY …
 *   3. … whose phone sent a FRESH GPS location …
 *   4. … from INSIDE the service area (default 2 KM around the shop) …
 *   5. … and who are not already carrying their maximum number of orders
 *   get the order OFFERED, nearest rider first. The rider can Accept or Reject.
 *   If he rejects or does not answer in time, the order is offered to the next rider.
 *   Accepting is atomic, so an order can only ever go to ONE rider.
 * The owner can always assign manually from the Admin Panel.
 */
import { TRPCError } from "@trpc/server";
import { and, eq, gt, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { deliveryAssignments, deliveryLocations, deliveryOffers, deliveryPartners, orders, users } from "../drizzle/schema";
import { distanceMeters, isValidLatLng, type LatLng } from "@shared/geo";
import { serviceAreaConfigured, type RiderRules, type ServiceArea } from "@shared/rider";
import { writeAuditLog } from "./audit";
import { adminRecipients, affectedRows, deliveryBoyName, requireDb, sendNotifications } from "./delivery-service";
import { getRiderRules, getServiceArea } from "./rider-settings";

type Db = Awaited<ReturnType<typeof requireDb>>;

export type RiderCandidate = { userId: number; latitude: number | null; longitude: number | null; locationUpdatedAt: Date | null; openLoad: number };

/**
 * Pure choice of the next rider (exported for tests).
 * Returns the nearest eligible rider to the customer, or null.
 */
export function pickRider(candidates: RiderCandidate[], options: { customer: LatLng | null; area: ServiceArea; rules: RiderRules; excluded: Set<number>; now?: number }) {
  const now = options.now ?? Date.now();
  if (!serviceAreaConfigured(options.area)) return null;
  const center = { latitude: options.area.latitude, longitude: options.area.longitude };
  const eligible = candidates.flatMap(candidate => {
    if (options.excluded.has(candidate.userId)) return [];
    if (candidate.openLoad >= options.rules.maxActiveOrders) return [];
    const point = { latitude: Number(candidate.latitude), longitude: Number(candidate.longitude) };
    if (candidate.latitude === null || candidate.longitude === null || !isValidLatLng(point)) return [];
    if (!candidate.locationUpdatedAt || now - new Date(candidate.locationUpdatedAt).getTime() > options.rules.locationFreshMinutes * 60_000) return [];
    // Rider must be inside the service area right now.
    if (distanceMeters(center, point) > options.area.radiusKm * 1000) return [];
    const target = options.customer && isValidLatLng(options.customer) ? options.customer : center;
    return [{ userId: candidate.userId, distance: Math.round(distanceMeters(point, target)) }];
  });
  eligible.sort((a, b) => a.distance - b.distance || a.userId - b.userId);
  return eligible[0] ?? null;
}

/** On-duty, approved riders with their last location and how many orders/offers they already hold. */
async function loadCandidates(db: Db): Promise<RiderCandidate[]> {
  const riders = await db.select({ userId: users.id, latitude: deliveryLocations.latitude, longitude: deliveryLocations.longitude, locationUpdatedAt: deliveryLocations.updatedAt })
    .from(users)
    .innerJoin(deliveryPartners, eq(deliveryPartners.userId, users.id))
    .leftJoin(deliveryLocations, eq(deliveryLocations.userId, users.id))
    .where(and(eq(users.role, "delivery_boy"), eq(users.accountStatus, "active"), eq(deliveryPartners.onDuty, true)));
  if (!riders.length) return [];
  const ids = riders.map(rider => rider.userId);
  const active = await db.select({ userId: orders.deliveryUserId, count: sql<number>`count(*)` }).from(orders)
    .where(and(inArray(orders.deliveryUserId, ids), notInArray(orders.status, ["delivered", "cancelled"]))).groupBy(orders.deliveryUserId);
  const offered = await db.select({ userId: deliveryOffers.riderUserId, count: sql<number>`count(*)` }).from(deliveryOffers)
    .where(and(inArray(deliveryOffers.riderUserId, ids), eq(deliveryOffers.status, "offered"), gt(deliveryOffers.expiresAt, new Date()))).groupBy(deliveryOffers.riderUserId);
  return riders.map(rider => ({
    userId: rider.userId,
    latitude: rider.latitude === null ? null : Number(rider.latitude),
    longitude: rider.longitude === null ? null : Number(rider.longitude),
    locationUpdatedAt: rider.locationUpdatedAt,
    openLoad: Number(active.find(row => row.userId === rider.userId)?.count || 0) + Number(offered.find(row => row.userId === rider.userId)?.count || 0),
  }));
}

const inFlight = new Set<number>();

/** Offer one order to the next eligible rider (or tell the owner nobody is available). */
export async function dispatchOrder(orderId: number): Promise<"offered" | "no_rider" | "skipped" | "manual"> {
  if (inFlight.has(orderId)) return "skipped";
  inFlight.add(orderId);
  try {
    const db = await requireDb();
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order || order.deliveryUserId || ["delivered", "cancelled", "out_for_delivery"].includes(order.status)) return "skipped";
    const [open] = await db.select({ id: deliveryOffers.id }).from(deliveryOffers).where(and(eq(deliveryOffers.orderId, orderId), eq(deliveryOffers.status, "offered"), gt(deliveryOffers.expiresAt, new Date()))).limit(1);
    if (open) return "skipped";
    const [rules, area] = await Promise.all([getRiderRules(), getServiceArea()]);
    if (!rules.autoAssign || !serviceAreaConfigured(area)) {
      if (order.dispatchState !== "manual") await db.update(orders).set({ dispatchState: "manual" }).where(eq(orders.id, orderId));
      return "manual";
    }
    const tried = await db.select({ riderUserId: deliveryOffers.riderUserId }).from(deliveryOffers).where(eq(deliveryOffers.orderId, orderId));
    const customer = order.deliveryLatitude !== null && order.deliveryLongitude !== null ? { latitude: Number(order.deliveryLatitude), longitude: Number(order.deliveryLongitude) } : null;
    const choice = pickRider(await loadCandidates(db), { customer, area, rules, excluded: new Set(tried.map(row => row.riderUserId)) });
    if (!choice) {
      if (order.dispatchState !== "no_rider") {
        await db.update(orders).set({ dispatchState: "no_rider" }).where(eq(orders.id, orderId));
        await sendNotifications(db, await adminRecipients(db), { orderId, title: "No rider available", body: `No on-duty rider inside the ${area.radiusKm} km area could take order ${order.orderNumber}. HariCart keeps trying; you can also assign it manually.`, type: "delivery_assignment" });
      }
      return "no_rider";
    }
    const expiresAt = new Date(Date.now() + rules.offerTimeoutSeconds * 1000);
    await db.insert(deliveryOffers).values({ orderId, riderUserId: choice.userId, distanceMeters: choice.distance, offeredAt: new Date(), expiresAt });
    await db.update(orders).set({ dispatchState: "offered" }).where(eq(orders.id, orderId));
    // Move on as soon as the offer runs out (the 15-second sweep is only the safety net, e.g. after a restart).
    const followUp = setTimeout(() => { sweepDispatch().catch(error => console.warn("[Dispatch] sweep failed:", error instanceof Error ? error.message : error)); }, rules.offerTimeoutSeconds * 1000 + 750);
    followUp.unref?.();
    await sendNotifications(db, [{ userId: choice.userId, role: "delivery_boy" }], { orderId, title: "New order for you", body: `Order ${order.orderNumber} · ₹${Number(order.total).toFixed(0)} · ${Math.round(choice.distance)} m away. Accept within ${rules.offerTimeoutSeconds} seconds.`, type: "delivery_offer" });
    return "offered";
  } finally {
    inFlight.delete(orderId);
  }
}

/** Cancel open offers for an order (it was assigned manually, cancelled, or taken). */
export async function cancelOpenOffers(db: Db, orderId: number, exceptOfferId?: number) {
  await db.update(deliveryOffers).set({ status: "cancelled", respondedAt: new Date() })
    .where(and(eq(deliveryOffers.orderId, orderId), eq(deliveryOffers.status, "offered"), exceptOfferId ? sql`${deliveryOffers.id} <> ${exceptOfferId}` : undefined));
}

/** Rider taps Accept or Reject on an offer. */
export async function respondToOffer(input: { riderId: number; offerId: number; accept: boolean; req?: unknown }) {
  const db = await requireDb();
  const [offer] = await db.select().from(deliveryOffers).where(and(eq(deliveryOffers.id, input.offerId), eq(deliveryOffers.riderUserId, input.riderId))).limit(1);
  if (!offer) throw new TRPCError({ code: "NOT_FOUND", message: "This offer is not for you." });
  if (offer.status !== "offered") throw new TRPCError({ code: "BAD_REQUEST", message: offer.status === "cancelled" ? "This order was given to someone else." : "You already answered this offer." });
  const now = new Date();
  if (offer.expiresAt.getTime() <= now.getTime()) {
    await db.update(deliveryOffers).set({ status: "expired", respondedAt: now }).where(eq(deliveryOffers.id, offer.id));
    void dispatchOrder(offer.orderId);
    throw new TRPCError({ code: "BAD_REQUEST", message: "Time is up — this order went to another rider." });
  }
  const actor = { id: input.riderId, role: "delivery_boy" };
  if (!input.accept) {
    await db.update(deliveryOffers).set({ status: "rejected", respondedAt: now }).where(and(eq(deliveryOffers.id, offer.id), eq(deliveryOffers.status, "offered")));
    await writeAuditLog({ actor, action: "delivery_offer_rejected", orderId: offer.orderId, targetUserId: input.riderId, req: input.req as never });
    await dispatchOrder(offer.orderId);
    return { success: true, accepted: false };
  }
  await db.transaction(async tx => {
    // Only one rider can win: the order must still have no rider and still be open.
    const result = await tx.update(orders).set({ deliveryUserId: input.riderId, deliveryStatus: "accepted", assignedAt: now, acceptedAt: now, pickedUpAt: null, dispatchState: "assigned" })
      .where(and(eq(orders.id, offer.orderId), isNull(orders.deliveryUserId), notInArray(orders.status, ["cancelled", "delivered", "out_for_delivery"])));
    if (affectedRows(result) !== 1) throw new TRPCError({ code: "CONFLICT", message: "Sorry, this order is no longer available." });
    const claimed = await tx.update(deliveryOffers).set({ status: "accepted", respondedAt: now }).where(and(eq(deliveryOffers.id, offer.id), eq(deliveryOffers.status, "offered")));
    if (affectedRows(claimed) !== 1) throw new TRPCError({ code: "CONFLICT", message: "You already answered this offer." });
    await tx.insert(deliveryAssignments).values({ orderId: offer.orderId, deliveryUserId: input.riderId, previousDeliveryUserId: null, assignedByUserId: input.riderId, action: "assigned", reason: "Accepted automatic offer" });
  });
  await cancelOpenOffers(db, offer.orderId, offer.id);
  await writeAuditLog({ actor, action: "order_assigned", orderId: offer.orderId, targetUserId: input.riderId, details: { via: "automatic offer", distanceMeters: offer.distanceMeters }, req: input.req as never });
  const name = await deliveryBoyName(db, input.riderId);
  const [order] = await db.select({ orderNumber: orders.orderNumber }).from(orders).where(eq(orders.id, offer.orderId)).limit(1);
  await sendNotifications(db, await adminRecipients(db), { orderId: offer.orderId, title: "Rider accepted order", body: `${name} accepted order ${order?.orderNumber ?? offer.orderId}.`, type: "delivery_assignment" });
  return { success: true, accepted: true, orderId: offer.orderId };
}

/** Rider says no to an order the owner assigned to him (before he accepted it). */
export async function rejectAssignment(input: { riderId: number; orderId: number; reason?: string; req?: unknown }) {
  const db = await requireDb();
  const [order] = await db.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
  if (!order || order.deliveryUserId !== input.riderId) throw new TRPCError({ code: "FORBIDDEN", message: "This order is not assigned to you." });
  if (order.deliveryStatus !== "assigned") throw new TRPCError({ code: "BAD_REQUEST", message: "You already accepted this order. Ask the owner to reassign it." });
  await db.transaction(async tx => {
    const result = await tx.update(orders).set({ deliveryUserId: null, deliveryStatus: null, assignedAt: null, acceptedAt: null, pickedUpAt: null, dispatchState: null })
      .where(and(eq(orders.id, order.id), eq(orders.deliveryUserId, input.riderId), eq(orders.deliveryStatus, "assigned")));
    if (affectedRows(result) !== 1) throw new TRPCError({ code: "CONFLICT", message: "This order changed just now. Please refresh." });
    await tx.insert(deliveryAssignments).values({ orderId: order.id, deliveryUserId: null, previousDeliveryUserId: input.riderId, assignedByUserId: input.riderId, action: "unassigned", reason: input.reason ? `Rider rejected: ${input.reason}` : "Rider rejected" });
  });
  // Do not offer it back to the same rider.
  await db.insert(deliveryOffers).values({ orderId: order.id, riderUserId: input.riderId, status: "rejected", expiresAt: new Date(), respondedAt: new Date() });
  await writeAuditLog({ actor: { id: input.riderId, role: "delivery_boy" }, action: "delivery_offer_rejected", orderId: order.id, targetUserId: input.riderId, details: { manualAssignment: true, reason: input.reason || null }, req: input.req as never });
  const name = await deliveryBoyName(db, input.riderId);
  await sendNotifications(db, await adminRecipients(db), { orderId: order.id, title: "Rider rejected order", body: `${name} rejected order ${order.orderNumber}${input.reason ? `: ${input.reason}` : ""}. HariCart is looking for another rider.`, type: "delivery_assignment" });
  await dispatchOrder(order.id);
  return { success: true };
}

/** Duty OFF: his open offers go to other riders. Orders he already carries stay with him. */
export async function releaseRiderOffers(riderId: number) {
  const db = await requireDb();
  const open = await db.select({ id: deliveryOffers.id, orderId: deliveryOffers.orderId }).from(deliveryOffers).where(and(eq(deliveryOffers.riderUserId, riderId), eq(deliveryOffers.status, "offered")));
  if (!open.length) return 0;
  await db.update(deliveryOffers).set({ status: "cancelled", respondedAt: new Date() }).where(inArray(deliveryOffers.id, open.map(row => row.id)));
  for (const row of open) await dispatchOrder(row.orderId);
  return open.length;
}

/**
 * Runs every few seconds: expires unanswered offers and (re)tries orders that still need a rider,
 * e.g. when a rider just switched Duty ON.
 */
export async function sweepDispatch() {
  const db = await requireDb();
  const now = new Date();
  const expired = await db.select({ id: deliveryOffers.id, orderId: deliveryOffers.orderId }).from(deliveryOffers).where(and(eq(deliveryOffers.status, "offered"), lt(deliveryOffers.expiresAt, now)));
  if (expired.length) await db.update(deliveryOffers).set({ status: "expired", respondedAt: now }).where(inArray(deliveryOffers.id, expired.map(row => row.id)));
  const waiting = await db.select({ id: orders.id }).from(orders)
    .where(and(isNull(orders.deliveryUserId), inArray(orders.status, ["placed", "confirmed", "packed"]), gt(orders.placedAt, new Date(Date.now() - 12 * 60 * 60 * 1000)), sql`(${orders.dispatchState} is null or ${orders.dispatchState} in ('searching', 'offered', 'no_rider'))`))
    .limit(50);
  const ids = new Set([...expired.map(row => row.orderId), ...waiting.map(row => row.id)]);
  for (const id of Array.from(ids)) await dispatchOrder(id);
  return { expired: expired.length, retried: ids.size };
}

let soon: ReturnType<typeof setTimeout> | null = null;
/** Run a sweep in about a second (e.g. a rider just came on duty or finished a delivery). */
export function dispatchPendingSoon() {
  if (soon) return;
  soon = setTimeout(() => { soon = null; sweepDispatch().catch(error => console.warn("[Dispatch] sweep failed:", error instanceof Error ? error.message : error)); }, 1000);
  soon.unref?.();
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startRiderDispatcher(intervalMs = 15_000) {
  if (timer) return;
  timer = setInterval(() => { sweepDispatch().catch(error => console.warn("[Dispatch] sweep failed:", error instanceof Error ? error.message : error)); }, intervalMs);
  timer.unref?.();
}