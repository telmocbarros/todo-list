# Roadmap

Where the app is going, in dependency order. Today it is a single-user CRUD API for todos, labels and priorities, with no accounts: anything that can reach the URL owns all the data.

Phases are ordered because they depend on each other, not by preference. Auth comes first because nothing else can be scoped to a person without it, email verification and password reset follow because accounts are not usable without them, and ownership scoping comes next because it changes every query in the app.

Each phase follows the workflow in `CLAUDE.md`: failing tests first, then the implementation, with the generated migration committed alongside the code.

## Decisions

| Topic | Decision |
| --- | --- |
| Authentication | Password + server-side session in a cookie, so sessions can be revoked |
| Session lifetime | 7 days idle timeout, 30 days absolute cap |
| CSRF | An origin check on writes (`Sec-Fetch-Site`, `Origin`), not tokens |
| Rate limiting | Per IP; our own sliding window log or the plugin, behind `RATE_LIMITER` |
| Password hashing | argon2id, with a startup smoke test because it is a native module |
| Email | A free-tier provider over SMTP behind an `IEmailSender` interface; the console in development and tests |
| Duplicate signup | One generic message for a taken email or username |
| Input handling | Controllers validate shape and size (limits in `src/input.ts`); services normalize to Unicode NFC and trim; text is stored as sent and escaped where it is used |
| History view | Completed todos leave the active list; `completed_at` records when, and survives reopening |
| Auditing | A separate `todo_events` trail, kept apart from the history view |
| Date handling | The API stores and returns UTC; the client formats using the user's settings |
| Frontend | A web UI comes later; the API is built so it can serve one |

---

## Phase 1 — Users and session auth

Accounts, so there is someone to own data.

**Schema**

- [x] `users`: `id`, `email`, `username`, `first_name`, `last_name`, `password_hash`, `created_at`, `updated_at`.
- [x] `sessions`: `id`, `user_id` (cascade delete), `created_at`, `expires_at`. The `id` is a SHA-256 hash of the cookie token, so a leaked database cannot be used to sign in.
- [x] `email` and `username` are unique case-insensitively, using the same `uniqueIndex(...).on(sql\`lower(...)\`)` pattern as label names in `src/db/schema.ts`.

**Endpoints**

- [x] `POST /auth/signup` — creates the account but does not sign in; the client logs in next. This leaves room for phase 2 to require email verification first.
- [x] `POST /auth/login`
- [x] `POST /auth/logout`
- [x] `GET /me` — the signed-in user. `/me` rather than `/users/:id` because the client does not know its own id before it has asked, and an id in the URL invites probing other people's. A `GET /users/:id` only becomes meaningful if users can ever look each other up.

**Work**

