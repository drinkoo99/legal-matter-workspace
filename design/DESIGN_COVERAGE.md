# Docket — Design Coverage

Status of each screen designed in Google Stitch (project "Docket Legal Practice Management").
Rules that apply to all screens are in [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md).

Last updated: 17 Dec 2026

| # | Screen | Viewport | Status | Files |
|---|---|---|---|---|
| 01 | Matter Workspace (MAT-2026-014) | Desktop, 1440px | **APPROVED** (17 Dec 2026) | `design/01-matter-workspace/` |
| 01 | Matter Workspace | Mobile | Not designed (responsive in code) | — |
| 02 | Client Signing — review, signature sheet, signed | Mobile, 390px | **APPROVED** (17 Dec 2026) | `design/02-client-signing/{review-mobile, sign-sheet-mobile, signed-mobile}/` |
| 02 | Client Signing — review & sign | Desktop, 1440px | **APPROVED** (17 Dec 2026) | `design/02-client-signing/review-sign-desktop/` |
| 03 | Client Upload (request, changes requested + error, submitted) and Link States (expired, already completed) | Mobile, 390px | **APPROVED** (17 Dec 2026) | `design/03-client-upload-and-link-states/` |
| 04 | Admin PDF Workbench — request signature, review submission, admin signing | Desktop, 1440px | **APPROVED** (17 Dec 2026) | `design/04-admin-pdf-workbench/` |
| 05 | Dashboard and Matters List | Desktop, 1440px | **APPROVED** (18 Dec 2026) | `design/05-dashboard-and-matters/` |

## 01 — Matter Workspace (desktop)

Visually approved at **1440px** on 17 Dec 2026, after revisions v2, v2.1 and a final Documents-table fix.

| File | Contents |
|---|---|
| `design/01-matter-workspace/screen.png` | Full-page screenshot, 1440 × 1816 px (copied from Stitch as PNG; Stitch's .zip export contains no screenshot) |
| `design/01-matter-workspace/code.html` | Exported screen source (Stitch .zip export) |
| `design/01-matter-workspace/docket_design_system.md` | Exported Stitch design-system description (colours, type, spacing, rules) |

Notes:
- The exported HTML is a **reference only**. It is not copied into production: it uses Material Symbols, the Tailwind CDN and hardcoded demo data. The app is rebuilt with our own tokens, shadcn/ui components and Lucide icons.
- `docket_design_system.md` refers to `components/*.html` sticker sheets that Stitch does not export.
- The Documents table shows the row "More" menu open on the first row to document its contents; in the app it is a floating menu.

## 02 — Client Signing (public, no account)

Approved 17 Dec 2026 after one refinement (signature field was hidden behind the sticky button on mobile).
Each folder holds `code.html` (Stitch .zip export) and `screen.png` (copied from Stitch as PNG).

| Folder | Shows |
|---|---|
| `review-mobile/` | Document card, sender message, page 12 preview with the highlighted "Sign here — Alistair Finch" field, page controls, sticky "Review & sign" |
| `sign-sheet-mobile/` | Type/Draw tabs (Type active), full name, signature preview, consent **unticked**, "Sign document" **disabled** |
| `signed-mobile/` | Signed confirmation with timestamp, "Download signed copy", email note, link no longer usable |
| `review-sign-desktop/` | PDF viewer + right panel, Draw tab with signature, consent **ticked**, "Sign document" **enabled** |

Notes:
- Viewed is recorded automatically after the PDF renders; Started when the signature sheet/panel is opened.
- The mobile frame is taller than a phone screen; the sticky button is pinned to the viewport bottom in code.
- The mock PDF text (including "Date of Execution") is placeholder content; the real page comes from the uploaded PDF.

## 03 — Client Upload and Link States (public, mobile 390px)

Approved 17 Dec 2026 with no refinement. Each folder holds `code.html` (Stitch .zip export) and `screen.png`.

| Folder | Shows |
|---|---|
| `upload-request-mobile/` | Request card (Requested, due date, instructions), "Choose PDF" area (PDF only · max 10 MB), selected file row, "Submit document" enabled |
| `upload-changes-requested-mobile/` | "Changes requested" badge, amber note from Eleanor Vance, previous upload, inline file error (JPG rejected), "Submit document" disabled |
| `upload-submitted-mobile/` | Submitted confirmation with timestamp; link no longer usable |
| `link-expired-mobile/` | Amber clock: "This link has expired", contact email only |
| `link-already-completed-mobile/` | Green check: "This document has already been signed", no download, contact email only |

Derived in code (same layout as the link-state frames): **Revoked** (muted red, "This link is no longer active") and **Invalid / unknown link** (neutral, generic message). Desktop versions of these public pages use the same centred column (max ~560px).

Fix in code (no Stitch change):
- Long file names must truncate with an ellipsis, not break inside the word ("…2026.pd / f").
- The footer email must match the link type: `signing@valehart.example` on signing pages and signing link states, `documents@valehart.example` on upload pages.

## 04 — Admin PDF Workbench (desktop 1440px)

Approved 17 Dec 2026 with no refinement. Same app shell as the Matter Workspace; viewer = page thumbnails + PDF page + 400px action panel.

| Folder | Shows |
|---|---|
| `request-signature-desktop/` | Commercial Lease Agreement.pdf v3: one signature field placed on page 12 (drag to move, corner handles to resize), one signer (Alistair Finch), link expiry, optional message, email subject preview, "Send for signature" |
| `review-submission-desktop/` | Board Resolution – Lease Approval.pdf v1 (client upload, Needs review): request details, "Accept", expanded "Request changes" (note + new link expiry + "Send change request"), Download, Version history |
| `sign-document-desktop/` | Admin signing of the accepted client upload as a certified true copy: field on page 2, Type/Draw panel (Type active), consent ticked, "Signing creates a signed copy as version 2", "Sign document" |

## 05 — Dashboard and Matters List (desktop 1440px)

Approved 18 Dec 2026 with no refinement (optional prompt, run for first-impression quality).

| Folder | Shows |
|---|---|
| `dashboard-desktop/` | Greeting + date, four count tiles (Open matters, Needs review, Awaiting signature, Deadlines this week), Needs attention list with actions, Signatures in progress table, Upcoming deadlines, Recent activity |
| `matters-list-desktop/` | Search + Status / Priority / Practice area filters + Show archived toggle, matters table (reference, matter, client, status, priority, deadline, updated, row menu), pagination |

These frames introduce extra fictional seed data: clients Halcyon Foods Ltd., Brightwell Studio Ltd., Okoro & Daughters; signers Priya Raman and Tom Okafor; matters MAT-2026-003/007/009/011/012. The seed script should contain the same records so the demo matches the design. Counts ("12 open", "Showing 6 of 12") come from real data in the app.

## UI/UX design status: COMPLETE (18 Dec 2026)

All workflows that need a visual reference are designed. Everything else is built in code from the approved components:
login, dashboard, matters / clients / documents lists, client detail, create/edit forms (sheets and dialogs), notifications, version history drawer, email log, empty / loading / error states, toasts, Revoked and Invalid link states, desktop versions of the public pages (centred column), and admin mobile layouts (responsive stacking).
