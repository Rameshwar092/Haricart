/**
 * Delivery Partner (rider) rules shared by the server, the rider app and the Admin Panel.
 */
export const VEHICLE_TYPES = ["motorcycle", "electric_scooty", "bicycle", "electric_bicycle"] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

/** English / Hindi labels for the rider screens. */
export const VEHICLE_LABEL: Record<VehicleType, string> = {
  motorcycle: "Motorcycle / मोटरसाइकिल",
  electric_scooty: "Electric Scooty / इलेक्ट्रिक स्कूटी",
  bicycle: "Bicycle / साइकिल",
  electric_bicycle: "Electric Bicycle / इलेक्ट्रिक साइकिल",
};

/** Motor vehicles need a driving licence and a registration number (Motor Vehicles Act); cycles do not. */
export function vehicleNeedsLicence(vehicle: VehicleType): boolean {
  return vehicle === "motorcycle" || vehicle === "electric_scooty";
}

// ---------- Service area (strict 2 KM) ----------
export const SERVICE_AREA_SETTING_KEY = "service_area";
export type ServiceArea = { latitude: number | null; longitude: number | null; radiusKm: number; label: string };
export const DEFAULT_SERVICE_AREA: ServiceArea = { latitude: null, longitude: null, radiusKm: 2, label: "" };

export function parseServiceArea(value: string | null | undefined): ServiceArea {
  if (!value) return DEFAULT_SERVICE_AREA;
  try {
    const parsed = JSON.parse(value) as Partial<ServiceArea>;
    const latitude = Number(parsed.latitude);
    const longitude = Number(parsed.longitude);
    const radiusKm = Number(parsed.radiusKm);
    const hasPoint = Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && !(latitude === 0 && longitude === 0);
    return {
      latitude: hasPoint ? latitude : null,
      longitude: hasPoint ? longitude : null,
      radiusKm: Number.isFinite(radiusKm) && radiusKm >= 0.2 && radiusKm <= 50 ? Math.round(radiusKm * 100) / 100 : 2,
      label: typeof parsed.label === "string" ? parsed.label.slice(0, 120) : "",
    };
  } catch {
    return DEFAULT_SERVICE_AREA;
  }
}

export function serviceAreaConfigured(area: ServiceArea): area is ServiceArea & { latitude: number; longitude: number } {
  return area.latitude !== null && area.longitude !== null;
}

// ---------- Automatic assignment rules ----------
export const RIDER_RULES_SETTING_KEY = "rider_rules";
export type RiderRules = {
  /** Offer new orders to on-duty riders automatically. */
  autoAssign: boolean;
  /** Seconds a rider has to accept before the order goes to the next rider. */
  offerTimeoutSeconds: number;
  /** Orders a rider can carry at the same time. */
  maxActiveOrders: number;
  /** Rider earning per delivered order in ₹ (0 = earnings hidden). */
  payoutPerDelivery: number;
  /** A rider's location older than this is ignored for assignment. */
  locationFreshMinutes: number;
};
export const DEFAULT_RIDER_RULES: RiderRules = { autoAssign: true, offerTimeoutSeconds: 60, maxActiveOrders: 1, payoutPerDelivery: 0, locationFreshMinutes: 5 };

export function parseRiderRules(value: string | null | undefined): RiderRules {
  if (!value) return DEFAULT_RIDER_RULES;
  try {
    const parsed = JSON.parse(value) as Partial<RiderRules>;
    const clamp = (raw: unknown, min: number, max: number, fallback: number) => {
      const number = Number(raw);
      return Number.isFinite(number) && number >= min && number <= max ? number : fallback;
    };
    return {
      autoAssign: typeof parsed.autoAssign === "boolean" ? parsed.autoAssign : DEFAULT_RIDER_RULES.autoAssign,
      offerTimeoutSeconds: Math.round(clamp(parsed.offerTimeoutSeconds, 20, 600, DEFAULT_RIDER_RULES.offerTimeoutSeconds)),
      maxActiveOrders: Math.round(clamp(parsed.maxActiveOrders, 1, 5, DEFAULT_RIDER_RULES.maxActiveOrders)),
      payoutPerDelivery: Math.round(clamp(parsed.payoutPerDelivery, 0, 500, DEFAULT_RIDER_RULES.payoutPerDelivery) * 100) / 100,
      locationFreshMinutes: Math.round(clamp(parsed.locationFreshMinutes, 1, 30, DEFAULT_RIDER_RULES.locationFreshMinutes)),
    };
  } catch {
    return DEFAULT_RIDER_RULES;
  }
}

// ---------- Delivery OTP (customer tells the rider at the door) ----------
export const DELIVERY_OTP_MAX_ATTEMPTS = 5;
export function isDeliveryOtpFormat(code: string): boolean {
  return /^\d{4}$/.test(code);
}