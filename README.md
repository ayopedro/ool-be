# ool-be

NestJS backend for ool-fe.

## Development

Requires Node.js 24.15.0 or later in the 24.x series, or 26+, and pnpm
10.33.0 (as specified by `packageManager`).

```sh
pnpm install --frozen-lockfile
cp .env.example .env
# Configure PostgreSQL, Redis, authentication secrets, Google and email in .env.
pnpm run db:migrate:deploy
pnpm run db:seed
pnpm run start:dev
```

The server listens on port 3000 by default. Set `PORT` to use another port.
Configuration is available through Nest's global `ConfigService`, for example
`appConfig.get('app.port', { infer: true })`. Configuration uses `env('NAME')`
for optional variables and `env.require('NAME')` for required ones. Both accept
a default as the second argument; a required value without a usable default
stops startup.
Nest reads `.env` from the process's working directory at startup; start the
server from the repository root when using the example above. Environment
variables already set in the process take precedence over `.env`, including
empty values. Restart the server after changing `.env`.
CORS is enabled for frontend development.
Request DTOs are validated and transformed globally with class-validator and
class-transformer. Unknown properties are rejected.
Interactive Swagger documentation is available at `/docs` and the OpenAPI
document at `/docs-json`.
Access and refresh tokens use separate bearer schemes. Run
`pnpm run test:swagger` to check the compiled OpenAPI document.

Successful responses use `{ "message": "Success", "data": ... }`. Errors use
`{ "error": { "statusCode": ..., "message": ... } }` with the original HTTP
status. Validation failures also include `error.errors`, a map of field paths to
message arrays. Unexpected errors are logged with Nest's logger and return a
generic message.

Matched requests are logged by method and route pattern only; request bodies,
headers, query parameters, and path parameter values are not logged.
`AppUtilities.redactSecrets` can redact common sensitive keys in nested objects
and arrays, but does not recognize every possible secret.

Prisma is configured for PostgreSQL. The client is generated on install; run
`pnpm exec prisma generate` after changing the schema. The app requires `DATABASE_URL`
at startup and connects when the first query is made.

Run `pnpm run db:migrate` to create and apply migrations during development, or
`pnpm run db:migrate:deploy` to apply committed migrations. Run
`pnpm run db:seed` to idempotently create the `member` and `admin` roles, the
department scopes listed below, `manuals:manage`, `newsletter:send`,
`email-settings:manage`, and `testimonies:moderate`. The seed
creates no users or role grants.
Users have one role and may have a member profile with first and last names.
Account verification codes, password recovery tokens and refresh sessions are
stored temporarily in Redis rather than PostgreSQL.

## Deployment and operations

Expose `GET /health/live` as the process liveness probe and `GET /health/ready`
as the traffic readiness probe. Both routes are public. Readiness performs a
read-only PostgreSQL `SELECT 1` and a Redis cache lookup; it returns HTTP 503
with the failing dependency names if either check fails. The probes do not
contact Sanity or email providers: Sanity is needed only for newsletter
operations, and checking email delivery would send a message.

Run committed migrations once as a release step, before routing traffic to the
new application version:

```sh
pnpm run db:migrate:deploy
```

Do not run `pnpm run db:migrate` in production or run migrations independently
from every application instance. Store environment-specific values in the
deployment platform's secret manager, not in source control or image layers.
Set the required database, Redis, JWT, auth-code, Google OAuth, and messaging
configuration described above for each environment. Configure `SANITY_*` and
newsletter settings when enabling newsletter content and campaigns; configure
image storage variables only when using an image provider.

Monitor the readiness endpoint and application logs. Request logs contain
method and route pattern, while unexpected errors and background-job failures
are logged by the application. The readiness response intentionally excludes
provider credentials and error details. Verify Sanity access with a read-only
request against the intended dataset. Verify email delivery only against an
approved non-production sandbox and a designated test recipient; never use a
production recipient as a deployment smoke test.

## Redis and background work

Queues and the shared cache use `REDIS_URL`, defaulting to
`redis://localhost:6379`. Authentication emails are delivered by a BullMQ
worker with up to three attempts. Failed jobs are logged; only challenge IDs,
not codes or passwords, are placed in the queue. Pending challenges expire after
24 hours; a code expires 10 minutes after the worker generates it, including
any time spent delivering the email. A newer request invalidates the older code.
Nest's scheduler is enabled, but scheduled tasks run in every app instance.

Inject `CacheService` to use `get`, `set`, and `delete`. Cache TTL values are
in milliseconds; entries do not expire unless a TTL is supplied.

## Authentication and authorization

