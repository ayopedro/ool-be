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
newsletter, Sanity, image and bulletin storage) are only needed for those features.

Then apply migrations, seed the base roles, scopes and public directory, and start the server:

```sh
pnpm run db:migrate:deploy
pnpm run db:seed
pnpm run start:dev
```

Use `pnpm run db:migrate` instead of `db:migrate:deploy` when you are changing
the Prisma schema, and run `pnpm exec prisma generate` afterwards.

## Telemetry

Telemetry is disabled unless both `OTEL_EXPORTER_OTLP_ENDPOINT` and
`OTEL_EXPORTER_OTLP_HEADERS` are set. Set the base endpoint to
`https://keen-observer.up.railway.app` and configure the header securely in the
backend environment as `Authorization=<URL-encoded value>`; never put the
credential in frontend configuration or source control. The endpoint must use
HTTPS (HTTP is allowed only on localhost). OTLP/HTTP JSON is sent to the base
URL with `/v1/traces`, `/v1/metrics`, and `/v1/logs` appended. Set
`OTEL_SERVICE_NAME` optionally; `OTEL_SDK_DISABLED=true` disables export.
Supplying only one of endpoint and headers fails startup. Queues and export
timeouts are bounded; signals can be dropped during overload or collector
outages, and the SDK flushes on graceful application shutdown.

Backend request telemetry includes only the HTTP method, status, duration and
trace context; incoming W3C trace context is honored. Existing application
logging remains unchanged and is not forwarded, since it can contain personal
data. Exported logs are fixed operational messages, not exception messages or
request content. URLs, paths, query strings, bodies and headers are not recorded.

`POST /telemetry/browser` accepts anonymous JSON containing `events`, an array
of 1–10 objects: `{"type":"page_load","durationMs":123}`,
`{"type":"runtime_error"}`, or `{"type":"unhandled_rejection"}`. Page-load
duration is an integer from 0 to 60000 milliseconds. Extra fields are rejected;
the body is limited to 16 KiB, and requests to this route are limited to 60
per IP per minute per backend instance. A successful response is 204; invalid,
oversized, rate-limited, or disabled requests are rejected. This is not an OTLP
proxy. Anonymous events can be spoofed, and per-instance limits do not provide
distributed abuse protection; deploy an edge rate limit for stronger protection.
The limit uses Express's observed client IP. Without a trusted proxy setup,
clients behind the same reverse proxy may share one limit.
The frontend is intended to collect page-load signals for all visitors and
bounded generic error counts without personal content. Browser page-load spans
are created by the server, with independent trace IDs, and do not correlate with
backend request traces. Browser and backend signals are distinguished by
`telemetry.origin`; no browser data or collector credentials are logged.

## Directory and features

The directory seed inserts the original five groups and three departments
by slug. Re-running it does not overwrite existing records or unarchive them.
Stop group writes while running the seed: if an existing group without
a slug has the exact name of a seed group, seeding stops before making changes.
Review each reported UUID, including archived records. If it is the intended
group, assign its legacy slug to it after checking that slug is unused; otherwise
rename the unrelated group. Resolve every conflict and rerun the seed. No
existing group is automatically matched, modified, or unarchived. All active
departments are visible in the public directory; their walls and membership
details remain restricted. The migration makes existing departments public.
Public directory routes are `GET /groups`, `GET /groups/:id`
(UUID or slug), `GET /departments/public`, and
`GET /departments/public/:slug`. Archived records are excluded. Public
departments expose their configured `leaderName`, not member details.
Any member can join an open group or ask to join a closed one, which its leader
approves. Workers can create or edit rotas for teams they belong to. They cannot delete rotas or manage team members,
posts or events by virtue of the worker role. Access managers assign worker
alongside the member role; admin access and its scopes remain separate.
Creating a department requires `leaderUserId` instead of `leaderName`. Call
`GET /departments/eligible-leaders` with the `departments:create` scope to list
active, unsuspended admin users as `{ id, name }`. Accounts without a member
profile are identified by email in this restricted list; their public leader
name is `Department leader`. Existing leader names and member links are retained.
Seeded groups with unspecified access require users to contact the church rather
than creating a membership or request.

