# Docket — Legal Matter Workspace & Document Signing

Docket is a matter-management workspace for a fictional law firm, **Vale & Hart LLP**, built as the Amanet full-stack
take-home. The firm's administrator runs matters, clients, tasks, notes and a private PDF library. External clients
upload requested documents and sign PDFs through secure, expiring email links, without creating an account.

**Live demo:** https://legal-matter-workspace.vercel.app

## Signing in to the demo

- **Email:** `eleanor.vance@valehart.example`
- **Password:** sent with the submission email (it is deliberately not stored in this repository).

The demo runs with `DEMO_MODE=true`. Every email the app sends (requests, signing invitations, reminders, signed
copies) appears under **Email log** in the sidebar, with an **Open client link** button. Reviewers can act as the
client without an inbox. All names, matters and documents are fictional.

**Hosted demo data.** The hosted demo holds exactly five fictional client companies, one active matter each, in
different industries. Each matter has a primary agreement (a fictional PDF marked as test material on every page)
plus earlier working documents, tasks, notes and key dates. Two items are left open for reviewers to complete:

| Matter       | Company (fictional)                 | Primary document and state                                         |
| ------------ | ----------------------------------- | ------------------------------------------------------------------ |
| MAT-2026-017 | NovaTech Solutions LLC (software)   | Software Development Agreement (v2); client's signed NDA accepted  |
| MAT-2026-018 | Atlas Construction Group            | Construction Services Agreement (v2): **signature request open**   |
| MAT-2026-019 | Meridian Consulting Ltd.            | Consulting Services Agreement: v3 is the copy signed by the client |
| MAT-2026-020 | Vertex Commerce Ltd. (e-commerce)   | E-commerce Supplier Agreement (v2)                                 |
| MAT-2026-023 | HarborLine Logistics Ltd. (freight) | Freight and Logistics Services Agreement: v2 signed by the firm;   |
|              |                                     | **document request open** (cargo liability insurance certificate)  |

- **Pending signature (Atlas, MAT-2026-018):** **Email log → Open client link** on "Please sign: Construction
  Services Agreement", review both pages and sign in Daniel Brooks's box on page 2.
- **Pending upload (HarborLine, MAT-2026-023):** **Email log → Open client link** on "Document requested: Cargo
  liability insurance certificate", upload any PDF, then review it in the matter (**Accept** or **Request changes**).
- Meridian also shows a client upload ("Certificate of Incorporation") that was accepted and then signed by the
  firm; its request keeps the title it was created with, because request titles are part of the record.
- Both open items belong to companies with `.example` addresses and their links expire 14 days after they were
  sent (3 January 2027). After that, **Resend link** (signature) or **Send new link** (request) in the matter issues a new one.

The original seed matters (MAT-2026-001 to 014, four clients) and one accidental empty matter (MAT-2026-024) are
archived on the hosted demo and can be seen with the **Archived** switch on the Matters and Clients pages.

**Email.** Atlas and HarborLine have fictional `.example` addresses: email to them, and to the administrator's
`.example` address, is never sent, only recorded ("logged only" in the Email log). Meridian, NovaTech and Vertex use
test inboxes owned by the author, so that real delivery through Gmail SMTP can be verified; acting on those three
sends real email. The Email log always states which provider is active and shows every email with an **Open client
link** button, so no inbox is needed to act as the client.

**Local setup** (`npm run db:seed` and `npm run db:seed:workflows`) creates the original fictional sample data instead:
fourteen matters for four `.example` clients, with worked examples of every workflow (versions, a signature in
progress, client- and firm-signed documents, requests in every review state).

## Reviewer walkthrough (about 10 minutes)

1. **Dashboard.** Open matters, items needing review, signatures in progress, deadlines this week, upcoming dates
   and recent activity.
2. **Matters.** Search, filter (status, priority, practice area), sort, then open **MAT-2026-017**. Edit the matter
   (status, priority, key dates and deadlines), add a task, complete it, and add an internal note. Each change
   appears in the **Activity timeline**.
