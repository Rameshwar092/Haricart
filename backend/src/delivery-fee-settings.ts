import { eq } from "drizzle-orm";
import { appSettings } from "../drizzle/schema";
import { DEFAULT_DELIVERY_FEE_RULE, DELIVERY_FEE_SETTING_KEY, parseDeliveryFeeRule, type DeliveryFeeRule } from "@shared/delivery-fee";
import { getDb } from "./db";

/** The owner's delivery fee rule (default: ₹20 below ₹150, free from ₹150). */
export async function getDeliveryFeeRule(): Promise<DeliveryFeeRule> {
  const db = await getDb();
  if (!db) return DEFAULT_DELIVERY_FEE_RULE;
  const [row] = await db.select({ value: appSettings.settingValue }).from(appSettings).where(eq(appSettings.settingKey, DELIVERY_FEE_SETTING_KEY)).limit(1);
  return parseDeliveryFeeRule(row?.value);
}

export async function saveDeliveryFeeRule(rule: DeliveryFeeRule, userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const value = JSON.stringify(parseDeliveryFeeRule(JSON.stringify(rule)));
  await db.insert(appSettings).values({ settingKey: DELIVERY_FEE_SETTING_KEY, settingValue: value, updatedByUserId: userId }).onDuplicateKeyUpdate({ set: { settingValue: value, updatedByUserId: userId } });
  return parseDeliveryFeeRule(value);
}