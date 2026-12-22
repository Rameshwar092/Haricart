/**
 * The delivery boy's own dashboard. Every procedure uses deliveryProcedure, so only an
 * ACTIVE delivery boy can call it, and every query is limited to orders assigned to HIM.
 */
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { deliveryLocations, deliveryOffers, deliveryPartners, orderItems, orders, payments, residentProfiles, users } from "../../drizzle/schema";
import { DELIVERY_OTP_MAX_ATTEMPTS, VEHICLE_LABEL, isDeliveryOtpFormat } from "@shared/rider";
import { LEGAL_INFO } from "@shared/legal";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { storagePut } from "../storage";
import { getRiderRules, getServiceArea } from "../rider-settings";
import { dispatchPendingSoon, rejectAssignment, releaseRiderOffers, respondToOffer } from "../rider-dispatch";
import { DELIVERY_STATUS_LABEL, canSeeCustomerPhone, isAllowedDeliveryTransition, maskPhone, nextDeliveryStatus, type DeliveryStatus } from "@shared/delivery-flow";
import { deliveryProcedure, router } from "../_core/trpc";
import { writeAuditLog } from "../audit";
import { adminRecipients, affectedRows, deliveryBoyName, deliveryStepCopy, requireDb, sendNotifications, shopOwnerRecipient } from "../delivery-service";

/** Steps a delivery boy may set himself. "assigned" is set only by the owner. */
const deliveryStepSchema = z.enum(["accepted", "picked_up", "out_for_delivery", "delivered"]);

/** What must be true about the order itself before each delivery step. Exported for tests. */
export function checkDeliveryStep(order: { status: string; deliveryStatus: DeliveryStatus | null; paymentMethod: string; paymentStatus: string }, to: z.infer<typeof deliveryStepSchema>, cashCollected: boolean): { ok: true } | { ok: false; message: string } {
  if (order.status === "cancelled") return { ok: false, message: "This order was cancelled. You do not need to deliver it." };
  if (!isAllowedDeliveryTransition(order.deliveryStatus, to)) {
    const next = nextDeliveryStatus(order.deliveryStatus);
    return { ok: false, message: next ? `This order is ${DELIVERY_STATUS_LABEL[order.deliveryStatus as DeliveryStatus]}. The next step is ${DELIVERY_STATUS_LABEL[next]}.` : "This order is already delivered." };
  }
  if (to === "picked_up" && order.status === "placed") return { ok: false, message: "The shop has not confirmed this order yet. Pick it up after it is confirmed." };
  if (to === "out_for_delivery" && order.status !== "packed") return { ok: false, message: "Pick up the order from the shop first." };
  if (to === "delivered" && order.status !== "out_for_delivery") return { ok: false, message: "Mark the order Out for Delivery first." };
  if (to === "delivered" && order.paymentMethod === "cash_on_delivery" && order.paymentStatus !== "paid" && !cashCollected) {
    return { ok: false, message: "This is a Cash on Delivery order. Collect the cash and tick “Cash collected” before marking it delivered." };
  }
  return { ok: true };
}

