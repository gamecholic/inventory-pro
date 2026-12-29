# UI — inventory-pro (shadcn-only)

## 1. Rule
Every UI element uses shadcn/ui primitives + theme CSS vars. No hard-coded colors that break dark/light, no non-shadcn chart/form/table libs.
Exception: fixed hues that must not follow the theme: POS payment buttons (cash emerald-500, card blue-500, split indigo-500, white text), the QR code (black/white), and semantic status colors with an explicit dark variant.

## 1b. App shell (shadcn dashboard example)
`App.tsx` follows `shadcn-ui/ui/apps/v4` dashboard: `SidebarProvider` with `--sidebar-width`/`--header-height` vars, `AppSidebar` (brand header + route nav), `SidebarInset` + sticky `SiteHeader` (trigger + translated page title), content in `@container/main > flex flex-col gap-4 py-4 md:gap-6 md:py-6`, page blocks padded `px-4 lg:px-6`. Icons: Lucide only (per `components.json`), not Tabler. No `NavUser` — single-user, no auth. Theme lives in Settings > General, not the header.

## 2. Theme (addition to spec — features.md has no theme requirement)
- Tailwind v4 `@custom-variant dark (&:is(.dark *))` in `index.css` + shadcn CSS vars (`--background`, `--chart-1`…`--chart-5`).
- `--success` / `--success-foreground` are the only added semantic tokens, used by the sidebar backup badge; both themes define them.
- `ThemeProvider` (next-themes with Vite) with `attribute="class"`, persisted choice, select in Settings > General (no header toggle).
- Charts reference `var(--chart-N)` / `var(--color-KEY)` only, never hex.

## 3. Forms
React Hook Form + `@hookform/resolvers/zod` + shadcn `Input/Select/Dialog/Table` controls; toasts via `sonner`. One Zod schema per form in `src/renderer/domain/*.ts`, shared by renderer validation and server API validation. Product (§4.1), stock adjust (§5.2), expense (§7.2), settings (§9) all follow this. Card action rows go in `CardFooter`, never loose in content.

## 4. Charts
Recharts v3 via shadcn `chart` block only: `ChartContainer`, `ChartTooltipContent`, `ChartLegendContent`, `ChartConfig`. Used by the dashboard panels and the reports that chart data (§8): bars, grouped bars, dual-axis, doughnut/pie, pie/bar toggle where offered, composed bar+line (basket size).

### Query input stability
Keep TanStack Query inputs stable between renders. Date-range builders that use
the current time must be memoized with only their actual period or filter
dependencies before being passed to a query hook. Do not call such builders
directly inside hook arguments: the changing timestamp creates a new query key,
which can cause repeated refetches and make charts or reports appear sluggish.

## 5. i18n / money / dates
react-i18next (Vite-safe; next-intl is Next-only), EN/TR dictionaries in `renderer/i18n/{en,tr}.ts`, instant switch in Settings. Money via `@/domain/money.formatMoney()` (pinned `$ € £ ₺` per §1.3, never raw Intl currency); display dates format ISO → store format in renderer only (`@/domain/dates.formatISO()`). Filters/pickers send ISO8601 UTC to the API — never formatted strings. `normalizeTR()` (ğ→g ş→s ç→c ö→o ü→u ı/İ→i) wraps every product search (§3.1, §4.3, §5.1).

## 6. Lists
Loading / error+Retry / empty states per §1.7 using shadcn `Skeleton` plus the page's existing alert/empty markup. Confirm dialogs for delete/archive/restore/reset/import via shadcn `AlertDialog`.

## 7. Date-range filtering (standard)
`components/date-range-picker.tsx` is the single date-range control for Sales (§6.2), Expenses (§7.4) and Reports (§8); the Dashboard uses its own period select. Pattern: trigger button (range in store date format) → popover with two independent calendars (left = start month, right = end month, month/year dropdowns, app-language locale) + preset chips below (today/week/month/year/last-month/last-year/last-5-years, translated). Selection commits immediately (all three pages apply the range on selection, no Apply step), converting to ISO day-bounds at the edge. Preset math lives in `@/domain/dates.presetRange()` (unit-tested). Visual reference (external, not in this repo): the master app's picker (`inventory-pro-master/.../SalesHistory.jsx`).
