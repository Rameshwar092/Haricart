import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { normalizePhone } from "@shared/phone";
import { APPROVED_STATUSES, DOC_INFO, DOC_TYPES, EDITABLE_STATUSES, expiryRule, ID_TYPES, IFSC_PATTERN, indiaDate, KYC_CONSENT_VERSION, PAN_PATTERN, PIN_PATTERN, SHOP_CATEGORY_KEYS, type IdType } from "@shared/shop-kyc";
import { residentProfiles, shopKycApplications, shopKycDocuments, shopKycEvents, shops, users } from "../../drizzle/schema";
import { writeAuditLog } from "../audit";
import { requireDb } from "../delivery-service";
import { decryptText, encryptBytes, encryptText, isKycEncryptionConfigured } from "../kyc-crypto";
import { aad, addEvent, enforceDocuments, listDocuments, liveBlockers, loadApplication, missingUploads, notifyAdmins, notifyKyc, readDetails, requiredFor, setStatus, shopOwnerCode, type Application } from "../kyc-service";
import { adminProcedure, protectedProcedure, router } from "../_core/trpc";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_UPLOADS = 80;

function assertConfigured() {
  if (!isKycEncryptionConfigured()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Shop registration is not switched on yet. Please try again later." });
}
const fail = (message: string) => new TRPCError({ code: "BAD_REQUEST", message });

/** Trust the file's first bytes, not its name. */
export function detectFileType(bytes: Buffer): "application/pdf" | "image/jpeg" | "image/png" | null {
  if (bytes.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  return null;
}

async function mine(userId: number) {
  const db = await requireDb();
  const [app] = await db.select().from(shopKycApplications).where(eq(shopKycApplications.userId, userId)).limit(1);
  return { db, app };
}
async function editable(userId: number) {
  assertConfigured();
  const { db, app } = await mine(userId);
  if (!app) throw fail("Start your shop registration first.");
  if (!EDITABLE_STATUSES.includes(app.status)) throw fail("Your details are locked. Contact HariCartX to change them.");
  return { db, app };
}
/** Progress status while the owner is still filling the form. Rejected / re-upload stay until resubmitted. */
async function refreshProgress(db: Awaited<ReturnType<typeof requireDb>>, id: number, userId: number) {
  const app = await loadApplication(db, id);
  if (!["mobile_verified", "kyc_pending", "documents_pending"].includes(app.status)) return;
  const complete = app.ownerDetails && app.shopDetails && app.bankDetails;
  await setStatus(db, app, complete ? "documents_pending" : "kyc_pending", userId);
}

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const ownerSchema = z.object({
  fullName: text(2, 120),
  fatherName: z.string().trim().max(120).optional(),
  whatsapp: text(10, 20).transform(normalizePhone).refine(value => /^\+[1-9]\d{7,14}$/.test(value), "Enter a valid WhatsApp number."),
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).optional(),
  idType: z.enum(ID_TYPES.map(item => item.key) as [IdType, ...IdType[]]),
});
const shopSchema = z.object({
  name: text(2, 120), category: z.enum(SHOP_CATEGORY_KEYS), shopNumber: text(1, 40), building: text(1, 120), street: text(2, 200), city: text(2, 80), district: text(2, 80), state: text(2, 80),
  pin: z.string().trim().regex(PIN_PATTERN, "Enter a valid 6-digit PIN code."),
  latitude: z.number().min(6).max(38), longitude: z.number().min(68).max(98),
  ownership: z.enum(["own", "rented"]), gstRegistered: z.boolean(), tradeLicenseRequired: z.boolean(),
});
const bankSchema = z.object({
  holderName: text(2, 120), bankName: text(2, 120),
  accountNumber: z.string().trim().regex(/^\d{9,18}$/, "Account number must be 9 to 18 digits."),
  ifsc: z.string().trim().toUpperCase().regex(IFSC_PATTERN, "Enter a valid IFSC code."),
});

const mask = (value: string) => `•••• ${value.slice(-4)}`;

const ownerRouter = router({
  /** What the owner sees: full bank and ID numbers and uploaded files are never sent back. */
  mine: protectedProcedure.query(async ({ ctx }) => {
    const { db, app } = await mine(ctx.user.id);
    const [profile] = await db.select({ phone: residentProfiles.phone, verifiedAt: residentProfiles.phoneVerifiedAt }).from(residentProfiles).where(eq(residentProfiles.userId, ctx.user.id)).limit(1);
    const base = { available: isKycEncryptionConfigured(), verifiedPhone: profile?.verifiedAt ? profile.phone : null };
    if (!app || !base.available) return { ...base, application: null };
    const { owner, shop, bank } = readDetails(app);
    const docs = await listDocuments(db, app.id);
    return {
      ...base,
      application: {
        shopOwnerId: shopOwnerCode(app.id), status: app.status, statusReason: app.statusReason, owner, shop,
        bank: bank ? { holderName: bank.holderName, bankName: bank.bankName, ifsc: bank.ifsc, accountMasked: mask(bank.accountNumber) } : null,
        required: requiredFor(app), missing: missingUploads(app, docs),
        documents: docs.map(({ docNumber: _number, lastReminderDays: _reminder, ...doc }) => doc),
      },
    };
  }),
  start: protectedProcedure.input(z.object({ consent: z.literal(true) })).mutation(async ({ ctx }) => {
    assertConfigured();
    if (ctx.user.role === "admin" || ctx.user.role === "delivery_boy") throw new TRPCError({ code: "FORBIDDEN", message: "Use a separate mobile number to register a shop." });
    const { db, app } = await mine(ctx.user.id);
    if (app) return { shopOwnerId: shopOwnerCode(app.id) };
    const [profile] = await db.select().from(residentProfiles).where(eq(residentProfiles.userId, ctx.user.id)).limit(1);
    if (!profile?.phone || !profile.phoneVerifiedAt) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Verify your mobile number with OTP first." });
    const phone = normalizePhone(profile.phone);
    const [taken] = await db.select({ id: shopKycApplications.id }).from(shopKycApplications).where(eq(shopKycApplications.phone, phone)).limit(1);
    if (taken) throw new TRPCError({ code: "CONFLICT", message: "This mobile number already has a shop registration." });
    const [created] = await db.insert(shopKycApplications).values({ userId: ctx.user.id, phone, consentVersion: KYC_CONSENT_VERSION }).$returningId();
    await addEvent(db, created.id, ctx.user.id, "registered", `Consent ${KYC_CONSENT_VERSION} accepted`);
    await notifyKyc(db, ctx.user.id, "customer", "Shop KYC: Mobile Verified", `Your Shop Owner ID is ${shopOwnerCode(created.id)}.`);
    return { shopOwnerId: shopOwnerCode(created.id) };
  }),
  saveOwner: protectedProcedure.input(ownerSchema).mutation(async ({ ctx, input }) => {
    const { db, app } = await editable(ctx.user.id);
    await db.update(shopKycApplications).set({ ownerDetails: encryptText(JSON.stringify(input), aad(app, "owner")) }).where(eq(shopKycApplications.id, app.id));
    await addEvent(db, app.id, ctx.user.id, "owner_details_saved");
    await refreshProgress(db, app.id, ctx.user.id);
    return { success: true };
  }),
  saveShop: protectedProcedure.input(shopSchema).mutation(async ({ ctx, input }) => {
    const { db, app } = await editable(ctx.user.id);
    const value = JSON.stringify(input);
    await db.update(shopKycApplications).set({ shopDetails: value, ...(value !== app.shopDetails ? { addressVerified: false } : {}) }).where(eq(shopKycApplications.id, app.id));
    await addEvent(db, app.id, ctx.user.id, "shop_details_saved");
    await refreshProgress(db, app.id, ctx.user.id);
    return { success: true };
  }),
  saveBank: protectedProcedure.input(bankSchema).mutation(async ({ ctx, input }) => {
    const { db, app } = await editable(ctx.user.id);
    await db.update(shopKycApplications).set({ bankDetails: encryptText(JSON.stringify(input), aad(app, "bank")) }).where(eq(shopKycApplications.id, app.id));
    await addEvent(db, app.id, ctx.user.id, "bank_details_saved");
    await refreshProgress(db, app.id, ctx.user.id);
    return { success: true };
  }),
  upload: protectedProcedure.input(z.object({
    docType: z.enum(DOC_TYPES), fileName: text(1, 160), dataBase64: z.string().min(8).max(7_000_000),
    docNumber: z.string().trim().max(40).optional(), expiryDate: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
  })).mutation(async ({ ctx, input }) => {
    assertConfigured();
    const { db, app } = await mine(ctx.user.id);
    if (!app) throw fail("Start your shop registration first.");
    if (!EDITABLE_STATUSES.includes(app.status) && !APPROVED_STATUSES.includes(app.status)) throw fail("Documents are locked while your application is under review.");
    const { owner } = readDetails(app);
    if (!owner) throw fail("Save your personal details first.");
    const bytes = Buffer.from(input.dataBase64, "base64");
    if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw fail("File must be smaller than 5 MB.");
    const mimeType = detectFileType(bytes);
    const info = DOC_INFO[input.docType];
    if (!mimeType) throw fail("Only PDF, JPG or PNG files are allowed.");
    if (info.imageOnly && mimeType === "application/pdf") throw fail("Please upload a JPG or PNG photo.");
    const number = info.number ? input.docNumber?.toUpperCase() : undefined;
    if (input.docType === "pan" && !PAN_PATTERN.test(number ?? "")) throw fail("Enter a valid PAN, like ABCDE1234F.");
    if (info.number && !number) throw fail(`Enter the ${info.number}.`);
    const rule = expiryRule(input.docType, owner.idType);
    const expiryDate = rule ? input.expiryDate || null : null;
    if (rule === "required" && !expiryDate) throw fail("Enter the expiry date.");
    if (expiryDate && (Number.isNaN(Date.parse(expiryDate)) || expiryDate < indiaDate())) throw fail("This document has already expired.");
    const existing = await listDocuments(db, app.id);
    if (existing.length >= MAX_UPLOADS) throw fail("Upload limit reached. Please contact HariCartX.");
    await db.insert(shopKycDocuments).values({
      applicationId: app.id, docType: input.docType, fileName: input.fileName.replace(/[^\w. -]+/g, "_"), mimeType, sizeBytes: bytes.length,
      data: encryptBytes(bytes, aad(app, input.docType)), docNumber: number ? encryptText(number, aad(app, "number")) : null, expiryDate,
    });
    await addEvent(db, app.id, ctx.user.id, "uploaded", info.label);
    await refreshProgress(db, app.id, ctx.user.id);
    if (APPROVED_STATUSES.includes(app.status)) await notifyAdmins(db, "Renewed document to verify", `${shopOwnerCode(app.id)} uploaded: ${info.label}.`);
    return { success: true };
  }),
  submit: protectedProcedure.mutation(async ({ ctx }) => {
    const { db, app } = await editable(ctx.user.id);
    if (!app.ownerDetails || !app.shopDetails || !app.bankDetails) throw fail("Complete your personal, shop and bank details first.");
    const missing = missingUploads(app, await listDocuments(db, app.id));
    if (missing.length) throw fail(`Still needed: ${missing.map(type => DOC_INFO[type].label).join(", ")}.`);
    await setStatus(db, app, "under_review", ctx.user.id);
    await notifyAdmins(db, "New shop KYC to review", `${shopOwnerCode(app.id)} is waiting for verification.`);
    return { success: true };
  }),
});

const byId = z.object({ id: z.number().int().positive() });
const reasonText = text(5, 300);
const reviewable = (app: Application) => {
  if (app.status !== "under_review" && !APPROVED_STATUSES.includes(app.status)) throw fail("The owner has not submitted this application.");
};

const adminKycRouter = router({
  list: adminProcedure.query(async () => {
    const db = await requireDb();
    const apps = await db.select().from(shopKycApplications).orderBy(desc(shopKycApplications.updatedAt));
    const pending = await db.select({ id: shopKycDocuments.applicationId }).from(shopKycDocuments).where(eq(shopKycDocuments.status, "pending"));
    const withPending = new Set(pending.map(row => row.id));
    return apps.map(app => ({
      id: app.id, shopOwnerId: shopOwnerCode(app.id), status: app.status, phone: app.phone, submittedAt: app.submittedAt,
      shopName: app.shopDetails ? (JSON.parse(app.shopDetails) as { name: string }).name : "(not filled yet)",
      needsReview: app.status === "under_review" || (APPROVED_STATUSES.includes(app.status) && withPending.has(app.id)),
    }));
  }),
  get: adminProcedure.input(byId).query(async ({ ctx, input }) => {
    assertConfigured();
    const db = await requireDb();
    const app = await loadApplication(db, input.id);
    const docs = await listDocuments(db, app.id);
    const history = await db.select().from(shopKycEvents).where(eq(shopKycEvents.applicationId, app.id)).orderBy(desc(shopKycEvents.id));
    await writeAuditLog({ actor: ctx.user, action: "kyc_viewed", targetUserId: app.userId, req: ctx.req as never });
    return {
      id: app.id, shopOwnerId: shopOwnerCode(app.id), status: app.status, statusReason: app.statusReason, phone: app.phone, consentAt: app.consentAt, consentVersion: app.consentVersion, addressVerified: app.addressVerified,
      ...readDetails(app), required: requiredFor(app), blockers: liveBlockers(app, docs), history,
      documents: docs.sort((a, b) => b.id - a.id).map(doc => ({ ...doc, docNumber: doc.docNumber ? decryptText(doc.docNumber, aad(app, "number")) : null })),
    };
  }),
  reviewDocument: adminProcedure.input(z.object({ documentId: z.number().int().positive(), decision: z.enum(["approved", "rejected", "reupload_required"]), reason: z.string().trim().max(300).optional() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const [doc] = await db.select({ id: shopKycDocuments.id, applicationId: shopKycDocuments.applicationId, docType: shopKycDocuments.docType, status: shopKycDocuments.status, expiryDate: shopKycDocuments.expiryDate }).from(shopKycDocuments).where(eq(shopKycDocuments.id, input.documentId)).limit(1);
    if (!doc) throw new TRPCError({ code: "NOT_FOUND", message: "Document not found." });
    const app = await loadApplication(db, doc.applicationId);
    reviewable(app);
    if (doc.status === "superseded") throw fail("A newer approved copy has replaced this one.");
    const reason = input.decision === "approved" ? null : input.reason ?? "";
    if (reason !== null && reason.length < 5) throw fail("Give a reason the owner can act on.");
    if (input.decision === "approved" && doc.expiryDate && doc.expiryDate < indiaDate()) throw fail("This document has expired.");
    await db.update(shopKycDocuments).set({ status: input.decision, rejectionReason: reason, reviewedByUserId: ctx.user.id, reviewedAt: new Date() }).where(eq(shopKycDocuments.id, doc.id));
    if (input.decision === "approved") await db.update(shopKycDocuments).set({ status: "superseded" }).where(and(eq(shopKycDocuments.applicationId, app.id), eq(shopKycDocuments.docType, doc.docType), eq(shopKycDocuments.status, "approved"), ne(shopKycDocuments.id, doc.id)));
    const label = DOC_INFO[doc.docType].label;
    await addEvent(db, app.id, ctx.user.id, `document_${input.decision}`, reason ? `${label}: ${reason}` : label);
    if (reason) {
      if (app.status === "under_review") await setStatus(db, app, "reupload_required", ctx.user.id, `${label}: ${reason}`);
      else {
        await notifyKyc(db, app.userId, "shop_owner", "Please upload a document again", `${label}: ${reason}`);
        await enforceDocuments(db, app, ctx.user.id);
      }
    }
    return { success: true };
  }),
  verifyAddress: adminProcedure.input(byId.extend({ verified: z.boolean() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const app = await loadApplication(db, input.id);
    reviewable(app);
    if (!input.verified && (app.status === "approved" || app.status === "active")) throw fail("Suspend the shop first.");
    await db.update(shopKycApplications).set({ addressVerified: input.verified }).where(eq(shopKycApplications.id, app.id));
    await addEvent(db, app.id, ctx.user.id, input.verified ? "address_verified" : "address_unverified");
    return { success: true };
  }),
  /** approve: creates the shop (still offline). activate: final step that makes it LIVE. */
  decide: adminProcedure.input(byId.extend({ action: z.enum(["approve", "activate", "reject", "request_reupload", "suspend"]), reason: z.string().trim().max(300).optional() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const app = await loadApplication(db, input.id);
    const needReason = () => { const parsed = reasonText.safeParse(input.reason); if (!parsed.success) throw fail("Give a reason (at least 5 letters)."); return parsed.data; };
    const notBlocked = async () => { const blockers = liveBlockers(app, await listDocuments(db, app.id)); if (blockers.length) throw new TRPCError({ code: "PRECONDITION_FAILED", message: blockers.join(" ") }); };
    if (input.action === "reject" || input.action === "request_reupload") {
      if (app.status !== "under_review") throw fail("Only an application under review can be sent back.");
      await setStatus(db, app, input.action === "reject" ? "rejected" : "reupload_required", ctx.user.id, needReason());
    } else if (input.action === "suspend") {
      if (app.status !== "approved" && app.status !== "active") throw fail("This shop is not approved or active.");
      await setStatus(db, app, "suspended", ctx.user.id, needReason());
    } else if (input.action === "approve") {
      if (app.status !== "under_review") throw fail("Only an application under review can be approved.");
      await notBlocked();
      const { shop } = readDetails(app);
      let shopId = app.shopId;
      if (!shopId) {
        const [owned] = await db.select({ id: shops.id }).from(shops).where(eq(shops.ownerUserId, app.userId)).limit(1);
        shopId = owned?.id ?? (await db.insert(shops).values({ name: shop!.name, ownerUserId: app.userId, status: "paused" }).$returningId())[0].id;
        await db.update(shopKycApplications).set({ shopId }).where(eq(shopKycApplications.id, app.id));
      }
      await db.update(users).set({ role: "shop_owner" }).where(and(eq(users.id, app.userId), inArray(users.role, ["customer", "user"])));
      await setStatus(db, { ...app, shopId }, "approved", ctx.user.id);
    } else {
      if (app.status !== "approved" && app.status !== "suspended") throw fail("Approve the registration first.");
      await notBlocked();
      await setStatus(db, app, "active", ctx.user.id);
    }
    await writeAuditLog({ actor: ctx.user, action: "kyc_decision", targetUserId: app.userId, details: { decision: input.action }, req: ctx.req as never });
    return { success: true };
  }),
});

export const kycRouter = router({ owner: ownerRouter, admin: adminKycRouter });
