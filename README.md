# Docket — Legal Matter Workspace & Document Signing

Take-home assignment for Amanet: a matter-management platform for a law firm (fictional **Vale & Hart LLP**).
The firm Administrator manages matters, clients and documents; external clients upload and sign documents through secure links, without accounts.

> **Status:** in development. Done: **M0** foundation, **M1** database schema, integrity rules, seed data and PostgreSQL integration tests.

## Stack

- Next.js (App Router) + TypeScript
- Tailwind CSS + customised shadcn/ui (Radix), Lucide icons
- PostgreSQL 17 + Prisma 7 (pg driver adapter)
- Own admin session auth (Argon2id, hashed opaque sessions) _(M2)_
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

Open http://localhost:3000. In development, the design token reference is at `/design-preview`.

`docket_test` is created by `docker/postgres-init` only when the `docket-pg` volume is first initialised. If the
volume already existed without it, create it once with
`docker compose exec postgres createdb -U docket docket_test`.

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
| `npm run db:up`            | Start local PostgreSQL (Docker)                          |
| `npm run db:migrate`       | Apply migrations (`prisma migrate deploy`)               |
| `npm run db:seed`          | Seed fictional data                                      |

## Project structure

```
design/            Approved Stitch designs (reference only) + DESIGN_DECISIONS.md, DESIGN_COVERAGE.md
prisma/            schema.prisma, migrations/ (incl. integrity SQL), seed.ts
src/app/           Routes: (admin) app, (public) token pages, api/ route handlers
src/components/    ui/ (shadcn primitives, Docket-styled) · app/ (shared app components)
src/server/        db, auth, domain (pure state machines), services (transactions), storage, pdf, email
src/lib/           Shared helpers (formatting, utils)
tests/             unit/ · integration/ (PostgreSQL) · e2e/
```

Route handlers stay thin: authenticate, validate, call a service. Services own transactions and write audit events.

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

## Decisions and limitations

To be completed as the implementation progresses.