`@IsPublic()` marks a controller or route as public; `@IsPublic(false)` can
override a public controller on an individual route. Other routes require a
Bearer JWT. Tokens must use HS256 and include `sub` (user ID), `type` (`access`
or `refresh`), `ver` (token version) and `exp`. Configure distinct `JWT_ACCESS_SECRET` and
`JWT_REFRESH_SECRET` values; both are required at startup. Access tokens are
required by default; `@AuthStrategy('refresh')` selects refresh tokens instead.
Each request checks that the user is active, email-verified and has the current
token version, and loads current permissions. Tokens issued before the token
version claim was introduced are invalid.
On protected routes, `RequestWithUser` provides a typed `request.user` with the
database user, role and permission profile; it does not contain the password
hash. Use `hasScope(user, name)` for programmatic permission checks.
`@OptionalAuth()` permits anonymous access but validates an access token if an
Authorization header is supplied.

`@Scopes('scope:one', 'scope:two')` declares alternative required scopes: a
caller needs at least one. Route metadata overrides controller metadata. Scope
checks use CASL. No scopes are granted by the seed. All request bodies are JSON.

Admins can have a named permission profile. Its scopes replace the shared admin
role scopes; an existing admin without a profile retains the shared role scopes.
Member permissions continue to come from the member role. Profiles do not
automatically protect product features: those features must enforce their scopes.
The sole super admin retains the `admin` role and automatically has every
current and future scope, including `counselling:read`. Scope checks in code should use
`hasScope(user, name)` to include future scopes.

Access management endpoints require the `admin` role plus `access:read` for
reads or `access:manage` for changes. Provision these and product scopes
explicitly; this API neither creates scopes nor grants them automatically.
Responses use the standard `{ message, data }` envelope.

- `GET /access/scopes` lists existing `{ id, name }` scopes.
- `GET /access/profiles` lists `{ id, name, description, scopes }` profiles.
- `POST /access/profiles` and `PATCH /access/profiles/:id` accept
  `{ "name", "description": "optional", "scopeIds": ["uuid"] }`.
- `DELETE /access/profiles/:id` deletes an unassigned profile.
- `GET /access/users/:id` returns the user's system role and profile.
- `PATCH /access/users/:id/role` accepts
  `{ "role": "admin", "permissionProfileId": "uuid" }` or
  `{ "role": "member" }`. Demotion clears the profile.

Managers may only grant scopes they hold and must also hold all existing scopes
on a profile or user they change. They cannot change their own assignment or
edit their own profile; the last admin and last active, verified admin cannot be
demoted. Writes use serializable transactions and may return a conflict on
concurrent changes; retry such requests.
No API assigns super-admin status, and the super admin cannot be demoted.
An authorized manager can change the super admin's permission profile, subject
to the same scope checks and the prohibition on changing their own assignment.
Auth and access-user responses include `isSuperAdmin`; auth responses list
currently registered effective scope names and always include `counselling:read`
for the super admin. Frontends should use this flag for
super-admin UI, rather than assuming an exhaustive scope list covers future
permissions.

## Counselling requests

Anyone may submit `POST /counselling/requests` with a valid `email` (maximum
320 characters) and optional nonblank `name` (maximum 120) and `message`
(maximum 2000). Avoid including unnecessary sensitive details. The response is
202 with `data: null`; the church follows up using the email provided. This is
not an emergency service. Submissions are limited to five per IP per minute per
process; configure shared rate limiting and trusted proxies in production.

`GET /counselling/requests?offset=0&limit=20` lists requests newest first in
`data.items`, with `data.nextOffset` set to the next offset or null. The limit
is 1–100. Each item contains `id`, `email`, `name`, `message`, and `createdAt`.
Reads require an active, verified, unsuspended super admin, or an admin with an
explicitly assigned permission profile containing `counselling:read`. For other
admins a shared role grant alone never grants or advertises this capability.
Responses are marked `Cache-Control: no-store`.

Run the seed to create the `counselling:read` scope. The super admin can delegate
it through access management to designated staff profiles; an ordinary admin
with both `access:manage` and `counselling:read` in their own assigned profile
can also delegate it, subject to the existing checks. Give it only to profiles
whose every assignee is authorized to see requests.
Access managers with the capability can change assignments, so restrict those
managers accordingly. Database operators and infrastructure administrators may
also have access; configure appropriate storage, backup, retention, and
operational controls. The super admin cannot edit their own profile or change
their own assignment, but their access does not depend on a profile.

Token issuance and refresh-token sessions use the following endpoints.

- `POST /auth/signup` accepts `{ "email", "firstName", "lastName" }` and queues
  an email verification code. Names must be nonblank and at most 30 characters.
- `POST /auth/email-verification/request` accepts `{ "email" }` to request or
  resend a code. `POST /auth/email-verification/confirm` accepts
  `{ "email", "code" }`. For a pending signup it returns a short-lived
  `data.token`; for an existing account it returns `data: null`.
- `POST /auth/signup/complete` accepts `{ "token", "password" }` using the
  token returned by verification. New passwords must be 12–1024 characters
  and contain an uppercase letter, lowercase letter, number and symbol.
- `POST /auth/password/forgot` accepts `{ "email" }`.
  `POST /auth/password/verify` accepts `{ "email", "code" }` and returns
  `data.token`. `POST /auth/password/reset` accepts `{ "token", "password" }`.
