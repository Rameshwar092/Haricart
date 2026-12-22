import { describe, expect, it } from "vitest";
import { amountForFreeDelivery, computeDeliveryFee, DEFAULT_DELIVERY_FEE_RULE, describeDeliveryFeeRule, freeDeliveryFrom, parseDeliveryFeeRule } from "../../shared/delivery-fee";
import { formatDeliveryAddress, hasCompleteDeliveryAddress, shortUnitLabel, validateDeliveryAddress } from "../../shared/delivery-address";
import { lastNDays, settlementFor } from "./reports";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

function ctxFor(role: "customer" | "admin" | "shop_owner" | "delivery_boy" | null): TrpcContext {
  const now = new Date();
  return {
    user: role ? { id: 9, openId: "phone_x", name: "T", email: null, loginMethod: "phone", role, accountStatus: "active", createdAt: now, updatedAt: now, lastSignedIn: now } : null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => undefined, cookie: () => undefined } as unknown as TrpcContext["res"],
  };
}

describe("delivery charges: first order free; ₹25 / ₹20 / ₹15; free from ₹199", () => {
  it("charges by basket slab", () => {
    expect(freeDeliveryFrom(DEFAULT_DELIVERY_FEE_RULE)).toBe(199);
    expect(computeDeliveryFee(0)).toBe(0);
    expect(computeDeliveryFee(60)).toBe(25);
    expect(computeDeliveryFee(99)).toBe(25);
    expect(computeDeliveryFee(99.5)).toBe(25);
    expect(computeDeliveryFee(100)).toBe(20);
    expect(computeDeliveryFee(149)).toBe(20);
    expect(computeDeliveryFee(150)).toBe(15);
    expect(computeDeliveryFee(198)).toBe(15);
    expect(computeDeliveryFee(199)).toBe(0);
    expect(computeDeliveryFee(499)).toBe(0);
    expect(computeDeliveryFee(500)).toBe(0);
  });
  it("first order is free, unless the owner turns that off", () => {
    expect(computeDeliveryFee(60, DEFAULT_DELIVERY_FEE_RULE, { firstOrder: true })).toBe(0);
    expect(computeDeliveryFee(60, { ...DEFAULT_DELIVERY_FEE_RULE, firstOrderFree: false }, { firstOrder: true })).toBe(25);
  });
  it("tells the customer how much more to add for free delivery", () => {
    expect(amountForFreeDelivery(120)).toBe(79);
    expect(amountForFreeDelivery(199)).toBeNull();
    expect(amountForFreeDelivery(60, DEFAULT_DELIVERY_FEE_RULE, { firstOrder: true })).toBeNull();
  });
  it("shows the chart in words", () => {
    expect(describeDeliveryFeeRule()).toEqual(["First order: FREE delivery", "₹0 – ₹99: ₹25", "₹100 – ₹149: ₹20", "₹150 – ₹198: ₹15", "₹199 and above: FREE delivery"]);
  });
  it("uses the owner's slabs and ignores broken or old settings", () => {
    const owner = parseDeliveryFeeRule(JSON.stringify({ slabs: [{ below: 300, fee: 10 }, { below: 100, fee: 30 }], firstOrderFree: false }));
    expect(owner.slabs).toEqual([{ below: 100, fee: 30 }, { below: 300, fee: 10 }]);
    expect(computeDeliveryFee(50, owner)).toBe(30);
    expect(computeDeliveryFee(250, owner)).toBe(10);
    expect(computeDeliveryFee(300, owner)).toBe(0);
    expect(parseDeliveryFeeRule("not json")).toEqual(DEFAULT_DELIVERY_FEE_RULE);
    expect(parseDeliveryFeeRule(JSON.stringify({ fee: 20, freeAbove: 150 }))).toEqual(DEFAULT_DELIVERY_FEE_RULE);
    expect(parseDeliveryFeeRule(JSON.stringify({ slabs: [{ below: -5, fee: "x" }] }))).toEqual(DEFAULT_DELIVERY_FEE_RULE);
  });
});

