/** Status changes, notifications, the "may this shop be live?" check and the expiry job. */
import { and, eq, inArray } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { daysUntil, DOC_INFO, dueReminder, hasValidApproval, indiaDate, isExpired, KYC_STATUS_LABELS, latestDocument, requiredDocuments, type DocState, type IdType, type KycStatus, type ShopCategory } from "@shared/shop-kyc";
import { deviceTokens, notifications, shopKycApplications, shopKycDocuments, shopKycEvents, shops, users } from "../drizzle/schema";
import { getDb } from "./db";
import { adminRecipients, affectedRows, type requireDb } from "./delivery-service";
import { readServiceAccount, sendPush } from "./fcm";
import { decryptText } from "./kyc-crypto";

type Db = Awaited<ReturnType<typeof requireDb>>;
export type Application = typeof shopKycApplications.$inferSelect;
export type ShopDetails = { name: string; category: ShopCategory; shopNumber: string; building: string; street: string; city: string; district: string; state: string; pin: string; latitude: number; longitude: number; ownership: "own" | "rented"; gstRegistered: boolean; tradeLicenseRequired: boolean };
export type OwnerDetails = { fullName: string; fatherName?: string; whatsapp: string; email?: string; idType: IdType };
export type BankDetails = { holderName: string; bankName: string; accountNumber: string; ifsc: string };

export const shopOwnerCode = (id: number) => `HCX-SO-${String(id).padStart(6, "0")}`;
export const aad = (app: { userId: number }, part: string) => `kyc:${app.userId}:${part}`;

export function readDetails(app: Application) {
  return {
    owner: app.ownerDetails ? (JSON.parse(decryptText(app.ownerDetails, aad(app, "owner"))) as OwnerDetails) : null,
    shop: app.shopDetails ? (JSON.parse(app.shopDetails) as ShopDetails) : null,
    bank: app.bankDetails ? (JSON.parse(decryptText(app.bankDetails, aad(app, "bank"))) as BankDetails) : null,
  };
}

/** Document list without file contents. */
export async function listDocuments(db: Db, applicationId: number) {
  return db.select({ id: shopKycDocuments.id, docType: shopKycDocuments.docType, fileName: shopKycDocuments.fileName, mimeType: shopKycDocuments.mimeType, sizeBytes: shopKycDocuments.sizeBytes, docNumber: shopKycDocuments.docNumber, expiryDate: shopKycDocuments.expiryDate, status: shopKycDocuments.status, rejectionReason: shopKycDocuments.rejectionReason, uploadedAt: shopKycDocuments.uploadedAt, reviewedAt: shopKycDocuments.reviewedAt, lastReminderDays: shopKycDocuments.lastReminderDays })
    .from(shopKycDocuments).where(eq(shopKycDocuments.applicationId, applicationId));
}

export function requiredFor(app: Application) {
  const { owner, shop } = readDetails(app);
  return owner && shop ? requiredDocuments({ ...shop, idType: owner.idType }) : [];
}

/** Everything still stopping this shop from going live. Empty list = allowed. */
export function liveBlockers(app: Application, docs: DocState[], today = indiaDate()): string[] {
  const { owner, shop, bank } = readDetails(app);
  const blockers: string[] = [];
  if (!app.phone) blockers.push("Mobile number is not OTP verified.");
  if (!owner) blockers.push("Owner details are missing.");
  if (!shop) blockers.push("Shop details are missing.");
  if (!bank) blockers.push("Bank details are missing.");
  for (const type of requiredFor(app)) if (!hasValidApproval(docs, type, today)) blockers.push(`${DOC_INFO[type].label} is not verified or has expired.`);
  if (!app.addressVerified) blockers.push("Shop address is not verified.");
  return blockers;
}

/** Documents the owner still has to upload (or replace) before submitting. */
export function missingUploads(app: Application, docs: DocState[], today = indiaDate()) {
  return requiredFor(app).filter(type => {
    const latest = latestDocument(docs, type);
    return !latest || (latest.status !== "pending" && latest.status !== "approved") || isExpired(latest.expiryDate, today);
  });
}

export async function addEvent(db: Db, applicationId: number, actorUserId: number | null, action: string, note?: string | null) {
  await db.insert(shopKycEvents).values({ applicationId, actorUserId, action, note: note?.slice(0, 500) ?? null });
}

/** In-app message plus a push to that person's devices. Never put personal data in these. */
export async function notifyKyc(db: Db, userId: number, role: "customer" | "shop_owner" | "admin" | "user", title: string, body: string) {
  const actionUrl = role === "admin" ? "/admin#shopkeepers" : "/shop/register";
  await db.insert(notifications).values({ userId, audienceRole: role, title, body, type: "shop_kyc", actionUrl });
  const account = readServiceAccount();
  if (!account) return;
  void db.select({ token: deviceTokens.token }).from(deviceTokens).where(eq(deviceTokens.userId, userId))
    .then(rows => sendPush(account, rows.map(row => row.token), { title, body, url: actionUrl, tag: "shop-kyc" }))
    .catch(error => console.warn("[KYC] Push failed:", error instanceof Error ? error.message : error));
}
export async function notifyAdmins(db: Db, title: string, body: string) {
  for (const admin of await adminRecipients(db)) await notifyKyc(db, admin.userId, "admin", title, body);
}