- `POST /auth/google` accepts `{ "idToken" }`, verifies it against
  `GOOGLE_CLIENT_ID`, and returns the same token pair and user as login.
  Existing accounts are not automatically linked by email. Names from new Google
  accounts must also be at most 30 characters.
- `GET /auth/me` returns the authenticated user. `POST /auth/password/change`
  accepts `{ "currentPassword", "newPassword" }` with an access token.
  Password changes and resets invalidate all existing access and refresh tokens.

- `POST /auth/login` accepts `{ "email": "...", "password": "..." }` and returns
  access and refresh tokens plus `user` (`id`, `email`, `role`, `isSuperAdmin`,
  `scopes`, and nullable `profile` containing `firstName` and `lastName`)
  in `data`. Passwords are verified with Argon2id.
- `POST /auth/refresh` accepts the refresh token as a Bearer token and returns
  a new token pair. Each refresh token can be used once; rotation renews its
  seven-day lifetime.
- `POST /auth/logout` accepts the current refresh token as a Bearer token and
  revokes that session. Existing access tokens remain valid until they expire,
  at most 60 minutes after issuance.

Set `AUTH_CODE_SECRET` to a separate, strong random secret. Set `APP_ENV` to
`local`, `staging`, or `production`; it is required in every deployment.
Authentication emails use SMTP. Configure the initial fallback with
`MESSAGE_FROM` and all of `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`,
`SMTP_USERNAME`, and `SMTP_PASSWORD`, or use the Mailtrap SMTP settings below
when `MESSAGE_PROVIDER=mailtrap`.
Use `SMTP_SECURE=true` for implicit TLS (typically port 465), or `false` for
mandatory STARTTLS; plaintext delivery is not allowed. The SMTP credentials
can be from Mailtrap Sandbox (its SMTP host, port, username and password;
no sandbox ID needed), SendGrid (`smtp.sendgrid.net`, username `apikey` and
an API key as password), or Resend (`smtp.resend.com`, username `resend` and
an API key as password). Use a verified `from` address where required.
See your provider for current connection details and permitted ports.

Administrators can configure authentication SMTP using `GET /settings/auth-email`
and `PUT /settings/auth-email`, requiring the admin role and `email-settings:manage`
scope. The seed creates but does not grant this scope. The GET response's `data`
contains `source` (`saved`, `environment`, or `none`), `from`, `host`, `port`,
`secure`, `username`, and `passwordConfigured`; values are null when no settings
exist. PUT accepts those fields except `source` and `passwordConfigured`, plus
`password`; the password is required for the first save, and omitted to retain
the saved password on later updates. `from` must be a plain email address.
The SMTP username and password are encrypted at rest; passwords are never
returned. Saved settings immediately override environment
SMTP settings on every instance; errors never cause fallback to environment
credentials. Set `SMTP_SETTINGS_ENCRYPTION_KEY` to a stable, secret,
base64-encoded random 32-byte key on every instance before saving settings.
For example, generate it with `openssl rand -base64 32`. Back up the key
securely: losing or changing it makes saved passwords unreadable, and an admin
must enter a replacement password. Apply the migration and run the seed before
using these endpoints. Provision a verified admin who can sign in to configure
SMTP; if verification is needed first, configure the environment fallback.
If neither source is configured, authentication email delivery fails explicitly.
For SMTP delivery failures, the server logs a fixed failure category as a
diagnostic hint without logging provider responses or message details. The
client-facing delivery error remains generic.

Other mail, including newsletter confirmations and campaigns, uses the selected
provider. Local and staging require `MESSAGE_PROVIDER=mailtrap` and
`MAILTRAP_HOST`, `MAILTRAP_PORT`, `MAILTRAP_SECURE`, `MAILTRAP_USERNAME`, and
`MAILTRAP_PASSWORD` from the Mailtrap Sandbox SMTP integration. Use
`MAILTRAP_SECURE=true` for implicit TLS or `false` for mandatory STARTTLS. No
Mailtrap API token or sandbox ID is needed. Mailtrap Sandbox messages do not
reach real recipients unless forwarding is enabled. These settings are also the
authentication fallback when no `SMTP_*` override or admin settings exist;
admin settings affect authentication emails only.
Setting only `SMTP_*` configures authentication, not newsletters: configure the
complete `MAILTRAP_*` set separately for newsletter delivery. If any value in
either SMTP set is supplied, all five values in that set are required.

Production requires `MESSAGE_PROVIDER=sendgrid` or `resend`, `MESSAGE_FROM`
as a verified sender, and `SENDGRID_API_KEY` or `RESEND_API_KEY` for non-auth
mail; authentication SMTP still needs `SMTP_*` or saved admin settings.
Mailtrap SMTP is verified before a newsletter delivery is claimed: a connection,
TLS, authentication, or missing-configuration failure leaves it pending.
Failures after SMTP submission starts are conservatively marked unknown to avoid
duplicate sends. Existing production deployments must set `APP_ENV=production`
before upgrading. Invalid environment/provider combinations fail at startup.
Codes expire after ten minutes, have five attempts, and can be requested once
per minute per account and purpose. Signup and code-request endpoints return
the same accepted response for eligible and ineligible accounts. Existing
accounts, including bootstrapped admins, must verify their email before login.
Redis must be available to queue and deliver authentication emails.

