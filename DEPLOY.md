# Production Deployment Guide

This guide covers deploying the Parth Fashion loyalty monorepo across **Supabase** (Auth + Postgres), **Render** (or **Railway**) for the Express API, **Vercel** for the Next.js customer web app, and a signed **Android APK** for the store owner app.

---

## 1. Supabase Production Setup

1. **Apply database migrations and privilege lockdown**
   - From the repo root with `supabase/.env` (`DATABASE_URL` set to the **Session pooler** URI with `sslmode=require`), run:
     ```sh
     node api/scripts/e2e.mjs --setup
     ```
   - Or run [20261206000100_loyalty.sql](supabase/migrations/20261206000100_loyalty.sql) and [20261206000200_harden_public_privileges.sql](supabase/migrations/20261206000200_harden_public_privileges.sql) in order inside **Supabase Dashboard > SQL Editor**.
   - **Runtime DB access note:** The Node API (`api/src/backend.ts`) does **not** open a direct PostgreSQL pool; it calls Supabase PostgREST and Auth Admin over HTTPS using `SUPABASE_SERVICE_ROLE_KEY`. Only the CLI migration/seed runner (`api/scripts/setup-live.mjs`) uses `DATABASE_URL` via the Supabase Session pooler.

2. **Configure Auth URLs**
   - Go to **Supabase Dashboard > Authentication > URL Configuration**.
   - Set **Site URL** to your primary production web domain, e.g. `https://loyalty.parthfashion.com` (or your Vercel URL).
   - Under **Redirect URLs**, add every web origin in `https://domain/**` (or `https://domain/auth/callback**`) format AND the owner Android app deep link:
     - `https://YOUR-VERCEL-PROJECT.vercel.app/**`
     - `https://YOUR-CUSTOM-DOMAIN/**`
     - `com.parthfashion.owner://login-callback`
     - `http://localhost:3000/auth/callback**` (optional, for local dev)

3. **Publish Google OAuth consent & configure provider**
   - In **Google Cloud Console > APIs & Services > OAuth consent screen**, publish the app (**Publishing status: In production**) so any customer Google account can sign in without being listed as a test user.
   - In **Google Cloud Console > APIs & Services > Credentials > OAuth 2.0 Client ID**, add the Supabase callback URI under **Authorized redirect URIs**:
     `https://<YOUR-PROJECT-REF>.supabase.co/auth/v1/callback`
   - In **Supabase Dashboard > Authentication > Sign In / Providers > Google**, enable Google and paste the Google Client ID and Client Secret.

4. **Enable Owner Auth providers & provision `store_staff`**
   - **Email/password sign-in:** Ensure **Supabase Dashboard > Authentication > Sign In / Providers > Email** is enabled and the owner account is created and confirmed in **Authentication > Users** (with a matching row in `public.store_staff` for the store ID).
   - **Mobile OTP sign-in (optional, controlled by `OWNER_PHONE_LOGIN`):**
     1. Go to **Supabase Dashboard > Authentication > Sign In / Providers > Phone** and enable **Phone**.
     2. Choose a supported SMS provider (for example **Twilio**, **MessageBird**, **Vonage**, or **Textlocal**), enter its provider credentials (SID / Auth Token / Sender ID / API key), and save.
     3. **India DLT & SMS pricing note:** Delivering transactional OTP SMS to `+91` Indian mobile numbers requires DLT registration (Principal Entity ID, Header/Sender ID, and approved OTP Template ID) and incurs per-SMS charges. Requirements and per-SMS pricing vary by provider—check your chosen provider's current India DLT rules and pricing before enabling live SMS.
     4. In the same **Phone** settings panel, keep **OTP Length** at `6` digits and set **SMS OTP Expiry** (for example `60`–`300` seconds; match your DLT template wording).
     5. *(Optional QA without SMS cost)* Under **Phone > Test Phone Numbers and OTPs**, register test phone numbers and fixed 6-digit OTP codes for staging/dev verification.
     6. Review **Supabase Dashboard > Authentication > Rate Limits** (SMS send frequency and OTP verification limits).
     7. *(Optional abuse protection)* Enable **Supabase Dashboard > Authentication > Attack Protection (Bot and Abuse Protection / CAPTCHA)** if you expose public sign-in endpoints and want extra protection against SMS pumping, keeping in mind that the Flutter owner app only initiates OTPs for existing users (`shouldCreateUser: false`).
     8. Link the staff mobile number to the **existing** owner account (or create a dedicated confirmed phone staff user) via:
        ```sh
        node --env-file=api/.env api/scripts/register-phone.mjs +919876543210 owner@example.com
        ```
        Omit the email argument to create a new confirmed phone user instead and add them to `public.store_staff` for `OWNER_STORE_SLUG`.
     9. **Troubleshooting SMS OTP:**
        - `"SMS sign-in is not available right now, use email instead"` -> **Phone** provider or SMS credentials are not configured in Supabase Auth; set `OWNER_PHONE_LOGIN` to `"false"` or finish provider setup.
        - `"This mobile number is not registered as store staff."` -> The `+91` number is not linked to any Supabase Auth user (`shouldCreateUser: false` blocks self-signup); run `register-phone.mjs` or add it via **Settings > Add mobile number** after email login.
        - SMS not delivered in India -> Check your SMS provider logs for DLT template/sender ID mismatch or international routing blocks.
        - `"You are not registered as an owner for this store"` (HTTP `403`) -> Auth user exists, but `user_id` is missing from `public.store_staff` for `OWNER_STORE_SLUG`.

