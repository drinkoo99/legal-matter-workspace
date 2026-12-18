# Docket — Design Decisions

Agreed design rules for the Docket legal matter workspace. These decisions apply to every screen.
Change them only by explicit agreement, and record the change here with its date.

Last updated: 17 Dec 2026

## Product identity

| | |
|---|---|
| Product | **Docket** |
| Fictional firm | **Vale & Hart LLP** |
| Visual direction | **Editorial precision**: calm, trustworthy, precise. Warm paper ground, white working surfaces, navy ink, one restrained teal accent. No gradients, emojis, neon, illustrations or decorative charts. |
| Firm user | One fictional Administrator: **Eleanor Vance**. No other staff, roles, assignments or billing fields. |

## Colours

| Token | Value | Use |
|---|---|---|
| Background | `#F9F8F5` | App shell and page background (warm paper) |
| Surface | `#FFFFFF` | Tables, lists, panels |
| Primary text | `#111C2D` | Text and headings (deep navy) |
| Secondary text | `#4A5565` | Metadata, labels, secondary lines |
| Borders | `#E5E2DC` | Hairline dividers and frames |
| Primary / active | `#0D5C57` | Primary buttons, active navigation, links, focus rings (deep teal) |

Decision D1 (approved): teal is the primary action, active-navigation and focus colour; navy is used for text and headings.

## Typography

| Font | Use |
|---|---|
| **Newsreader** | Page and section headings |
| **Inter** | All interface text |
| **IBM Plex Mono** | References (`MAT-2026-014`), versions, timestamps |

Minimum text size: **12px**.

## Layout

- 240px sidebar.
- Maximum content width approximately 1200px.
- 8/4 main-column layout on desktop.
- 4px spacing grid.
- Compact tables with readable text; tables must fit their container at 1440px.
- Hairline dividers in preference to wrapping every section in a card.
- Responsive layouts built from one component tree per screen. **Do not duplicate desktop and mobile DOM trees.**

## Status colours

### Signature progress (decision D2, approved)

| Status | Colour |
|---|---|
| Sent | Neutral slate |
| Viewed | Blue |
| Started | Light teal |
| Signed | Green |
| Expired | Amber |
| Revoked | Muted red |

**Amber always means "needs attention"** (Needs review, overdue, expiring, deadlines, High priority). It is never used for normal progress.

Reference values from the Stitch design system (to be mapped to CSS tokens during implementation): success `#166534` / `#ECFDF3`, warning `#92400E` / `#FEF3C7`, info `#1E40AF` / `#EFF6FF`, danger `#991B1B` / `#FEF2F2`, primary container `#E6F0EF`.

### Matter status and priority

- Matter status **Open**: neutral badge with a small green dot (not teal, to avoid confusion with active navigation).
- Priority **High**: small amber label with a flag icon, not a filled badge.

## Product rules reflected in the design

- **One signer per PDF:** every signature request has exactly one signer for one specific PDF version. The Sent → Viewed → Started → Signed progress belongs to that single request.
- **Versions** are whole numbers only (v1, v2, v3).
- **Document statuses** may only be: Current, Awaiting signature, Needs review, Accepted, Signed. "Client upload" describes origin and is shown as a secondary line, not a status.
- **Document request statuses:** Requested, Submitted, Needs review, Changes requested, Accepted. Submitted (the client has submitted a file) and Needs review (awaiting administrator review) are distinct states and are never shown as the same label (decided 18 Dec 2026).
- **Matter Details** show only Practice area, Opened and Created by (decision D3: no Lead Partner, Associate, Fee Cap, Responsible or assignment fields).
- Fictional email addresses use `.example` domains.

## Implementation rules

- **Tailwind CSS** and **shadcn/ui** as the component foundation, customised to these tokens.
- **Lucide icons only.** Do not copy Material Symbols from Stitch exports.
- Reusable components and CSS design tokens; screens are composed from shared components.
- No arbitrary hardcoded colours in individual screens.
- Minimum text size 12px.
- Accessibility and keyboard navigation from the beginning (labels, focus states, contrast, icon-only buttons with accessible names).
- **Stitch HTML is a visual and structural reference, not production-ready code.**