## Newsletter

Set `NEWSLETTER_FRONTEND_URL` to the public frontend origin (HTTPS, or HTTP on
localhost) and `NEWSLETTER_TOKEN_SECRET` to a stable, unique random secret of at
least 32 characters. Keep that secret: rotating it invalidates existing
unsubscribe links. Configure the frontend not to log tokens or send them in
referrers. Apply the migration and grant `newsletter:send` to authorized admins;
the seed creates the scope but grants it to nobody. Set `SANITY_PROJECT_ID` and
`SANITY_DATASET` to the frontend's Sanity project and dataset; for a private
dataset, also configure `SANITY_READ_TOKEN` with read access.

- `POST /newsletter/subscribe` accepts `{ "email": "..." }` publicly and
  returns 202 for both new and existing addresses. Confirmation is queued in
  Redis and retried up to three times. Queue acceptance is not email delivery;
  failed jobs are logged and removed. Queue data temporarily contains the email.
- Confirmation emails link to `/newsletter/confirm?token=...` on the frontend.
  The frontend must explicitly submit the token to `POST /newsletter/confirm`
  with `{ "token": "..." }`. Tokens expire after 24 hours and are single-use.
- Each newsletter includes a link to `/newsletter/unsubscribe?token=...`.
  The frontend explicitly submits it to `POST /newsletter/unsubscribe` with
  `{ "token": "..." }`. Unsubscribing removes consent; resubscribing requires
  a new confirmation. Public endpoints are rate-limited.
- `POST /newsletter/send` requires an admin with `newsletter:send` and accepts
  `{ "documentId": "...", "revision": "...", "requestId": "uuid-v4" }` for a published Sanity
  `newsletter` document. A changed revision returns 409 and a missing published
  document returns 404. Persist and reuse the request ID across retries; the
  same ID and document/revision return the existing campaign, while a different
  document/revision with the same ID returns 409. A 409 or network failure can
  race with another request, so check the campaign using the request ID before
  starting a new one. Creating a campaign snapshots recipients in one database
  transaction; if that request times out, retry with the same ID. Documents require a nonblank
  `subject` (maximum 200 characters) and Portable Text `body` (maximum 50,000
  characters): normal, h2, h3 and blockquote blocks; single-level bullet and
  numbered lists; strong, em and http/https/mailto links. Other formatting,
  images and embedded objects are rejected. It returns 202 and
  `{ "message": "Success", "data": { "campaignId": "uuid-v4" } }`.
- `GET /newsletter/campaigns/:id` (admin and `newsletter:send`) returns the
  document ID, revision, `status` (`processing`, `completed`, or
  `completed_with_unknown`) and aggregate `counts` for `pending`, `sending`,
  `accepted`, `unknown` and `skipped`, never addresses. `accepted` means the
  provider accepted the message, not that it was delivered.
- `POST /newsletter/campaigns/:id/retry` (admin and `newsletter:send`) accepts
  `{ "requestId": "uuid-v4", "acknowledgePossibleDuplicates": true }` and
  returns 202 with `data.retried`. Persist and reuse the retry request ID on
  uncertain responses. Only `unknown` recipients are retried; accepted and
  skipped recipients are not. Unknown means the provider may already have
  accepted the message, so an explicit retry can duplicate it.

Campaign content and recipient consent snapshots are stored in PostgreSQL.
Each running app instance polls for pending deliveries; at least one instance
must remain running. Consent is checked again under a database lock immediately
before delivery. Recipients who unsubscribe or reconfirm after the snapshot are
skipped. A provider error, timeout, or interrupted in-flight attempt is marked
unknown and never retried automatically; interrupted attempts are recovered
after at least one minute. No provider-side exactly-once or inbox-delivery
guarantee is claimed. Provider rate limits and sender verification still apply.

Local and staging Mailtrap sandbox messages do not reach real subscribers.
Production providers and Redis must be operational for real confirmations.

In production, signup and password or Google sign-in reject addresses on the
offline `disposable-domains` list, including its subdomains. Pending signups
using those addresses cannot be completed. Local and staging are unaffected.
The list is not exhaustive and may produce false positives; update the
dependency regularly. No email addresses are sent to a checking service.
Existing sessions remain valid and can be refreshed until they expire or are
otherwise revoked; the restriction is enforced at the next sign-in.

## In-app notifications

Authenticated members receive notifications for published announcements, event
reminders and new fellowship wall posts and replies. An event with an exact
start is eligible from 24 hours before it starts; events without one have no
reminder. The scheduler checks every minute and catches up while the event is
still upcoming. A PostgreSQL transaction ensures each event start is processed
once across instances. Changing the start resets the reminder; a subsequent
delivery refreshes the existing event notification and marks it unread instead
of retaining a separate history entry. Members are selected at delivery time,
excluding muted types and inactive, suspended or unverified users.

