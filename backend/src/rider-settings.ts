import { eq } from "drizzle-orm";
import { appSettings } from "../drizzle/schema";
import { parseRiderRules, parseServiceArea, RIDER_RULES_SETTING_KEY, SERVICE_AREA_SETTING_KEY, type RiderRules, type ServiceArea } from "@shared/rider";
import { getDb } from "./db";

async function readSetting(key: string) {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select({ value: appSettings.settingValue }).from(appSettings).where(eq(appSettings.settingKey, key)).limit(1);
  return row?.value ?? null;
}

async function writeSetting(key: string, value: string, userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.insert(appSettings).values({ settingKey: key, settingValue: value, updatedByUserId: userId }).onDuplicateKeyUpdate({ set: { settingValue: value, updatedByUserId: userId } });
}

/** Shop location + delivery radius (default 2 KM). */
export async function getServiceArea(): Promise<ServiceArea> {
  return parseServiceArea(await readSetting(SERVICE_AREA_SETTING_KEY));
}

export async function saveServiceArea(area: ServiceArea, userId: number): Promise<ServiceArea> {
  const clean = parseServiceArea(JSON.stringify(area));
  await writeSetting(SERVICE_AREA_SETTING_KEY, JSON.stringify(clean), userId);
  return clean;
}

/** Automatic assignment rules (auto on/off, offer timeout, orders per rider, earnings per delivery). */
export async function getRiderRules(): Promise<RiderRules> {
  return parseRiderRules(await readSetting(RIDER_RULES_SETTING_KEY));
}

export async function saveRiderRules(rules: RiderRules, userId: number): Promise<RiderRules> {
  const clean = parseRiderRules(JSON.stringify(rules));
  await writeSetting(RIDER_RULES_SETTING_KEY, JSON.stringify(clean), userId);
  return clean;
}