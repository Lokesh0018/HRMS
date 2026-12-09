# SHM HRMS design system — Logo navy

Navy-led theme taken from the SHM logo: **navy #071F44** (wordmark/ring) leads, **royal #0C62B4** (swoosh)
is the accent, **bright #0F77D2** / **sky #4F9BE6** / **light #9CC3EC** support charts. White cards on a soft
blue-white canvas. Status: success green, warning gold (never orange), danger red.
**Reference implementation:** `src/pages/admin/AdminOverview.jsx` (dashboard) and `src/layouts/` (shell).

## Principles
1. **Hierarchy.** One `<PageHeader>` per page (serif `<h1>` + one-line description + main action on the right).
   Then a stat row, then content cards. One primary button per area.
2. **Cards** are plain white (`Card`, `CARD` = `glass`: white, hairline border, soft shadow), radius 20px, padding `p-5`/`p-6`.
   Card title row = title (16px medium) + muted one-line caption (13px `text-ink-4`) + optional round arrow link.
3. **Numbers** use `font-serif` (Fraunces). Text is Inter. Numbers in tables are right-aligned (`TD numeric`).
4. **Values on hover only** in charts (no permanent value labels/pills). Legends are small swatches under charts.
5. **No decorative pills or fake trend arrows.** Plain muted text for secondary facts ("4 of 6 in").
6. **Rhythm.** Section gap `gap-6`; card padding `p-5`/`p-6`; list rows `px-5 py-3`.
7. **Status always labelled** (dot + text). Visible focus rings; 4.5:1 contrast; labelled fields; 44px touch targets on phones.
8. **Motion** ≤ 300ms for interactions, transform/opacity only, `prefers-reduced-motion` respected (already global).

## Tokens (Tailwind classes from `src/index.css` `@theme`)
| Use | Class |
|---|---|
| Canvas / card / wells / hover | `bg-canvas` · `bg-surface` · `bg-subtle` · `bg-muted` |
| Borders | `border-line`, controls `border-line-strong` |
| Text | `text-ink` · `text-ink-2` · `text-ink-3` (secondary) · `text-ink-4` (meta only) |
| Brand | `brand-900` navy · `brand-500` royal (primary) · `brand-400` bright · `brand-50/100/200` tints · `cyan-*` = sky blue accent |
| Status | `success-*`, `warning-*` (gold), `danger-*`, `info-*` with 50/200/600/700 |
| Radius / shadow | `rounded-card` (20px) · `rounded-control` (12px) · `shadow-card` / `shadow-raised` / `shadow-pop` |
| Charts | `CHART.charcoal` (navy) · `CHART.blue` (royal) · `CHART.cyan` (sky) · `CHART.light` · `CHART.grey` |

## New building blocks (use them)
- **Tables:** `<Table scroll>` pins the header while a long list scrolls inside the card. `TH numeric` / `TD numeric`
  right-align numbers. Wrap per-row icon buttons in **`<RowActions>`** (`persistent` keeps primary actions like Approve/Reject always visible) (revealed on row hover/focus on desktop,
  always visible on touch). Raw-class tables: `TABLE.scroll`, `TABLE.num`, `TABLE.actions` (rows already have `group`).
- **Forms:** group fields with **`<FormSection title description icon aside columns={1|2|3}>`** (`aside` = per-section controls under the description; `stacked` = title above fields, for narrow cards/dialogs) (title column left on wide screens).
  Long forms end with **`<StickyActions hint="…">`**`<Button variant="secondary">Cancel</Button><Button>Save</Button></StickyActions>`
  (pinned to the bottom while scrolling). Labels above inputs; errors inline via `Field error`.
- **Modals:** shared `Modal` is a bottom sheet on phones (grab handle, slide-up), sticky header/footer, body scrolls.
  Custom modals: panel `shm-sheet glass-strong flex max-h-[92dvh] flex-col overflow-hidden rounded-t-[24px] sm:rounded-card`,
  header/footer `shrink-0`, body `min-h-0 flex-1 overflow-y-auto`, overlay `items-end sm:items-center`.
- **Toasts:** `import { notify } from '…/components/ui'` → `notify.success(title, body?)`, `notify.error(…)`,
  `notify.warning`, `notify.info`. Use after successful/failed actions. Replace `alert()` with `notify.error`.
  (Keep existing inline error messages for form validation; toasts are for action results.)
- **Empty states:** `EmptyState icon title description action` (branded ring + swoosh). Always give one clear action when one exists.
- **Loading:** `Skeleton` / `SkeletonRows` shaped like the content; avoid bare spinners for page/section loads.
- **StatCard `chart` prop:** a small visual under the number, e.g. `chart={<Meter value={x} max={y} />}` or
  `chart={<TickMeter ticks={28} height={22} total={t} segments={[{label,value,color}]} unit="people" />}`.
- **Charts:** `TickMeter`, `ColumnChart`, `RingChart`/`RingPanel`, `LineArea`, `MiniBars`, `CountUp` (see `charts.jsx`).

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
