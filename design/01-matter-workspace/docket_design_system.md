---
name: "Docket — Vale & Hart LLP"
description: "An editorial precision design system for legal practice management, pairing warm paper surfaces, deep navy ink, and restrained teal accents with Newsreader and Inter typography."
---

## Overview

Docket is the internal legal practice management workspace for Vale & Hart LLP. Designed for solicitors, partners, and paralegals managing high-stakes commercial matters, the interface embodies **Editorial Precision**—combining the calm authority of printed legal briefs with the clarity and speed of modern enterprise software.

The visual language avoids generic SaaS card clutter, decorative gradients, and loud status badges. Instead, hierarchy is established through crisp typographic contrast, warm paper grounds, clean white document surfaces, hairline neutral borders, and generous, disciplined whitespace.

## Colors

The palette is anchored in warm archival paper and deep navy ink, punctuated by a restrained deep teal for primary actions and active navigation states.

- **Background & Paper Surfaces:** Warm off-white (`#F9F8F5`) grounds the application shell and workspace canvas, while clean white (`#FFFFFF`) elevates primary content tables, overview sheets, and interactive panels.
- **Ink & Typography:** Deep navy (`#111C2D`) provides authoritative legibility for headings and primary data, supported by muted slate-grey (`#4A5565`) for metadata and secondary labels.
- **Accent:** Restrained deep teal (`#0D5C57`) signals primary actions, active sidebar states, and focus rings without visual noise.
- **Borders & Dividers:** Subtle, thin neutral hairlines (`#E5E2DC`) separate sections and table rows without heavy shadows.
- **Semantic Status:** Muted, high-contrast status tones communicate matter priority, open/closed state, and e-signature progress (Sent, Viewed, Started, Signed).

```yaml
colors:
  accent: "#0D5C57"
  success: "#166534"
  success-container: "#ECFDF3"
  on-success-container: "#14532D"
  warning: "#92400E"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  info: "#1E40AF"
  info-container: "#EFF6FF"
  on-info-container: "#1E3A8A"
  danger: "#991B1B"
  danger-container: "#FEF2F2"
  on-danger-container: "#7F1D1D"
  light:
    primary: "#0D5C57"
    on-primary: "#FFFFFF"
    primary-container: "#E6F0EF"
    on-primary-container: "#09413D"
    secondary: "#4A5565"
    on-secondary: "#FFFFFF"
    secondary-container: "#F1EFEA"
    on-secondary-container: "#111C2D"
    background: "#F9F8F5"
    on-background: "#111C2D"
    surface: "#FFFFFF"
    on-surface: "#111C2D"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F9F8F5"
    surface-container: "#F3F1EC"
    surface-container-high: "#EAE7E0"
    on-surface-variant: "#4A5565"
    outline: "#717985"
    outline-variant: "#E5E2DC"
    error: "#991B1B"
    on-error: "#FFFFFF"
    error-container: "#FEF2F2"
    on-error-container: "#7F1D1D"
  dark:
    primary: "#76C7C0"
    on-primary: "#042927"
    primary-container: "#0D4743"
    on-primary-container: "#C8ECE8"
    secondary: "#B0BAC7"
    on-secondary: "#1B2432"
    secondary-container: "#242E3E"
    on-secondary-container: "#E2E8F0"
    background: "#0D1520"
    on-background: "#F1F5F9"
    surface: "#131D2B"
    on-surface: "#F1F5F9"
    surface-container-lowest: "#0A1019"
    surface-container-low: "#131D2B"
    surface-container: "#1A2536"
    surface-container-high: "#233044"
    on-surface-variant: "#94A3B8"
    outline: "#64748B"
    outline-variant: "#263347"
    error: "#FCA5A5"
    on-error: "#450A0A"
    error-container: "#7F1D1D"
    on-error-container: "#FEE2E2"
```

## Typography

Docket pairs **Newsreader**—an editorial serif with crisp optical sizing—for matter titles and major page headings with **Inter** for dense interface tables, navigation, and metadata. Matter references (`MAT-2026-014`), file versions, and timestamps use **IBM Plex Mono** with tabular numerals for effortless scanning.

```yaml
typography:
  display-lg:
    fontFamily: "Newsreader"
    fontSize: 36px
    fontWeight: 500
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Newsreader"
    fontSize: 28px
    fontWeight: 500
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Newsreader"
    fontSize: 28px
    fontWeight: 500
    lineHeight: 34px
    letterSpacing: -0.3px
  headline-md:
    fontFamily: "Newsreader"
    fontSize: 22px
    fontWeight: 500
    lineHeight: 28px
    letterSpacing: -0.2px
  title-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  title-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.5px
  mono-md:
    fontFamily: "IBM Plex Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "IBM Plex Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The application uses a persistent `240px` left navigation rail paired with a fluid main workspace (`max-w-[1200px]` inner content container) designed for a `1440px` desktop viewport. On tablet and mobile viewports (`< 1024px`), the sidebar collapses behind a clean drawer toggle and the two-column matter detail grid stacks into a single readable column.

Spacing follows a strict `4px` base unit (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`). Sections rely on generous vertical rhythm and hairline dividers rather than wrapping every block in a bordered card.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 32px
```

## Elevation & Depth

Depth is conveyed through **low-contrast hairline borders** (`1px solid #E5E2DC`) and subtle tonal shifts between the warm paper shell (`#F9F8F5`) and clean white work surfaces (`#FFFFFF`). Drop shadows are strictly minimal—reserved only for transient popovers or subtle primary surface definition—never heavy or blurred.

## Shapes

Corner radii are crisp and architectural, reinforcing precision and restraint. Buttons, inputs, and badges use tight `4px`–`6px` radii; primary document panels and tables use `8px`.

```yaml
rounded:
  xs: 4px
  sm: 6px
  DEFAULT: 8px
  md: 8px
  lg: 12px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are immediate, quiet, and functional. Hover states on table rows, sidebar links, and buttons resolve in `120ms`. Nothing bounces, pulses, or animates purely for decoration, and `prefers-reduced-motion` is respected across all interactive controls.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Authoritative, concise, and factual. Copy reads like a well-kept legal docket—clear verbs (`Edit Matter`, `Add Document`, `Upload Version`, `Send Reminder`), no marketing fluff, and no exclamation marks.
- **Capitalisation:** Sentence case for descriptions, notes, and activity events; Title Case for proper nouns, matter titles, and primary action buttons.
- **Terminology:** Consistently use *Matter* (never "Case" or "Project"), *Client* (never "Customer"), *Document* (never "File"), and *Signer* (never "Recipient").
- **Numbers & Dates:** Use ISO-clear or standard UK/Commonwealth legal date formats (`14 Dec 2026`, `17 Dec 2026, 09:42`) with `tabular-nums` alignment across all tables, deadlines, and timelines.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