- [x] `src/users/`: model, DTO, repository (interface and implementation in one file) and service with `signup` and `get`.
- [x] `src/users/` controller: the signup and `GET /me` routes.
- [x] `src/auth/` session repository, auth service (`login`, `authenticate`, `logout`) and its controller.
- [x] Session timeouts: 7 days idle, sliding forward with use (rewritten at most once an hour), and a 30-day absolute cap from sign-in that no amount of activity extends.
- [x] Hash passwords with argon2id, using a Rust-backed package that ships prebuilt binaries so no C++ toolchain is needed at install time. `password_hash` never leaves the service: it returns a `TPublicUser`.
- [x] A test that hashes and verifies one password, so a binary that cannot load fails in CI rather than at a user's first signup. This is the lesson from `better-sqlite3`, which imported fine here and then hung on opening a database.
- [x] Signup request validation in the controller schema: email format and maximum length (254), username length (3 to 32) and allowed characters, first and last name maximum length (100), password between 12 and 128 characters. The upper bound matters: without it, a huge password makes argon2 burn server memory and CPU. Names are already normalized to Unicode NFC in the service.
- [ ] Build the Docker image for the architecture it will run on; a native binary built for arm64 will not load on an x64 host.
- [x] Session cookie via `@fastify/cookie`, with `HttpOnly`, `Secure` and `SameSite=Lax` set.
- [x] A `requireUser` hook that loads the session and puts the user on the request. Controllers read it with `currentUser(req)` and pass the id to services.
- [x] Add `UnauthorizedError` (401) to `src/errors.ts` and to the `statusByError` table in `src/app.ts`.
- [x] `ForbiddenError` (403), first used by the CSRF check.
- [x] CSRF protection, as a second layer under `SameSite=Lax` cookies and JSON-only bodies: writes the browser marks as cross-site (`Sec-Fetch-Site`, or a foreign `Origin` on older browsers) get 403. Clients sending neither header, such as curl, are allowed. `ALLOWED_ORIGINS` lets a UI on another origin through.
- [x] Rate limits per IP: login 10 per 15 minutes, signup 5 per hour. 429 with `Retry-After`, checked before the body is parsed or a password is hashed.
- [x] Our own sliding-window limiter next to `@fastify/rate-limit`, chosen by `RATE_LIMITER` (`plugin` by default). Brought forward from phase 7 because login needed a limit; the same tests run against both.
- [x] Login does the same work whether or not the account exists: when no user is found it still verifies the password against a fixed dummy hash, and every failure returns one generic "invalid email or password". Without this, an unknown email answers in about 1 ms and a wrong password in about 15 ms, which tells an attacker which emails are registered.
- [x] Known gap until phase 2: a duplicate signup returns before hashing the password, so it is faster than a real signup. Phase 2 closed it: signup always hashes and answers identically.

**Tests** — API tests act as a signed-in user through `signUpAndLogIn` and `as` in `src/test/auth.ts`; repository and service tests create users directly with `createTestUser` in `src/test/users.ts`.

---

## Phase 2 — Email: verification and password reset

Sending email, and the two flows that depend on it. It also closes the account-enumeration gap left by phase 1, where a duplicate signup answers differently from (and faster than) a real one.

**Schema**

- [x] `email_verified_at` on `users`, nullable.
- [x] `email_tokens`: `id`, `user_id` (cascade delete), `type` (`verify` or `reset`), `token_hash`, `expires_at`, `used_at`, `created_at`. Only a SHA-256 hash of the token is stored, so a leaked database does not leak working links. Tokens are 32 random bytes, URL-safe.
- [x] Periodically delete used and expired tokens, so the table does not grow forever. Runs in-process at startup and then hourly; with several app instances each runs it, which is harmless (a plain `DELETE`).

**Sending**

- [x] `IEmailSender` interface (recipient, subject, text body), with the implementation in the same file. A console implementation is the default for development and tests, so nothing is sent by accident. An SMTP implementation uses `nodemailer`, configured through `SMTP_*` environment variables in `src/config.ts`.
- [ ] The provider is a free tier (Resend or Brevo, both speak SMTP), so switching provider is configuration. Locally, Mailpit catches mail. Production sending needs a domain with SPF, DKIM and DMARC records; use port 587 or 465, since port 25 is blocked by most hosts.
- [x] Tests assert on what would have been sent, with no network (`TestMailbox` in `src/test/mailbox.ts`).
- [x] Emails are handed over without waiting for delivery (`sendInBackground`), so response times do not reveal whether an email went out.

**Endpoints**

- [x] Signup always responds the same way (202), whether or not the email already has an account. The real outcome goes to the inbox: a verification link for a new address, a "someone tried to sign up with your email" notice for an existing one, a "choose another username" notice for a taken username.
- [x] `POST /auth/verify-email` with a token, and `POST /auth/resend-verification`, limited to 3 per hour per IP.
- [x] `POST /auth/forgot-password` always answers 202 with the same body, limited to 3 per hour per IP. `POST /auth/reset-password` takes a token and a new password.
- [x] A password reset invalidates every session of that user, and marks an unverified email verified (the link proves the address).
- [x] Tokens are single use. Verification links expire after 24 hours, reset links after 1 hour.
- [ ] Limit emails per address as well as per IP, so someone with many IPs cannot flood one inbox with reset or verification emails.

