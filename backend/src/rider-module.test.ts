import { describe, expect, it, vi } from "vitest";

vi.mock("./db", () => ({ getDb: vi.fn(async () => null) }));

import { distanceMeters, formatDistance, isValidLatLng, isWithinRadius } from "@shared/geo";
import { DEFAULT_RIDER_RULES, isDeliveryOtpFormat, parseRiderRules, parseServiceArea, serviceAreaConfigured, vehicleNeedsLicence } from "@shared/rider";
import { ACCOUNT_STATUSES, blockedAccountMessage } from "@shared/delivery-flow";
import { pickRider } from "./rider-dispatch";
import { checkRiderDetails } from "./routers/rider";

// GreenGate-ish point in Lucknow.
const SHOP = { latitude: 26.8467, longitude: 80.9462 };
const area = { ...SHOP, radiusKm: 2, label: "Shop" };
const rules = { ...DEFAULT_RIDER_RULES, maxActiveOrders: 1, locationFreshMinutes: 5 };
const now = Date.parse("2026-12-19T10:00:00Z");
const fresh = new Date(now - 60_000);
// ~0.009 degrees latitude ≈ 1 km
const at = (km: number) => ({ latitude: String(SHOP.latitude + km * 0.009), longitude: String(SHOP.longitude) });

describe("geo helpers", () => {
  it("measures distance with the haversine formula", () => {
    const meters = distanceMeters(SHOP, { latitude: SHOP.latitude + 0.009, longitude: SHOP.longitude });
    expect(meters).toBeGreaterThan(990);
    expect(meters).toBeLessThan(1010);
  });
  it("checks the 2 km radius strictly", () => {
    expect(isWithinRadius(SHOP, { latitude: SHOP.latitude + 0.017, longitude: SHOP.longitude }, 2)).toBe(true);
    expect(isWithinRadius(SHOP, { latitude: SHOP.latitude + 0.019, longitude: SHOP.longitude }, 2)).toBe(false);
  });
  it("rejects impossible coordinates and formats distances", () => {
    expect(isValidLatLng({ latitude: 91, longitude: 0 })).toBe(false);
    expect(isValidLatLng({ latitude: 0, longitude: 0 })).toBe(false);
    expect(formatDistance(850)).toMatch(/850 m/);
    expect(formatDistance(2400)).toMatch(/2\.4 km/);
  });
});

describe("settings parsing", () => {
  it("defaults the service area to 2 km and not configured", () => {
    const parsed = parseServiceArea(null);
    expect(parsed.radiusKm).toBe(2);
    expect(serviceAreaConfigured(parsed)).toBe(false);
    expect(serviceAreaConfigured(parseServiceArea(JSON.stringify(area)))).toBe(true);
  });
  it("clamps rider rules", () => {
    const parsed = parseRiderRules(JSON.stringify({ autoAssign: false, offerTimeoutSeconds: 1, maxActiveOrders: 99, payoutPerDelivery: -5 }));
    expect(parsed.autoAssign).toBe(false);
    expect(parsed.offerTimeoutSeconds).toBeGreaterThanOrEqual(20);
    expect(parsed.maxActiveOrders).toBeLessThanOrEqual(5);
    expect(parsed.payoutPerDelivery).toBe(0);
  });
  it("delivery code is 4 digits", () => {
    expect(isDeliveryOtpFormat("1234")).toBe(true);
    expect(isDeliveryOtpFormat("12a4")).toBe(false);
    expect(isDeliveryOtpFormat("12345")).toBe(false);
  });
});

describe("automatic assignment picks the right rider", () => {
  const base = { openLoad: 0, locationUpdatedAt: fresh };
  it("needs a configured service area", () => {
    expect(pickRider([{ userId: 1, ...at(0.5), ...base }], { customer: null, area: { ...area, latitude: null, longitude: null }, rules, excluded: new Set(), now })).toBeNull();
  });
  it("chooses the nearest eligible rider to the customer", () => {
    const customer = { latitude: SHOP.latitude + 0.009, longitude: SHOP.longitude };
    const pick = pickRider([{ userId: 1, ...at(0.1), ...base }, { userId: 2, ...at(0.9), ...base }], { customer, area, rules, excluded: new Set(), now });
    expect(pick?.userId).toBe(2);
  });
  it("skips riders outside the radius, with stale GPS, at the order limit, or already tried", () => {
    const candidates = [
      { userId: 1, ...at(3), ...base }, // outside 2 km
      { userId: 2, ...at(0.5), openLoad: 0, locationUpdatedAt: new Date(now - 10 * 60_000) }, // stale
      { userId: 3, ...at(0.5), openLoad: 1, locationUpdatedAt: fresh }, // busy
      { userId: 4, ...at(0.5), ...base }, // rejected earlier
      { userId: 5, latitude: null, longitude: null, ...base }, // no GPS
    ];
    expect(pickRider(candidates, { customer: null, area, rules, excluded: new Set([4]), now })).toBeNull();
    expect(pickRider(candidates, { customer: null, area, rules, excluded: new Set(), now })?.userId).toBe(4);
  });
});

describe("rider registration rules", () => {
  it("needs licence and vehicle number only for motor vehicles", () => {
    expect(vehicleNeedsLicence("motorcycle")).toBe(true);
    expect(vehicleNeedsLicence("bicycle")).toBe(false);
    expect(checkRiderDetails({ vehicleType: "bicycle" })).toBeNull();
    expect(checkRiderDetails({ vehicleType: "electric_scooty" })).toMatch(/licence/);
    expect(checkRiderDetails({ vehicleType: "motorcycle", licenceNumber: "UP3220190012345" })).toMatch(/vehicle/);
    expect(checkRiderDetails({ vehicleType: "motorcycle", licenceNumber: "UP3220190012345", vehicleNumber: "UP32 AB 1234" })).toBeNull();
  });
  it("has pending and rejected account messages", () => {
    expect(ACCOUNT_STATUSES).toContain("rejected");
    expect(blockedAccountMessage("pending")).toMatch(/Pending Admin Verification/);
    expect(blockedAccountMessage("rejected")).toMatch(/not approved/);
  });
});