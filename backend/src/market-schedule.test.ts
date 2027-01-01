import { describe, expect, it } from "vitest";
import { applyManualChoice, computeMarketState, DEFAULT_MARKET_CONFIG, formatNextOpening, marketMessage, parseMarketConfig } from "@shared/market-schedule";
import { readServiceAccount, readWebPushConfig } from "./fcm";

const ist = (value: string) => Date.parse(`${value}+05:30`);

describe("market timing", () => {
  it("opens at 7:00 and closes at 22:00 IST, every day", () => {
    for (const day of ["2027-01-01", "2027-01-02", "2027-01-03"]) {
      expect(computeMarketState(DEFAULT_MARKET_CONFIG, ist(`${day}T06:59:59`)).isOpen).toBe(false);
      expect(computeMarketState(DEFAULT_MARKET_CONFIG, ist(`${day}T07:00:00`)).isOpen).toBe(true);
      expect(computeMarketState(DEFAULT_MARKET_CONFIG, ist(`${day}T21:59:59`)).isOpen).toBe(true);
      expect(computeMarketState(DEFAULT_MARKET_CONFIG, ist(`${day}T22:00:00`)).isOpen).toBe(false);
    }
  });

  it("shows the next opening time when closed", () => {
    const now = ist("2027-01-01T23:00:00");
    const state = computeMarketState(DEFAULT_MARKET_CONFIG, now);
    expect(state.nextOpenAt).toBe(ist("2027-01-02T07:00:00"));
    expect(formatNextOpening(state.nextOpenAt, now)).toBe("Opens tomorrow at 7:00 AM");
  });

  it("keeps a manual OFF until the next scheduled time", () => {
    const config = applyManualChoice(DEFAULT_MARKET_CONFIG, false, ist("2027-01-01T15:00:00"));
    expect(computeMarketState(config, ist("2027-01-01T18:00:00"))).toMatchObject({ isOpen: false, manual: true, nextOpenAt: ist("2027-01-02T07:00:00") });
    expect(computeMarketState(config, ist("2027-01-02T07:00:00"))).toMatchObject({ isOpen: true, manual: false });
  });

  it("keeps a manual ON after hours until 7 AM, when the schedule is open anyway", () => {
    const config = applyManualChoice(DEFAULT_MARKET_CONFIG, true, ist("2027-01-01T23:00:00"));
    expect(computeMarketState(config, ist("2027-01-02T03:00:00")).isOpen).toBe(true);
    expect(computeMarketState(config, ist("2027-01-02T07:00:00"))).toMatchObject({ isOpen: true, manual: false });
  });

  it("drops the manual choice when it matches the schedule again", () => {
    const off = applyManualChoice(DEFAULT_MARKET_CONFIG, false, ist("2027-01-01T15:00:00"));
    expect(applyManualChoice(off, true, ist("2027-01-01T16:00:00")).override).toBeNull();
  });

  it("24×7 mode stays open at night, and OFF lasts until the admin turns it on", () => {
    const always = { mode: "always" as const, override: null };
    expect(computeMarketState(always, ist("2027-01-02T03:00:00")).isOpen).toBe(true);
    const off = applyManualChoice(always, false, ist("2027-01-02T03:00:00"));
    expect(computeMarketState(off, ist("2027-01-09T12:00:00"))).toMatchObject({ isOpen: false, nextOpenAt: null });
    expect(computeMarketState(applyManualChoice(off, true), Date.now()).isOpen).toBe(true);
  });

  it("survives a damaged setting and uses the requested message titles", () => {
    expect(parseMarketConfig("not json")).toEqual(DEFAULT_MARKET_CONFIG);
    expect(marketMessage("open", "fixed").title).toBe("🟢 HariCartX Market is Now OPEN!");
    expect(marketMessage("closed", "fixed").title).toBe("🔴 HariCartX Market is Now CLOSED!");
  });
});

describe("Firebase settings", () => {
  it("is off until every value is provided", () => {
    expect(readServiceAccount({})).toBeNull();
    expect(readWebPushConfig({})).toBeNull();
    const account = { project_id: "p", client_email: "a@b.c", private_key: "k" };
    expect(readServiceAccount({ FIREBASE_SERVICE_ACCOUNT: Buffer.from(JSON.stringify(account)).toString("base64") })).toEqual(account);
  });
});