3. **Documents.** In the matter, use **Upload document** (any PDF), preview it, upload a new version and open the
   version history. **… → Edit details** renames or re-categorises a document; **… → Archive document** takes it out
   of the library (all versions kept, **Archived documents → Restore** brings it back). The sidebar **Documents** page and the top-bar search (`Ctrl K`) find documents across all
   matters.
4. **Client document request.** **Document requests → Request document**. Then **Email log → Open client link** and
   upload a PDF as the client. Back in the matter: **Review → Request changes** (the client gets a new link and your
   note), upload the correction from the new email, then **Accept**.
5. **Client signing.** On a document, **… → Request signature**: click the page where the signature goes, adjust the
   field, **Send**. From the email log, open the signing link: review the pages, **Continue to sign**, type or draw a
   signature, accept the consent and **Sign**. The matter shows **Sent → Viewed → Started → Signed** with times,
   the stamped PDF is stored as a new version, and **Evidence** shows signer, IP, browser and SHA-256 hashes.
6. **Admin signing.** On any unsigned document, including a client upload, use **… → Sign as Eleanor Vance**.
7. **Notifications.** The bell and the **Notifications** page show client uploads, signing links being opened and
   signatures, with a summary of pending actions (items to review, signatures in progress, overdue tasks).
8. **Secure links.** Reopen a used, replaced, revoked or cancelled link: each shows a clear explanation and no
   longer accepts actions.

## How the assignment maps to the app

| Requirement              | Where                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| Firm workspace           | Admin sign-in (Argon2id, server-side sessions), dashboard, sidebar                          |
| Matter management        | Matters list and detail: create, edit, archive/restore, status, priority, key dates         |
| Tasks & notes            | Matter detail: tasks (due dates, overdue, done) and internal notes                          |
| Search & filters         | Matters, clients and documents pages, plus global search over all three                     |
| Document library         | Upload, preview, download, immutable versions; rename, re-categorise, archive and restore   |
| Client document requests | Secure upload links; uploads become versions of the request's document                      |
| Document review          | Review dialog: accept or request changes; outstanding counts on the dashboard               |
| Matter activity          | Dated, append-only activity timeline per matter                                             |
| Admin signing            | "Sign as …" on any unsigned version, including client uploads                               |
| Client signing           | `/sign/<token>`: review, type/draw, consent, sign; no account                               |
| Email delivery           | Transactional outbox: invitations, reminders, changes requested, signed copy (PDF attached) |
| Signature progress       | Sent → Viewed → Started → Signed, with timestamps, in the matter and dashboard              |
| Notifications            | In-app bell and page; firm notice emails                                                    |
| Signed records           | Stamped PDF and certificate page as a new version, plus evidence row (hashes, IP, UA)       |
| Secure links             | Hashed tokens, 14-day expiry, revocation, single use, scoped to one action                  |
| Scope                    | One signer per PDF version (database index), no client accounts, no external signing        |

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- Tailwind CSS 4 + customised shadcn/ui (Radix), Lucide icons
- PostgreSQL 17 + Prisma 7 (pg driver adapter); integrity rules as SQL triggers and constraints
- Own admin session auth (Argon2id, hashed opaque sessions, Origin-checked mutations)
- TanStack Query, React Hook Form + Zod (shared schemas for forms and API validation)
- Private Supabase Storage with short-lived signed URLs (local-disk driver for development and tests)
- pdf-lib (validation and stamping), react-pdf (preview and field placement)
- Email outbox with console and Resend providers
- Vitest, Playwright, GitHub Actions, Vercel

## Getting started

Requirements: Node.js 24 (`.nvmrc`; production runs Node 24 too), npm, Docker Desktop.