**Decision** — an unverified user cannot log in. With the right password, login answers 403 "Email not verified", so a real user knows what to do; with a wrong one it gives the usual generic 401, so the 403 reveals nothing to someone without the password.

**Risk** — these endpoints send mail, so they are an abuse target. They need rate limiting before they ship: add them to `RATE_LIMITS` in `src/rate-limit/rate-limit.ts`, which both limiters already read.

---

## Phase 3 — Ownership scoping

The riskiest phase: it touches every query. Done: each user's todos and labels are their own.

**Schema**

- [x] `user_id` on `todos` and `labels`, referencing `users.id` with cascade delete. Deleting a user deletes their todos, labels and sessions, and nothing else.
- [x] `labels_name_unique` became `labels_user_name_unique` on `(user_id, lower(name))`, so label names are unique per user instead of globally.

**Work**

- [x] Every repository method takes the owner: `findAll(userId)`, `findById(userId, id)`, `save(userId, …)`, `delete(userId, id)`, `findByName(userId, name)`, `removeLabel(userId, labelId)`. Saving an id that belongs to another user changes nothing and throws. The owner stays inside the repository: models and API responses carry no `userId`.
- [x] The **controller** resolves the user — the auth hook turns the session cookie into a user, and the controller reads its id and passes it to the service as a plain `userId: string`. Services take an owner id as an argument and know nothing about requests, cookies or sessions; they must not import Fastify types.
- [x] Every todo and label route requires a session, checked as `onRequest` so an anonymous caller gets 401 before any body validation. `/priorities` stays public.
- [x] Another user's todo returns **404, not 403**, so the API does not reveal which ids exist.
- [x] A cross-user isolation test suite (`src/app.ownership.test.ts`): user A cannot read, update, delete, or attach labels belonging to user B.

**Migration** — `0003` is hand-written. drizzle-kit generated `ALTER TABLE … ADD user_id NOT NULL REFERENCES users(id)`, which fails on any table that has rows and dropped `ON DELETE CASCADE`. SQLite cannot add a `NOT NULL` foreign key in place, so the migration rebuilds the three tables, discarding existing todos and labels (nothing was deployed; the local database was empty). Later changes that touch populated tables must copy rows across instead, and every generated migration needs reading before it is committed.

---

## Phase 4 — History of previously completed tasks

Completing a todo moves it out of the active list into a history you can look back on.

**Schema**

- [x] Add `completed_at`, a nullable timestamp, alongside the existing `completed` boolean. The boolean is the current state; the timestamp records when the todo was last completed. Todos already completed were backfilled from `updated_at`.

The two are deliberately not the same thing. Completing a todo sets `completed_at`, and **reopening it does not clear that timestamp** — a todo that was finished once stays in the history of previously completed tasks. Clearing it is a separate, explicit action.

**Endpoints**

