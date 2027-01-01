/** Market open/closed state, automatic schedule, and the notifications sent when it changes. */
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { applyManualChoice, computeMarketState, MARKET_ANNOUNCED_SETTING_KEY, MARKET_CONFIG_SETTING_KEY, marketMessage, parseMarketConfig, type MarketConfig, type MarketEvent, type MarketMode, type MarketState } from "@shared/market-schedule";
import { appSettings, deviceTokens, marketNotifications, notifications, users } from "../drizzle/schema";
import { getDb } from "./db";
import { affectedRows, requireDb } from "./delivery-service";
import { readServiceAccount, sendPush } from "./fcm";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Trigger = "schedule" | "manual";

async function readSetting(db: Db, key: string) {
  const [row] = await db.select({ value: appSettings.settingValue }).from(appSettings).where(eq(appSettings.settingKey, key)).limit(1);
  return row?.value ?? null;
}

async function writeSetting(db: Db, key: string, value: string, userId: number | null) {
  await db.insert(appSettings).values({ settingKey: key, settingValue: value, updatedByUserId: userId }).onDuplicateKeyUpdate({ set: { settingValue: value, updatedByUserId: userId } });
}

export async function getMarketConfig(db: Db): Promise<MarketConfig> {
  const stored = await readSetting(db, MARKET_CONFIG_SETTING_KEY);
  if (stored) return parseMarketConfig(stored);
  // Shops that switched the old on/off button to OFF stay closed after this update.
  const legacyOff = (await readSetting(db, "market_status")) === "off";
  return { mode: "fixed", override: legacyOff ? { isOpen: false, until: null } : null };
}

export async function getMarketState(now = Date.now()): Promise<MarketState> {
  const db = await getDb();
  if (!db) return computeMarketState({ mode: "always", override: null }, now);
  return computeMarketState(await getMarketConfig(db), now);
}

export async function setMarketOpen(isOpen: boolean, userId: number) {
  const db = await requireDb();
  const config = applyManualChoice(await getMarketConfig(db), isOpen);
  await writeSetting(db, MARKET_CONFIG_SETTING_KEY, JSON.stringify(config), userId);
  await announceIfChanged("manual", userId);
  return computeMarketState(config);
}

export async function setMarketMode(mode: MarketMode, userId: number) {
  const db = await requireDb();
  const current = await getMarketConfig(db);
  // Changing mode clears any manual ON/OFF, so the new mode takes effect at once.
  const config: MarketConfig = current.mode === mode ? current : { mode, override: null };
  await writeSetting(db, MARKET_CONFIG_SETTING_KEY, JSON.stringify(config), userId);
  await announceIfChanged("manual", userId);
  return computeMarketState(config);
}

/**
 * Notify customers only when open/closed really changes. The conditional UPDATE means
 * only one caller (or one server instance) can claim a change, so nobody gets it twice.
 */
export async function announceIfChanged(trigger: Trigger, userId: number | null = null, now = Date.now()) {
  const db = await getDb();
  if (!db) return null;
  const state = computeMarketState(await getMarketConfig(db), now);
  const event: MarketEvent = state.isOpen ? "open" : "closed";

  if ((await readSetting(db, MARKET_ANNOUNCED_SETTING_KEY)) === null) {
    // First run after installing: remember the state, without messaging everyone.
    await db.insert(appSettings).values({ settingKey: MARKET_ANNOUNCED_SETTING_KEY, settingValue: event, updatedByUserId: userId }).onDuplicateKeyUpdate({ set: { settingKey: MARKET_ANNOUNCED_SETTING_KEY } });
    if (trigger === "schedule") return null;
    // A manual press on a brand new install is still announced below.
    await db.update(appSettings).set({ settingValue: event === "open" ? "closed" : "open" }).where(eq(appSettings.settingKey, MARKET_ANNOUNCED_SETTING_KEY));
  }

  const [claim] = await db.update(appSettings).set({ settingValue: event, updatedByUserId: userId }).where(and(eq(appSettings.settingKey, MARKET_ANNOUNCED_SETTING_KEY), ne(appSettings.settingValue, event)));
  if (affectedRows(claim) !== 1) return null;

  const message = marketMessage(event, state.mode);
  const [created] = await db.insert(marketNotifications).values({ event, trigger, title: message.title, body: message.body, status: "sending", createdByUserId: userId }).$returningId();
  // Sending can take a while; the admin's button should not wait for it.
  const delivery = deliver(db, created.id, event, message).catch(async error => {
    console.error("[Market] Notification failed:", error instanceof Error ? error.message : error);
    await db.update(marketNotifications).set({ status: "failed", error: String(error instanceof Error ? error.message : error).slice(0, 255) }).where(eq(marketNotifications.id, created.id));
  });
  return { event, notificationId: created.id, delivery };
}

async function deliver(db: Db, historyId: number, event: MarketEvent, message: { title: string; body: string }) {
  const customerFilter = and(inArray(users.role, ["customer", "user"]), eq(users.accountStatus, "active"));

  // In-app copy for every registered customer. Older market messages are replaced so the bell does not fill up.
  const customers = await db.select({ id: users.id, role: users.role }).from(users).where(customerFilter);
  await db.delete(notifications).where(eq(notifications.type, "market_status"));
  for (let index = 0; index < customers.length; index += 500) {
    await db.insert(notifications).values(customers.slice(index, index + 500).map(customer => ({ userId: customer.id, audienceRole: customer.role, title: message.title, body: message.body, type: "market_status", actionUrl: "/" })));
  }

  const devices = await db.select({ token: deviceTokens.token, tokenHash: deviceTokens.tokenHash }).from(deviceTokens).innerJoin(users, eq(deviceTokens.userId, users.id)).where(customerFilter);
  const account = readServiceAccount();
  if (!account) {
    await db.update(marketNotifications).set({ status: "not_configured", recipientCount: customers.length, deviceCount: devices.length, error: "FIREBASE_SERVICE_ACCOUNT is not set" }).where(eq(marketNotifications.id, historyId));
    return;
  }

  const results = await sendPush(account, devices.map(device => device.token), { title: message.title, body: message.body, url: "/", tag: "market-status", event });
  const invalid = new Set(results.filter(result => result.invalid).map(result => result.token));
  const invalidHashes = devices.filter(device => invalid.has(device.token)).map(device => device.tokenHash);
  if (invalidHashes.length) await db.delete(deviceTokens).where(inArray(deviceTokens.tokenHash, invalidHashes));

  const sentCount = results.filter(result => result.ok).length;
  const failedCount = results.length - sentCount;
  await db.update(marketNotifications).set({
    status: !failedCount ? "sent" : sentCount ? "partial" : "failed",
    recipientCount: customers.length, deviceCount: devices.length, sentCount, failedCount,
    error: results.find(result => !result.ok)?.error?.slice(0, 255) ?? null,
  }).where(eq(marketNotifications.id, historyId));
}

export async function marketHistory(limit = 20) {
  const db = await getDb();
  return db ? db.select().from(marketNotifications).orderBy(desc(marketNotifications.id)).limit(limit) : [];
}

/** Checks every 15 seconds, so 7 AM and 10 PM are announced on time. */
export function startMarketScheduler(intervalMs = 15_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await announceIfChanged("schedule");
    } catch (error) {
      console.error("[Market] Scheduler:", error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