- `GET /notifications?cursor=&limit=` returns `{ items, nextCursor }`, newest
  first, with a default limit of 20 and maximum of 50. Items contain `id`,
  `type`, `title`, `body`, `createdAt`, nullable `readAt`, and `target`
  (`{ kind, id, fellowshipId? }`). Target kinds are `ANNOUNCEMENT`, `EVENT`,
  and `FELLOWSHIP_POST`.
- `PATCH /notifications/:id/read` marks an owned notification read.
- `GET /notifications/preferences` returns `{ mutedTypes,
  mutedFellowshipIds }`. `PUT /notifications/preferences/types/:type` and
  `PUT /notifications/preferences/fellowships/:fellowshipId` accept
  `{ "muted": true }` or `{ "muted": false }` and return the updated
  preferences. Types are `ANNOUNCEMENT`, `EVENT_REMINDER`, `FELLOWSHIP_POST`,
  and `FELLOWSHIP_REPLY`.

Fellowship notifications go only to approved members other than the author;
per-fellowship mutes require membership. Mutes prevent future deliveries but do
not remove existing notifications. Fellowship notifications are no longer
visible if membership is revoked. `GET /fellowships/mine` lists the current
member's fellowship options.

## House fellowships

House fellowships are separate from groups and departments. Any signed-in user
with a member profile may create a fellowship; the creator is its sole leader
and first approved member. New members request to join and only the leader can
approve or reject requests. Posts and one-level replies are publicly readable,
but only approved members and the leader can write them.

- `GET /fellowships?area=&cursor=&limit=` searches the public area
  case-insensitively and returns `{ items, nextCursor }`; `limit` defaults to 20
  and is capped at 50. `GET /fellowships/:slugOrId` returns a fellowship.
  Authenticated callers see `currentUserMembershipState` as `NONE`, `PENDING`,
  `MEMBER`, or `LEADER`; anonymous callers see `null`.
- `POST /fellowships` accepts `{ name, description, area, meetingDayOfWeek,
meetingStartTime, timezone, meetingMode, onlineMeetingUrl?, venueName?,
address? }`. Day is 0–6 (Sunday is 0), time is `HH:mm`, timezone is an IANA
  timezone, and mode is `ONLINE`, `IN_PERSON`, or `HYBRID`. An online meeting
  URL is required for online and hybrid meetings. Street addresses are never
  included in the directory or detail; `GET /fellowships/:id/meeting-location`
  returns `{ venueName, address }` only to signed-in users.
- `POST /fellowships/:id/membership-requests` returns the current `status`,
  including for existing pending requests or members. The leader can list
  requests with `GET /fellowships/:id/membership-requests`, approve with
  `POST /fellowships/:id/membership-requests/:memberId/approve`, or reject with
  `DELETE /fellowships/:id/membership-requests/:memberId`. The member ID is
  the member profile ID. `GET /fellowships/mine` and `/fellowships/my-requests`
  list the signed-in user's memberships and requests.
- `GET /fellowships/:id/posts?cursor=&limit=` returns `{ items, nextCursor }`
  with each root post's first 20 `replies` and `repliesNextCursor`. Use
  `GET /fellowships/:id/posts/:postId/replies?cursor=&limit=` to page through
  replies (default 20, maximum 50), including the remainder after a preview.
  `POST /fellowships/:id/posts` and
  `POST /fellowships/:id/posts/:postId/replies` accept `{ content }`. Replies
  can only target root posts in the same fellowship. Cursor pagination applies
  to root posts.

All fellowship subroutes use the fellowship ID, not its slug. The standard
response envelope applies to every route.

### Shared manuals

The house fellowship manual is shared by all fellowships; Sunday school has a
separate manual. Both are publicly readable and use the same API under
`/fellowship-manual` and `/sunday-school-manual`. `GET /years` lists years with
lessons, newest first, as `{ startYear, endYear, label }`. A year runs from
September of `startYear` through August of the following year. `GET
/lessons?startYear=2025` filters lessons by year; without the filter it returns
all years, newest first. Within a year, lessons are ordered by `position`,
creation time, then ID. Each lesson has `id`, `title`, plain-text `content`,
`startYear`, `position`, `createdAt`, and `updatedAt`.

Administrators with the `manuals:manage` scope may create lessons with
`POST /lessons` and `{ title, content, startYear, position }`, edit them with
`PATCH /lessons/:id`, or delete them with `DELETE /lessons/:id`. Titles and
content must be nonblank and at most 200 and 50,000 characters, respectively;
`startYear` is an integer from 1 to 9998 and `position` is a nonnegative
integer. The scope must be granted explicitly; seeding does not grant permissions.

## Departments

