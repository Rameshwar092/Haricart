import { and, eq, ne, sql } from "drizzle-orm";
import { appSettings, orders } from "../drizzle/schema";
import { DEFAULT_DELIVERY_FEE_RULE, DELIVERY_FEE_SETTING_KEY, normalizeDeliveryFeeRule, parseDeliveryFeeRule, type DeliveryFeeRule } from "@shared/delivery-fee";
import { getDb } from "./db";

/** The owner's delivery charges (default: first order free; ₹25 / ₹20 / ₹15 slabs; free from ₹199). */
export async function getDeliveryFeeRule(): Promise<DeliveryFeeRule> {
  const db = await getDb();
  if (!db) return DEFAULT_DELIVERY_FEE_RULE;
  const [row] = await db.select({ value: appSettings.settingValue }).from(appSettings).where(eq(appSettings.settingKey, DELIVERY_FEE_SETTING_KEY)).limit(1);
  return parseDeliveryFeeRule(row?.value);
}

export async function saveDeliveryFeeRule(rule: DeliveryFeeRule, userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const clean = normalizeDeliveryFeeRule(rule);
  if (!clean) throw new Error("Add at least one valid delivery charge slab.");
  const value = JSON.stringify(clean);
  await db.insert(appSettings).values({ settingKey: DELIVERY_FEE_SETTING_KEY, settingValue: value, updatedByUserId: userId }).onDuplicateKeyUpdate({ set: { settingValue: value, updatedByUserId: userId } });
  return clean;
}

/** True when the customer has never placed an order (cancelled orders don't count). Used for "first order free delivery". */
export async function isFirstOrder(customerUserId: number | null | undefined): Promise<boolean> {
  if (!customerUserId) return false;
  const db = await getDb();
  if (!db) return false;
  const [row] = await db.select({ count: sql<number>`count(*)` }).from(orders).where(and(eq(orders.customerUserId, customerUserId), ne(orders.status, "cancelled")));
  return Number(row?.count ?? 0) === 0;
}