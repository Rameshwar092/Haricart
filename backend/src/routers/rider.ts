/**
 * Rider (Delivery Partner) self-registration through the link the owner shares on WhatsApp / SMS.
 * The rider confirms his mobile with OTP, fills his details and photo, and his account is created as
 * PENDING. He cannot log in or get orders until the owner approves him in the Admin Panel.
 */
import { TRPCError } from "@trpc/server";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { deliveryPartners, riderInvites, users } from "../../drizzle/schema";
import { normalizePhone } from "@shared/phone";
import { VEHICLE_TYPES, vehicleNeedsLicence } from "@shared/rider";
import { publicProcedure, router } from "../_core/trpc";
import { isOwnerPhone } from "../_core/env";
import { writeAuditLog } from "../audit";
import { adminRecipients, requireDb, sendNotifications } from "../delivery-service";
import { storagePut } from "../storage";
import { getResidentPhoneOpenId, verifyOtpCode } from "./community";

const phoneSchema = z.string().trim().min(8).max(32).transform(normalizePhone).refine(phone => /^\+[1-9]\d{7,14}$/.test(phone), "Enter a valid 10-digit mobile number.");
/** Optional second number: an empty box means "not given". */
const optionalPhoneSchema = z.preprocess(value => (typeof value === "string" && value.trim() === "" ? undefined : value), phoneSchema.optional());
const tokenSchema = z.string().trim().regex(/^[a-f0-9]{32,64}$/, "This registration link is not valid.");

/** Validates the registration details (exported for tests). Returns the first problem, or null. */
export function checkRiderDetails(input: { vehicleType: (typeof VEHICLE_TYPES)[number]; licenceNumber?: string; vehicleNumber?: string }): string | null {
  if (vehicleNeedsLicence(input.vehicleType)) {
    if (!input.licenceNumber || input.licenceNumber.replace(/[\s-]/g, "").length < 8) return "Enter your driving licence number. / ड्राइविंग लाइसेंस नंबर डालें।";
    if (!input.vehicleNumber || input.vehicleNumber.replace(/[\s-]/g, "").length < 6) return "Enter your vehicle registration number (e.g. UP32 AB 1234). / गाड़ी का नंबर डालें।";
  }
  return null;
}

async function findInvite(token: string) {
  const db = await requireDb();
  const [invite] = await db.select().from(riderInvites).where(and(eq(riderInvites.token, token), isNull(riderInvites.revokedAt), gt(riderInvites.expiresAt, new Date()))).limit(1);
  return invite ?? null;
}

/** Stops numbers that can't become riders (owner, shop, already registered) — before any SMS is sent. */
async function assertPhoneCanRegister(phone: string) {
  if (isOwnerPhone(phone)) throw new TRPCError({ code: "BAD_REQUEST", message: "This is the owner's number. Please register with the rider's own mobile number." });
  const db = await requireDb();
  const [existing] = await db.select({ id: users.id, role: users.role, accountStatus: users.accountStatus }).from(users).where(eq(users.openId, getResidentPhoneOpenId(phone))).limit(1);
  if (existing && (existing.role === "admin" || existing.role === "shop_owner")) throw new TRPCError({ code: "CONFLICT", message: "This number is already used by the owner or a shop account. Please register with the rider's own mobile number." });
  if (existing?.role === "delivery_boy" && existing.accountStatus !== "rejected") {
    throw new TRPCError({ code: "CONFLICT", message: existing.accountStatus === "pending" ? "You have already registered. Your Registration is Pending Admin Verification." : "This number is already a HariCart delivery partner. Use Rider Login." });
  }
  return existing ?? null;
}

