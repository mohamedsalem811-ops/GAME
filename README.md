# Wasly (وصّلي)

Instant delivery platform for Libya, starting in Tripoli. Built by Salford Libya Tech (سالفورد ليبيا للتقنية).

Sellers (shops, individuals, Facebook/Instagram sellers) request a delivery from the **Wasly** app; freelance drivers in the zone accept or reject it in the **Wasly Driver** app; staff run everything from the admin dashboard.

## What's in this repository

| Path | What it is |
| --- | --- |
| `services/api` | Backend API: NestJS, PostgreSQL + PostGIS (Drizzle ORM), Redis. Phone login with SMS codes. |
| `apps/admin` | Staff dashboard (Next.js), Arabic first with English. |
| `apps/track` | Public tracking page for customers (placeholder until step 4). |
| `apps/seller` | Seller app "Wasly" (Expo / React Native), Android and iPhone. |
| `apps/driver` | Driver app "Wasly Driver" (Expo / React Native). |
| `packages/shared` | Code shared by everything: roles, Libyan phone numbers, Arabic/English texts, API types. |
| `packages/mobile` | Screens and logic shared by the two mobile apps (login, language, theme). |
| `infra` | Local development services (Docker Compose). |
| `docs` | Server setup guide. |

## Run it on your computer

You need Node.js 22, pnpm 10 (`corepack enable`) and Docker.

```bash
pnpm install
pnpm db:up                                   # PostgreSQL + PostGIS, Redis, MinIO
cp services/api/.env.example services/api/.env
cp apps/admin/.env.example apps/admin/.env
pnpm build
```

Then, in separate terminals:

```bash
pnpm --filter @wasly/api dev        # API on http://localhost:4000 (creates tables on start)
pnpm --filter @wasly/admin dev      # Dashboard on http://localhost:3000
pnpm --filter @wasly/seller start   # Seller app: scan the QR code with Expo Go, or press w for web
pnpm --filter @wasly/driver start   # Driver app
```

On a phone, set `EXPO_PUBLIC_API_URL` in `apps/seller/.env` (and `apps/driver/.env`) to your computer's network address, for example `http://192.168.1.20:4000`, not `localhost`.

### Logging in during development

No SMS provider is connected yet (`SMS_PROVIDER=console`). Login codes are printed in the API's terminal, and the super admin can read them in the dashboard under **SMS log**.

- The super admin is the number in `SUPER_ADMIN_PHONE` (default `0910000000`).
- Any number can sign up in the seller app. Drivers who sign up wait as "pending" until registered at the office.
- Only staff added by the super admin can log in to the dashboard.

## Checks

```bash
pnpm typecheck
pnpm lint
TEST_DATABASE_URL=postgres://wasly:wasly@localhost:5432/wasly_test pnpm test
```

Without `TEST_DATABASE_URL` the API's end-to-end tests are skipped. GitHub Actions runs all of these on every push, with a PostGIS database, and also builds the Docker images.

## Docker images

```bash
docker build -f services/api/Dockerfile -t wasly-api .
docker build -f apps/admin/Dockerfile -t wasly-admin .
```

## Mobile builds

Both apps have an `eas.json`: `preview` makes an installable Android APK for testers, `production` makes store builds. This needs an Expo account (and an Apple Developer account for iPhone):

```bash
cd apps/seller && npx eas-cli build --profile preview --platform android
```

## Servers

The test server is a Libyan Spider VPS (Ubuntu 24.04) in Tripoli. See [docs/server-setup.md](docs/server-setup.md).