```bash
npm ci                      # also generates the Prisma client
cp .env.example .env.local  # then set SEED_ADMIN_PASSWORD and APP_ENCRYPTION_KEY
npm run db:up               # PostgreSQL 17 on localhost:5433 (docket_dev + docket_test)
npm run db:migrate          # apply migrations
npm run db:seed             # fictional data (re-runnable)
npm run db:seed:workflows   # worked examples: versions, requests, signatures (re-runnable, additive)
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

On Vercel, set `DATABASE_URL` (transaction pooler) and `DATABASE_SSL_CA`. **`DIRECT_URL` is not needed on Vercel**:
the build only runs `prisma generate`, which reads the schema and never connects to a database, and migrations are
never run by the build — they are applied deliberately from a workstation with `npm run db:supabase:migrate`.
`prisma.config.ts` refuses every database command (`migrate`, `db`, `studio`) when only the transaction pooler is
configured, so a migration can never run through port 6543 by accident. Never seed the hosted database with
`db:seed` unless that is intended.

## Scripts

| Script                           | Purpose                                                     |
| -------------------------------- | ----------------------------------------------------------- |
| `npm run dev`                    | Development server                                          |
| `npm run build`                  | Production build                                            |
| `npm run lint`                   | ESLint                                                      |
| `npm run format:check`           | Prettier check (`npm run format` to fix)                    |
| `npm run typecheck`              | Generate Next.js route types and run `tsc`                  |
| `npm test`                       | Unit tests (Vitest)                                         |
| `npm run test:integration`       | PostgreSQL integration tests against `TEST_DATABASE_URL`    |
| `npm run test:e2e`               | Playwright browser tests (run `npm run build` first)        |
| `npm run db:up`                  | Start local PostgreSQL (Docker)                             |
| `npm run db:migrate`             | Apply migrations (`prisma migrate deploy`)                  |
| `npm run db:seed`                | Seed fictional data                                         |
| `npm run db:seed:workflows`      | Add the worked examples through the app's services          |
| `npm run db:check`               | Read-only connectivity check of the configured database     |
| `npm run storage:supabase:setup` | Create/verify the private Supabase bucket (`.env.supabase`) |
| `npm run db:supabase:seed`       | Seed the demo data into Supabase (deliberate, one-off)      |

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

## Architecture

- **Route handlers** (`src/app/api`) are thin: they authenticate, validate input with the shared Zod schemas
  (`src/lib/validation.ts`) and call a service. Errors become JSON `{ error: { message, code, fieldErrors } }` with
  the right status (401, 403, 404, 409, 415, 422, 429).
- **Services** (`src/server/services`) own the business rules and transactions. A change and its activity event are
  written in the same transaction; rows that must not change concurrently are locked (`SELECT … FOR UPDATE`).
- **Pages** are small server components inside an authenticated layout; the screens (`src/components/views`) load
  data through the same JSON API with TanStack Query, so there is one data path with one set of checks. Lists keep
  search, filters, sort and page in the URL; search, filtering and pagination run in SQL.

## Documents

Each matter has a document library. A **document** is the logical file (title, category); a **version** is one
immutable PDF. Uploading a replacement adds version _n + 1_; earlier versions are never changed or deleted
(database triggers reject `UPDATE`/`DELETE` on `document_versions`). The current version is the highest number.

**Upload flow** (`src/server/services/documents.ts`), built on the M1 `upload_sessions` state machine:

1. `POST /api/matters/:id/documents/uploads` checks the admin, the matter (and the document, for a new version) and
   the declared file (`.pdf`, `application/pdf`, size limit), reserves a random staging key and returns a signed
   upload URL. The session expires after 15 minutes.
2. The browser `PUT`s the file **directly to storage** (with progress); it does not pass through the app server.
3. `POST …/uploads/:uploadId/finalize` claims the session under a lease (`PENDING → VALIDATING`), reads the bytes and
   validates them: size, the `%PDF-` signature, a full parse with pdf-lib, no encryption, at least one page, and the
   size the browser declared. It computes the SHA-256, stores those exact bytes under a new key that is never
   overwritten, and then — in one transaction — creates the document (first upload) or locks it and takes the next
   version number, inserts the version, marks the session `FINALIZED` and records `DOCUMENT_UPLOADED` /
   `DOCUMENT_VERSION_ADDED`. The database re-checks the lease and the version at `COMMIT`.
4. Invalid files are `REJECTED` with a reason and their objects deleted; nothing is recorded. Finalising twice
   returns the same document (safe to retry); two simultaneous finalisations get one success and one `409`.
   Concurrent new versions get consecutive numbers (row lock + unique `(document_id, version_number)`). Expired
   sessions are cleaned up (status `EXPIRED`, objects deleted) before each new upload.

**Storage** (`src/server/storage`): a private bucket, **`docket-documents`**. Keys are generated by the server from
UUIDs only — `staging/<matterId>/<uploadId>.pdf` and `matters/<matterId>/documents/<documentId>/<versionId>.pdf` —
and adapters accept no other shape. Preview and download go through `GET …/versions/:versionId/url`, which checks
that the version belongs to that document and matter, then returns a signed URL valid for **60 seconds**. There are
no public or permanent URLs. Two drivers share one interface:

| Driver                   | Used for                   | Configure                                                     |
| ------------------------ | -------------------------- | ------------------------------------------------------------- |
| Supabase Storage         | hosted app                 | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server-only)     |
| Local disk (`.storage/`) | development, CI, E2E tests | nothing; signed, expiring URLs served by `/api/storage/local` |

The service-role key is read only on the server; no Supabase client code reaches the browser.

**Supabase setup (once):** add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to `.env.supabase` (template in
`.env.example`) and run `npm run storage:supabase:setup`. It creates the bucket as **private**, PDF-only, with the
upload size limit (or makes an existing one private), then proves a signed upload, a signed download and that
unsigned public access is refused. To create it by hand instead: Supabase → Storage → New bucket →
name `docket-documents`, **Public bucket off**, allowed MIME type `application/pdf`. On Vercel set the same two
variables (and optionally `MAX_UPLOAD_MB`, default 25).

**Preview:** react-pdf renders pages to canvas in a dialog; its worker is bundled with the app (no CDN).

**Organising:** `PATCH …/documents/:documentId` renames or re-categorises a document (the versions never change), and
`POST …/archive` / `…/restore` take it out of the library, the Documents page and search, or bring it back. An
archived document keeps every version and its history but cannot get new versions or signatures. Archiving is
refused while a client request for it is open or a signature is in progress, so no live client link ever points at
an archived document. Each change is audited (`DOCUMENT_UPDATED`, added by an additive migration, and
`DOCUMENT_ARCHIVED`).

## Client document requests

The firm asks the client for a document (title, instructions, optional due date, category). Creating the request
creates its (still empty) client document, a secure upload link and the invitation email in one transaction.

- **Client link** (`/upload/<token>`, no account): a 256-bit random token; only its SHA-256 is stored. Links last
  14 days, are single-use (used up by a successful submission) and one link per request is live at a time
  (database unique index). Unknown, malformed and revoked tokens get the same generic answer. The page shows only the
  request title, instructions, due date and — after a review — the firm's change request; never internal notes or
  other matter data.
- **Upload**: the same signed-URL flow as M3, through the `CLIENT_REQUEST` upload session. Claiming it moves the
  request to `SUBMITTED`; a valid PDF becomes the next `CLIENT_UPLOAD` version of the request's document and the
  request `NEEDS_REVIEW` (link used, firm notified); an invalid file is rejected and the request returns to where it
  was (`REQUESTED` or `CHANGES_REQUESTED`) in the same transaction. A client who retries before finishing replaces
  the pending upload instead of being blocked.
- **Review** (workspace → Document requests → Review): preview every submission, **Accept** (final) or **Request
  changes** with a mandatory explanation; the client then receives the explanation and a new link, and the
  correction becomes version 2 of the same document.
- **Follow-up**: Send reminder (same link, at most once a day), Resend link (old link revoked), Cancel (link revoked).

## Electronic signatures

One signer per PDF version (a partial unique index). From a document's **…** menu:

- **Request signature** opens the workbench: the admin clicks the page where the signature goes, drags/resizes the
  field (arrow keys nudge it) and sends it. The field is stored as **fractions of the page's crop box, top-left
  origin** — exactly what the browser draws — and is fixed once sent. Pages with a `/Rotate` other than 0 are
  refused with a clear message rather than risk a misplaced signature.
- **The client** opens `/sign/<token>`: reviews every page with the field highlighted (**Viewed**), continues to sign
  (**Started**), types or draws a signature, accepts the consent text and signs (**Signed**), then downloads the
  signed copy (also emailed as an attachment).
- **Sign as Eleanor Vance**: the administrator places a field and signs with a typed or drawn signature; the current
  session is recorded as the credential.

**Signing pipeline** (`src/server/services/signatures.ts`, `src/server/pdf/signature.ts`): a short **claim** makes the
attempt exclusive (a parallel attempt gets `409`); the source PDF is read and its SHA-256 re-verified; the signature
PNG is validated (signature bytes, dimensions, ≤ 200 KB); pdf-lib draws it inside the field
(`x = cropX + fx·W`, `y = cropY + H − (fy + fh)·H`) with a caption and appends a **signature certificate** page
(signer, method, time, IP, browser, consent text, original-file and signature-image hashes). The new file is stored
under a new key, then one transaction inserts the immutable `SIGNED` version (parent = the original) and writes the
evidence (`signed_sha256` = hash of the stored bytes), uses up the link, records the activity and notification and
queues the emails. PostgreSQL re-checks claim, link, hashes and provenance at `COMMIT`; if anything fails, the stored
file is removed. The original version is never changed. Signing twice returns the signed state.

The workspace **Signatures** section shows progress (Sent → Viewed → Started → Signed with times), expiry, **Send
reminder**, **Resend link** (old link revoked, expiry extended), **Revoke**, the signed-copy download and an
**Evidence** view with all hashes.

## Email and notifications

- **Outbox** (`src/server/email`): every email is written in the same transaction as the change that causes it.
  Client links are stored only **AES-256-GCM encrypted** (`APP_ENCRYPTION_KEY`, key version recorded); bodies hold a
  `{{link}}` placeholder filled in at send time, so no usable link sits in the database or logs.
- **Delivery**: right after the response (`after()`), from **Email log → Send pending emails**, and by the optional
  cron route (`/api/cron/email`, `CRON_SECRET`; `vercel.json` runs it daily). Rows are claimed with `FOR UPDATE SKIP
