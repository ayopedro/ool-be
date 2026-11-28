# ool-be

Backend API for RCCG Oasis of Life (OOL), a church management app. It covers
member accounts and profiles, groups, departments, house fellowships,
events and announcements, testimonies, counselling requests and the church
newsletter. The frontend lives in `ool-fe`.

## Stack

- [NestJS](https://nestjs.com) 12 on Node.js, written in TypeScript
- PostgreSQL via [Prisma](https://www.prisma.io)
- Redis for the cache and [BullMQ](https://bullmq.io) background jobs
- JWT authentication with CASL-based scope permissions
- Swagger / OpenAPI documentation
- Vitest for tests, oxlint for linting
- pnpm for package management

## Prerequisites

- Node.js 24.15.0 or later in the 24.x series, or 26+
- pnpm 10.33.0 (see `packageManager` in `package.json`)
- A running PostgreSQL database
- A running Redis server (defaults to `redis://localhost:6379`)

## Local setup

```sh
pnpm install --frozen-lockfile
cp .env.example .env
```

Edit `.env` and set at least `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`,
`JWT_REFRESH_SECRET` and `AUTH_CODE_SECRET`. For email delivery set
`APP_ENV=local`, `MESSAGE_PROVIDER` to `resend` or `sendgrid`, `MESSAGE_FROM`,
and the selected provider's API key. Both providers send real email, including
locally. Other variables (Google,
newsletter, Sanity, image storage) are only needed for those features.

Then apply migrations, seed the base roles and scopes, and start the server:

```sh
pnpm run db:migrate:deploy
pnpm run db:seed
pnpm run start:dev
```

Use `pnpm run db:migrate` instead of `db:migrate:deploy` when you are changing
the Prisma schema, and run `pnpm exec prisma generate` afterwards.

For a rolling upgrade to these newsletter settings, pause newsletter workers,
apply the migration, and update every backend instance before resuming workers
or changing delivery settings. Older instances do not participate in the
settings/campaign coordination lock.

Authentication and newsletter email settings are managed separately at
`/settings/auth-email` and `/settings/newsletter-email`, with the
`email-settings:manage` admin scope. Until saved, newsletter settings use
`MESSAGE_PROVIDER`, `MESSAGE_FROM`, and the selected API key; authentication
uses `RESEND_API_KEY`. Set the same stable base64-encoded 32-byte
`SMTP_SETTINGS_ENCRYPTION_KEY` on every instance before saving. Keep it safe:
losing it makes saved keys unreadable and saved settings never fall back to
environment credentials. Responses show only whether a key is configured; omit
`apiKey` to preserve a saved key, but provide a new one on first save or when
switching newsletter providers.

Either email purpose may instead use explicitly saved SMTP settings. SMTP
requires a host, port, username, and password; `secure=true` uses implicit TLS,
while `secure=false` requires STARTTLS. Credentials are write-only. Existing
legacy SMTP settings are not reactivated automatically. Railway disables
outbound SMTP on Free, Trial, and Hobby plans; use the HTTPS providers there
([Railway documentation](https://docs.railway.com/networking/outbound-networking)).

Newsletter settings cannot change while a partially sent campaign has pending,
sending, or unknown deliveries. Settings responses include
`blockingCampaignIds`. An admin with either `newsletter:send` or
`email-settings:manage` can call
`POST /newsletter/campaigns/:id/cancel` after in-flight deliveries finish.
This irreversibly marks pending deliveries skipped, retains unknown outcomes,
and prevents retries. Unknown outcomes may already have been delivered; check
the provider before starting a replacement campaign. If no delivery has
started, settings can be corrected without cancelling the campaign.

To create the first admin, set `BOOTSTRAP_ADMIN_EMAIL`,
`BOOTSTRAP_ADMIN_PASSWORD` and `BOOTSTRAP_ADMIN_SCOPES` (comma-separated) in
`.env`, then run `pnpm run db:bootstrap-admin`.

## API documentation

The server listens on port 3000 unless `PORT` is set. Once it is running:

- Swagger UI: <http://localhost:3000/docs>
- OpenAPI JSON: <http://localhost:3000/docs-json>

Access and refresh tokens use separate bearer schemes in Swagger.

## Testing

```sh
pnpm run test          # unit tests
pnpm run test:watch    # watch mode
pnpm run test:cov      # coverage
pnpm run test:e2e      # end-to-end tests
pnpm run test:types    # type tests
pnpm run test:swagger  # build and check the OpenAPI document
pnpm run lint
```