export const riderRouter = router({
  /** Checked before the OTP is sent, so no SMS is wasted on a number that can't register. */
  checkPhone: publicProcedure.input(z.object({ token: tokenSchema, phone: phoneSchema })).mutation(async ({ input }) => {
    if (!(await findInvite(input.token))) throw new TRPCError({ code: "FORBIDDEN", message: "This registration link has expired or was cancelled. Ask the HariCart owner for a new link." });
    await assertPhoneCanRegister(input.phone);
    return { ok: true as const };
  }),

  /** Is this registration link still valid? */
  inviteInfo: publicProcedure.input(z.object({ token: tokenSchema })).query(async ({ input }) => {
    const invite = await findInvite(input.token);
    return invite ? { valid: true as const, expiresAt: invite.expiresAt } : { valid: false as const, expiresAt: null };
  }),

  /** Submit the registration (after the OTP was sent with community.resident.requestOtp). */
  register: publicProcedure.input(z.object({
    token: tokenSchema,
    phone: phoneSchema,
    code: z.string().trim().min(4).max(10),
    fullName: z.string().trim().min(2, "Enter your full name.").max(120),
    photo: z.object({ mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]), dataBase64: z.string().min(10).max(4_000_000) }),
    vehicleType: z.enum(VEHICLE_TYPES),
    licenceNumber: z.string().trim().max(40).optional(),
    vehicleNumber: z.string().trim().max(20).optional(),
    address: z.string().trim().min(10, "Enter your complete address.").max(500),
    /** Second number (family / emergency) — optional. The main mobile above gets the OTP and is used for contact. */
    emergencyContactPhone: optionalPhoneSchema,
  })).mutation(async ({ ctx, input }) => {
    const invite = await findInvite(input.token);
    if (!invite) throw new TRPCError({ code: "FORBIDDEN", message: "This registration link has expired or was cancelled. Ask the HariCart owner for a new link." });
    const problem = checkRiderDetails(input);
    if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: problem });
    if (input.emergencyContactPhone && input.emergencyContactPhone === input.phone) throw new TRPCError({ code: "BAD_REQUEST", message: "The other number must be different from your mobile number (or leave it empty)." });
    const existing = await assertPhoneCanRegister(input.phone);

    // The mobile number must really be his: check the SMS code first.
    await verifyOtpCode(input.phone, input.code);

    const db = await requireDb();
    const openId = getResidentPhoneOpenId(input.phone);

    const bytes = Buffer.from(input.photo.dataBase64, "base64");
    if (!bytes.length || bytes.length > 3 * 1024 * 1024) throw new TRPCError({ code: "BAD_REQUEST", message: "Profile photo must be smaller than 3 MB." });
    const extension = input.photo.mimeType === "image/png" ? "png" : input.photo.mimeType === "image/webp" ? "webp" : "jpg";
    const photo = await storagePut(`riders/${randomUUID()}.${extension}`, bytes, input.photo.mimeType);

    const details = {
      fullName: input.fullName,
      phone: input.phone,
      photoUrl: photo.url,
      vehicleType: input.vehicleType,
      licenceNumber: input.licenceNumber?.toUpperCase() || null,
      vehicleNumber: input.vehicleNumber?.toUpperCase().replace(/\s+/g, " ") || null,
      address: input.address,
      emergencyContactName: null,
      emergencyContactPhone: input.emergencyContactPhone ?? null,
      registrationSource: "link" as const,
      statusReason: null,
      statusChangedAt: new Date(),
      onDuty: false,
    };
    const userId = await db.transaction(async tx => {
      let id = existing?.id;
      if (id) await tx.update(users).set({ role: "delivery_boy", accountStatus: "pending", name: input.fullName }).where(eq(users.id, id));
      else {
        const [created] = await tx.insert(users).values({ openId, name: input.fullName, loginMethod: "phone", role: "delivery_boy", accountStatus: "pending" }).$returningId();
        id = created?.id;
      }
      if (!id) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not save your registration. Please try again." });
      const [partner] = await tx.select({ id: deliveryPartners.id }).from(deliveryPartners).where(eq(deliveryPartners.userId, id)).limit(1);
      if (partner) await tx.update(deliveryPartners).set(details).where(eq(deliveryPartners.userId, id));
      else await tx.insert(deliveryPartners).values({ userId: id, createdByUserId: invite.createdByUserId, ...details });
      await tx.update(riderInvites).set({ registrations: sql`${riderInvites.registrations} + 1` }).where(eq(riderInvites.id, invite.id));
      return id;
    });

    await writeAuditLog({ actor: { id: userId, role: "delivery_boy" }, action: "rider_registered", targetUserId: userId, details: { fullName: input.fullName, phone: input.phone, vehicleType: input.vehicleType, inviteId: invite.id }, req: ctx.req as never });
    await sendNotifications(db, await adminRecipients(db), { title: "New rider registration", body: `${input.fullName} (${input.phone}) registered as a Delivery Partner. Check the details and Approve or Reject in Admin → Delivery.`, type: "rider_registration", actionUrl: "/admin#delivery" });
    return { success: true, status: "pending" as const };
  }),
});