LOCKED` and an expiring lock, so concurrent senders never send twice and a crashed sender's rows are retried;
  failures back off exponentially (30 s → 1 h) and stop as `FAILED` after 5 attempts; the outbox id is the Resend
  `Idempotency-Key`. An email whose link was revoked before sending is cancelled.
- **Providers**: `console` (development/CI: logs that an email was sent, never the link), **Resend** over its HTTP
  API (`RESEND_API_KEY`, `EMAIL_FROM`) and **SMTP** (`SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`; host and port default to
  Gmail over TLS, so a Gmail app password works without a domain). Missing settings produce a clear error, not
  silent loss. The email log states which provider is active and marks log-only emails as "logged only", so it never
  implies inbox delivery that did not happen.
- **Safety guards** (`resolveEmailProvider`): addresses on domains reserved for testing (`.example`, `.test`,
  `.invalid`, `.localhost`, `example.com/.net/.org`, RFC 2606/6761) are never handed to a real provider; they are
  logged only, even in production, so the fictional demo contacts never cause a send or a bounce. And when `APP_URL`
  points at this machine (`localhost`, `127.0.0.1`), real providers are replaced by `console` unless
  `EMAIL_ALLOW_LOCAL_DELIVERY=true`: a local copy never sends real email by accident, and its links would not work
  for the recipient anyway. Integration and end-to-end tests force `console` as well.
- **Templates**: request invitation, reminder, changes requested, signature invitation, signature reminder, signed
  copy (PDF attached), and firm notices for client uploads and signatures — Vale & Hart branding, HTML and text.
- **Demo email log** (`DEMO_MODE=true`, admin only): every email as the recipient reads it, with an **Open client
  link** button, so reviewers can play the client without an inbox.
- **In-app notifications**: client uploads, a client first opening a signing link, and signatures create a notification in the same transaction; the top-bar
  bell shows the unread count and latest items, with a full list at `/notifications` and "Mark all as read".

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
- **Archived matters are closed to clients.** Archiving revokes every outstanding upload, signing and signed-copy
  link of the matter in the same transaction (requests and signatures keep their status for the record), and every
  client operation (opening a link, starting or finishing an upload, viewing, starting or completing a signature)
  re-checks the matter under a lock, so an old email, a direct API call or an action already under way cannot change
  an archived matter. The firm cannot issue new links, reminders or reviews on it either. Restoring does not revive
  old links; the firm sends new ones (**Resend link** / **Send new link**).
- **Database roles:** the server connects as the owner of its tables and enforces access itself. A migration enables
  row-level security (no policies) on every table and revokes all access of the hosted platform's API roles
  (`anon`, `authenticated`) to tables, sequences and functions, including objects created later; helper functions
  are not executable by `PUBLIC`. Supabase's Data API is disabled as well.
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
verification, orphan cleanup), and the timing of when a claim is acquired. The database cannot know a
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

## Deploying

Vercel (app) + Supabase (database and storage). Local development and CI need none of this.

1. **Supabase** (done once): migrations applied (`npm run db:supabase:migrate`), private bucket created
   (`npm run storage:supabase:setup`), Data API disabled. To give reviewers the demo data and login, run
   `npm run db:supabase:seed` (uses the admin email/password from `.env.local`).
2. **Vercel** → import the GitHub repository, framework Next.js, then set the environment variables:
   `APP_URL` (the public URL, used for links in emails; if it is missing, Vercel's production domain is used, never
   localhost), `DATABASE_URL` (transaction pooler, port **6543** — not `DIRECT_URL`, which the
   build does not need) and `DATABASE_SSL_CA`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET=docket-documents`, `APP_ENCRYPTION_KEY`, `DEMO_MODE=true`,
   and either `EMAIL_PROVIDER=resend` + `RESEND_API_KEY` + `EMAIL_FROM`, `EMAIL_PROVIDER=smtp` + `SMTP_USER` +
   `SMTP_PASS` + `EMAIL_FROM`, or `EMAIL_PROVIDER=console` (emails then appear only in the email log). Optionally `CRON_SECRET`.
   Scope all of them to **Production** only: preview deployments get no database, storage, encryption or email
   secrets, so a branch build can never act on production data.