/** The only place that changes status: keeps the shop row, history and notification in step. */
export async function setStatus(db: Db, app: Application, status: KycStatus, actorUserId: number | null, reason: string | null = null) {
  await db.update(shopKycApplications).set({ status, statusReason: reason, ...(status === "under_review" ? { submittedAt: new Date() } : {}) }).where(eq(shopKycApplications.id, app.id));
  if (app.shopId) await db.update(shops).set({ status: status === "active" ? "active" : "paused" }).where(eq(shops.id, app.shopId));
  if (status === app.status) return;
  await addEvent(db, app.id, actorUserId, `status:${status}`, reason);
  const [user] = await db.select({ role: users.role }).from(users).where(eq(users.id, app.userId)).limit(1);
  const role = user?.role === "shop_owner" ? "shop_owner" : "customer";
  await notifyKyc(db, app.userId, role, `Shop KYC: ${KYC_STATUS_LABELS[status]}`, reason || `Your shop registration ${shopOwnerCode(app.id)} is now "${KYC_STATUS_LABELS[status]}".`);
}

export async function loadApplication(db: Db, id: number) {
  const [app] = await db.select().from(shopKycApplications).where(eq(shopKycApplications.id, id)).limit(1);
  if (!app) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
  return app;
}

/** Suspend an approved or live shop that no longer has every required document. */
export async function enforceDocuments(db: Db, app: Application, actorUserId: number | null, today = indiaDate()) {
  if (app.status !== "approved" && app.status !== "active") return false;
  const docs = await listDocuments(db, app.id);
  const lapsed = requiredFor(app).filter(type => !hasValidApproval(docs, type, today));
  if (!lapsed.length) return false;
  const reason = `Suspended: ${lapsed.map(type => DOC_INFO[type].label).join(", ")} expired or no longer valid. Please upload a new copy.`;
  await setStatus(db, app, "suspended", actorUserId, reason);
  await notifyAdmins(db, "Shop suspended", `${shopOwnerCode(app.id)}: ${reason}`);
  return true;
}

export async function runExpiryCheck(now = Date.now()) {
  const db = (await getDb()) as Db | null;
  if (!db) return;
  const today = indiaDate(now);
  const apps = await db.select().from(shopKycApplications).where(inArray(shopKycApplications.status, ["approved", "active", "suspended"]));
  for (const app of apps) {
    try {
      for (const doc of await listDocuments(db, app.id)) {
        if (doc.status !== "approved" || !doc.expiryDate) continue;
        const daysLeft = daysUntil(doc.expiryDate, today);
        const due = dueReminder(daysLeft, doc.lastReminderDays);
        if (due === null) continue;
        const [claim] = await db.update(shopKycDocuments).set({ lastReminderDays: due }).where(and(eq(shopKycDocuments.id, doc.id), doc.lastReminderDays === null ? undefined : eq(shopKycDocuments.lastReminderDays, doc.lastReminderDays)));
        if (affectedRows(claim) !== 1) continue;
        const text = `${DOC_INFO[doc.docType].label} expires on ${doc.expiryDate}.`;
        await notifyKyc(db, app.userId, "shop_owner", "Document expiring soon", `${text} Please upload the renewed copy.`);
        await notifyAdmins(db, "Shop document expiring", `${shopOwnerCode(app.id)}: ${text}`);
      }
      await enforceDocuments(db, app, null, today);
    } catch (error) {
      console.error(`[KYC] Expiry check failed for application ${app.id}:`, error instanceof Error ? error.message : error);
    }
  }
}

export function startKycExpiryJob(intervalMs = 60 * 60 * 1000) {
  const tick = () => void runExpiryCheck().catch(error => console.error("[KYC] Expiry job:", error instanceof Error ? error.message : error));
  tick();
  setInterval(tick, intervalMs).unref();
}

/**
 * Called by the existing "save shop" screen: an outside shopkeeper's shop can't be switched on
 * there. Shops that are already live, and the owner's own shops, are left as they are.
 */
export async function assertShopMayBeSaved(db: Db, input: { id?: number; ownerUserId?: number | null; status: "active" | "paused" }) {
  if (input.status !== "active") return;
  const [current] = input.id ? await db.select().from(shops).where(eq(shops.id, input.id)).limit(1) : [];
  const [byShop] = input.id ? await db.select().from(shopKycApplications).where(eq(shopKycApplications.shopId, input.id)).limit(1) : [];
  const [byOwner] = input.ownerUserId ? await db.select().from(shopKycApplications).where(eq(shopKycApplications.userId, input.ownerUserId)).limit(1) : [];
  const application = byShop ?? byOwner;
  const refuse = () => { throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This shop can go live only from Shop KYC Verification, after its documents are approved. Save it as Paused." }); };
  if (application) { if (application.status !== "active") refuse(); return; }
  if (!input.ownerUserId) return;
  if (current?.status === "active" && current.ownerUserId === input.ownerUserId) return;
  const [owner] = await db.select({ role: users.role }).from(users).where(eq(users.id, input.ownerUserId)).limit(1);
  if (owner?.role !== "admin") refuse();
}
