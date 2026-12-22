import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { twilioCheckErrorMessage, twilioSendErrorMessage } from "./routers/community";

const publicCtx = (): TrpcContext => ({
  user: null,
  req: { protocol: "https", headers: {} } as TrpcContext["req"],
  res: { clearCookie: () => undefined, cookie: () => undefined } as unknown as TrpcContext["res"],
});

const twilioReply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Twilio Verify OTP (Firebase removed)", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.TWILIO_ACCOUNT_SID = "AC_test";
    process.env.TWILIO_AUTH_TOKEN = "token_test";
    process.env.TWILIO_VERIFY_SERVICE_SID = "VA_test";
    process.env.OTP_SIMULATION = "false"; // behave like the live site
  });
  afterEach(() => { process.env = { ...saved }; vi.restoreAllMocks(); });

  it("sends the SMS through the Verify service with the +91 number", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(twilioReply(201, { status: "pending" }));
    await expect(appRouter.createCaller(publicCtx()).community.resident.requestOtp({ phone: "98765 43210" })).resolves.toEqual({ success: true, simulated: false });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toBe("https://verify.twilio.com/v2/Services/VA_test/Verifications");
    expect(String((init as RequestInit).body)).toContain("To=%2B919876543210");
    expect(String((init as RequestInit).body)).toContain("Channel=sms");
  });

  it("explains Twilio refusals to the customer instead of a vague error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(twilioReply(400, { code: 21608, message: "unverified number on trial account" }));
    await expect(appRouter.createCaller(publicCtx()).community.resident.requestOtp({ phone: "9876543210" })).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("trial mode") });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(twilioReply(429, { code: 60203, message: "Max send attempts reached" }));
    await expect(appRouter.createCaller(publicCtx()).community.resident.requestOtp({ phone: "9876543210" })).rejects.toMatchObject({ message: expect.stringContaining("10 minutes") });
  });

  it("the live site never accepts the test code 1234 when Twilio says the code is wrong", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(twilioReply(200, { status: "pending" }));
    await expect(appRouter.createCaller(publicCtx()).community.resident.confirmOtp({ phone: "9876543210", code: "1234" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("tells the customer when the OTP expired", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(twilioReply(404, { code: 20404, message: "not found" }));
    await expect(appRouter.createCaller(publicCtx()).community.resident.confirmOtp({ phone: "9876543210", code: "482913" })).rejects.toMatchObject({ message: expect.stringContaining("expired") });
  });

  it("maps common Twilio error codes", () => {
    expect(twilioSendErrorMessage(60200)).toMatch(/does not look right/);
    expect(twilioSendErrorMessage(99999)).toBeNull();
    expect(twilioCheckErrorMessage(429, 60202)).toMatch(/Too many wrong codes/);
    expect(twilioCheckErrorMessage(200, undefined)).toBeNull();
  });

  it("without Twilio settings the live site refuses to send (no silent fake OTP)", async () => {
    delete process.env.TWILIO_ACCOUNT_SID;
    await expect(appRouter.createCaller(publicCtx()).community.resident.requestOtp({ phone: "9876543210" })).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
});