3. `vercel.json` runs the functions in **fra1** (Frankfurt), next to the Supabase database in eu-central-1, and
   `engines.node` (`24.x`) keeps Vercel on the same Node version as local development and CI.
4. **Resend**: without a verified domain, Resend only delivers to the account owner's address — keep
   `DEMO_MODE=true` so reviewers use the email log.

## Demo walkthrough (short version)

Sign in as the administrator and open **MAT-2026-023** (HarborLine Logistics, a fictional `.example` client, so no
real inbox is involved; locally, any seeded matter such as **MAT-2026-014**):

1. **Documents → Upload document** (any PDF), then **… → Request signature**: click on a page, **Send**.
2. **Email log → Open client link** (signature invitation): review, **Continue to sign**, draw, consent, **Sign**.
3. Back in the matter: **Signatures** shows Signed with evidence; the library has the signed copy as a new version.
4. **Document requests → Request document**; open its email link, upload a PDF; **Review → Request changes**; open
   the new link, upload again; **Accept**. The bell shows the client's activity.

## Design

All UI follows the approved designs in [`design/`](design/) and the rules in
[`design/DESIGN_DECISIONS.md`](design/DESIGN_DECISIONS.md). Times are stored in UTC and shown in Pristina (Kosovo) local time; the IANA zone identifier for Kosovo is `Europe/Belgrade` (there is no `Europe/Pristina` entry).

