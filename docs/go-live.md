# Put HariCart online (go live)

After these steps, residents open a link like `https://haricart.onrender.com` on their phones.
Plan for about **1–2 hours** the first time.

**You need:** a GitHub account (free), a Render account, your TiDB database (you already have it),
and a Twilio account for real SMS OTP.

> **Why Twilio is required:** on the live site the test code `1234` is switched off for safety.
> Without real SMS, nobody can log in — not even you.



## Step 1 — Real SMS OTP with Twilio Verify (about 20 minutes)

1. Go to <https://www.twilio.com/try-twilio> and create an account.
2. **Upgrade the account (add a card / credit).** A trial account can send OTP only to the
   numbers you verify in Twilio (Phone Numbers → Verified Caller IDs). Real customers need an
   upgraded account. Check the current price on <https://www.twilio.com/en-us/verify/pricing>
   (a fee per successful login plus the SMS cost for India). Set a usage alert in
   **Billing → Usage triggers** so there are no surprises.
3. In the Console home page (**Account Info**), copy:
   - **Account SID** (starts with `AC`) → `TWILIO_ACCOUNT_SID`
   - **Auth Token** → `TWILIO_AUTH_TOKEN` (keep it secret, like a password)
4. **Verify → Services → Create new** → name it `HariCart`, channel **SMS** → copy the
   **Service SID** (starts with `VA`) → `TWILIO_VERIFY_SERVICE_SID`.
5. In that service, **Geo permissions / SMS settings**: make sure **India** is allowed.

Twilio sends the SMS from its own network, so you do not need your own DLT registration to start.

## Step 2 — Let the server reach your TiDB database (5 minutes)

1. Open <https://tidbcloud.com> → your `Haricart` database → **Networking**.
2. If **Public Endpoint** shows firewall rules with only your home IP, Render will be blocked.
   Either remove those rules (TiDB then accepts any IP; your password still protects it) or
   add the Render outbound IPs shown in Render → your service → **Connect → Outbound**.
3. **Reset your TiDB password** if it was ever shared (it was shown in a chat). Use one with only
   letters and numbers. Your link is:
   `mysql://USERNAME:PASSWORD@gateway01.ap-southeast-1.prod.aws.tidbcloud.com:4000/haricart`

## Step 3 — Put the code on GitHub (15 minutes)

The easiest way on a Mac is **GitHub Desktop**:

1. Install it from <https://desktop.github.com> and sign in.
2. **File → Add Local Repository →** choose your HariCart folder (the one with `package.json`).
   If it says "not a Git repository", click **create a repository**.
3. Check the file list: there must be **no `.env` file** and **no `node_modules`**
   (the project's `.gitignore` already hides them).
4. Write a summary like `First upload` → **Commit to main** → **Publish repository** →
   keep **"Keep this code private"** ticked → **Publish**.

## Step 4 — Create the website on Render (20 minutes)

1. Go to <https://render.com> → sign up with your GitHub account.
2. **New → Blueprint** → choose your `haricart` repository. Render reads `render.yaml` from the
   project and shows one service called **haricart**.
3. Fill in the values it asks for:

   | Setting | What to put |
   |---|---|
   | `DATABASE_URL` | your TiDB link from Step 2 |
   | `OWNER_PHONES` | your 10-digit mobile number |
   | `OWNER_SECRET_ID` | a private Owner ID you will remember |
   | `TWILIO_ACCOUNT_SID` | Twilio Account SID (`AC…`) |
   | `TWILIO_AUTH_TOKEN` | Twilio Auth Token |
   | `TWILIO_VERIFY_SERVICE_SID` | Twilio Verify Service SID (`VA…`) |
   | `VITE_PUBLIC_SITE_URL` | leave empty for now (you get the address after the first deploy) |
   | `OWNER_ALERT_PHONE` | optional — leave empty |

   `JWT_SECRET` is created for you automatically.
4. The plan is set to **Starter (about $7/month)**. You *can* pick **Free**, but a free site goes to
   sleep after 15 minutes with no visitors: the next customer waits about a minute, and the
   order alarm stops while it sleeps. For a real shop, use Starter.
5. Click **Apply / Deploy**. The first build takes 5–10 minutes. It installs everything, builds
   the site, and updates your database tables automatically.
6. When it says **Live**, open `https://YOUR-NAME.onrender.com/api/health`.
   You should see `{"ok":true,"db":"up",...}`.

## Step 5 — Finish the connection (5 minutes)

1. **Render → haricart → Environment** → set `VITE_PUBLIC_SITE_URL` to
   `https://YOUR-NAME.onrender.com` → **Save, rebuild and deploy**.
   (Website settings that start with `VITE_` are built into the site, so they need a rebuild.)

## Step 6 — Test before you tell residents

1. On your phone, open the live link → log in with **your owner number**. A real SMS arrives.
   (`1234` must **not** work.)
2. Create your Owner ID → **Admin** → add your real products with photos.
3. Tap the page once so the **order alarm** can ring. Keep this tab open on the shop phone.
4. On a second phone, log in as a customer → place a small Cash on Delivery order.
   The shop phone should ring within a few seconds.
5. Go through **Confirm → Mark packed → Send out → collect cash → Mark delivered**.
6. Try **Cancel** and **Out of stock** once so you know how they work.

## Step 7 — Invite residents

- In Admin, add residents to the **Invite list** if you want only invited numbers to join.
- Share the link (the **Share** button in the app) in the society WhatsApp group.
- On Android, residents can tap **⋮ → Add to Home screen** in Chrome to use HariCart like an app.

---

## Updating the live site later

Every time you change the code: open GitHub Desktop → write a summary → **Commit to main** →
**Push origin**. Render rebuilds and goes live automatically in a few minutes.

## If something goes wrong

| Problem | Fix |
|---|---|
| Build fails at `db:migrate` | `DATABASE_URL` is wrong, or TiDB Networking blocks Render (Step 2) |
| Server stops at start with "Missing or invalid required settings" | a required setting is empty — read the message, add it in Render → Environment |
| SMS never arrives | Twilio account is still a trial (only verified numbers get SMS), India is not allowed in Verify Geo permissions, or the account is out of credit. Check **Twilio → Monitor → Logs → Verify** |
| "OTP service is not available" | one of the three `TWILIO_*` settings is missing in Render |
| "OTP cannot be sent to this number yet (trial mode)" | upgrade the Twilio account, or add that number under Verified Caller IDs for testing |
| Site is slow the first time each morning | you are on the Free plan; switch to Starter |
| Owner screens don't appear | your number in `OWNER_PHONES` must match the number you log in with |