Departments are serving teams separate from fellowship groups. All endpoints
require an access token. Department members can view their own active
departments and rosters; `departments:view` allows viewing all departments and
rosters, including archived departments. Other callers cannot discover a
department by ID or slug. The seed creates the scopes below but does not grant
them; provision grants explicitly for authorized users.

- `GET /departments` lists visible active departments. `?archived=true` lists
  archived departments and requires `departments:view`.
- `GET /departments/:id` and `GET /departments/by-slug/:slug` return the
  department and its roster, containing member profile IDs and names.
- `POST /departments` requires `departments:create` and accepts `slug`, `name`,
  `tagline`, `description`, `leaderName`, `activities` (an array of strings),
  and optional `image` (an HTTP(S) URL). Slugs are unique lowercase
  hyphen-separated identifiers.
- `PATCH /departments/:id` requires `departments:edit`; it accepts the same
  fields and optional `leaderMemberId`, a member profile ID or null. A linked
  leader must be a member of that department. `leaderName` is the fallback
  display name when no member is linked; `leader` in responses is the
  effective display name.
- `PUT /departments/:id/members/:memberId` and
  `DELETE /departments/:id/members/:memberId` require
  `departments:manage-members`. A linked leader cannot be removed until the
  leader link is changed or cleared. This also applies when deleting the
  linked member profile or its account.
- `PUT /departments/:id/archive` and `PUT /departments/:id/restore` require
  `departments:archive`. Archived departments cannot be edited or have
  memberships changed until restored; members cannot view them. Departments
  are not deleted.

## Audit

Successful password and Google logins, logouts, password changes and password
resets are recorded in PostgreSQL with an action, timestamp and user ID only.
Request bodies, credentials, tokens and email addresses are not recorded.
Audit write failures are logged and do not block the action; records are retained
until manually deleted. `GET /audit` requires the `audit:read` scope and accepts
`limit` (1–100, default 50) and `offset` (default 0). The seed does not grant
this scope; grant it explicitly to authorized roles.

## Groups

`GET /groups` and `GET /groups/:id` are public and exclude archived groups.
Groups are independent of departments. Each group has `name`, `tagline`,
`description`, `leader`, `activities`, optional `image`, `audience` and `hue`,
and an `access` value of `open`, `closed`, or `information-only`. The
`groups:write` scope permits `POST /groups`, `PATCH /groups/:id` and
`DELETE /groups/:id` (archive). Group IDs are UUIDs.

Authenticated members can use `GET /groups/mine`, `GET /groups/my-requests`,
`POST /groups/:id/join`, and `DELETE /groups/:id/join` to list their
memberships and pending requests, join or leave. Joining an open group is
immediate; joining a closed group creates a pending request.
The delete endpoint also cancels a pending request. Information-only groups
do not accept members. Membership uses the member profile ID, not the user ID.

`GET /groups/:id/members` is restricted to that group's members or holders of
`groups:members:read`. The `groups:members:write` scope permits
`PUT`/`DELETE /groups/:id/members/:memberId`, `GET /groups/:id/requests`,
`POST /groups/:id/requests/:memberId/approve`, and
`DELETE /groups/:id/requests/:memberId` to reject a request. Pending requests
must be resolved before changing a closed group to open; all members and
requests must be removed before changing to information-only. No group scopes
are granted by the seed.

Redis entries expire automatically. Losing or evicting Redis data invalidates
refresh sessions and pending codes and tokens; users must sign in or request a
new code. The migration to Redis removes existing database-backed sessions and
pending authentication data. Existing refresh tokens stop working after the
switch; existing access tokens remain usable until expiry unless invalidated by
a password change.
Public authentication endpoints allow five requests per minute per IP per route,
including invalid requests. This
limit is process-local; use shared rate limiting and configure trusted proxies
appropriately before running multiple instances or behind a proxy. Bearer
tokens must only be sent over HTTPS in production.

To create the first admin, set `BOOTSTRAP_ADMIN_EMAIL`,
`BOOTSTRAP_ADMIN_PASSWORD` (subject to the new-password requirements), and
`BOOTSTRAP_ADMIN_SCOPES` (comma-separated), then run
`pnpm run db:bootstrap-admin`. It creates missing scopes and grants exactly the
listed scopes to the admin role. It creates the sole super admin and refuses to
run if an admin user exists. Super-admin privileges do not depend on that list.
Supply the password securely and remove it from the environment afterward.

For an existing installation, the migration preserves all current access and
does not select a super admin. The database does not record which account was
originally bootstrapped; an operator must independently verify that identity.
After applying migrations, set `BOOTSTRAP_ADMIN_EMAIL` to that account and
`CONFIRM_ORIGINAL_BOOTSTRAP_ADMIN` to the same email, then run
`pnpm run db:confirm-bootstrap-admin` once. The account must already be an active,
verified, unsuspended admin. This records an audit event and does not change
its profile. The command refuses to replace an existing super admin; the
database enforces that at most one exists, including concurrent attempts.

## Member directory