## Testing

- **Unit** (`npm test`): schemas, date handling, session token and cookie helpers, safe redirects, activity wording,
  token encryption, email templates, retry backoff, PNG validation, field coordinates (page sizes, crop boxes,
  rotation) and a stamping round trip that checks the signature lands inside its field.
- **Integration** (`npm run test:integration`): the M1 integrity rules, plus the M2 route handlers called with real
  `Request` objects against `docket_test` — login, rotation, expiry, revocation, logout, rate limiting, CSRF/Origin
  checks, clients, matters (including concurrent reference numbers), tasks, notes, activity, dashboard, search and
  documents (validation of real bytes, versions under concurrency, duplicate and simultaneous finalisation, expiry,
  matter isolation, signed URLs), document requests (every transition, single-use and revoked links, corrections,
  invalid files), signing (lifecycle, evidence and hash consistency, concurrent signing, revoke/resend/remind,
  admin signing with session), the email outbox (link encryption, concurrent processors, retries, cancellation) and
  notifications. Storage uses the local driver in a temporary folder; emails a recording provider.
- **End-to-end** (`npm run build && npm run test:e2e`): Playwright drives the production build in Chrome through
  sign-in, dashboard, creating a client and a matter, tasks, notes, search and filters (including the Documents page and
  document results in global search), sign-out (the old session is
  then rejected), a phone-sized layout, the document journey (upload, preview, download, new version, history,
  previous version), the request journey (request → client upload → changes requested → re-upload → accept), the
  signing journeys (field placement → client draws and signs → admin downloads the stamped PDF; admin typed
  signature, including resizing the field from the keyboard), renaming/archiving/restoring a document,
  notifications plus the demo email log, and automated WCAG 2.1 A/AA checks (axe-core) of the public pages and every
  main admin screen. It resets and seeds `docket_test` itself; `docket_dev` is never touched.

