# Docket — Legal Matter Workspace & Document Signing

Take-home assignment for Amanet: a matter-management platform for a law firm (fictional **Vale & Hart LLP**).
The firm Administrator manages matters, clients and documents; external clients upload and sign documents through secure links, without accounts.

> **Status:** in development. Done: **M0** foundation · **M1** database schema, integrity rules and seed data ·
> **M2** admin authentication, application shell, dashboard, clients, matters, tasks and internal notes.
> Next: documents (M3) and the signing / upload workflows.

## Stack

- Next.js (App Router) + TypeScript
- Tailwind CSS + customised shadcn/ui (Radix), Lucide icons
- PostgreSQL 17 + Prisma 7 (pg driver adapter)
- Own admin session auth (Argon2id, hashed opaque sessions, Origin-checked mutations)
- TanStack Query (client data), React Hook Form + Zod (forms and API validation, shared schemas)
- Private Supabase Storage with short-lived signed URLs _(M6)_
- react-pdf, signature_pad, pdf-lib _(M6–M9)_
- Email outbox with console / Resend providers _(M7)_
- Vitest, Playwright, GitHub Actions, Vercel

## Getting started

Requirements: Node.js 24+, npm, Docker Desktop.

```bash
npm ci                      # also generates the Prisma client
cp .env.example .env.local  # then set SEED_ADMIN_PASSWORD and APP_ENCRYPTION_KEY
npm run db:up               # PostgreSQL 17 on localhost:5433 (docket_dev + docket_test)
npm run db:migrate          # apply migrations
npm run db:seed             # fictional data (re-runnable)
npm run dev
```

Open http://localhost:3000 and sign in with the seeded administrator:

- **Email:** `eleanor.vance@valehart.example` (or your `SEED_ADMIN_EMAIL`)
- **Password:** the `SEED_ADMIN_PASSWORD` you put in `.env.local`

There is no public registration: Docket has one firm administrator. In development, the design token reference is
at `/design-preview`.

`docket_test` is created by `docker/postgres-init` only when the `docket-pg` volume is first initialised. If the
volume already existed without it, create it once with
`docker compose exec postgres createdb -U docket docket_test`.

### Hosted database (Supabase)

Local development always uses Docker PostgreSQL and needs no Supabase credentials (neither does CI). The hosted
database is Supabase PostgreSQL, still managed by Prisma migrations:

| Variable          | Supabase connection                                    | Used by                                 |
| ----------------- | ------------------------------------------------------ | --------------------------------------- |
| `DATABASE_URL`    | Transaction pooler, `…pooler.supabase.com:6543`        | The running app (Vercel)                |
| `DIRECT_URL`      | Session pooler, `…pooler.supabase.com:5432`            | `prisma migrate` (`prisma.config.ts`)   |
| `DATABASE_SSL_CA` | Supabase root CA certificate (PEM, from the dashboard) | TLS verification of runtime connections |