Creating a fellowship with `POST /fellowships` requires the `admin` role and
the `fellowships:create` scope. The migration registers the scope without
granting it to existing profiles. An access manager with this scope can add it
to an admin permission profile and assign the profile; super admins have all
scopes. `GET /auth/me` returns the current role and effective scopes. A
fellowship may be created without a leader; its creator is not automatically
assigned. Admins with `fellowships:manage` can update its details and leader
using `PUT /fellowships/:id`. When a leader is changed, the former leader
remains a member. Fellowship managers can handle requests when no leader is set.

Sunday bulletins are public: `GET /bulletins` lists `{id, sundayDate, title,
createdAt}` newest Sunday first, and `GET /bulletins/:id/pdf` views the PDF
(`?download=1` downloads it). Metadata is returned in the standard envelope;
`sundayDate` is `YYYY-MM-DD`. Admins with `bulletins:write` can upload using
`POST /bulletins` multipart fields `sundayDate`, `file`, and optional `title`,
or replace a PDF
using `PUT /bulletins/:id/pdf` with `file`. Dates must be Sundays and unique;
PDFs must be valid, unencrypted, contain a page, and be at most 10 MiB.
Titles are trimmed and, when provided, must be nonblank and at most 200
characters. Existing bulletins and uploads without a title return `title: null`.
Replacement keeps the ID, date, and title; it does not overwrite the old object. The
migration registers `bulletins:write` but does not grant it to existing profiles.
Uploads become public immediately, including future Sundays. PDF parsing does
not sanitize document contents; only trusted admins should upload files.

Open Heavens devotionals are public one day at a time: `GET /devotionals/today`
returns today's (UK date), or `devotional: null` when there isn't one, and
`GET /devotionals/:date` returns an earlier day. Later days return 404 until
their date. Both take `audience=ADULT` (the default) or `TEEN`. Admins with
`devotionals:manage` import a CSV of up to 5 MiB with `POST /devotionals/import`
(multipart `file` and `audience`), see what is stored with
`GET /devotionals/summary`, and remove a year with
`DELETE /devotionals/years/:year`. The CSV needs the columns `date`, `title`,
`memory_verse`, `memory_verse_text`, `bible_reading` and `message`, and can have
`point_heading`, `point`, `bible_in_one_year` and `hymn`. Dates are `YYYY-MM-DD`
or `DD/MM/YYYY`; text is plain, with a line break between paragraphs. An import
replaces the days it contains, and saves nothing if any row is wrong. The
migration registers the scope without granting it to existing profiles.
The devotional text belongs to its publisher: import it only with permission.

The hymn book is public: `GET /hymns` lists every hymn, `GET /hymns?q=` finds
hymns by number, title or words, and `GET /hymns/:number` returns one with its
verses. The hymns are from Sacred Songs and Solos (1,200 pieces), keeping the
book's numbers. `prisma/data/hymns/` records what is known about their rights:

- `evidence.csv`: hymns out of copyright in the UK, because every named writer
  and translator died before 1956 or the words are old and anonymous, with the
  date and source for each writer.
- `unconfirmed.csv`: hymns whose writer is not named, or whose date of death was
  not found. They have `"rightsConfirmed": false` in `hymns.json` and in the API,
  and the website and app show a notice under them. The notice does not give us
  permission: if a rights holder objects, remove the hymn.
- `left-out.csv`: hymns known to be in copyright, which are not included.

When you find a writer's date, move the hymn from `unconfirmed.csv` to
`evidence.csv` and remove its `rightsConfirmed` field.

`pnpm run db:seed` loads the hymns, and `pnpm run db:seed-hymns` loads only the
hymns. Both replace the stored hymns with `prisma/data/hymns/hymns.json`, so
correct a word, or remove a hymn, in that file and run the command again.