All routes require an active, verified, unsuspended account. `GET /members`
lists active members, with optional `search` (name), `page` and `pageSize`
(maximum 100). It returns `data`, `total`, `page`, `pageSize` and `totalPages`
inside the standard response envelope. Members can see names, email, phone and
gender; last login is restricted to authorized admins. Age bands are only
visible when the profile owner opts in. Directory IDs are member profile IDs.

`GET /members/me` returns the caller's profile, including their own date of birth,
calculated age band and visibility setting. `PATCH /members/me` accepts any of
`firstName`, `lastName`, `phone`, `gender`, `dateOfBirth`, and `ageVisible`;
supply both names when creating a previously absent profile. Date of birth is an
optional `YYYY-MM-DD` calendar date, cannot be in the future, and is readable
and editable only by the profile owner. Phone and date of birth may be set to
null. Email changes are not supported here. Gender values are `MALE`, `FEMALE`,
and `UNSPECIFIED`.

Age bands are calculated from date of birth on each request using the UTC calendar:
`UNDER_18`, `AGE_18_24`, `AGE_25_34`, `AGE_35_44`, `AGE_45_54`, and
`AGE_55_PLUS`. February 29 birthdays advance on March 1 in non-leap years.
When no date of birth is supplied, the age band is null. Previously stored
age-band values are retained in the database but are not used; members must
provide a date of birth to calculate their age band. `ageVisible` defaults to
false.

Admins with `member:read` or `member:manage` can use `GET /members/admin`,
which also searches email and accepts a `status` filter (`ACTIVE`, `INACTIVE`,
or `SUSPENDED`), and `GET /members/admin/overview` for status and demographic
counts. Age-band counts include only profiles whose owners opted in. Admins with
`member:edit` or `member:manage` can `PATCH /members/admin/:id` with the same
profile fields except `dateOfBirth` and `ageVisible`, or `PATCH /members/admin/:id/suspension`
with `{ "isSuspended": true }` to suspend and `false` to reinstate. Only the
profile owner can change age visibility. Admin accounts cannot be suspended
through this endpoint; previously suspended admins can still be reinstated.
These routes also require the `admin`
role; scopes are not granted automatically by the seed.

Suspension takes precedence over active/inactive status, prevents sign-in and
protected requests, and invalidates existing tokens even after reinstatement.
Otherwise a member is active when their account is active and email-verified,
and inactive when either condition is false. Last login records successful
password or Google sign-ins, not refreshes. Groups are not part of this API.

`@ApiResponseMetadata({ message: 'Created' })` sets the success envelope's
message on a controller or route. Route metadata takes precedence, and the
default message remains `Success`. This does not change Swagger documentation.

## Testimonies

Authenticated users with a member profile can submit a testimony using
`POST /testimonies` with `{ "content": "text", "anonymous": true }`.
`content` must contain a non-whitespace character and be at most 5000
characters; `anonymous` is required. The 201 response data contains `id`,
`content`, `anonymous`, `status` (`PENDING`), and `createdAt`. A missing
member profile returns 404.

`GET /testimonies` is public and returns only approved items, each with `id`,
`content`, `authorName`, and `createdAt`. `authorName` is null for anonymous
testimonies; public responses never include an author ID or other author details.
Submitted text itself is public after approval, so members should not include
identifying information in it if they wish to remain anonymous.

Administrators with `testimonies:moderate` can `GET /testimonies/pending` and
`POST /testimonies/:id/approve` or `POST /testimonies/:id/reject`. Moderation
items contain `id`, `content`, `anonymous`, `status`, `createdAt`, and
`author: { id, firstName, lastName }`, even when public attribution is
anonymous. Only pending items can be reviewed; an unknown ID returns 404 and
an already-reviewed item returns 409. The seed creates the moderation scope
but does not grant it.

## Recognition and feedback

Visitors and signed-in users can submit recognition and feedback without
authentication. Both accept `content` (nonblank, up to 5000 characters) and
`anonymous` (boolean). Named submissions must supply a nonblank `authorName`
(up to 120 characters); anonymous submissions must omit it. Names are
self-declared and are not verified. No submitter account, email, or other
contact information is stored. Content itself can identify its author, so
avoid identifying details when anonymity is desired.

