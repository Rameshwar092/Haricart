/**
 * Full registration → verification → live → expiry → renewal, on a real database.
 * Runs only when KYC_E2E_DATABASE_URL points to an empty, migrated TEST database.
 */
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";

const url = process.env.KYC_E2E_DATABASE_URL;

describe.skipIf(!url)("shop KYC end to end", () => {
  let close: (() => void) | undefined;
  afterAll(() => close?.());

  it("keeps a shop offline until everything is verified", async () => {
    process.env.DATABASE_URL = url;
    process.env.KYC_ENCRYPTION_KEY = "e2e-key-".repeat(6);
    process.env.OTP_SIMULATION = "true";
    delete process.env.TWILIO_ACCOUNT_SID;
    const { appRouter } = await import("./routers");
    const { getDb } = await import("./db");
    const { users, shops, catalogProducts, notifications, mediaFiles, shopKycApplications, shopKycDocuments } = await import("../drizzle/schema");
    const { runExpiryCheck } = await import("./kyc-service");
    const { registerKycFileRoutes } = await import("./kyc-files");
    const { sdk } = await import("./_core/sdk");
    const { eq } = await import("drizzle-orm");
    const db = (await getDb())!;

    const cookies: string[] = [];
    const caller = (user: unknown) => appRouter.createCaller({ user: user as never, req: { headers: {}, protocol: "https", hostname: "test", ip: "127.0.0.1" } as never, res: { cookie: (_n: string, value: string) => cookies.push(value), clearCookie: () => {} } as never });

    // Step 1: mobile OTP
    const anon = caller(null);
    await anon.community.resident.requestOtp({ phone: "9812345678" });
    await expect(anon.community.resident.confirmOtp({ phone: "9812345678", code: "0000" })).rejects.toThrow();
    await anon.community.resident.confirmOtp({ phone: "9812345678", code: "1234" });
    const session = (await sdk.verifySession(cookies.at(-1)))!;
    const ownerUser = async () => (await db.select().from(users).where(eq(users.openId, session.openId)))[0];
    await db.insert(users).values({ openId: "e2e-admin", role: "admin" });
    const [admin] = await db.select().from(users).where(eq(users.openId, "e2e-admin"));
    const owner = caller(await ownerUser());
    const boss = caller(admin);

    await expect(anon.kyc.owner.mine()).rejects.toThrow();
    await expect(owner.kyc.admin.list()).rejects.toThrow();
    const { shopOwnerId } = await owner.kyc.owner.start({ consent: true });
    expect(shopOwnerId).toMatch(/^HCX-SO-\d{6}$/);
    expect((await owner.kyc.owner.start({ consent: true })).shopOwnerId).toBe(shopOwnerId);
    // The same mobile cannot register twice, even from another account.
    await expect(db.insert(shopKycApplications).values({ userId: 999999, phone: "+919812345678", consentVersion: "t" })).rejects.toThrow();

    // Steps 2, 3, 5
    await owner.kyc.owner.saveOwner({ fullName: "Test Owner", whatsapp: "9812345678", idType: "voter_id" });
    await owner.kyc.owner.saveShop({ name: "Test Kirana", category: "grocery", shopNumber: "4", building: "Block A", street: "Main Road", city: "Pune", district: "Pune", state: "Maharashtra", pin: "411001", latitude: 18.52, longitude: 73.85, ownership: "rented", gstRegistered: false, tradeLicenseRequired: true });
    await owner.kyc.owner.saveBank({ holderName: "Test Owner", bankName: "SBI", accountNumber: "123456789012", ifsc: "SBIN0001234" });
    await expect(owner.kyc.owner.submit()).rejects.toThrow(/Still needed/);

    // Step 4
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString("base64");
    const pdf = Buffer.from("%PDF-1.4 secret-content").toString("base64");
    await expect(owner.kyc.owner.upload({ docType: "address_proof", fileName: "x.pdf", dataBase64: Buffer.from("<script>").toString("base64") })).rejects.toThrow(/PDF, JPG or PNG/);
    const upload = (docType: never, extra: object = {}) => owner.kyc.owner.upload({ docType, fileName: `${docType}.pdf`, dataBase64: /photo/.test(docType) ? png : pdf, ...extra });
    const required = (await owner.kyc.owner.mine()).application!.required;
    for (const type of required) await upload(type as never, { docNumber: type === "pan" ? "ABCDE1234F" : "NUM123", expiryDate: "2030-01-01" });
    await owner.kyc.owner.submit();
    const mineView = JSON.stringify(await owner.kyc.owner.mine());
    expect(mineView).not.toContain("123456789012");
    expect(mineView).not.toContain("ABCDE1234F");

    // Nothing readable in the database, nothing in the public photo store.
    const [row] = await db.select().from(shopKycApplications);
    expect(row.bankDetails).not.toContain("123456789012");
    const stored = await db.select().from(shopKycDocuments);
    expect(stored.every(doc => !doc.data.includes("secret-content"))).toBe(true);
    expect(await db.select().from(mediaFiles)).toHaveLength(0);

    // Step 6
    const id = row.id;
    await expect(boss.kyc.admin.decide({ id, action: "approve" })).rejects.toThrow(/not verified/);
    let detail = await boss.kyc.admin.get({ id });
    const doc = (type: string) => detail.documents.find(item => item.docType === type)!;
    await expect(boss.kyc.admin.reviewDocument({ documentId: doc("fssai").id, decision: "rejected" })).rejects.toThrow(/reason/);
    await boss.kyc.admin.reviewDocument({ documentId: doc("fssai").id, decision: "reupload_required", reason: "Photo is blurred" });
    expect((await owner.kyc.owner.mine()).application!.status).toBe("reupload_required");
    await upload("fssai" as never, { docNumber: "NUM123", expiryDate: "2030-01-01" });
    await owner.kyc.owner.submit();
    detail = await boss.kyc.admin.get({ id });
    for (const type of required) await boss.kyc.admin.reviewDocument({ documentId: doc(type).id, decision: "approved" });
    await expect(boss.kyc.admin.decide({ id, action: "approve" })).rejects.toThrow(/address/);
    await boss.kyc.admin.verifyAddress({ id, verified: true });
    await boss.kyc.admin.decide({ id, action: "approve" });

    // Approved is not yet live, and the old shop screen cannot switch it on.
    const [shop] = await db.select().from(shops);
    expect(shop.status).toBe("paused");
    expect((await ownerUser()).role).toBe("shop_owner");
    await expect(boss.admin.operations.saveShop({ id: shop.id, name: shop.name, status: "active", commissionRate: "12.50", ownerUserId: shop.ownerUserId })).rejects.toThrow(/KYC/);
    await db.insert(catalogProducts).values({ shopId: shop.id, handle: "atta", name: "Atta", price: "50.00", stockQuantity: 5, unitLabel: "kg", isAvailable: true });
    expect(await anon.commerce.products.list()).toHaveLength(0);
    await boss.kyc.admin.decide({ id, action: "activate" });
    expect(await anon.commerce.products.list()).toHaveLength(1);

    // Private file access over real HTTP
    const app = express();
    registerKycFileRoutes(app);
    const server = app.listen(0);
    close = () => server.close();
    const link = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/kyc/documents/${doc("address_proof").id}`;
    const as = async (openId: string) => fetch(link, { headers: { authorization: `Bearer ${await sdk.createSessionToken(openId)}` } });
    expect((await fetch(link)).status).toBe(401);
    expect((await as(session.openId)).status).toBe(403);
    const opened = await as("e2e-admin");
    expect(opened.status).toBe(200);
    expect(await opened.text()).toContain("secret-content");

    // Step 8: reminder once, then expiry suspends, renewal + final approval restores.
    await runExpiryCheck(Date.parse("2029-12-27T06:00:00Z"));
    const count = async () => (await db.select().from(notifications)).filter(n => n.title === "Document expiring soon").length;
    const sent = await count();
    expect(sent).toBeGreaterThan(0);
    await runExpiryCheck(Date.parse("2029-12-27T07:00:00Z"));
    expect(await count()).toBe(sent);
    await runExpiryCheck(Date.parse("2030-01-02T06:00:00Z"));
    expect((await db.select().from(shops))[0].status).toBe("paused");
    expect(await anon.commerce.products.list()).toHaveLength(0);
    expect((await owner.kyc.owner.mine()).application!.status).toBe("suspended");

    // The job ran with a future date; the admin invalidates a document today and the owner renews it.
    await boss.kyc.admin.decide({ id, action: "activate" });
    await boss.kyc.admin.reviewDocument({ documentId: doc("fssai").id, decision: "rejected", reason: "Licence was cancelled" });
    expect((await owner.kyc.owner.mine()).application!.status).toBe("suspended");
    await expect(boss.kyc.admin.decide({ id, action: "activate" })).rejects.toThrow(/FSSAI/);
    await upload("fssai" as never, { docNumber: "NEW123", expiryDate: "2031-01-01" });
    detail = await boss.kyc.admin.get({ id });
    await boss.kyc.admin.reviewDocument({ documentId: Math.max(...detail.documents.filter(d => d.docType === "fssai").map(d => d.id)), decision: "approved" });
    await boss.kyc.admin.decide({ id, action: "activate" });
    expect(await anon.commerce.products.list()).toHaveLength(1);
    expect((await boss.kyc.admin.get({ id })).history.length).toBeGreaterThan(15);
  }, 60_000);
});