---

## 2. Render API Setup (and Railway Compatibility)

A [render.yaml](render.yaml) blueprint is included at the repository root:

- **Service type:** Web Service (`runtime: node`, Node `>=22` pinned in `.nvmrc` and `package.json`)
- **Root Directory:** `api`
- **Region:** `singapore` (closest Render region to India)
- **Auto-Deploy:** `false` (manual/controlled deploys)
- **Build Command:** `npm ci --prefix .. && npm run build`
- **Start Command:** `npm start` (binds `0.0.0.0:$PORT` with `SIGTERM` graceful shutdown and 15s request timeout)
- **Health Check Path:** `/health` (also exposes `/health/ready` for DB connectivity checks)

Configure these environment variables in **Render Dashboard > Service > Environment** (or Railway Variables):

| Variable | Value / Notes | Secret? |
| --- | --- | --- |
| `NODE_ENV` | `production` | No |
| `PORT` | `10000` (Render default; Railway injects `PORT` automatically) | No |
| `TRUST_PROXY_HOPS` | `1` (Render and Railway sit behind 1 reverse proxy hop) | No |
| `OWNER_STORE_SLUG` | `parth-fashion` (or your store slug) | No |
| `OWNER_USER_ID` | **Required in production:** Supabase `auth.users` UUID lock for the single store owner (API refuses to boot if missing or invalid) | No |
| `WEB_ORIGIN` | Comma-separated exact web origins, e.g. `https://YOUR-VERCEL.vercel.app,https://YOUR-CUSTOM-DOMAIN` | No |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | No |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase `service_role` or `sb_secret_...` key | **Yes (`sync: false`)** |

> **Scaling note:** Built-in rate limiting (`/customer/join` and `/owner/lookup`) uses process memory for a single instance. Before scaling to multiple API replicas, back `express-rate-limit` with a shared Redis store or enforce equivalent limits at an upstream gateway.

---

## 3. Vercel Web Setup

1. Import the repository in **Vercel > Add New > Project** and configure:
   - **Root Directory:** `web`
   - **Framework Preset:** `Next.js`
   - **Node.js Version:** `22.x`
   - **Install Command:** `cd .. && npm ci`
   - **Build Command:** `npm run build`
   - Keep **Include files outside the Root Directory** enabled (Vercel default) so `web/next.config.mjs` can read `../scripts/public-env.mjs`.
2. Add these Environment Variables in **Vercel > Project Settings > Environment Variables** (Production & Preview):

| Variable | Value / Notes |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase `anon` or `sb_publishable_...` key (never the `service_role` key) |
| `NEXT_PUBLIC_API_URL` | `https://<your-render-api-domain>` (build fails on `http://`, `localhost`, or `PASTE_`) |

3. Deploy and attach your custom domain (if any) under **Vercel > Project Settings > Domains**. Ensure every Vercel and custom origin is listed in the API's `WEB_ORIGIN` and Supabase's **Redirect URLs**.

---

## 4. Update the Store Row

In **Supabase Dashboard > SQL Editor**, update your live store branding and Google review URL:

```sql
update public.stores
set
  name = 'Parth Fashion',
  address = 'Your real store address',
  logo_url = 'https://your-cdn-or-domain/logo.png',
  google_review_url = 'https://g.page/r/YOUR_REVIEW_LINK/review',
  stamps_required = 5
where slug = 'parth-fashion';
```

---

## 5. Build and Distribute the Signed Owner APK

1. **Generate a release keystore** (one-time; skip if `owner_app/android/release-keystore.jks` already exists):
   ```powershell
   keytool -genkeypair -v -keystore owner_app/android/release-keystore.jks -storetype PKCS12 -alias parth-owner -keyalg RSA -keysize 2048 -validity 10000
   ```
2. **Configure signing properties** (gitignored):
   - Copy `owner_app/android/key.properties.example` to `owner_app/android/key.properties` and fill in `storePassword`, `keyPassword`, `keyAlias=parth-owner`, and `storeFile=../release-keystore.jks`.
   - Back up `release-keystore.jks` and `key.properties` securely offline (losing the keystore prevents signing future updates with the same package signature).