Current totals: 83 unit, 244 integration and 29 end-to-end tests. CI (GitHub Actions) runs format, lint, typecheck,
build and all three suites against a fresh PostgreSQL 17 service on every push.

## Decisions and limitations

- **One administrator, no registration.** Client accounts are out of scope; clients act through secure links.
- **Archive, never delete.** Archived matters are read-only, for the firm and for client links (archiving revokes
  them), and hidden from default lists; restoring is possible and the firm then sends new links.
  A client can be archived only once none of its matters are active, and archived clients cannot get new matters.
- **A matter's client is fixed** after it is opened (requests and signatures are bound to it).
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
- **Documents page:** a firm-wide, searchable index of documents in active matters; preview, versions and signing
  stay inside each matter, where the context lives.
- **Signing:** rotated pages are refused rather than supported; the signature is a visual, evidenced stamp (hashes,
  certificate page, audit trail), not a cryptographic PAdES/X.509 signature. The signer's IP comes from
  `X-Forwarded-For` (`0.0.0.0` when absent, e.g. local development). A failed stamping leaves its claim to expire
  (≤ 90 s) before another attempt. The client's signing link keeps serving the signed copy until it expires or the
  matter is archived.
- **Email delivery** depends on the configured provider (see the Email log). Real delivery through Gmail SMTP was
  verified end to end (email received, secure link used, upload received); Resend is implemented and unit-tested.
- **Accessibility:** keyboard operable throughout (the signature field moves with the arrow keys and resizes with
  `+`/`−`), and axe-core finds no serious or critical WCAG 2.1 A/AA issues on the screens it checks; no manual
  screen-reader audit was done.
- **Email:** delivery after each action is best effort (`after()`); anything missed waits for the next "Send pending
  emails" or the daily cron (Vercel's free plan allows one cron run per day). Resend needs a verified domain to email
  anyone but the account owner.
- **Documents:** no deletion (versions are immutable); documents are archived and restored instead. Stale
  uploads are cleaned up when the next upload starts rather than by a scheduled job; a file whose clean-up fails
  stays as an unreferenced object (logged). Uploads larger than the limit are refused before a URL is issued, and
  Supabase enforces the bucket limit too. The local storage driver is for development and tests only.
