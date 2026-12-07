# Local configuration

The API and web ports, CORS origin, store slug, and owner login mode are already set. The web and owner app use the public Supabase key. The API uses the server key.

| Variable | File | Where to get the value |
| --- | --- | --- |
| `SUPABASE_URL` | `api/.env`, `owner_app/dart_defines.json` | Supabase Dashboard > Connect > Project URL |
| `NEXT_PUBLIC_SUPABASE_URL` | `web/.env.local` | Supabase Dashboard > Connect > Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `web/.env.local` | Supabase Dashboard > Project Settings > API Keys > Legacy API keys > anon, or Publishable and secret API keys > Publishable key |
| `SUPABASE_ANON_KEY` | `owner_app/dart_defines.json` | Supabase Dashboard > Project Settings > API Keys > Legacy API keys > anon, or Publishable and secret API keys > Publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | `api/.env` | Supabase Dashboard > Project Settings > API Keys > Legacy API keys > service_role, or Publishable and secret API keys > Secret keys |
| `API_URL` | `owner_app/dart_defines.json` | Run `ipconfig` on your PC and use the IPv4 address of the adapter connected to the phone’s Wi-Fi. The Android emulator uses `10.0.2.2`. The iOS simulator uses `localhost`. |
| `DATABASE_URL` (optional CLI seed) | `supabase/.env` | Supabase Dashboard > Connect > Session pooler > URI. Replace the password placeholder with the database password and include `sslmode=require`. |

See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) and [database connection strings](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Other settings

| Where | Variables | Local defaults |
| --- | --- | --- |
| `api/.env` | `WEB_ORIGIN`, `OWNER_STORE_SLUG`, `PORT`, `TRUST_PROXY_HOPS` | `http://localhost:3000` (comma-separated in production), `parth-fashion`, `4000`, `0` (`1` behind Render/Railway) |
| `web/.env.local` | `NEXT_PUBLIC_API_URL` | `http://localhost:4000` (`https://` non-localhost in production) |
| `owner_app/dart_defines.json` | `OWNER_EMAIL_LOGIN`, `OWNER_PHONE_LOGIN` | `"true"`, `"false"` (`OWNER_PHONE_LOGIN="true"` enables `+91` Mobile OTP sign-in and **Settings > Mobile number**) |
| `owner_app/dart_defines.production.json` | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `API_URL`, `OWNER_EMAIL_LOGIN`, `OWNER_PHONE_LOGIN` | Production release defines (`https://` required; gitignored) |
| `owner_app/android/key.properties` | `storePassword`, `keyPassword`, `keyAlias`, `storeFile` | Android release signing config from `key.properties.example` (gitignored) |
| `supabase/.env` | `STORE_SLUG`, `STORE_NAME`, `STORE_STAMPS_REQUIRED` | `parth-fashion`, `Parth Fashion`, `5` |
| `supabase/.env` | `STORE_LOGO_URL`, `STORE_ADDRESS`, `STORE_GOOGLE_REVIEW_URL`, `OWNER_PHONE`, `OWNER_EMAIL` | Blank. Set at most one owner identifier for the optional CLI seed. |

The API tests use an embedded database and fixture identities. They require no environment files.

## Paste in this order

1. Paste the project URL into the three fields marked `PASTE_SUPABASE_URL_HERE`.
2. Paste the same anon or publishable key into the two fields marked `PASTE_ANON_KEY_HERE`.
3. Paste the service_role or secret key into `api/.env` at `PASTE_SERVICE_ROLE_KEY_HERE`.
4. Replace `PASTE_YOUR_PC_LAN_IP` inside the owner's `API_URL`. Keep the surrounding `http://` and `:4000` for local development.

The application only needs those values. The database migration, seeding, and provider setup are one-time project tasks in the [README](README.md). Use the dashboard seed path to avoid configuring a database connection string. The CLI seed optionally accepts `DATABASE_URL` and one owner identifier.

## Run locally

Install dependencies from the repository root. The checker prints field names only. Its optional CLI seed row reports FAIL while `DATABASE_URL` is unfilled, including when you use the dashboard seed path.

```powershell
npm ci
npm run check-env
```

Start the API and web in separate terminals from the repository root.

```powershell
npm run dev -w api
```

```powershell
npm run dev -w web
```

Open `http://localhost:3000/` (serves the single store `parth-fashion`; `/s/parth-fashion` redirects `307` to `/`). In a third terminal, start Flutter.

```powershell
cd owner_app
flutter pub get
flutter run --dart-define-from-file=dart_defines.json
```

For a release APK, configure `owner_app/android/key.properties` and `owner_app/dart_defines.production.json` (see [DEPLOY.md](DEPLOY.md)). From `owner_app` run:

```powershell
flutter build apk --release --dart-define-from-file=dart_defines.production.json
```

## Troubleshooting

- **Wrong key type** — The web and Flutter require an anon or publishable key. The API requires the service_role or secret key. Use keys from the same Supabase project.
- **Localhost on a phone** — For a physical phone, use the PC's Wi-Fi IPv4 address, connect both devices to the same network, and allow inbound TCP port 4000 in the PC firewall if needed. The app's local HTTP setup is for debug builds.
- **Google redirect URL** — In Supabase Dashboard > Authentication > URL Configuration, allow `http://localhost:3000/auth/callback**`. In the Google OAuth client, add the Supabase provider callback URL displayed in Supabase.
- **Owner receives 403** — Supabase Auth sign-in and store access are separate. Verify there is a `store_staff` row for the owner's Auth user ID and the store matching `OWNER_STORE_SLUG`.
- **SMS sign-in says unavailable** — `"SMS sign-in is not available right now, use email instead"` means the Supabase Phone provider / SMS gateway is not enabled yet. Keep `OWNER_PHONE_LOGIN` set to `"false"` until you configure an SMS provider in **Supabase Dashboard > Authentication > Sign In / Providers > Phone** (see [DEPLOY.md](DEPLOY.md)).
- **OTP expired or rate-limited** — Wait out the 30-second cooldown on the OTP screen and tap **Resend code**, or check **Authentication > Rate Limits** and **Phone > SMS OTP Expiry** in Supabase Dashboard.

The JSON keys prefixed with `_comment_` explain the settings. Flutter app code reads the five build-time defines listed in `dart_defines.json`.
