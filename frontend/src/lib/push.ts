/** Browser side of Firebase Cloud Messaging. Firebase is only downloaded when needed. */
export type WebPushConfig = { apiKey: string; projectId: string; messagingSenderId: string; appId: string; vapidKey: string };

export const PUSH_TOKEN_STORAGE_KEY = "haricart_push_token";

export function isPushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** Call only after the customer has allowed notifications. */
export async function getPushToken({ vapidKey, ...config }: WebPushConfig) {
  const [{ getApps, initializeApp }, { getMessaging, getToken }] = await Promise.all([import("firebase/app"), import("firebase/messaging")]);
  const app = getApps().find(item => item.name === "haricart-push") ?? initializeApp(config, "haricart-push");
  await navigator.serviceWorker.register("/sw.js");
  const serviceWorkerRegistration = await navigator.serviceWorker.ready;
  return getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration });
}
