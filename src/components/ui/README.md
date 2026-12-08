# SHM HRMS design system — Blue Glass

Premium blue-glass enterprise look with a distinctive SHM identity: midnight-navy glass chrome
(sidebar, command-centre hero), frosted white panels on a soft blue canvas, Primary / Electric blue accents.
**Reference implementation:** `src/pages/admin/AdminOverview.jsx` (dashboard) and `src/layouts/` (shell).

Palette: Midnight Navy `#071A36` · Deep Ocean `#102E59` · Primary Blue `#2463A9` · Electric Blue `#438BFF`
· Frosted Blue `#DCEBFA` · Background `#EAF1FA` · White. **No orange** (warning = gold).

## Principles
1. **Hierarchy first.** One `<PageHeader>` per page (its only `<h1>`; the dashboard's hero carries it there),
   then content in `Card`s. One primary button per area.
2. **Glass, selectively.** `Card`/`StatCard`/header use the `glass` utility (16px blur, blue-tinted hairline,
   soft shadow). Modals/menus use `glass-strong`. Navy chrome uses `glass-dark`. Never stack blurs:
   glass inside glass automatically loses its blur. Text, numbers and chart labels are always opaque.
   Solid fallbacks exist for browsers without backdrop-filter and for "reduce transparency".
3. **Controlled gradients only:** primary buttons (Primary Blue sheen), chart strokes/fills, donut arcs,
   icon tiles (two close tints of one hue). No neon, no glow borders, no decorative circles.
4. **Rhythm.** 4px grid; sections `gap-6`; card padding `p-5`; list rows `px-5 py-3`; grids `gap-4`/`gap-6`.
5. **Type.** Page title 22–24px bold; card title 15px semibold; body 14px; secondary 13px; meta 12px; never below 11px.
   `font-display` (Plus Jakarta) for titles and big numbers, Inter for everything else.
6. **Status always labelled** (text + colour). **Accessible:** visible focus, 4.5:1 contrast, labelled fields.

## Tokens (Tailwind classes, defined in `src/index.css` `@theme`)
| Use | Class |
|---|---|
| App background | `bg-canvas` (#F3F6FA) |
| Card / header surface | `bg-surface` (white) |
| Table head, wells, inner panels | `bg-subtle` (#F7F9FC) |
| Hover, segmented track | `bg-muted` (#EDF1F7) |
| Borders | `border-line` (#E2E8F0); controls `border-line-strong` |
| Text | `text-ink` (primary), `text-ink-2` (secondary), `text-ink-3` (tertiary/meta), `text-ink-4` (placeholder/disabled only) |
| Brand | `brand-900` #0A1B3D navy · `brand-500` #1560D0 royal (primary) · `brand-600` hover · `brand-50/100/200` tints |
| Status | `success-*`, `warning-*` (gold, not orange), `danger-*`, `info-*` with 50/200/600/700 |
| Radius | `rounded-card` (12px) cards/modals · `rounded-control` (8px) buttons/inputs · `rounded-lg` inner tiles |
| Shadow | `shadow-card` default · `shadow-raised` hover · `shadow-pop` menus/modals |

Colour mapping when restyling old classes:
- `#246BDE`, `#1560D0`, `blue-600` → `brand-500`; `#1A56B7` → `brand-600`; `#0B1B3A`, `#07152F`, `#0F172A` text → `text-ink`
- `slate-500/600` text → `text-ink-3`; `slate-700/800` → `text-ink-2`; `#E2E8F0`/`slate-200` borders → `border-line`
- `bg-[#F8FAFC]`/`bg-slate-50` → `bg-subtle`; `bg-blue-50`/`#EEF4FD` → `bg-brand-50`
- `amber-*`/`orange-*`/`yellow-*` → `warning-*`; `rose-*`/`red-*` → `danger-*`; `emerald-*`/`green-*` → `success-*`
- `indigo/violet/purple/sky/teal` accents → `brand-*` shades (or `navy` for a third category)

## Components — `import { … } from '../../components/ui'` (adjust relative path)
- **`PageHeader`** `{ eyebrow?, title, description?, meta?, actions?, tabs? }` — replaces every navy banner.
- **`Card`** `{ as?, className }` · **`CardHeader`** `{ icon?, title, description?, badge?, actions?, divider? }`
  · **`CardBody`** (p-5) · **`CardFooter`** (border-top row, `justify-between`).
  For lists/tables inside a card, put them directly in `Card` (no CardBody) with `divide-y divide-line` rows `px-5 py-3`.
- **`StatCard`** `{ label, value, icon?, tone?(brand|navy|success|warning|danger|neutral), delta?, hint?, footer?, to?, loading?, error? }`
- **`Button`** `{ variant: primary|navy|secondary|ghost|danger|danger-soft|success|link, size: xs|sm|md|lg, icon?, iconRight?, loading?, to?, href? }` (+ any native props: `onClick`, `type`, `disabled`, `form` …)
  **`IconButton`** `{ icon, label, variant?, size? }` (label is required — it is the aria-label).
  `buttonClass({variant,size,className})` gives the class string for elements you can't swap.
- **`Badge`** `{ tone: neutral|brand|navy|success|warning|danger|info, dot?, pulse?, size: xs|sm, icon? }`
- **`Segmented`** `{ options:[{value,label,count?,icon?}], value, onChange, label, size?: sm|md, fluid? }` — tabs/filters.
- **`Table`, `THead`, `TH`, `TR`, `TD`** (or `TABLE.*` class strings) — identical tables everywhere.
- **`Field`** `{ label, hint?, error?, required?, htmlFor }` + **`Input`**, **`Select`**, **`Textarea`** (or `FIELD.input/select/textarea/label` class strings).
- **`Modal`** `{ open, onClose, title, description?, icon?, size: sm|md|lg|xl, footer?, dismissible? }` — portal, Esc, focus handling.
  Existing custom modals may keep their own portal/state logic — just restyle: overlay `bg-brand-950/50` (no blur),
  panel `rounded-card border border-line bg-surface shadow-pop`, light header `border-b border-line px-5 py-4`
  (no gradient header), footer `border-t border-line bg-subtle px-5 py-3`.
- **`EmptyState`**, **`ErrorState`**, **`Skeleton`**, **`SkeletonRows`**, **`Spinner`**, **`Callout`** `{tone, icon?, title?, children}`,
  **`Avatar`**, **`DescriptionList`** `{ items:[{label,value}], columns }`, **`SectionLabel`**, **`Toolbar`**, **`Meter`**.

## Page template
```jsx
<div className="flex flex-col gap-6">
  <PageHeader eyebrow="Administration" title="Employee directory" description="…" actions={<Button icon={UserPlus}>Add employee</Button>} />
  <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"><StatCard … /></section>
  <Card>
    <CardHeader title="Active employees" description="Showing 1–11 of 11" actions={<Segmented … />} />
    <Toolbar>{/* search + filters */}</Toolbar>
    <Table>…</Table>
    <CardFooter>…pagination…</CardFooter>
  </Card>
</div>
```
The layout already provides the page container (max-width, padding) — pages must not add their own
`max-w-[…] mx-auto` wrappers or outer padding.

## Rules for redesigning a module (non-negotiable)
- **Presentation only.** Do not change state, effects, handlers, API calls (`api.get/post/put/delete`),
  request payloads, realtime events, routes/links targets, role/permission checks, validation, data
  mapping/formatting logic or component props/exports. Moving JSX around is fine; every interactive
  element must keep its handler, `name`/`value`/`checked`/`onChange`, `disabled`, `type`, `form`, `ref`,
  `id`/`htmlFor` and aria attributes.
- Remove local copies of Panel/Badge/KpiCard/EmptyState/Segmented/etc. only when the shared component
  is a drop-in replacement; otherwise restyle them with tokens.
- Prefer tokens over hex. No new hex colours except inside charts (mirror the token hex values).
- Keep responsive behaviour working at 375 / 768 / 1024 / 1440px. No horizontal page scroll (tables may scroll inside their card).
- Keep `prefers-reduced-motion` handling; animations ≤ 250ms, transform/opacity only.
