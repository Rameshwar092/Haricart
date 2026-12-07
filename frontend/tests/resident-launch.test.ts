import { describe, expect, it } from "vitest";
import { getResidentOnboardingStep, RESIDENT_ONBOARDING_STEPS, shouldShowResidentLaunchGate } from "../src/lib/resident-launch";

describe("HariCart resident launch gate", () => {
  it("shows the login screen until the customer logs in with OTP, then opens Home (address comes at the first order)", () => {
    expect(shouldShowResidentLaunchGate({ authLoading: false, isAuthenticated: false, isVerifiedResident: false, isPrivileged: false })).toBe(true);
    expect(shouldShowResidentLaunchGate({ authLoading: false, isAuthenticated: true, isVerifiedResident: false, isPrivileged: false })).toBe(false);
    expect(shouldShowResidentLaunchGate({ authLoading: false, isAuthenticated: true, isVerifiedResident: true, isPrivileged: false })).toBe(false);
  });

  it("does not block authenticated owner/admin routes", () => {
    expect(shouldShowResidentLaunchGate({ authLoading: false, isAuthenticated: true, isVerifiedResident: false, isPrivileged: true })).toBe(false);
  });

  it("does not make an authentication-loading flash look like an onboarding state", () => {
    expect(shouldShowResidentLaunchGate({ authLoading: true, isAuthenticated: false, isVerifiedResident: false, isPrivileged: false })).toBe(false);
  });

  it("follows the blueprint login order: Mobile → OTP → Home", () => {
    expect(RESIDENT_ONBOARDING_STEPS).toEqual(["Mobile", "OTP", "Home"]);
    expect(getResidentOnboardingStep({ authenticated: false, otpRequested: false, phoneVerified: false, detailStep: "block" })).toBe("Mobile");
    expect(getResidentOnboardingStep({ authenticated: true, otpRequested: true, phoneVerified: false, detailStep: "block" })).toBe("OTP");
    expect(getResidentOnboardingStep({ authenticated: true, otpRequested: true, phoneVerified: true, detailStep: "block" })).toBe("Home");
  });
});