`GET /recognitions/recipients?q=...&offset=0&limit=20` searches active, verified,
unsuspended registered members by first or last name. The trimmed search term
must be 2–120 characters and cannot contain SQL wildcard characters `%`, `_`,
or `\`. Results are `{ items: [{ id, firstName, lastName }], nextOffset }`;
IDs are member profile IDs. `GET /groups` lists available groups.

`POST /recognitions` additionally requires `recipientType` (`MEMBER` or
`GROUP`) and `recipientId` (a member or unarchived group UUID). It immediately
publishes the recognition and returns its public representation: `{ id,
content, authorName, recipient: { type, id, name }, createdAt }`. Recipient
names are snapshots taken at submission. `GET /recognitions` returns the same
representations as `{ items, nextOffset }`, newest first, and
`GET /recognitions/:id` retrieves one. Anonymous `authorName` is null.
Recognition content is public; do not include private information. Eligible
active, verified, unsuspended recipients receive an in-app `RECOGNITION`
notification unless they muted that type. For groups, this applies to each
current group member, not pending membership requests.

`POST /feedback` returns 202 with `data: null`; feedback is never included in
public recognition responses. `GET /feedback` returns `{ items, nextOffset }`
with `id`, `content`, `authorName`, and `createdAt` for active, verified,
unsuspended super admin, or an admin with an assigned permission profile
containing `feedback:read`.
The response is marked `Cache-Control: no-store`. The migration and seed
create the scope without granting it to ordinary admins. The super admin can
delegate it through access management to designated staff profiles. Restrict
delegation and protect database access, backups, and retention.

Pagination defaults to offset 0 and limit 20, with a maximum limit of 100.
Public recognition and feedback endpoints are limited to five requests per IP
per minute per route, including invalid requests. This limit is process-local:
configure shared rate limiting and trusted proxies in production. Public
recognitions are not moderated; deploy appropriate abuse controls before
exposing them publicly.

## Events and announcements

`GET /events`, `GET /events/:id`, and `GET /announcements` are public and
return events or published announcements. Lists return arrays in the usual
`data` response envelope. Dates are calendar dates (`YYYY-MM-DD`), without a
timezone; event `times` is display text.

Administrators with `events:write` can `POST /events` with `title`, `date`,
`times`, and optional `description`, `location`, `imageUrl`, `imageAlt`,
`calendarUrl`, `registrationUrl`, `startsAt`, and `startTimezone`. `startsAt`
is an ISO 8601 date-time with an explicit `Z` or numeric offset matching the
IANA `startTimezone`; it is stored and returned as UTC. The local start date
must match the event date. Both fields must be set or cleared together and may
be null, in which case timed reminders cannot be scheduled.
`PATCH /events/:id` updates these fields.
Set `createAnnouncement: true` on creation to atomically create an editable
draft, prefilled from the event's title, description, date and location. This
also requires `announcements:write`. Creation returns
`data: { event, announcement }`, with `announcement: null` if not requested.
The event image is not copied into the draft.

Administrators with `announcements:write` can `GET /announcements/drafts`,
`POST /announcements`, `PATCH /announcements/:id`, and
`POST /announcements/:id/publish`. Creation requires `title` and `body`, and
accepts optional `date`, `location`, `imageUrl`, and `imageAlt`; optional
fields may be cleared with null. Drafts are not included in the public list.
Only drafts can be edited or published. The seed creates the two write scopes
but does not grant them; grant them to authorized administrator profiles.

`POST /uploads/images` accepts multipart field `file` from administrators
holding either write scope, and returns `data: { url }`. It accepts JPEG, PNG,
and WebP files up to 5 MiB and re-encodes them without metadata. This service
does not upload arbitrary files. Configure `IMAGE_STORAGE_PROVIDER` to `s3`,
`r2`, or `cloudinary` and the corresponding settings in `.env.example`.
For S3, supply bucket, region, access key, secret key and an HTTPS public base
URL. For R2, supply bucket, HTTPS endpoint, access key, secret key and HTTPS
public base URL. For Cloudinary, supply cloud name, API key and API secret.
The bucket/CDN must already be configured for public reads; no resources are
provisioned. Uploaded image URLs are publicly accessible immediately, including
images attached to drafts. Without configuration, uploads return 503.

## Document uploads

Use `new DocumentUploadInterceptor().createInterceptor(fieldName, mimeTypes,
message, maxBytes)` with `@UseInterceptors()` on an upload endpoint. Files are
buffered in memory; `maxBytes` is optional and defaults to no size limit. MIME
types come from the client and do not verify file contents.

## Database services

`DatabaseModule` provides `PrismaService` globally. A service can extend
`CrudService<PrismaService['user']>` and pass `prisma.user` to `super()` in its
constructor. The CRUD methods accept Prisma model arguments and preserve
`select`/`include` result types.

```ts
@Injectable()
class UsersService extends CrudService<PrismaService['user']> {
  constructor(prisma: PrismaService) {
    super(prisma.user);
  }
}
```

`paginate(query, { type: 'page', page, pageSize })` returns `data`, `total`,
`page`, `pageSize`, and `totalPages`. Pages start at 1; the default page size is 20. The count and data are separate queries and may differ during concurrent
writes.

For cursor pagination, pass `{ type: 'cursor', pageSize, cursor, getCursor }`.
The query must specify a stable, unique `orderBy`; `getCursor` maps the last
returned item to a Prisma unique cursor. The result contains `data`,
`hasNextPage`, and `nextCursor`. Select the fields needed by `getCursor`.
Pagination controls (`skip`, `take`, `cursor`, and `distinct`) are not allowed in
the query itself.

```sh
pnpm run build
pnpm test
pnpm run test:types
pnpm run test:e2e
```