export const deliveryRouter = router({
  /** The logged-in delivery boy's own profile and today's numbers ("today" in India time; the server stores UTC). */
  me: deliveryProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const [partner] = await db.select().from(deliveryPartners).where(eq(deliveryPartners.userId, ctx.user.id)).limit(1);
    const [counts] = await db.select({
      active: sql<number>`coalesce(sum(case when ${orders.status} not in ('delivered', 'cancelled') then 1 else 0 end), 0)`,
      deliveredToday: sql<number>`coalesce(sum(case when ${orders.deliveryStatus} = 'delivered' and date(${orders.deliveredAt} + interval 330 minute) = date(utc_timestamp() + interval 330 minute) then 1 else 0 end), 0)`,
      deliveredTotal: sql<number>`coalesce(sum(case when ${orders.deliveryStatus} = 'delivered' then 1 else 0 end), 0)`,
      earnedToday: sql<number>`coalesce(sum(case when ${orders.deliveryStatus} = 'delivered' and date(${orders.deliveredAt} + interval 330 minute) = date(utc_timestamp() + interval 330 minute) then ${orders.riderPayout} else 0 end), 0)`,
      earnedTotal: sql<number>`coalesce(sum(case when ${orders.deliveryStatus} = 'delivered' then ${orders.riderPayout} else 0 end), 0)`,
    }).from(orders).where(eq(orders.deliveryUserId, ctx.user.id));
    const rules = await getRiderRules();
    return {
      id: ctx.user.id,
      name: partner?.fullName || ctx.user.name || "Delivery partner",
      phone: partner?.phone || null,
      accountStatus: ctx.user.accountStatus,
      activeOrders: Number(counts?.active || 0),
      deliveredToday: Number(counts?.deliveredToday || 0),
      deliveredTotal: Number(counts?.deliveredTotal || 0),
      onDuty: Boolean(partner?.onDuty),
      photoUrl: partner?.photoUrl || null,
      vehicle: partner?.vehicleType ? VEHICLE_LABEL[partner.vehicleType] : null,
      vehicleNumber: partner?.vehicleNumber || null,
      /** Earnings are shown only when the owner set a payout per delivery. */
      earningsEnabled: rules.payoutPerDelivery > 0,
      payoutPerDelivery: rules.payoutPerDelivery,
      earnedToday: Number(counts?.earnedToday || 0),
      earnedTotal: Number(counts?.earnedTotal || 0),
      supportPhone: LEGAL_INFO.supportPhone || null,
    };
  }),

  /** Only orders assigned to this delivery boy. The customer's phone is hidden after delivery. */
  orders: deliveryProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db.select().from(orders).where(eq(orders.deliveryUserId, ctx.user.id)).orderBy(desc(orders.assignedAt), desc(orders.createdAt)).limit(100);
    if (!rows.length) return [];
    const customerIds = Array.from(new Set(rows.map(order => order.customerUserId)));
    const [items, profiles, customers] = await Promise.all([
      db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map(order => order.id))),
      db.select({ userId: residentProfiles.userId, fullName: residentProfiles.fullName, phone: residentProfiles.phone, blockNumber: residentProfiles.blockNumber, flatNumber: residentProfiles.flatNumber, building: residentProfiles.building }).from(residentProfiles).where(inArray(residentProfiles.userId, customerIds)),
      db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, customerIds)),
    ]);
    return rows.map(order => {
      const profile = profiles.find(row => row.userId === order.customerUserId);
      const customer = customers.find(row => row.id === order.customerUserId);
      const phoneVisible = canSeeCustomerPhone(order.status);
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        deliveryStatus: order.deliveryStatus,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        subtotal: order.subtotal,
        deliveryFee: order.deliveryFee,
        total: order.total,
        note: order.note,
        placedAt: order.placedAt,
        assignedAt: order.assignedAt,
        acceptedAt: order.acceptedAt,
        pickedUpAt: order.pickedUpAt,
        outForDeliveryAt: order.outForDeliveryAt,
        deliveredAt: order.deliveredAt,
        cancelReason: order.cancelReason,
        /** Delivery photo taken at the door (proof). */
        deliveryPhotoUrl: order.deliveryPhotoUrl,
        needsDoorOtp: Boolean(order.deliveryOtp),
        /** Customer's GPS point for Google Maps navigation (while the order is open). */
        navigation: order.deliveryLatitude !== null && order.deliveryLongitude !== null && canSeeCustomerPhone(order.status) ? { latitude: Number(order.deliveryLatitude), longitude: Number(order.deliveryLongitude) } : null,
        customer: {
          name: order.customerName || profile?.fullName || customer?.name || "Resident",
          /** Address saved with the order (blueprint: house/flat, block/society, area, PIN, full address). */
          address: order.deliveryAddress || null,
          phone: phoneVisible ? profile?.phone || null : maskPhone(profile?.phone),
          phoneVisible,
          blockNumber: profile?.blockNumber || null,
          flatNumber: profile?.flatNumber || null,
          apartmentUnit: order.apartmentUnit,
          building: profile?.building || null,
        },
        items: items.filter(item => item.orderId === order.id).map(item => ({ id: item.id, title: item.title, variantTitle: item.variantTitle, quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.lineTotal, itemStatus: item.itemStatus })),
      };
    });
  }),

  /** Move one of HIS orders to the next delivery step. */
  updateStatus: deliveryProcedure.input(z.object({ orderId: z.number().int().positive(), status: deliveryStepSchema, cashCollected: z.boolean().optional(), deliveryOtp: z.string().trim().max(8).optional(), photoUrl: z.string().trim().max(300).optional() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const [order] = await db.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
    // Same answer for "does not exist" and "belongs to someone else", so nobody can probe other orders.
    if (!order || order.deliveryUserId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "This order is not assigned to you." });
    const check = checkDeliveryStep({ status: order.status, deliveryStatus: order.deliveryStatus, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus }, input.status, Boolean(input.cashCollected));
    if (!check.ok) throw new TRPCError({ code: "BAD_REQUEST", message: check.message });

    // Proof of delivery: a photo at the door + the customer's 4-digit code, both checked here on the server.
    if (input.status === "delivered") {
      if (!input.photoUrl || !input.photoUrl.startsWith(`/api/media/delivery-proof/${order.id}/`)) throw new TRPCError({ code: "BAD_REQUEST", message: "Take a delivery photo first. / पहले डिलीवरी की फोटो लें।" });
      if (order.deliveryOtp) {
        if (order.deliveryOtpAttempts >= DELIVERY_OTP_MAX_ATTEMPTS) throw new TRPCError({ code: "FORBIDDEN", message: "Too many wrong codes. The owner must complete this order. / गलत कोड कई बार डाला गया।" });
        const code = input.deliveryOtp || "";
        const ok = isDeliveryOtpFormat(code) && code.length === order.deliveryOtp.length && timingSafeEqual(Buffer.from(code), Buffer.from(order.deliveryOtp));
        if (!ok) {
          await db.update(orders).set({ deliveryOtpAttempts: sql`${orders.deliveryOtpAttempts} + 1` }).where(eq(orders.id, order.id));
          const left = DELIVERY_OTP_MAX_ATTEMPTS - order.deliveryOtpAttempts - 1;
          await writeAuditLog({ actor: { id: ctx.user.id, role: ctx.user.role }, action: "delivery_otp_failed", orderId: order.id, targetUserId: ctx.user.id, details: { attemptsLeft: left }, req: ctx.req as never });
          if (left <= 0) await sendNotifications(db, await adminRecipients(db), { orderId: order.id, title: "Delivery code blocked", body: `The rider entered a wrong delivery code ${DELIVERY_OTP_MAX_ATTEMPTS} times for order ${order.orderNumber}. Please check with the customer.`, type: "delivery_assignment" });
          throw new TRPCError({ code: "BAD_REQUEST", message: left > 0 ? `Wrong delivery code. ${left} tries left. Ask the customer for the 4-digit code in their HariCart app. / गलत कोड।` : "Wrong delivery code. No tries left — the owner must complete this order." });
        }
      }
    }

    const now = new Date();
    const collectCash = input.status === "delivered" && order.paymentMethod === "cash_on_delivery" && order.paymentStatus !== "paid";
    const payout = input.status === "delivered" ? (await getRiderRules()).payoutPerDelivery : 0;
    const patch = {
      deliveryStatus: input.status,
      ...(input.status === "accepted" ? { acceptedAt: now } : {}),
      ...(input.status === "picked_up" ? { pickedUpAt: now, ...(order.status === "confirmed" ? { status: "packed" as const, packedAt: now } : {}) } : {}),
      ...(input.status === "out_for_delivery" ? { status: "out_for_delivery" as const, outForDeliveryAt: now } : {}),
      ...(input.status === "delivered" ? { status: "delivered" as const, deliveredAt: now, deliveryPhotoUrl: input.photoUrl, riderPayout: payout > 0 ? payout.toFixed(2) : null } : {}),
      ...(collectCash ? { paymentStatus: "paid" as const } : {}),
    };
    await db.transaction(async tx => {
      // Only works if the order is still his and still at the step he saw (no double taps, no races).
      const result = await tx.update(orders).set(patch).where(and(eq(orders.id, order.id), eq(orders.deliveryUserId, ctx.user.id), order.deliveryStatus ? eq(orders.deliveryStatus, order.deliveryStatus) : sql`${orders.deliveryStatus} is null`, eq(orders.status, order.status)));
      if (affectedRows(result) !== 1) throw new TRPCError({ code: "CONFLICT", message: "This order changed just now. Please refresh." });
      if (collectCash) await tx.update(payments).set({ status: "paid", paidAt: now, providerReference: `Cash collected by delivery partner #${ctx.user.id}` }).where(eq(payments.orderId, order.id));
    });

    await writeAuditLog({ actor: { id: ctx.user.id, role: ctx.user.role }, action: "delivery_status_changed", orderId: order.id, targetUserId: ctx.user.id, details: { orderNumber: order.orderNumber, from: order.deliveryStatus, to: input.status, cashCollected: collectCash || undefined }, req: ctx.req as never });

    const name = await deliveryBoyName(db, ctx.user.id);
    const copy = deliveryStepCopy(input.status, order.orderNumber, name);
    const admins = await adminRecipients(db);
    if (input.status === "out_for_delivery" || input.status === "delivered") {
      await sendNotifications(db, [{ userId: order.customerUserId, role: "customer" }, await shopOwnerRecipient(db, order.shopId), ...admins], { orderId: order.id, ...copy });
    } else {
      await sendNotifications(db, admins, { orderId: order.id, ...copy });
    }
    // Off duty: live location is only kept while he carries an order. After his last delivery, forget it.
    if (input.status === "delivered") await stopSharingIfIdle(db, ctx.user.id);
    if (input.status === "delivered") dispatchPendingSoon();
    return { success: true, deliveryStatus: input.status, deliveredAt: input.status === "delivered" ? now : null };
  }),

  /**
   * Live location: his phone sends its location every few seconds while he is on Duty ON
   * (for automatic assignment) or carrying an order out for delivery (for the customer's map).
   * Refused otherwise, so nobody is tracked off duty.
   */
  shareLocation: deliveryProcedure.input(z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracyMeters: z.number().min(0).max(100000).optional() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const [active] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.deliveryUserId, ctx.user.id), eq(orders.status, "out_for_delivery"))).limit(1);
    const [partner] = await db.select({ onDuty: deliveryPartners.onDuty }).from(deliveryPartners).where(eq(deliveryPartners.userId, ctx.user.id)).limit(1);
    if (!active && !partner?.onDuty) {
      await db.delete(deliveryLocations).where(eq(deliveryLocations.userId, ctx.user.id));
      return { sharing: false };
    }
    const values = { latitude: input.latitude.toFixed(7), longitude: input.longitude.toFixed(7), accuracyMeters: input.accuracyMeters === undefined ? null : Math.round(input.accuracyMeters), updatedAt: new Date() };
    await db.insert(deliveryLocations).values({ userId: ctx.user.id, ...values }).onDuplicateKeyUpdate({ set: values });
    if (partner?.onDuty) dispatchPendingSoon();
    return { sharing: true };
  }),

  /** Big Duty ON / OFF switch. OFF: no new orders; orders he already has stay with him. */
  setDuty: deliveryProcedure.input(z.object({ on: z.boolean() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    await db.update(deliveryPartners).set({ onDuty: input.on, dutyChangedAt: new Date() }).where(eq(deliveryPartners.userId, ctx.user.id));
    await writeAuditLog({ actor: { id: ctx.user.id, role: ctx.user.role }, action: "rider_duty_changed", targetUserId: ctx.user.id, details: { onDuty: input.on }, req: ctx.req as never });
    let released = 0;
    if (!input.on) {
      released = await releaseRiderOffers(ctx.user.id);
      await stopSharingIfIdle(db, ctx.user.id);
    } else dispatchPendingSoon();
    return { onDuty: input.on, releasedOffers: released };
  }),

  /** New orders offered to him (automatic assignment), with time left to answer. No customer phone yet. */
  offers: deliveryProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const rows = await db.select({ offerId: deliveryOffers.id, orderId: orders.id, orderNumber: orders.orderNumber, total: orders.total, paymentMethod: orders.paymentMethod, apartmentUnit: orders.apartmentUnit, deliveryAddress: orders.deliveryAddress, distanceMeters: deliveryOffers.distanceMeters, expiresAt: deliveryOffers.expiresAt })
      .from(deliveryOffers).innerJoin(orders, eq(orders.id, deliveryOffers.orderId))
      .where(and(eq(deliveryOffers.riderUserId, ctx.user.id), eq(deliveryOffers.status, "offered"), gt(deliveryOffers.expiresAt, new Date())));
    if (!rows.length) return [];
    const counts = await db.select({ orderId: orderItems.orderId, items: sql<number>`coalesce(sum(${orderItems.quantity}), 0)` }).from(orderItems).where(inArray(orderItems.orderId, rows.map(row => row.orderId))).groupBy(orderItems.orderId);
    return rows.map(row => ({ ...row, area: (row.deliveryAddress || "").split(" · ")[0] || `Flat ${row.apartmentUnit}`, deliveryAddress: undefined, itemCount: Number(counts.find(count => count.orderId === row.orderId)?.items || 0), secondsLeft: Math.max(0, Math.round((new Date(row.expiresAt).getTime() - Date.now()) / 1000)) }));
  }),

  /** Accept or Reject an automatic offer. Accepting is atomic: only one rider can get the order. */
  respondOffer: deliveryProcedure.input(z.object({ offerId: z.number().int().positive(), accept: z.boolean() })).mutation(({ ctx, input }) => respondToOffer({ riderId: ctx.user.id, offerId: input.offerId, accept: input.accept, req: ctx.req })),

  /** Reject an order the owner assigned to him (only before accepting it). */
  rejectAssigned: deliveryProcedure.input(z.object({ orderId: z.number().int().positive(), reason: z.string().trim().max(200).optional() })).mutation(({ ctx, input }) => rejectAssignment({ riderId: ctx.user.id, orderId: input.orderId, reason: input.reason, req: ctx.req })),

  /** Delivery photo, taken at the door before "Delivered". Only for his own order that is out for delivery. */
  uploadProof: deliveryProcedure.input(z.object({ orderId: z.number().int().positive(), mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]), dataBase64: z.string().min(10).max(8_000_000) })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const [order] = await db.select({ deliveryUserId: orders.deliveryUserId, status: orders.status }).from(orders).where(eq(orders.id, input.orderId)).limit(1);
    if (!order || order.deliveryUserId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "This order is not assigned to you." });
    if (order.status !== "out_for_delivery") throw new TRPCError({ code: "BAD_REQUEST", message: "Take the photo when you reach the customer (order must be Out for Delivery)." });
    const bytes = Buffer.from(input.dataBase64, "base64");
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new TRPCError({ code: "BAD_REQUEST", message: "Photo must be smaller than 5 MB." });
    const extension = input.mimeType === "image/png" ? "png" : input.mimeType === "image/webp" ? "webp" : "jpg";
    const stored = await storagePut(`delivery-proof/${input.orderId}/${randomUUID()}.${extension}`, bytes, input.mimeType, ctx.user.id);
    return { url: stored.url };
  }),

  /** His past deliveries (Delivery History). */
  history: deliveryProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    return db.select({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status, total: orders.total, riderPayout: orders.riderPayout, deliveredAt: orders.deliveredAt, apartmentUnit: orders.apartmentUnit })
      .from(orders).where(and(eq(orders.deliveryUserId, ctx.user.id), inArray(orders.status, ["delivered", "cancelled"]))).orderBy(desc(orders.deliveredAt), desc(orders.id)).limit(100);
  }),

  /** Service area info for the rider screen. */
  serviceArea: deliveryProcedure.query(async () => {
    const area = await getServiceArea();
    return { radiusKm: area.radiusKm, latitude: area.latitude, longitude: area.longitude, label: area.label };
  }),

  /** He turned location sharing off. */
  stopSharing: deliveryProcedure.mutation(async ({ ctx }) => {
    const db = await requireDb();
    await db.delete(deliveryLocations).where(eq(deliveryLocations.userId, ctx.user.id));
    return { sharing: false };
  }),
});

async function stopSharingIfIdle(db: Awaited<ReturnType<typeof requireDb>>, userId: number) {
  const [still] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.deliveryUserId, userId), eq(orders.status, "out_for_delivery"))).limit(1);
  if (!still) await db.delete(deliveryLocations).where(eq(deliveryLocations.userId, userId));
}