describe("first-order delivery address", () => {
  const good = { fullName: "Asha Verma", houseNumber: "", flatNumber: "1204", society: "B Block, GreenGate", area: "Gomti Nagar", pinCode: "226010", fullAddress: "Near City Park" };
  it("accepts a complete address and needs house OR flat number", () => {
    expect(validateDeliveryAddress(good).ok).toBe(true);
    expect(validateDeliveryAddress({ ...good, flatNumber: "", houseNumber: "" })).toMatchObject({ ok: false, field: "flatNumber" });
    expect(validateDeliveryAddress({ ...good, flatNumber: "", houseNumber: "12" }).ok).toBe(true);
  });
  it("checks the PIN code and the other required fields", () => {
    expect(validateDeliveryAddress({ ...good, pinCode: "12345" })).toMatchObject({ ok: false, field: "pinCode" });
    expect(validateDeliveryAddress({ ...good, pinCode: "026010" })).toMatchObject({ ok: false, field: "pinCode" });
    expect(validateDeliveryAddress({ ...good, fullName: "A" })).toMatchObject({ ok: false, field: "fullName" });
    expect(validateDeliveryAddress({ ...good, area: "" })).toMatchObject({ ok: false, field: "area" });
    expect(validateDeliveryAddress({ ...good, fullAddress: "abc" })).toMatchObject({ ok: false, field: "fullAddress" });
  });
  it("old block/flat-only profiles must fill the new form once", () => {
    expect(hasCompleteDeliveryAddress({ fullName: "Old", flatNumber: "204", blockNumber: "A" })).toBe(false);
    expect(hasCompleteDeliveryAddress({ ...good })).toBe(true);
  });
  it("makes a short unit label and a one-line address for the delivery partner", () => {
    expect(shortUnitLabel({ ...good })).toBe("B-1204");
    expect(shortUnitLabel({ ...good, flatNumber: "", houseNumber: "12" })).toBe("H-12");
    expect(formatDeliveryAddress(good)).toBe("Flat 1204, B Block, GreenGate, Gomti Nagar, PIN 226010 · Near City Park");
  });
});

describe("reports", () => {
  it("settlement = goods value minus the shop's commission", () => {
    expect(settlementFor(1000, 12.5)).toEqual({ goodsValue: 1000, commission: 125, payout: 875 });
  });
  it("counts days in India time", () => {
    expect(lastNDays(3, new Date("2026-12-07T20:00:00Z"))).toEqual(["2026-12-06", "2026-12-07", "2026-12-08"]);
  });
});

describe("who can call the new endpoints", () => {
  it("only active delivery boys can share a live location", async () => {
    for (const role of ["customer", "admin", "shop_owner"] as const) {
      await expect(appRouter.createCaller(ctxFor(role)).delivery.shareLocation({ latitude: 26.8, longitude: 80.9 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
  it("tracking needs a login", async () => {
    await expect(appRouter.createCaller(ctxFor(null)).community.orders.track({ orderId: 1 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("customers and delivery boys cannot see sales reports or change the delivery fee", async () => {
    for (const role of ["customer", "delivery_boy"] as const) {
      await expect(appRouter.createCaller(ctxFor(role)).community.shop.salesReport({ days: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(appRouter.createCaller(ctxFor(role)).admin.analytics.report({ days: 7 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(appRouter.createCaller(ctxFor(role)).admin.brand.setDeliveryFee({ slabs: [{ below: 1, fee: 0 }], firstOrderFree: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
  it("staff accounts do not have a customer delivery address", async () => {
    await expect(appRouter.createCaller(ctxFor("delivery_boy")).community.resident.saveDeliveryAddress({ fullName: "X Y", flatNumber: "1", society: "A", area: "Zone", pinCode: "226010", fullAddress: "Somewhere 1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});