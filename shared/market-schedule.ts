/**
 * Market opening hours. Pure logic shared by the server and the website.
 * India has no daylight saving time, so IST is always UTC+5:30.
 */
export const MARKET_CONFIG_SETTING_KEY = "market_config";
export const MARKET_ANNOUNCED_SETTING_KEY = "market_announced";
export const MARKET_OPEN_MINUTE = 7 * 60;
export const MARKET_CLOSE_MINUTE = 22 * 60;
export const MARKET_HOURS_LABEL = "7:00 AM – 10:00 PM";

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export type MarketMode = "fixed" | "always";
/** A manual ON/OFF by the admin. `until: null` means "until the admin changes it". */
export type MarketOverride = { isOpen: boolean; until: number | null };
export type MarketConfig = { mode: MarketMode; override: MarketOverride | null };
export type MarketState = {
  isOpen: boolean;
  mode: MarketMode;
  manual: boolean;
  /** Only when closed. Null = no scheduled opening (the admin must turn it on). */
  nextOpenAt: number | null;
  /** When the current state will end by itself. */
  nextChangeAt: number | null;
};

export const DEFAULT_MARKET_CONFIG: MarketConfig = { mode: "fixed", override: null };

export function parseMarketConfig(value: string | null | undefined): MarketConfig {
  try {
    const raw = JSON.parse(value || "") as Partial<MarketConfig>;
    const override = raw.override && typeof raw.override.isOpen === "boolean"
      ? { isOpen: raw.override.isOpen, until: typeof raw.override.until === "number" ? raw.override.until : null }
      : null;
    return { mode: raw.mode === "always" ? "always" : "fixed", override };
  } catch {
    return DEFAULT_MARKET_CONFIG;
  }
}

/** Timestamp of the given minute of the IST day that contains `now`, shifted by `days`. */
function istTime(now: number, minute: number, days = 0) {
  const dayStart = Math.floor((now + IST_OFFSET_MS) / DAY_MS) * DAY_MS;
  return dayStart + days * DAY_MS + minute * 60_000 - IST_OFFSET_MS;
}

export function isWithinMarketHours(now: number) {
  return now >= istTime(now, MARKET_OPEN_MINUTE) && now < istTime(now, MARKET_CLOSE_MINUTE);
}

function nextOccurrence(now: number, minute: number) {
  const today = istTime(now, minute);
  return today > now ? today : istTime(now, minute, 1);
}

export function computeMarketState(config: MarketConfig, now = Date.now()): MarketState {
  const { mode } = config;
  const override = config.override && (config.override.until === null || now < config.override.until) ? config.override : null;
  const scheduled = mode === "always" || isWithinMarketHours(now);
  const isOpen = override ? override.isOpen : scheduled;

  let nextChangeAt: number | null = null;
  if (override) nextChangeAt = override.until;
  else if (mode === "fixed") nextChangeAt = nextOccurrence(now, isOpen ? MARKET_CLOSE_MINUTE : MARKET_OPEN_MINUTE);

  let nextOpenAt: number | null = null;
  if (!isOpen) {
    const from = override ? override.until : now;
    if (from !== null) {
      nextOpenAt = mode === "always" || (override && isWithinMarketHours(from)) ? from : nextOccurrence(from, MARKET_OPEN_MINUTE);
    }
  }
  return { isOpen, mode, manual: Boolean(override), nextOpenAt, nextChangeAt };
}

/**
 * Admin pressed MARKET ON or OFF. The choice lasts until the next 7 AM / 10 PM,
 * then the schedule takes over again. In 24×7 mode, OFF lasts until the admin turns it on.
 */
export function applyManualChoice(config: MarketConfig, isOpen: boolean, now = Date.now()): MarketConfig {
  if (config.mode === "always") return { mode: "always", override: isOpen ? null : { isOpen: false, until: null } };
  if (isOpen === isWithinMarketHours(now)) return { mode: "fixed", override: null };
  const until = Math.min(nextOccurrence(now, MARKET_OPEN_MINUTE), nextOccurrence(now, MARKET_CLOSE_MINUTE));
  return { mode: "fixed", override: { isOpen, until } };
}

export function formatNextOpening(timestamp: number | null, now = Date.now()) {
  if (timestamp === null) return "We will announce when we reopen.";
  const days = Math.round((istTime(timestamp, 0) - istTime(now, 0)) / DAY_MS);
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(timestamp).toUpperCase();
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(timestamp);
  return `Opens ${day} at ${time}`;
}

export type MarketEvent = "open" | "closed";

export function marketMessage(event: MarketEvent, mode: MarketMode) {
  if (event === "open") {
    return {
      title: "🟢 HariCartX Market is Now OPEN!",
      body: `Good News! HariCartX Market is now OPEN. You can order fresh vegetables, fruits and daily essentials.\n\nDelivery Timing: ${mode === "always" ? "24 hours, all 7 days" : MARKET_HOURS_LABEL}.\n\nWelcome to HariCartX!`,
    };
  }
  return {
    title: "🔴 HariCartX Market is Now CLOSED!",
    body: `Dear Customer, HariCartX Market is currently CLOSED. New orders are temporarily unavailable. ${mode === "always" ? "We will be back soon." : "We will be back at our scheduled opening time."}\n\nThank you for choosing HariCartX!`,
  };
}
