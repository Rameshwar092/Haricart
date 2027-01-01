# Market timing and push notifications

## How it behaves
- Fixed hours: open 7:00 AM to 10:00 PM IST, all 7 days. Change in `shared/market-schedule.ts`.
- Admin → Dashboard (or Settings): MARKET ON / MARKET OFF, and Fixed hours / 24×7.
- A manual ON/OFF lasts until the next 7 AM or 10 PM. In 24×7 mode, OFF lasts until you press ON.
- Customers are notified only when open/closed actually changes. Existing orders are never changed.
- New orders are refused by the server while closed.

## Firebase setup (once)
1. Firebase console → create a project → add a **Web app**.
2. Project settings → Cloud Messaging → Web Push certificates → generate a key pair.
3. Project settings → Service accounts → Generate new private key. Keep this file private. Never commit it.
4. On Render → your service → Environment, set:

| Variable | Value |
|---|---|
| FIREBASE_SERVICE_ACCOUNT | `base64 -i key.json \| tr -d '\n'` |
| FIREBASE_PROJECT_ID | project ID |
| FIREBASE_WEB_API_KEY | web app `apiKey` |
| FIREBASE_MESSAGING_SENDER_ID | web app `messagingSenderId` |
| FIREBASE_APP_ID | web app `appId` |
| FIREBASE_VAPID_KEY | Web Push public key |

5. Redeploy. The database migration `0018` runs in the Render build.

## Customers
They tap **Get market alerts** on the home page and allow notifications.
On iPhone (iOS 16.4+) they must first use Share → Add to Home Screen.

## Hosting
The schedule runs inside the server, so it must stay awake (Render `starter` or higher).
