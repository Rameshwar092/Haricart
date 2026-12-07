export type ResidentLaunchRole = "admin" | "shop_owner" | "delivery_boy" | "customer" | "user" | null | undefined;

export function shouldShowResidentLaunchGate({
  authLoading,
  isAuthenticated,
  isVerifiedResident,
  isPrivileged,
}: {
  authLoading: boolean;
  isAuthenticated: boolean;
  isVerifiedResident: boolean;
  isPrivileged: boolean;
}) {
  if (authLoading || isPrivileged) return false;
  // Blueprint login: Mobile → OTP → Home. The address is asked later, at the first order,
  // so a logged-in customer goes straight to the shop. (isVerifiedResident is kept for older callers.)
  void isVerifiedResident;
  return !isAuthenticated;
}

export const RESIDENT_ONBOARDING_STEPS = [
  "Mobile",
  "OTP",
  "Home",
] as const;

export type ResidentOnboardingStep = (typeof RESIDENT_ONBOARDING_STEPS)[number];

export function getResidentOnboardingStep({
  authenticated,
  otpRequested,
  phoneVerified,
  detailStep,
}: {
  authenticated: boolean;
  otpRequested: boolean;
  phoneVerified: boolean;
  detailStep: "block" | "flat";
}): ResidentOnboardingStep {
  void authenticated;
  void detailStep;
  if (!otpRequested) return "Mobile";
  if (!phoneVerified) return "OTP";
  return "Home";
}