3. **Configure production Dart defines** (gitignored):
   - Copy `owner_app/dart_defines.production.example.json` to `owner_app/dart_defines.production.json` and fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_URL` (`https://...` only — release builds refuse to start with `http://`, `localhost`, or LAN IPs), `OWNER_EMAIL_LOGIN`, and `OWNER_PHONE_LOGIN` (`"false"` by default until SMS is configured, or `"true"` to enable the Email/Mobile toggle and **Settings > Mobile number**).
4. **Windows Kotlin settings**: `owner_app/android/gradle.properties` already sets `kotlin.incremental=false` and `kotlin.compiler.execution.strategy=in-process`.
5. **Build the signed release APK**:
   ```powershell
   cd owner_app
   flutter pub get
   flutter analyze --no-pub
   flutter build apk --release --dart-define-from-file=dart_defines.production.json
   ```
   Output APK: `owner_app/build/app/outputs/flutter-apk/app-release.apk`. Transfer it directly to the store owner's Android phone and install (enable *Install unknown apps* for the file manager if prompted).

---

## 6. Print the Store QR Code

Generate a high-resolution QR pointing to your root web domain `https://<your-web-domain>/` (this deployment serves one store at `/`, and `/s/<slug>` temporarily redirects `307` to `/`):

```sh
npx --yes --package=qrcode@1.5.4 qrcode -o store-qr.png -w 1024 https://<your-web-domain>/
```

Scan the printed QR with both an Android and iOS camera before placing it at the billing counter.

---

## 7. Automated Smoke & E2E Verification

Run the production smoke check (no test data created):

```sh
WEB_URL=https://<your-web-domain> API_URL=https://<your-api-domain> STORE_SLUG=parth-fashion npm run smoke-prod
```

Optionally run the full live E2E suite against the deployed services (creates and cleans up a temporary test user):

```sh
API_URL=https://<your-api-domain> WEB_URL=https://<your-web-domain> node api/scripts/e2e.mjs
```

---

## 8. Post-Deploy Manual Checklist

- [ ] **Real Google sign-in on a phone:** Scan the store QR with Chrome/Safari on a phone, tap **Continue with Google**, and confirm the 6-digit billing code appears and persists after reloading the page.
- [ ] **In-app browser hint:** Open `https://<web-domain>/` inside WhatsApp or Instagram and confirm the **"Open in Chrome or Safari"** banner and copy-link button appear.
- [ ] **Live stamp progress within 5 seconds:** Keep the customer page open on phone A; on the owner APK (phone B), look up the 6-digit code and tap **Add stamp**. Confirm phone A updates to `1 of 5 stamps` within 5 seconds without a manual refresh.
- [ ] **Full gift redeem cycle:** Fill the card to `5 of 5`, verify **"Gift ready! Show your code at billing"** appears on the customer page, tap **Mark redeemed** in the owner app, and confirm the customer card resets to `0 of 5` in the new cycle.

---

## 9. Operations: Rotation, Backups & Incident Response

### Rotate the owner password
- **In-app:** In the owner app on the Lookup screen, tap **Settings (gear icon) > Change password**.
- **Dashboard:** **Supabase Dashboard > Authentication > Users**, select the owner user, and send a password reset or update the password.

### Backups
- **Supabase managed backups:** Enable/verify daily backups under **Supabase Dashboard > Database > Backups**.
- **Manual snapshot (via Session pooler):**
  ```sh
  pg_dump "$DATABASE_URL" --format=custom --schema=public --file=parth-loyalty-backup.dump
  ```

### What to do if a key leaks
1. **`SUPABASE_SERVICE_ROLE_KEY` leaks:** Immediately regenerate/rotate the secret/service_role key in **Supabase Dashboard > Project Settings > API Keys**, update `SUPABASE_SERVICE_ROLE_KEY` in Render/Railway (and `api/.env`), redeploy the API, and audit `stamp_events` / `store_staff` for unexpected changes.
2. **Google OAuth Client Secret leaks:** Rotate the client secret in **Google Cloud Console > Credentials**, update it in **Supabase Dashboard > Authentication > Sign In / Providers > Google**, and save.
3. **`DATABASE_URL` password leaks:** Reset the database password in **Supabase Dashboard > Database > Settings**, and update `supabase/.env` / any backup scripts.
4. **Owner login credentials leak:** Immediately change the owner password (or revoke sessions in **Supabase Dashboard > Authentication > Users**) and verify `public.store_staff` only contains authorized UIDs.
5. **Android keystore (`*.jks` / `key.properties`) leaks:** Generate a new keystore, update `applicationId` if distributing outside Play Store, or rotate the upload key if using Play App Signing, and redistribute the new APK to staff.
