# Docket — Legal Matter Workspace & Document Signing

Take-home assignment for Amanet: a matter-management platform for a law firm (fictional **Vale & Hart LLP**).
The firm Administrator manages matters, clients and documents; external clients upload and sign documents through secure links, without accounts.

> **Status:** in development. Milestone **M0 — foundation** (project setup, design tokens, tooling, CI).

## Stack

- Next.js (App Router) + TypeScript
- Tailwind CSS + customised shadcn/ui (Radix), Lucide icons
- PostgreSQL + Prisma _(M1)_
- Own admin session auth (Argon2id, hashed opaque sessions) _(M2)_
- Private Supabase Storage with short-lived signed URLs _(M6)_
- react-pdf, signature_pad, pdf-lib _(M6–M9)_
- Email outbox with console / Resend providers _(M7)_
- Vitest, Playwright, GitHub Actions, Vercel

## Getting started

Requirements: Node.js 24+, npm, Docker Desktop (local PostgreSQL from M1).

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. In development, the design token reference is at `/design-preview`.

## Scripts

| Script                 | Purpose                                    |
| ---------------------- | ------------------------------------------ |
| `npm run dev`          | Development server                         |
| `npm run build`        | Production build                           |
| `npm run lint`         | ESLint                                     |
| `npm run format:check` | Prettier check (`npm run format` to fix)   |
| `npm run typecheck`    | Generate Next.js route types and run `tsc` |
| `npm test`             | Unit tests (Vitest)                        |

## Project structure

```
design/            Approved Stitch designs (reference only) + DESIGN_DECISIONS.md, DESIGN_COVERAGE.md
src/app/           Routes: (admin) app, (public) token pages, api/ route handlers
src/components/    ui/ (shadcn primitives, Docket-styled) · app/ (shared app components)
src/server/        auth, domain (pure state machines), services (transactions), storage, pdf, email
src/lib/           Shared helpers (formatting, utils)
tests/             unit/ · integration/ · e2e/
```

Route handlers stay thin: authenticate, validate, call a service. Services own transactions and write audit events.

## Design

All UI follows the approved designs in [`design/`](design/) and the rules in
[`design/DESIGN_DECISIONS.md`](design/DESIGN_DECISIONS.md). Times are stored in UTC and shown in Pristina (Kosovo) local time; the IANA zone identifier for Kosovo is `Europe/Belgrade` (there is no `Europe/Pristina` entry).

## Decisions and limitations

To be completed as the implementation progresses.
