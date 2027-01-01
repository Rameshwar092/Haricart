import { describe, expect, it } from "vitest";
import { dueReminder, hasValidApproval, requiredDocuments } from "@shared/shop-kyc";
import { decryptText, encryptText } from "./kyc-crypto";
import { detectFileType } from "./routers/kyc";

const base = { category: "grocery", ownership: "rented", gstRegistered: false, tradeLicenseRequired: false, idType: "voter_id" } as const;

describe("shop KYC rules", () => {
  it("asks only for documents that apply", () => {
    expect(requiredDocuments(base)).toEqual(["owner_photo", "identity", "pan", "shop_photo", "address_proof", "rent_agreement", "fssai", "bank_proof"]);
    const clothes = requiredDocuments({ ...base, category: "clothes", ownership: "own", gstRegistered: true, tradeLicenseRequired: true });
    expect(clothes).toContain("ownership_proof");
    expect(clothes).toContain("gst");
    expect(clothes).toContain("trade_license");
    expect(clothes).not.toContain("fssai");
  });
  it("treats an expired approval as invalid and sends each reminder once", () => {
    const doc = { id: 1, docType: "fssai", status: "approved", expiryDate: "2027-03-10" } as const;
    expect(hasValidApproval([doc], "fssai", "2027-03-10")).toBe(true);
    expect(hasValidApproval([doc], "fssai", "2027-03-11")).toBe(false);
    expect(dueReminder(31, null)).toBeNull();
    expect(dueReminder(30, null)).toBe(30);
    expect(dueReminder(20, 30)).toBeNull();
    expect(dueReminder(6, 30)).toBe(7);
  });
  it("checks file contents and encrypts with a record-bound key", () => {
    expect(detectFileType(Buffer.from("%PDF-1.4"))).toBe("application/pdf");
    expect(detectFileType(Buffer.from("<html>"))).toBeNull();
    process.env.KYC_ENCRYPTION_KEY = "x".repeat(40);
    const sealed = encryptText("123456789012", "kyc:1:bank");
    expect(sealed).not.toContain("123456789012");
    expect(decryptText(sealed, "kyc:1:bank")).toBe("123456789012");
    expect(() => decryptText(sealed, "kyc:2:bank")).toThrow();
  });
});
