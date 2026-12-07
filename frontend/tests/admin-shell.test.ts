import { describe, expect, it } from "vitest";
import { ADMIN_TABS, readAdminTab } from "../src/components/admin/AdminShell";

describe("admin sidebar (blueprint menu)", () => {
  it("has the blueprint pages in order", () => {
    expect(ADMIN_TABS).toEqual(["dashboard", "customers", "shopkeepers", "products", "orders", "delivery", "payments", "reports", "settings"]);
  });
  it("opens the page named in the address (#orders) and falls back to the dashboard", () => {
    expect(readAdminTab("#orders")).toBe("orders");
    expect(readAdminTab("#settings")).toBe("settings");
    expect(readAdminTab("")).toBe("dashboard");
    expect(readAdminTab("#nonsense")).toBe("dashboard");
  });
});