Bulletin uploads use the file storage described under
[File storage](#file-storage); bulletin PDFs live in its `bulletins/` folder
and the API serves them. Back up the database and bucket together.
Uploaded objects are immutable: replacement and database failures can leave
unreferenced objects. Do not apply age-based deletion to the prefix: only
remove objects after safely reconciling database references, in-flight writes,
and backup retention. Object storage costs grow until such reconciliation.

Admins with `access:manage` can find role-assignment targets using
`GET /access/users?search=<name-or-email>&page=1&pageSize=20`. Search is
required (2–100 characters after trimming), case-insensitive, and accepts name
words in either order. Pages default to 1 and 20 items, with a maximum page size
of 100. Results include all account statuses and accounts without profiles;
each contains the user `id`, `email`, and nullable `firstName` and `lastName`.
The standard response envelope contains `{ data, total, page, pageSize,
totalPages }`; the returned user ID can be used with the access assignment APIs.

The authenticated member feed is available at `GET /feed` with cursor-based
pagination (`limit` defaults to 20 and is capped at 50). It combines published
announcements, recognitions, member posts, and posts from the signed-in member's
approved fellowships. Members can create text posts with `POST /feed/posts`
(`content` is 1–5000 characters) and delete their own posts with
`DELETE /feed/posts/:sourceId`.
Each feed item includes `reactionCounts`, keyed by `LIKE`, `LOVE`, `PRAY`,
`CELEBRATE`, and `LAUGH`, and `myReaction`, which is one of those values or
null. Members can add, switch, or remove their single reaction on any visible item with
`PUT /feed/items/:type/:sourceId/reaction` or
`DELETE /feed/items/:type/:sourceId/reaction` respectively. Both operations
are idempotent and return a null data envelope. PUT accepts
`{"reaction":"LIKE"}` (or another listed value); DELETE accepts no body. `type` and
`sourceId` are the values returned by the feed; inaccessible items return 404.

The testimony wall is separate from the feed: `GET /testimonies/wall` (cursor + `limit`, like the feed) returns
approved testimonies from everyone plus all of the signed-in member's own
(including pending and rejected), each with `status`, `isOwner`,
`reactionCounts` and `myReaction`. Anonymous testimonies hide the author name
from other members. React with `PUT`/`DELETE /testimonies/:id/reaction` (same
body as feed reactions; approved testimonies only). When someone else reacts to
a member post, fellowship post or testimony, its author gets a `REACTION`
notification (one per post, refreshed and marked unread as more reactions
arrive). It respects the `REACTION` type mute and fellowship mutes.

Announcement drafts accept an optional nullable `time` in 24-hour `HH:mm`
local wall-time format, without a timezone. Omit it on update to retain its
value or send `null` to clear it. Existing announcements have a null time.
Event-generated drafts do not infer a time from the event's free-text `times`.

The legacy group slugs are `mens-fellowship` (Priest of the Lord),
`womens-ministry` (Kingdom Builder), `youth` (Real & Righteous), `children`
(Blessed Generation), and `sports` (Sports). After reviewing a reported match,
an operator can assign the appropriate unused slug in PostgreSQL:

```sql
UPDATE groups SET slug = '<legacy-slug>' WHERE id = '<reviewed-uuid>' AND slug IS NULL;
```

For a rolling upgrade to these newsletter settings, pause newsletter workers,
apply the migration, and update every backend instance before resuming workers
or changing delivery settings. Older instances do not participate in the
settings/campaign coordination lock.

Bible text comes from YouVersion. Set `YOUVERSION_APP_KEY` (from
https://platform.youversion.com, where you also accept the licence for each
Bible) and optionally `YOUVERSION_BIBLE_ID`; without an id the API uses the
first English Bible the key is licensed for. `GET /bible/verse-of-the-day` is
public and changes at midnight in `BIBLE_TIMEZONE` (default UTC).
`GET /bible/books` and `GET /bible/passages/:passageId` (USFM, such as
`JHN.3.16`, `JHN.3.16-18` or `JHN.3`) need a signed-in user. Every response
includes the Bible's `copyright` line, which must be shown with the text.
Responses are cached in Redis for a day. Without an app key these endpoints
return 503.

Livestream settings are publicly readable at `GET /settings/livestream`.
Before configuration, the response data is `{"url":"","enabled":false}`.
Admins with the `livestream:manage` scope can replace both fields with
`PUT /settings/livestream`. The URL must be an absolute HTTP or HTTPS URL
of at most 2048 characters; it may be empty only while disabled. A disabled
stream can retain its URL.

The homepage hero photo is publicly readable at `GET /settings/homepage` as
`{heroImageUrl, heroImageAlt}`; both are null until an admin sets a photo, and
the site then shows its default. Admins with the `homepage:manage` scope upload
the photo with `POST /uploads/images` and save its URL and a description with
`PUT /settings/homepage`. Sending `heroImageUrl: null` restores the default.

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
Unknown scope names are rejected.

### Permissions

Every scope is defined in `src/auth/scope-catalog.ts` with the display name,
description and category the admin UI shows; `GET /access/scopes` returns them.
A scope can include others (`member:manage` includes `member:read` and
`member:edit`), and sensitive scopes are flagged so the UI can warn before
granting them. Protect admin endpoints with `@AdminScopes(...)`, which requires
both the admin role and one of the scopes. On startup the API adds any catalog
scope missing from the database, so a new scope can be granted once deployed.

Passwords must be at least 8 characters with a letter and a number. Any
characters are allowed, and common passwords are rejected.

## File storage

Every upload goes to one S3 or R2 bucket, in folders:

| Folder | Contents |
| --- | --- |
| `bulletins/` | Sunday bulletin PDFs (served through the API) |
| `help-bank/` | Help Bank offer photos |
| `images/events/`, `images/announcements/`, `images/homepage/`, `images/general/` | Images from `POST /uploads/images?folder=…` (default `general`) |

Set `STORAGE_PROVIDER` (`s3` or `r2`), `STORAGE_BUCKET`,
`STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`. S3 also needs
`STORAGE_REGION`; R2 needs the HTTPS `STORAGE_ENDPOINT`
(`https://<account>.r2.cloudflarestorage.com`). Images are linked directly, so
the bucket needs public read access and `STORAGE_PUBLIC_BASE_URL` set to its
public HTTPS domain (an R2 custom domain or `r2.dev` URL). Object names are
random, and bulletins are public anyway. Don't store anything private in this
bucket. Until storage is set up, uploads return 503 and the rest of the API
works.

## API documentation

The server listens on port 3000 unless `PORT` is set. Once it is running:

- Swagger UI: <http://localhost:3000/docs>
- OpenAPI JSON: <http://localhost:3000/docs-json>

Access and refresh tokens use separate bearer schemes in Swagger.

`GET /audit` requires `audit:read` and lists authentication events and
successful authenticated mutations for access profiles and role assignments,
member profiles, groups, departments, fellowships and their memberships and
posts, manual lessons, events, announcements, feed posts, testimonies, and
email and livestream settings. Entries contain only the action, actor user ID,
and timestamp; they do not contain resource IDs, request data, or credentials.
They describe successful requests, including idempotent requests that may not
change data. Public submissions, reactions, notifications, uploads, newsletter
campaign operations, and background or direct database changes are not covered.
Audit writes are best-effort and logged on failure, not transactional with the
operation, so a successful operation can lack an audit entry.

Member profile phone numbers can be updated via `PATCH /members/me` or
`PATCH /members/admin/:id`. Submit a valid international number or a UK
national number (maximum 40 characters); extensions are not supported. New
values are stored and returned in E.164 format. Omit `phone` to leave it
unchanged or send `null` to clear it; blank or invalid values return a 400
validation error. Existing stored values are not changed until updated.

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