- [x] `GET /todos` returns only active todos (`completed = false`).
- [x] `GET /todos/history` returns everything with a `completed_at`, newest first, as `{ items, nextCursor }`. `?limit=` (1–100, default 20) and `?cursor=` (the previous page's opaque `nextCursor`).
- [x] Reopening (`PATCH { completed: false }`) returns a todo to the active list and leaves `completed_at` intact, so a reopened todo appears in both lists.
- [x] Clearing the history mark is deliberate: `PATCH { completedAt: null }`, never a side effect of reopening. It is refused (400) while the todo is completed, so a completed todo always has a `completed_at`. Completing an already completed todo keeps the first stamp; completing a reopened one stamps it anew.

**Work**

- [x] `ITodoRepository.findAll()` becomes `findMany(userId, query)`, where `query` is `{ status: 'active' }` or `{ status: 'history', limit, after? }`. No `sort` option yet: each list has one fixed order, so it would be unused.
- [x] Cursor pagination keyed on `(completed_at, id)`, served by the index `todos_user_history_idx` on `(user_id, completed_at, id)`. History is the first list that grows without bound. The active list stays unpaginated for now.

---

## Phase 5 — Per-user settings

**Schema**

- [x] `user_settings` (one row per user, cascade delete): `language` (BCP 47, such as `en` or `pt-PT`), `time_zone` (IANA, such as `Europe/Lisbon`), `date_format`, `time_format` (12h or 24h). Defaults: `en`, `UTC`, `YYYY-MM-DD`, `24h`.
  - Decision: the row is created on a user's first change, not at signup; until then the defaults in `settings.model.ts` apply. This avoids a second write in signup (which is not transactional across repositories) and a backfill for existing users. The trade-off: changing a default also changes it for users who never chose.

**Endpoints**

- [x] `GET /me/settings`
- [x] `PATCH /me/settings` (partial; returns all settings)

**Work**

- [x] Validate `language` against a supported list (`en`, `pt-PT`), and keep `date_format` and `time_format` as enums rather than free-form format strings.
- [x] Validate `time_zone` with `Intl.DateTimeFormat`, storing the canonical spelling and refusing bare offsets such as `+01:00` (they ignore daylight saving). Not `Intl.supportedValuesOf('timeZone')`: it omits `UTC` and lags renames such as `Europe/Kyiv`.
- [x] The API keeps storing and returning UTC, which it already does. The UI formats using these settings.
- [x] Every error response carries a stable machine-readable code such as `todo.not_found`, plus parameters, with the English messages in `src/errors.ts`.
- [x] Translate error messages at the HTTP boundary, from `Accept-Language`: `src/i18n.ts` has the Portuguese (`pt-PT`) messages, typed so a new error code does not compile until it is translated. Answers carry `Content-Language` and `Vary: Accept-Language`; the `code` and `params` never change.
  - Decided against reading the user's saved `language` setting: it costs a settings lookup on every failed request, and a UI can send the setting as `Accept-Language` itself. Revisit if a client cannot.
  - Not translated: Fastify's own validation messages (`request.invalid`, `request.too_large`, `request.unsupported_media_type`), which describe the exact fault in English. Clients should show their own text for those codes, or for any code, since the code is the contract.

---

## Phase 6 — Audit trail

Separate from the history view. History is what the user reads; this is for auditing what happened.

**Schema**

- [x] `todo_events`: `id`, `todo_id`, `user_id`, `type`, `payload` (JSON), `created_at`. Types: `created`, `updated`, `completed`, `reopened`, `deleted`.
- [x] Deliberately **no** cascading foreign key on `todo_id`, so events outlive the todo they describe. Keep a snapshot in `payload`.
  - No foreign key on `user_id` either: the trail is kept after an account is deleted, for auditing. When account deletion is built, decide how long to keep it and whether to anonymize the snapshots, which hold personal data.

**Work**

- [x] Write events in the service layer, since recording them is a business rule, never in the controller or the repository.
  - Decision: the service layer decides what to record, and `TodoRepository` stores the event in the same transaction as the change, so neither can be saved without the other.
  - One event per change (`completed` or `reopened` wins over `updated`); an update that changes nothing records none.
- [x] An injected audit service, so `TodoService` does not grow to hold this.
- [x] `GET /todos/:id/events`, user-scoped like everything else. Oldest first, paged as `{ items, nextCursor }` with `?limit=` and `?cursor=` like the history, and still readable after the todo is deleted.
- [x] Deleting a label records an `updated` event on every todo that loses it, through a rudimentary outbox.
  - The deletion and an `outbox` message are saved in one transaction. A worker, run at startup and every 5 seconds, takes each message and in its own transaction detaches the label, stores the events and removes the message. A failed message is logged and retried.
  - `todo_labels.label_id` is therefore no longer a foreign key; reads join `labels`, so a deleted label is never shown.
  - The events are dated at the deletion, but snapshot the todo as it is when the worker runs. The todo's `updatedAt` is left as it was.

---

## Phase 7 — Infrastructure

Not features, but the difference between code that works and an app that can be run daily.

- [x] Simultaneous writes on a file database failed with `database is locked` (19 of 20 saves at once). The client now runs one statement or transaction at a time (`src/db/serialize.ts`), which costs little because SQLite has one writer and the driver runs statements synchronously.
- [x] Linter and formatter: Biome, with `npm run lint` and `npm run format`.
- [x] CI (GitHub Actions) running typecheck, lint, tests, build and a check that no migration is missing, on pushes to `main` and pull requests, on Node 22 and 24. It has not run yet: it starts with the first push.
- [x] `GET /health` for liveness.
- [x] `GET /ready` for readiness: pings the database and answers 503 if it fails or takes over 2 seconds. Use `/health` for liveness and `/ready` for readiness in the Dockerfile and any orchestrator, so a database problem takes the instance out of rotation without restarting it.
- [x] Security headers and CORS with an explicit origin allowlist for the future UI.
  - `@fastify/helmet` and `@fastify/cors`; the CORS allowlist is `ALLOWED_ORIGINS`, the same list the CSRF check uses, so an origin is trusted for both or neither. Responses also get `Cache-Control: no-store`.
  - Limit: sessions are `SameSite=Lax` cookies, so the UI must be on the same site as the API. A UI on an unrelated domain would need `SameSite=None`, which removes the second layer of CSRF protection; decide that when the UI is built.
- [x] Our own rate limiter next to the plugin, chosen by a config flag: done in phase 1, as a sliding window log. In-memory state is fine because the app runs as a single instance anyway, which SQLite's single writer already requires.
- [x] A global rate limit across all routes, beyond the login and signup limits: 600 requests a minute per IP, unknown routes included, with both limiter implementations. `/health` and `/ready` are exempt, so probes always answer. Requests that also have a limit of their own count toward both.
  - It is a blunt cap on what one client can cost, not fairness between clients: many users behind one IP (an office, a proxy without `TRUST_PROXY`) share it. Change `OVERALL_RATE_LIMIT` in `src/rate-limit/rate-limit.ts` if real traffic needs more.
- [x] A multi-stage `Dockerfile`: non-root user, `/data` volume, `DATABASE_PATH` pointing into it, `migrations/` copied in, and a `.dockerignore` excluding `node_modules`, `dist` and `data`.
  - Based on `node:22-bookworm-slim` (glibc) because the libSQL and argon2 native modules ship prebuilt binaries for it. The build leaves test files out of `dist/` (`tsconfig.build.json`). Checked by building and running it: non-root, `/ready` healthy, data kept across a restart, stops in about a second.
  - CI builds it too: a `docker` job runs `scripts/docker-smoke.sh` (build, `/ready`, non-root, database file kept across a restart, quick stop). It passes locally; like the rest of CI it has not run on GitHub yet.
- [ ] Backups streaming the SQLite file to object storage, so losing the volume is not losing the data.
  - Postponed on cost: continuous backups keep growing in storage, and the bill with them. Until then the only copy is the `/data` volume, so keep the host's own volume snapshots on if it offers them.
  - When it is picked up: Litestream as a sidecar (seconds of data loss, no application code), opt-in through environment variables, with a retention limit so storage stays bounded, and a restore test against a local MinIO. The alternative is an hourly `VACUUM INTO` upload from the app, which stores less but can lose up to an hour.
- [x] API docs from the route schemas, which already exist, so this is nearly free: `GET /openapi.json`.
  - Only the document, no UI. Serving Swagger UI means a looser policy on its own route (see `src/security.ts`).
  - Routes have request schemas but few response schemas or summaries, so the document describes inputs better than outputs.

---

## Later

Not committed to, in rough order of appeal: recurring todos, subtasks and checklists, reminders and notifications, full-text search, manual ordering, attachments, sharing and collaboration, a trash with retention, bulk operations, import and export, the web UI itself, and a move to Postgres if the app outgrows SQLite's single writer.
