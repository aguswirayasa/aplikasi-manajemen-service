# Agus Phone Service Ponsel Design System

## Product intent

Agus Phone Service Ponsel is an operational SaaS workspace for phone repair shops. The interface prioritizes quick scanning, safe money and stock actions, and confidence during cashier and technician workflows. Marine Teal Tech is the single visual language; templates keep their existing routes, form names, HTMX contracts, and print behavior.

## Foundation

### Palette

```css
--primary: #087C8C;
--primary-hover: #076675;
--brand-dark: #153B50;
--secondary: #26A6C7;
--accent: #F3BF38;
--app-background: #F4F8F8;
--surface: #FFFFFF;
--border: #DEE8E8;
--text-primary: #18282D;
--text-muted: #687B80;
--success: #16A36A;
--success-soft: #EAF8F1;
--warning: #D99A05;
--warning-soft: #FFF7DF;
--danger: #DC4C57;
--danger-soft: #FDECEE;
--info-soft: #E7F5F6;
```

Neutral surfaces should occupy roughly 70–80% of the screen, navy/teal 15–20%, and accent/semantic colors under 5%. Yellow is an attention cue, never the default primary action.

### Type and numbers

Inter is loaded once in the base shell with a system fallback. Page titles are 24–28px/600, section titles 16–18px/600, card titles 14–16px/600, body 14px, table text 13–14px, metadata 12–13px. Money, quantities, dates, and IDs use `font-variant-numeric: tabular-nums`.

### Spacing, shape, depth

Use a 4px base scale: 4, 8, 12, 16, 20, 24, 32, 40. Default control height is 40–44px. Cards and dialogs use 12px radius; controls use 8px; badges use 999px only when compact. Default surface border is 1px `--border` and shadow is `0 1px 2px rgba(20,59,80,.03)`. Shadows are stronger only on overlays.

### Iconography and motion

Font Awesome remains the installed icon source. Icons are monochrome by default, 16px in controls and 18px in navigation; color communicates state only with a text label or shape. Motion uses 120–220ms ease-out transitions. Respect `prefers-reduced-motion`.

## Application shell

- Desktop sidebar: 232px, fixed, `--brand-dark`, white logo/name, grouped links, teal active indicator, collapse to 76px while retaining tooltips.
- Mobile sidebar: off-canvas 280px with a scrim; close on navigation, scrim, or Escape.
- Top bar: sticky white bar with mobile menu, page title/breadcrumb, optional global search, branch selector when relevant, notification affordance, and user menu. Keep one clear primary action per page.
- Main area: `--app-background`, max width 1480px, page padding 24px desktop / 16px mobile.
- Breakpoints: mobile `<768px`, tablet `768–1099px`, desktop `>=1100px`.

## Shared components

### Buttons

Primary is teal filled; secondary is white with border; tertiary is text; danger uses danger red only for destructive confirmation. Buttons have 40px minimum height, 8px radius, visible focus ring, disabled opacity, and a spinner while a form submits.

### Fields and filters

Labels precede inputs and required fields use `*` plus `aria-required`. Inputs/selects/textareas share height, border, focus ring, and error styling. Filter bars use search → branch → status/type → date → clear. Existing query names and submit behavior remain unchanged.

### Cards, KPI, tables, pagination

Cards are structural surfaces, not wrappers for every element. KPI cards emphasize only the important measure, with a short label and supporting context. Tables share 44–52px rows, subtle dividers, sticky headers where useful, hover state, right-aligned money, status badges, pagination, and an overflow fallback on small screens. Row actions collapse into a labeled `⋯` menu.

### Status, tabs, states

Status badges always include text and use soft semantic backgrounds: success, warning, danger, or info. Service tabs are `Semua`, `Menunggu`, `Dikerjakan`, `Menunggu Part`, `Selesai`, `Diambil` where the route supports them. Loading uses skeletons/spinners; empty states explain the next action; errors state the problem and offer retry/recovery.

### Overlays and feedback

- Modal: `role=dialog`, `aria-modal=true`, labeled title, Escape and scrim close where safe, focus return.
- Confirmation: destructive consequence in plain language, Cancel first and destructive action second, keyboard focus trap.
- Drawer: right-side desktop panel and full-width mobile sheet for detail/history; deep-link routes remain available.
- Dropdown: keyboard reachable, outside click/Escape close, icon-only triggers have `aria-label`.
- Toast: shared `#toast-container` with `role=status`/`aria-live=polite`, success/error/warning/info/loading variants, dismiss action, timeout only for non-critical messages.

## Page patterns

- Dashboard: page context and branch control, weighted KPI row, operational service/attention modules, recent activity/cash, compact quick actions. Existing dashboard values and 30-second HTMX refresh remain.
- Master data: title/action row, search and branch filter, responsive table/compact cards, pagination, create/edit overlays, safe delete confirmation. Applies to Cabang, Users, Pelanggan, Sparepart, Jasa, Wallet.
- Transaction lists: filter row, summary when supplied by the backend, table with status/action menu, detail drawer where an endpoint exists, pagination, print link where available.
- Transaction forms: preserve every field/name/action. Group customer/branch, items, payment, and summary; use sticky summary for Penjualan and Service only where it improves desktop scanning.
- Service: make ticket/status/technician visible, preserve service and sparepart selectors, edit/detail/complete/delete/print flows.
- Finance: emphasize outstanding/flow totals, right-align money, provide payment modal and history drawer for Piutang, preserve cash forms and report filters/export.
- Auth: deep navy brand environment, real logo, white panel, teal CTA, clear error state, no fake product claims.
- Print: keep `struk.html` and `struk_service.html` route-compatible, use print-safe black/white typography and `@media print` to hide controls.

## Interaction rules

Create/edit forms keep native POST endpoints and server validation. Disable submit while pending and never silently discard values. Delete and high-impact actions use the custom confirmation dialog. Successful server flashes become toast feedback; HTMX OOB flash swaps remain supported. Searchable selects, QR/barcode scanning, API lookups, popup print windows, and existing form field names remain intact.

## Responsive and accessibility rules

At tablet widths the sidebar collapses and dashboard columns reduce. On mobile, navigation is off-canvas, cards stack, tables scroll or expose priority fields, dialogs become safe bottom/full-width sheets, and controls keep a 44px target. Focus is visible, labels are programmatic, contrast meets WCAG AA where practical, color is never the only status signal, Escape closes overlays, and reduced motion is honored.

## Do / don’t

Do use calm neutral surfaces, one teal action hierarchy, dense but breathable operational tables, and specific empty/error copy. Don’t use gradients, rainbow KPI cards, glassmorphism, giant type, arbitrary rounded pills, decorative charts, browser `alert`/`confirm`/`prompt`, or invented data/functionality.
