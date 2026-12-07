# Parth Fashion loyalty

Print one QR per store. Customers scan it, sign in with Google, and show their six-digit code (with live read-only stamp progress) at billing. Staff use the Flutter app to record purchases, undo the latest stamp in the current cycle, and mark a gift redeemed. The optional Google review link opens directly and has no effect on the card.

For full production deployment instructions (Supabase, Render/Railway, Vercel, signed Android APK, smoke tests, backups, and key rotation), see [DEPLOY.md](DEPLOY.md).

| Directory | Purpose |
| --- | --- |
| `api/` | Express API and Supabase Auth verification |
| `web/` | Next.js customer site |
| `owner_app/` | Flutter app for Android and iOS |
| `supabase/` | SQL migration and store/staff seed |

## 1. Configure Supabase

1. Create a project and fill in `api/.env`, `web/.env.local`, and `owner_app/dart_defines.json` using [SETUP_KEYS.md](SETUP_KEYS.md). If a local file is missing after a fresh checkout, copy `api/.env.example` to `api/.env`, `web/.env.example` to `web/.env.local`, and `owner_app/dart_defines.example.json` to `owner_app/dart_defines.json`. The Flutter `.env.example` lists the equivalent Dart defines.
2. Enable Google under Supabase Auth. Configure your Google OAuth web client and add the Supabase Google callback URL shown in its provider settings to Google’s authorized redirect URIs. Enter the Google client ID and secret in Supabase. [Google provider setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)
3. In Supabase Auth URL Configuration, set the site URL to your customer web origin. Allow `http://localhost:3000/auth/callback**` for local development and `https://YOUR_WEB_DOMAIN/auth/callback**` for production. The suffix permits the store slug query parameter used by the OAuth callback. [Supabase redirect URL patterns](https://supabase.com/docs/guides/auth/redirect-urls)
4. Ensure **Email** auth is enabled for the existing owner password login, and set `OWNER_EMAIL_LOGIN` to `"true"` in `owner_app/dart_defines.json`. To also enable Indian `+91` mobile OTP sign-in (`OWNER_PHONE_LOGIN: "true"`), enable **Phone** under **Supabase Dashboard > Authentication > Sign In / Providers > Phone**, configure an SMS provider that can deliver to Indian mobile numbers (checking your provider's current India DLT rules and per-SMS pricing), keep OTP length at six digits, and see [DEPLOY.md](DEPLOY.md) for rate limits and test numbers. [Phone Auth setup](https://supabase.com/docs/guides/auth/phone-login)
5. Run [the migration](supabase/migrations/20261206000100_loyalty.sql) once in the project SQL editor. For local Supabase or a CLI-managed project, apply the migration using the CLI workflow instead. The migration enables RLS and revokes client access to every loyalty table and RPC.

## 2. Install and seed

Use Node.js 22 or newer and npm. Run commands from the repository root unless indicated otherwise.

```sh
npm ci
```

To register a staff phone number on an existing staff Auth user by email (avoiding duplicate users), or to create a new confirmed phone user and grant `store_staff` access for `OWNER_STORE_SLUG`, run the server-side utility below. Phone sign-in uses Supabase’s `shouldCreateUser: false` mode.

```sh
node --env-file=api/.env api/scripts/register-phone.mjs +919876543210 owner@example.com
```

**Dashboard seed.** Run [seed-default-store.sql](supabase/seed-default-store.sql) in the Supabase SQL Editor. In Authentication > Users, copy the owner's User UID, then run this statement with that UID:

```sql
insert into public.store_staff (user_id, store_id)
select 'PASTE_OWNER_USER_UID_HERE'::uuid, id
from public.stores where slug = 'parth-fashion'
on conflict (user_id, store_id) do nothing;
```

**Optional CLI seed.** Install `psql` and copy `supabase/.env.example` to `supabase/.env` if needed. Set `DATABASE_URL` to a direct or session pooler connection string with the database password and SSL enabled for hosted Supabase. Set `OWNER_PHONE` to the registered phone number or `OWNER_EMAIL` to the existing email. Leave both blank to seed the store alone. `STORE_SLUG`, `STORE_NAME`, and `STORE_STAMPS_REQUIRED` default to `parth-fashion`, `Parth Fashion`, and `5`. `STORE_LOGO_URL`, `STORE_ADDRESS`, and `STORE_GOOGLE_REVIEW_URL` are optional.

```sh
node --env-file=supabase/.env supabase/seed.mjs
```

Set `api/.env`’s `OWNER_STORE_SLUG` to the seeded slug. The supplied schema gives each Google account one customer record across the project. Each API instance assigns its owner endpoints to one configured store, including when the owner has memberships at multiple stores.

## 3. Run locally

Open separate terminals for the API and web from the repository root.

```sh
npm run dev -w api
npm run dev -w web
```

Open `http://localhost:3000/`. The site serves one store (`NEXT_PUBLIC_STORE_SLUG`, defaulting to `parth-fashion`), and `/s/parth-fashion` temporarily redirects (`307`) to `/`. The local API file sets `PORT=4000`.

Install Flutter 3.47 or newer with Dart 3.13 or newer and set up your platform SDK. In `owner_app/dart_defines.json`, set `API_URL` to `http://10.0.2.2:4000` for an Android emulator, `http://localhost:4000` for an iOS simulator, or the PC's LAN IP on the same Wi-Fi for a physical phone running a debug build. Use the same Supabase URL and public key as the customer web.

```sh
cd owner_app
flutter pub get
flutter run --dart-define-from-file=dart_defines.json
```

If an Android build on Windows fails while closing Kotlin incremental caches, add `kotlin.incremental=false` to `owner_app/android/gradle.properties` and retry. If the Kotlin daemon fails to connect, add `kotlin.compiler.execution.strategy=in-process` to the same file.

## 4. Deploy and print the QR

See [DEPLOY.md](DEPLOY.md) for the complete ordered checklist. Summary:

- **API (Render / Railway):** Use [render.yaml](render.yaml) (`rootDir: api`, `region: singapore`, `healthCheckPath: /health`, `TRUST_PROXY_HOPS=1`). Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OWNER_STORE_SLUG`, `PORT`, and `WEB_ORIGIN` (comma-separated exact origins). The API uses the Supabase REST/Admin SDK over HTTPS; `DATABASE_URL` (Session pooler) is only needed for migrations/seeding. Built-in rate limits use process memory for a single instance; multiple instances require a shared store or gateway limit.
- **Web (Vercel):** Set **Root Directory** to `web`, **Install Command** to `cd .. && npm ci`, **Build Command** to `npm run build`, and configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_API_URL` (`https://`, non-localhost). This deployment serves one store at `/` (default slug `parth-fashion`; optional `NEXT_PUBLIC_STORE_SLUG`). `/s/parth-fashion` temporarily redirects (`307`) to `/`.
- **Owner APK (Android):** Copy `owner_app/android/key.properties.example` to `owner_app/android/key.properties` and `owner_app/dart_defines.production.example.json` to `owner_app/dart_defines.production.json`, then run `flutter build apk --release --dart-define-from-file=dart_defines.production.json` from `owner_app`.
- **QR:** Encode `https://YOUR_WEB_DOMAIN/` (`npx --yes --package=qrcode@1.5.4 qrcode -o store-qr.png -w 1024 https://YOUR_WEB_DOMAIN/`).

## 5. Verify

```sh
npm run check-env
npm test
npm run build
cd owner_app
flutter analyze
```

The tests use fixture identities and an embedded PostgreSQL instance with the real SQL migration. They need no Supabase values. The web build and start require the public variables. For a deployed smoke test, sign in through Google on two devices and confirm both show the same code. Sign in as the seeded owner, look up that code, fill the card, undo a stamp, add it again, and redeem the gift. Scan the store QR again to confirm the customer code stays the same.

For live provisioning from the repository root, run `node api/scripts/e2e.mjs --setup`. It reads the API and database settings from their env files, applies pending migrations in transactions, and seeds the store selected by `OWNER_STORE_SLUG`. Set `OWNER_EMAIL` in `supabase/.env` for owner provisioning. A new account's credentials are written to the ignored `owner_app/OWNER_LOGIN.txt`. Existing accounts keep their passwords. Use the Supabase **Connect > Session pooler** URI for `DATABASE_URL` if your network cannot reach the direct PostgreSQL endpoint.

After building the API and web, use `node api/scripts/e2e.mjs --setup-and-test` to provision and test in one run. It starts and stops its own local servers and deletes its temporary Auth account. A newly generated owner password stays in memory for that test. To rerun owner sign-in with an existing account, the live script optionally accepts `OWNER_PASSWORD` in the ignored `supabase/.env`. The email-only test account verifies the Google-only access rule. Successful customer enrollment through Google still requires a real Google session.

The owner app retries an uncertain update on the card screen with the original idempotency key. The database stores the successful response in the same transaction as the update and audit event. If the app closes before confirming an update, look the card up to check its current state before recording another purchase.
