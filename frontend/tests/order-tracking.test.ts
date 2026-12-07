import { describe, expect, it } from "vitest";
import { buildTrackingSteps, mapEmbedUrl } from "../src/lib/order-tracking";

describe("customer order journey (blueprint)", () => {
  it("shows the six blueprint steps in order", () => {
    const steps = buildTrackingSteps({ status: "placed", paymentMethod: "upi_qr", paymentStatus: "pending" });
    expect(steps.map(step => step.key)).toEqual(["placed", "payment", "accepted", "processing", "out_for_delivery", "delivered"]);
    expect(steps.find(step => step.current)?.key).toBe("accepted");
    expect(steps[1]).toMatchObject({ done: false, detail: "Waiting for your UPI payment" });
  });
  it("marks steps done as the order moves, and COD counts as chosen", () => {
    const steps = buildTrackingSteps({ status: "out_for_delivery", paymentMethod: "cash_on_delivery", paymentStatus: "pending" });
    expect(steps.filter(step => step.done).map(step => step.key)).toEqual(["placed", "payment", "accepted", "processing", "out_for_delivery"]);
    expect(steps.find(step => step.current)?.key).toBe("delivered");
  });
  it("has no current step when the order is finished or cancelled", () => {
    expect(buildTrackingSteps({ status: "delivered", paymentMethod: "upi_qr", paymentStatus: "paid" }).some(step => step.current)).toBe(false);
    expect(buildTrackingSteps({ status: "cancelled", paymentMethod: "upi_qr", paymentStatus: "pending" }).some(step => step.current)).toBe(false);
  });
  it("builds an OpenStreetMap link with a marker on the delivery partner", () => {
    const url = mapEmbedUrl(26.8467, 80.9462);
    expect(url).toContain("openstreetmap.org/export/embed.html");
    expect(url).toContain("marker=26.846700,80.946200");
  });
});