/**
 * Firebase Cloud Messaging (HTTP v1). The service account stays on the server,
 * read from the FIREBASE_SERVICE_ACCOUNT environment variable (JSON or base64 of it).
 */
import { importPKCS8, SignJWT } from "jose";

export type ServiceAccount = { project_id: string; client_email: string; private_key: string };
export type PushResult = { token: string; ok: boolean; invalid: boolean; error?: string };

export function readServiceAccount(env: NodeJS.ProcessEnv = process.env): ServiceAccount | null {
  const raw = env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")) as Partial<ServiceAccount>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) return null;
    return parsed as ServiceAccount;
  } catch {
    return null;
  }
}

/** Public values the browser needs to register for notifications. None of these are secrets. */
export function readWebPushConfig(env: NodeJS.ProcessEnv = process.env) {
  const config = {
    apiKey: env.FIREBASE_WEB_API_KEY?.trim() ?? "",
    projectId: env.FIREBASE_PROJECT_ID?.trim() || readServiceAccount(env)?.project_id || "",
    messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID?.trim() ?? "",
    appId: env.FIREBASE_APP_ID?.trim() ?? "",
    vapidKey: env.FIREBASE_VAPID_KEY?.trim() ?? "",
  };
  return Object.values(config).every(Boolean) ? config : null;
}

let cachedToken: { email: string; value: string; expiresAt: number } | null = null;

async function getAccessToken(account: ServiceAccount) {
  if (cachedToken && cachedToken.email === account.client_email && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  const key = await importPKCS8(account.private_key, "RS256");
  const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(account.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Firebase login failed (${response.status}). Check FIREBASE_SERVICE_ACCOUNT.`);
  const data = (await response.json()) as { access_token: string; expires_in: number };
  cachedToken = { email: account.client_email, value: data.access_token, expiresAt: Date.now() + (data.expires_in - 60) * 1000 };
  return data.access_token;
}

async function sendOne(account: ServiceAccount, accessToken: string, token: string, data: Record<string, string>): Promise<PushResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        // Data-only message: our service worker draws exactly one notification.
        body: JSON.stringify({ message: { token, data, webpush: { headers: { Urgency: "high", TTL: "3600" } } } }),
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) return { token, ok: true, invalid: false };
      const text = await response.text();
      if ((response.status === 429 || response.status >= 500) && attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }
      // The browser unsubscribed or the token belongs to another project: delete it.
      const invalid = response.status === 404 || text.includes("UNREGISTERED") || text.includes("SENDER_ID_MISMATCH");
      return { token, ok: false, invalid, error: `${response.status} ${text.slice(0, 200)}` };
    } catch (error) {
      // No retry after a network error: the message may already have been delivered.
      return { token, ok: false, invalid: false, error: error instanceof Error ? error.message : "Network error" };
    }
  }
}

/** Sends the same message to many devices, 20 at a time. */
export async function sendPush(account: ServiceAccount, tokens: string[], data: Record<string, string>): Promise<PushResult[]> {
  if (!tokens.length) return [];
  const accessToken = await getAccessToken(account);
  const results: PushResult[] = [];
  for (let index = 0; index < tokens.length; index += 20) {
    results.push(...await Promise.all(tokens.slice(index, index + 20).map(token => sendOne(account, accessToken, token, data))));
  }
  return results;
}
