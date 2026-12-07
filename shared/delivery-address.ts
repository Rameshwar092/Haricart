/**
 * Delivery address, asked once at the customer's first order and reused after that.
 * Fields follow the HariCart blueprint: Name, House No., Flat No., Block/Society,
 * Area/Locality, PIN Code and Full Address.
 */
export const PIN_CODE_PATTERN = /^[1-9][0-9]{5}$/;

export type DeliveryAddress = {
  fullName: string;
  houseNumber: string;
  flatNumber: string;
  society: string;
  area: string;
  pinCode: string;
  fullAddress: string;
};
export type DeliveryAddressInput = Partial<Record<keyof DeliveryAddress, string | null | undefined>>;

const LIMITS: Record<keyof DeliveryAddress, number> = { fullName: 160, houseNumber: 32, flatNumber: 32, society: 120, area: 120, pinCode: 6, fullAddress: 500 };

/** Same checks on the phone and on the server. Returns the cleaned address or the first problem. */
export function validateDeliveryAddress(input: DeliveryAddressInput): { ok: true; value: DeliveryAddress } | { ok: false; field: keyof DeliveryAddress; message: string } {
  const value = Object.fromEntries((Object.keys(LIMITS) as Array<keyof DeliveryAddress>).map(key => [key, String(input[key] ?? "").trim().replace(/\s+/g, " ")])) as DeliveryAddress;
  for (const key of Object.keys(LIMITS) as Array<keyof DeliveryAddress>) {
    if (value[key].length > LIMITS[key]) return { ok: false, field: key, message: "This field is too long." };
  }
  if (value.fullName.length < 2) return { ok: false, field: "fullName", message: "Enter your name." };
  if (!value.houseNumber && !value.flatNumber) return { ok: false, field: "flatNumber", message: "Enter your house number or flat number." };
  if (!value.society) return { ok: false, field: "society", message: "Enter your block or society." };
  if (value.area.length < 2) return { ok: false, field: "area", message: "Enter your area or locality." };
  if (!PIN_CODE_PATTERN.test(value.pinCode)) return { ok: false, field: "pinCode", message: "Enter a valid 6-digit PIN code." };
  if (value.fullAddress.length < 5) return { ok: false, field: "fullAddress", message: "Enter your full address." };
  return { ok: true, value };
}

type SavedAddress = { fullName?: string | null; houseNumber?: string | null; flatNumber?: string | null; society?: string | null; blockNumber?: string | null; area?: string | null; pinCode?: string | null; fullAddress?: string | null };

/** A saved profile counts as a complete address only when the first-order form was filled. */
export function hasCompleteDeliveryAddress(profile: SavedAddress | null | undefined): boolean {
  return Boolean(profile?.fullName && (profile.houseNumber || profile.flatNumber) && (profile.society || profile.blockNumber) && profile.area && profile.pinCode && PIN_CODE_PATTERN.test(profile.pinCode) && profile.fullAddress);
}

/** Short label used on order cards and alarms, e.g. "B-1204" or "H-12" (max 32 characters). */
export function shortUnitLabel(address: Pick<DeliveryAddress, "houseNumber" | "flatNumber" | "society">): string {
  const block = address.society.trim().split(/\s+/)[0] || "";
  const label = address.flatNumber ? (block.length <= 6 ? `${block}-${address.flatNumber}` : address.flatNumber) : `H-${address.houseNumber}`;
  return label.toUpperCase().slice(0, 32);
}

/** One-line address saved on each order, so the delivery partner sees where to go. */
export function formatDeliveryAddress(profile: SavedAddress | null | undefined): string {
  if (!profile) return "";
  const parts = [
    profile.houseNumber ? `House ${profile.houseNumber}` : "",
    profile.flatNumber ? `Flat ${profile.flatNumber}` : "",
    profile.society || profile.blockNumber || "",
    profile.area || "",
    profile.pinCode ? `PIN ${profile.pinCode}` : "",
  ].filter(Boolean);
  const head = parts.join(", ");
  return [head, profile.fullAddress && profile.fullAddress !== head ? profile.fullAddress : ""].filter(Boolean).join(" · ").slice(0, 700);
}