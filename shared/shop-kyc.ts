/** Rules for Shop Owner KYC. Used by both the server (which enforces them) and the screens. */

export const KYC_CONSENT_VERSION = "2027-01";
export const KYC_CONSENT_TEXT =
  "I agree that HariCartX may collect and store my personal details, identity documents, PAN, shop documents and bank details, only to verify my shop, pay settlements and meet legal duties. I can ask for correction or deletion; some records may be kept where the law requires it.";

export const KYC_STATUSES = ["mobile_verified", "kyc_pending", "documents_pending", "under_review", "rejected", "reupload_required", "approved", "active", "suspended"] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];
export const KYC_STATUS_LABELS: Record<KycStatus, string> = {
  mobile_verified: "Mobile Verified",
  kyc_pending: "KYC Pending",
  documents_pending: "Documents Pending",
  under_review: "Under Review",
  rejected: "Rejected",
  reupload_required: "Re-upload Required",
  approved: "Approved",
  active: "Active",
  suspended: "Suspended",
};
/** The owner may change their details only in these states. */
export const EDITABLE_STATUSES: readonly KycStatus[] = ["mobile_verified", "kyc_pending", "documents_pending", "rejected", "reupload_required"];
/** Approved shops may still upload renewals. */
export const APPROVED_STATUSES: readonly KycStatus[] = ["approved", "active", "suspended"];

export const SHOP_CATEGORIES = [
  { key: "vegetables", label: "Vegetables", food: true },
  { key: "fruits", label: "Fruits", food: true },
  { key: "grocery", label: "Grocery / Kirana", food: true },
  { key: "dairy", label: "Dairy", food: true },
  { key: "bakery", label: "Bakery / Sweets", food: true },
  { key: "cooked_food", label: "Cooked food", food: true },
  { key: "clothes", label: "Clothes", food: false },
  { key: "electronics", label: "Electronics", food: false },
  { key: "other", label: "Other (non-food)", food: false },
] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number]["key"];
export const SHOP_CATEGORY_KEYS = SHOP_CATEGORIES.map(item => item.key) as [ShopCategory, ...ShopCategory[]];

// Aadhaar is deliberately not offered: private businesses should not keep Aadhaar copies.
export const ID_TYPES = [
  { key: "voter_id", label: "Voter ID", expires: false },
  { key: "passport", label: "Passport", expires: true },
  { key: "driving_licence", label: "Driving licence", expires: true },
] as const;
export type IdType = (typeof ID_TYPES)[number]["key"];

export const DOC_TYPES = ["owner_photo", "identity", "pan", "shop_photo", "address_proof", "ownership_proof", "rent_agreement", "fssai", "gst", "trade_license", "bank_proof"] as const;
export type DocType = (typeof DOC_TYPES)[number];

type DocInfo = { label: string; number?: string; expiry?: "required" | "optional"; imageOnly?: boolean };
export const DOC_INFO: Record<DocType, DocInfo> = {
  owner_photo: { label: "Your photograph", imageOnly: true },
  identity: { label: "Identity document", number: "ID number" },
  pan: { label: "PAN card", number: "PAN" },
  shop_photo: { label: "Shop photograph", imageOnly: true },
  address_proof: { label: "Shop address proof" },
  ownership_proof: { label: "Shop ownership proof" },
  rent_agreement: { label: "Rent agreement", expiry: "required" },
  fssai: { label: "FSSAI registration / licence", number: "FSSAI number", expiry: "required" },
  gst: { label: "GST certificate", number: "GSTIN" },
  trade_license: { label: "Trade licence / municipal permission", number: "Licence number", expiry: "required" },
  bank_proof: { label: "Cancelled cheque or bank proof" },
};

export type KycRuleInput = { category: ShopCategory; ownership: "own" | "rented"; gstRegistered: boolean; tradeLicenseRequired: boolean; idType: IdType };

export function requiredDocuments(input: KycRuleInput): DocType[] {
  const food = SHOP_CATEGORIES.find(item => item.key === input.category)?.food ?? true;
  return DOC_TYPES.filter(type => {
    if (type === "ownership_proof") return input.ownership === "own";
    if (type === "rent_agreement") return input.ownership === "rented";
    if (type === "fssai") return food;
    if (type === "gst") return input.gstRegistered;
    if (type === "trade_license") return input.tradeLicenseRequired;
    return true;
  });
}

export function expiryRule(type: DocType, idType?: IdType): "required" | "optional" | undefined {
  if (type === "identity") return ID_TYPES.find(item => item.key === idType)?.expires ? "required" : undefined;
  return DOC_INFO[type].expiry;
}

export const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const PIN_PATTERN = /^[1-9]\d{5}$/;

/** Today in India as YYYY-MM-DD. */
export function indiaDate(now: number = Date.now()): string {
  return new Date(now + 330 * 60_000).toISOString().slice(0, 10);
}
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
}
/** A document is valid up to and including its expiry date. */
export function isExpired(expiryDate: string | null | undefined, today: string): boolean {
  return Boolean(expiryDate) && (expiryDate as string) < today;
}

export const REMINDER_DAYS = [30, 15, 7, 1] as const;
/** Which reminder is due now, or null. Each one is sent once. */
export function dueReminder(daysLeft: number, lastSent: number | null): number | null {
  if (daysLeft < 0) return null;
  const due = [...REMINDER_DAYS].reverse().find(days => daysLeft <= days) ?? null;
  return due !== null && (lastSent === null || due < lastSent) ? due : null;
}

export type DocState = { docType: DocType; status: "pending" | "approved" | "rejected" | "reupload_required" | "superseded"; expiryDate: string | null; id: number };

export function latestDocument<T extends DocState>(docs: T[], type: DocType): T | undefined {
  return docs.filter(doc => doc.docType === type).sort((a, b) => b.id - a.id)[0];
}
/** True while an approved, unexpired copy exists (an unreviewed renewal does not cancel it). */
export function hasValidApproval(docs: DocState[], type: DocType, today: string): boolean {
  return docs.some(doc => doc.docType === type && doc.status === "approved" && !isExpired(doc.expiryDate, today));
}
