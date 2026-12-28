/** Home services that the owner can switch on or off. Used by frontend and backend. */
export const SERVICE_IDS = ["electrician", "plumber", "tuition", "fitness", "car", "bike"] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export const SERVICE_LABELS: Record<ServiceId, string> = {
  electrician: "Electrician",
  plumber: "Plumber",
  tuition: "Home Tuition",
  fitness: "Fitness Provider",
  car: "Car Service",
  bike: "Bike Service",
};

export const DISABLED_SERVICES_SETTING_KEY = "haricart_disabled_services";

/** We store the OFF list, so every service is on until the owner switches it off. */
export function parseDisabledServices(value: string | null | undefined): ServiceId[] {
  try {
    const list: unknown = JSON.parse(value || "[]");
    return Array.isArray(list) ? SERVICE_IDS.filter(id => list.includes(id)) : [];
  } catch {
    return [];
  }
}