Why these choices (checked against this project's versions, Prisma 7.10 with `@prisma/adapter-pg` / `pg` 8.23):

- **Runtime through the transaction pooler.** Queries go through node-postgres, not Prisma's Rust engine, so
  Prisma's `pgbouncer=true` flag does not apply and is not needed. Every multi-statement change runs inside one
  transaction (including the transaction-local `set_config` proofs), which a transaction pooler supports.
- **Migrations through the session pooler.** Migrations need a session connection, never the transaction pooler
  (`prisma.config.ts` refuses that combination). The direct host `db.<ref>.supabase.co` only has an IPv6 address and
  is unreachable from IPv4-only networks (including this development machine), so the session pooler is used.
- **Verified TLS.** Supabase certificates are issued by Supabase's own root CA, which Node does not trust by default,
  and `pg` 8 treats `sslmode=require` as full verification, so a plain `?sslmode=require` URL fails. With
  `DATABASE_SSL_CA` set, the app always uses TLS and verifies the server against that CA (`src/server/db-config.ts`).

Supabase values live in a separate, git-ignored `.env.supabase` (template in `.env.example`); `.env.local` stays
pointed at Docker. The `db:supabase:*` scripts load only that file, so local values can never mix in:

```bash
npm run db:supabase:check    # read-only: connects with both URLs, prints host, version, TLS, migration count
npm run db:supabase:status   # read-only: prisma migrate status against Supabase
npm run db:supabase:migrate  # applies the migrations (prisma migrate deploy) — a deliberate, manual step
```

On Vercel, set `DATABASE_URL` (transaction pooler) and `DATABASE_SSL_CA`; `DIRECT_URL` is only needed where
migrations run. Never seed the hosted database with `db:seed` unless that is intended.

## Scripts

| Script                     | Purpose                                                  |
| -------------------------- | -------------------------------------------------------- |
| `npm run dev`              | Development server                                       |
| `npm run build`            | Production build                                         |
| `npm run lint`             | ESLint                                                   |
| `npm run format:check`     | Prettier check (`npm run format` to fix)                 |
| `npm run typecheck`        | Generate Next.js route types and run `tsc`               |
| `npm test`                 | Unit tests (Vitest)                                      |
| `npm run test:integration` | PostgreSQL integration tests against `TEST_DATABASE_URL` |
| `npm run test:e2e`         | Playwright browser tests (run `npm run build` first)     |
| `npm run db:up`            | Start local PostgreSQL (Docker)                          |
| `npm run db:migrate`       | Apply migrations (`prisma migrate deploy`)               |
| `npm run db:seed`          | Seed fictional data                                      |
| `npm run db:check`         | Read-only connectivity check of the configured database  |

## Project structure

```
design/            Approved Stitch designs (reference only) + DESIGN_DECISIONS.md, DESIGN_COVERAGE.md
prisma/            schema.prisma, migrations/ (incl. integrity SQL), seed.ts
src/app/           Routes: (app)/ authenticated workspace, login/, api/ route handlers, proxy.ts
src/components/    ui/ (shadcn primitives, Docket-styled) · app/ (shell, shared) · views/ (screens)
src/server/        db, auth, domain (pure state machines), services (transactions), storage, pdf, email
src/lib/           Shared by server and browser: Zod schemas, domain labels, dates, API client, queries
tests/             unit/ · integration/ (PostgreSQL) · e2e/
```

Route handlers stay thin: authenticate, validate, call a service. Services own transactions and write audit events.

## Architecture (M2)

- **Route handlers** (`src/app/api`) are thin: they authenticate, validate input with the shared Zod schemas
  (`src/lib/validation.ts`) and call a service. Errors become JSON `{ error: { message, code, fieldErrors } }` with
  the right status (401, 403, 404, 409, 415, 422, 429).
- **Services** (`src/server/services`) own the business rules and transactions. A change and its activity event are
  written in the same transaction; rows that must not change concurrently are locked (`SELECT … FOR UPDATE`).
- **Pages** are small server components inside an authenticated layout; the screens (`src/components/views`) load
  data through the same JSON API with TanStack Query, so there is one data path with one set of checks. Lists keep
  search, filters, sort and page in the URL; search, filtering and pagination run in SQL.

## Authentication and security

- **Passwords:** Argon2id. Unknown emails cost the same verification work and get the same message as a wrong
  password, so responses do not reveal which accounts exist.
- **Sessions:** a 256-bit random token in an `HttpOnly`, `SameSite=Lax` cookie (`__Host-` prefixed and `Secure` in
  production). Only its SHA-256 is stored in `admin_sessions`. Sessions end after 12 hours idle or 7 days in any
  case; every login creates a new session and revokes the one presented (rotation); logout revokes it on the
  server and clears the cookie, so a copied cookie stops working.
- **Every request is checked in the database.** The authenticated layout validates the session for each page, and
  every admin API route validates it again on its own. `src/proxy.ts` only redirects visitors with no cookie at
  all; it is a convenience, not the security boundary.
- **CSRF:** state-changing requests must carry this site's `Origin` (or `Sec-Fetch-Site: same-origin`) and a JSON
  body; together with `SameSite=Lax` this blocks cross-site form posts and fetches, including login CSRF.
- **Login throttling:** after 5 failed attempts for an email (or 25 from one IP) within 15 minutes, sign-in is
  refused with `429` until the window passes or a login succeeds. Attempts are stored in `login_attempts` as hashed
  keys only, so the limit holds across server instances.
- **Data exposure:** responses use explicit field selections; password hashes, session hashes and tokens are never
  returned (the integration tests assert this on every response). Internal notes are served only by authenticated
  admin routes.

## Data integrity

The database enforces the core rules itself, so a bug in application code cannot break them (the exceptions are
listed under "Still enforced by services" below):

- **Matter boundaries** — composite foreign keys carry `matter_id`, so versions, requests, upload sessions,
  signature requests and activity subjects can only reference records of the same matter.
- **One signer per PDF version** — a partial unique index allows one active-or-signed signature request per
  source version; a signed copy can never be signed again.
- **Immutable versions and append-only audit** — triggers reject `UPDATE`/`DELETE` on `document_versions` and
  `activity_events`. Every `SIGNED` version must be the output of exactly one signature request (checked at commit).
- **State machines** — triggers allow only the agreed transitions for signature requests, document requests and
  upload sessions; final states are frozen and rows cannot be deleted. A request is `SUBMITTED` exactly while one
  upload is `VALIDATING`, and it can only leave `SUBMITTED` with that upload's outcome written in the same
  transaction (`FINALIZED` → `NEEDS_REVIEW`; `REJECTED`/`EXPIRED` → back to its previous status), so an invalid
  file can never reach `NEEDS_REVIEW`.
- **Fixed request details** — after creation a signature request's document, source version, source hash, signer,
  field placement and message cannot change; its link expiry can only be extended. `source_sha256` and
  `signed_sha256` must equal the hashes of the actual source and signed versions.
- **Signing evidence** — a `SIGNED` request must record method, full name, consent text and time, signature and
  output hashes, IP and user agent, plus the credential used: a live (unrevoked, unconsumed, unexpired) `SIGN`
  token of that very request on an unexpired request (client), or a valid session belonging to the signing
  administrator (admin).
- **Claims and leases proven by the caller** — a signing service proves the claim it holds with
  `set_config('docket.signing_claim_id', …, true)`; an upload service proves its lease with
  `set_config('docket.upload_lease_owner', …, true)`. Claims can only be acquired when free or expired, renewed only
  by their holder (bounded to 5 minutes), and never changed by the commit itself. Signing, finalising, rejecting and
  renewing require the proof, and the claim or lease is re-checked at `COMMIT`. Cleanup can only expire an upload
  whose lease has lapsed. A finalised upload must produce a version written by that same transaction, under its
  reserved storage key, of the permitted kind (`CLIENT_UPLOAD` for client requests, `ORIGINAL` for firm uploads).
- **Tokens** — only SHA-256 hashes are stored; the hash, purpose, target and expiry are immutable; revocation and
  consumption are permanent; one live link per request. Client upload sessions can only be created and claimed with a
  live `UPLOAD` link (locked `FOR SHARE`), and the link is re-checked at `COMMIT`. Rejecting or expiring an upload
  remains possible after revocation.
- **Email outbox** — tokens can only be linked with their recorded purpose (never a download grant), and
  attachments must belong to the outbox row's matter.

**Still enforced by services, not the database:** which administrator is allowed to act (authentication and
authorisation), version numbers increasing without gaps, storage-side guarantees (create-only writes, stored-hash
verification, orphan cleanup — M6/M9), and the timing of when a claim is acquired. The database cannot know a
caller's identity beyond the claim, lease and session it proves.

**Operational notes for services:**

- **Lock order.** Updating an upload session locks the session row first (PostgreSQL does this before `BEFORE UPDATE`
  triggers), then its document request, then its token: _session → request → token_. Inserting a session: _request →
  token_. Signing: _signature request → token_. Finalisation as written today updates the request before the session
  (_request → session_), so it can deadlock with a concurrent claim or cleanup of the same session; PostgreSQL detects
  this and aborts one transaction (no integrity impact) — services should retry on deadlock (`40P01`).
- **Consuming links.** A link may only be consumed by the transaction that completes it. When signing, write the
  `SIGNED` transition first and consume the `SIGN` token afterwards — consuming it first is rejected, because the
  transition requires an unconsumed link. When finalising an upload, the `UPLOAD` token may be consumed anywhere in
  the finalising transaction (only the commit-time check applies). A link consumed by any other transaction is rejected.
- **One proof per transaction:** a transaction can hold one signing claim and one upload lease proof at a time.
- **Same-transaction checks** compare a row's `xmin` with the current transaction id. Writes made inside a savepoint
  carry a sub-transaction id and are rejected (fail-safe); Prisma interactive transactions do not use savepoints.
- **Database role.** Every rule assumes the application does not connect as a superuser or table owner, which could
  disable triggers. Production should use a separate, non-owner application role (migrations run as the owner).

Rules Prisma cannot express (CHECK constraints and triggers) are in the SQL of the migrations in `prisma/migrations`
and are exercised by the integration tests in `tests/integration`. (The initial migration's header says every rule is
covered by tests; that line predates the review and is left untouched because the migration has already been applied
— a few defence-in-depth checks are only reachable with triggers disabled and are tested that way.) Future migrations
must be created with `prisma migrate dev --create-only` and reviewed before applying; never edit an applied migration.

## Design

All UI follows the approved designs in [`design/`](design/) and the rules in
[`design/DESIGN_DECISIONS.md`](design/DESIGN_DECISIONS.md). Times are stored in UTC and shown in Pristina (Kosovo) local time; the IANA zone identifier for Kosovo is `Europe/Belgrade` (there is no `Europe/Pristina` entry).

## Testing

- **Unit** (`npm test`): schemas, date handling, session token and cookie helpers, safe redirects, activity wording.
- **Integration** (`npm run test:integration`): the M1 integrity rules, plus the M2 route handlers called with real
  `Request` objects against `docket_test` — login, rotation, expiry, revocation, logout, rate limiting, CSRF/Origin
  checks, clients, matters (including concurrent reference numbers), tasks, notes, activity, dashboard and search.
- **End-to-end** (`npm run build && npm run test:e2e`): Playwright drives the production build in Chrome through
  sign-in, dashboard, creating a client and a matter, tasks, notes, search and filters, sign-out (the old session is
  then rejected), and a phone-sized layout. It resets and seeds `docket_test` itself; `docket_dev` is never touched.

## Decisions and limitations

- **One administrator, no registration.** Client accounts are out of scope; clients will act through secure links.
- **Archive, never delete.** Archived matters are read-only and hidden from default lists; restoring is possible.
  A client can be archived only once none of its matters are active, and archived clients cannot get new matters.
- **A matter's client is fixed** after it is opened (signature requests will be bound to it).
- **Matter references** (`MAT-YYYY-NNN`) are assigned by the server from a per-year counter inside the creation
  transaction; concurrent creations get distinct, consecutive numbers.
- **Activity is per matter.** Matter, task and note changes appear in the timeline (`TASK_UPDATED` and
  `NOTE_UPDATED` were added by two additive migrations). Client edits are not in the timeline, because every
  activity event belongs to a matter by design.
- **Tasks have no priority of their own;** priority is set on the matter, as in the approved design.
- **Search** uses case-insensitive `ILIKE` on indexed tables, which is ample for a single firm; a trigram index
  would be the next step for much larger data.
- **Login throttling** checks and then records attempts, so a burst of simultaneous requests can exceed the limit by
  a few attempts; the client IP is taken from `X-Forwarded-For` as set by the hosting proxy.
- **Documents and Notifications** are shown as "Soon" until M3 and M6; there are no placeholder links.
