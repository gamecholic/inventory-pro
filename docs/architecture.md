# Architecture — inventory-pro

Status: [DECIDED] = agreed, not locked. [OPEN] = needs decision.

## 1. Stack

- [DECIDED] Shell: standalone Blood 0.0.23 native Windows server in
  `blood-backend/`. `scripts/build-app.ts` builds the renderer, compiles
  `blood-backend/main.blood` with `blood build --release` into the windowless
  `Inventory Pro.exe` (PE subsystem switched to GUI in the build script; ~8 MB,
  no Node/Bun/Electron runtime on the shop PC), copies `out/web` beside it and
  runs the Inno Setup packager (`scripts/build-installer.ts`,
  `packaging/inventory-pro.iss`) into `%LOCALAPPDATA%\Programs\Inventory Pro`.
  The exe serves the renderer and the API on `127.0.0.1:5178` (tries
  5178–5188 for a free port) and opens the app in a Chrome/Edge tab
  (`--new-tab`, default-browser fallback). With Network access (LAN) enabled
  it binds `0.0.0.0` on the same port instead of loopback (features §1.11).
  The native shim in `win_native.c` + `win.blood` supplies Win32 dialogs,
  shell open, spawn, autostart, firewall, LAN IP and process helpers. The Bun
  server in `server/` remains as the compatibility/test reference and the
  Electron shim for `src/main/*`. Linux is not currently shipped.
- [DECIDED] Updates: installer-based (`blood-backend/updater.blood`, keeping
  the contract of `server/updater.ts`). The app polls the latest GitHub Release
  on launch, downloads the `Setup*.exe` asset and verifies its SHA-256 from the
  release's `checksums.txt` before executing it (a release without a checksum
  entry is refused). The installer runs silently and relaunches the app from
  its `[Run]` entry gated on `INVENTORY_RELAUNCH`; the successor reclaims the
  old port when it can (20 s wait) and opens no second tab; otherwise it takes
  a new port and opens one. The previous exe is kept as `<exe>.old` for
  rollback until the next launch deletes it. Releases are cut by
  `.github/workflows/release.yml` (verify:fast, Blood 0.0.23 + LLVM install,
  version bump, installer, checksums, tag + Release assets). Download
  progress is polled from the server; `scripts/mock-updater-server.mjs` +
  `INVENTORY_UPDATE_API_URL` provide a local update endpoint for testing.
- [DECIDED] Frontend: Vite + React + TypeScript + React Router (8 routes, lazy
  loaded with a skeleton fallback) + Zustand (ephemeral: cart,
  restart/updater UI) + TanStack Query over HTTP (query keys per
  page/filter, invalidate on mutations). The renderer calls `window.api.*`,
  installed by `renderer/lib/http-api.ts`, which POSTs `/api/<channel>`. i18n
  en/tr; theme by next-themes (class on `<html>`, choice in Settings > General).
- [DECIDED] DB: SQLite file per shop, same schema and file for both backends.
  The Blood backend uses `bsqlite` (`blood-backend/db.blood`), applies the
  schema with `CREATE TABLE/INDEX IF NOT EXISTS` when a database is opened and
  sets WAL, `synchronous=NORMAL`, 8000 KiB page cache, `busy_timeout=5000` and
  `foreign_keys=ON` (`temp_store=MEMORY` is refused by bsqlite; mmap/journal
  size pragmas are not set). The Bun reference still uses `bun:sqlite`, Drizzle
  ORM + migrations (`drizzle/`, migration `0008` adds the reporting indexes).
  Sale completion = one transaction (insert sale + lines, decrement stock).
  Cost-averaging (§5.3) and all analytics are computed server-side.
- [DECIDED] PWA: `renderer/public/manifest.webmanifest` + generated `web/sw.js`
  (from `renderer/pwa/sw.js`, cache id = package version, written by
  `vite.web.config.ts`). The worker caches the app shell and hashed
  `assets/`, never `/api/*`; navigation is network-first so renderer rebuilds
  are picked up even without a version bump. `registerServiceWorker()` runs in
  production builds only and only in a secure context — true for
  `127.0.0.1`, false for plain-HTTP LAN access, so LAN devices get the app
  without the offline shell. iOS still honours the manifest for Add to Home
  Screen (standalone over HTTP); Android falls back to a browser shortcut.
  `components/install-hint.tsx` shows a one-time iOS Safari hint (Share → Add
  to Home Screen), stored in localStorage and hidden in standalone mode. The
  window talks to the same local server: no shop data is cached, and the
  backend process must be running.
- [DECIDED] Validation: Zod schemas in `shared/` for forms + API payloads, both
  sides. A handler that throws `ZodError` answers 400 with the first issue;
  unknown channels 404; other failures 500 with the message.
- [DECIDED] Backup: JSON dump plus native XLSX writer/reader in the Blood
  backend (`blood-backend/backup.blood`, `excel.blood`, `zip.blood` — stored
  ZIP + CRC32 + inline-string cells, nine sheets: Settings, Categories,
  Suppliers, Products, Sales, SaleItems, ExpenseCategories, Expenses,
  StockAdjustments), features §9.4; hourly scheduled Excel via the server
  ticker (`blood-backend/app_server.blood` `AppTicker` + `backup_status.blood`,
  features §1.8); sidebar quick backup (§1.9); Windows-shell sync badge reader
  (`backup_status.blood`). Import replaces data after confirm + reload. The
  old-app Excel import (`blood-backend/legacy.blood`) maps legacy
  sheets/columns onto the same backup contract, then reuses `replaceAll()`.
  The Bun reference still uses ExcelJS in `src/main/db/`.
- [DECIDED] Print: one HTML receipt template shared by POS (§3.11) and Sales
  History (§6.4) → `window.print()` in the browser tab; print CSS lives in
  `index.css`. No thermal printing.
- [DECIDED] Tests: `vitest` for `src/shared` + renderer libs (`npm test`);
  `bun test` for DB, server and the `POST /api/<channel>` contract
  (`npm run test:bun`) against `:memory:`/temp SQLite with the `electron` module
  aliased to `server/electron.ts` (`tsconfig.bun.json`); `blood test` for the
  Blood backend (`blood-backend/*_tests.blood`: handlers, static path rules,
  math/validators, updater checksum parsing, JSON/Excel backup round-trips,
  legacy workbook mapping; uses `INVENTORY_TEST_DB` or
  `blood-backend/../databasetest/inventory.db`); Playwright for E2E
  (`npm run test:e2e`) against the Bun reference server. `e2e/fixtures.ts`
  spawns one isolated server + temp `INVENTORY_DATA_DIR` per spec file on a
  random port (`INVENTORY_NO_OPEN=1`, `HMR=0`), navigates `page` to it, and
  fails the test on uncaught `pageerror`/React `console.error`. It never
  reuses a running app. `npm run verify:fast` = typecheck + lint + both unit
  suites; `npm run verify` adds the web build + Playwright. `.husky/pre-push`
  runs it on every `git push`; the release workflow re-checks with
  `verify:fast` (no browser) and builds `app:installer` with the Blood
  toolchain.
- [DECIDED] Dates at API boundary: every request/response carries dates as
  ISO8601 UTC strings (`z.string().datetime()`). Renderer converts Date/preset →
  ISO at the edge via `shared/dates.toISO()`; server parses/stores/filters in
  UTC and returns ISO. SQLite stores ISO text. No local-format or epoch-ms on
  the wire. This kills TZ bugs in dashboard/report/chart filters.

## 2. Layout

```
blood-backend/{main,boot,runtime,app_server,web,win_native.c,win.blood,
         handlers*,handlers_catalog,handlers_expenses,handlers_analytics_*,
         handlers_lifecycle,settings,db,util,backup,backup_status,zip,excel,
         legacy,updater}.blood|.c               Blood native backend: HTTP/SSE
                                                  Exchange, Win32 shim, all
                                                  /api channels, backup/Excel,
                                                  updater, boot/lifecycle
blood-backend/*_tests.blood                       blood test suites
server/{boot,index,electron,updater,dialogs}.ts   Bun reference: boot/serve/update,
                                                  native dialogs, electron shim
src/main/{autostart,scheduledBackup}.ts           Run-key sync, hourly Excel timer
src/main/db/{client,schema,settingsStore,analytics,movements,backup,backupStatus,
         excel,legacyExcel,categories,suppliers,products,stock,sales,expenses}.ts
src/main/ipc/{settings,backup,catalog,sales,expenses,analytics}.ts
                                                  register*Ipc() -> POST /api/<channel>
src/renderer/{main.tsx,App.tsx}                    React mount, shell, providers
src/renderer/lib/{http-api,restart,pwa,utils}.ts   window.api over fetch, restart watch, SW
src/renderer/{pages,hooks,stores,components,i18n}  UI (8 pages, 5 settings tabs)
src/renderer/public/{manifest.webmanifest,icons/}  PWA manifest + install icons
src/renderer/pwa/sw.js                            service-worker template -> web/sw.js
src/shared/{api,api-surface,settings,products,sale,sales,stock,normalizeTR,
        money,dates,units,analytics,expenses,backup,updater}.ts (+ *.test.ts)
scripts/{build-app,build-installer,mock-updater-server.mjs,enable-lan.*,
         server-control.bat,server-restart.bat}
packaging/{inventory-pro.iss,icon.ico}
```

Runtime files: the install folder holds `Inventory Pro.exe` (Blood release
build), `vcruntime140.dll` (app-local VC runtime redistributable; the exe
imports it and fresh Windows 10 does not include it), `web/` (renderer build),
`icon.ico` and the optional LAN/server helper scripts. The app needs x64
Windows 10+ and a modern browser (Chrome, or Chromium Edge; a fresh Windows 10
has one via updates) - no Node/Bun/.NET/VC++ Redistributable install. The
database, backups and `launcher.log` live in
`%LOCALAPPDATA%\Inventory Pro` (overridable with `INVENTORY_DATA_DIR`); when
`%LOCALAPPDATA%\Inventory Pro\inventory.db` does not exist and an older
`%APPDATA%\Inventory Pro\inventory.db` does, that existing shop folder is used
instead so upgrades keep their data and default backup folder. `launcher.log`
stays in `%APPDATA%\Inventory Pro`. A custom database folder is remembered in
`db-location.json` beside the exe (repo root when running from source); the
pointer is read on each database-dir call and applied at boot.

## 3. Separation (enforced)

- Single native build: `scripts/build-app.ts` builds `out/web`, compiles
  `blood-backend/main.blood` with Blood release mode into
  `dist/app/Inventory Pro.exe`, switches the PE subsystem to Windows GUI, and
  copies `out/web/`, `icon.ico`, the app-local `vcruntime140.dll` (from the
  VS Build Tools redist, or `VCRUNTIME140_DLL`) and the helper scripts beside
  it. ESLint
  `no-restricted-imports` blocks renderer → `main/*`.
- Renderer never imports `main/*`, `fs`, DB or ExcelJS (ESLint). Shop data goes
  through `window.api.*` (typed by `shared/api-surface.ts`); direct network calls
  are limited to the transport/health/backup-event plumbing (`lib/http-api.ts`,
  `lib/restart.ts`, the LAN-info fetch and the `App.tsx` SSE watch).
- Contracts first: channel names + Zod input schemas in `shared/api.ts`, typed
  surface in `shared/api-surface.ts`, then the handler in
  `main/ipc/<domain>.ts` (Bun reference, registered via the
  `server/electron.ts` shim in `server/index.ts`) and the matching Blood
  handler in `blood-backend/handlers*.blood`, then the renderer hook. No `any`
  across the boundary.
- HTTP: `POST /api/<channel>` with `{ payload }`; `GET /api/health` (pid,
  version — used by single-instance detection and the restart watch);
  `GET /api/network-info` (LAN IP, port, bind state, URL); `GET
  /api/backup-events` (SSE for scheduled-backup failures, 15 s heartbeat).
  The Blood implementation uses the `http` package Exchange/SSE hub
  (`blood-backend/app_server.blood`): all 75 `shared/api.ts` channels plus the
  internal `app:stop`, Zod-compatible 400 validation messages, unknown channel
  404, non-POST 405 `Use POST`, 500 plain-text runtime errors.
- Static serving: `out/web` in dev (`INVENTORY_WEB_ROOT`/`WEB_ROOT`), `web/`
  beside the exe when packaged. Blood's `web.blood` serves GET/HEAD itself with
  precompressed `.br`/`.gz` content negotiation; hashed `assets/` are immutable
  for a year, the HTML shell is `no-store`, `sw.js` and the manifest are
  `no-cache` (updates must be noticed), and unknown extension-less paths fall
  back to the SPA shell (`HashRouter`). The manifest is served as
  `application/manifest+json`; traversal attempts and missing extension files
  stay 404.
- Settings live in a `settings` key-value table (one JSON row per section),
  merged over `shared/settings.ts` defaults. Stored legacy flags are migrated on
  read (`backupOnClose` / `autoBackup` → `scheduledBackup`, `startMaximized`
  dropped). Display prefs (language/currency/dates) are read from the
  `['settings']` TanStack Query cache.
- The server is trusted and local by default. There is no authentication by
  design; LAN access is opt-in (see §4 and §5).

## 4. Must-not-break (from features.md)

Single-user offline-first, no auth/cloud. No hold/park sale (§3.12), no bulk
product actions (§4.4), no stock history log (§5.4), no recurring
expenses/attachments (§7.2), no report CSV/print (§8.16). Receipt #
`INV-YYYYMMDD-HHmmss` + business identity + header/footer everywhere (§1.4,
§3.11).

LAN sharing (features §1.11) is the one network surface: it is off by default,
has no login, and exposes the same data to any device on the network that knows
the address. It is documented to the user and must stay opt-in.

## 5. Approved deviations and additions (owner-signed)

- Theme toggle in Settings > General (`Light` / `Dark` / `System`). The spec has
  no theme requirement; the choice is stored by next-themes, not the DB.
- Installable PWA (features §1.12): manifest, icons and an app-shell service
  worker so the app can open as a standalone window from Chrome/Edge. This is
  a packaging surface, not a second deployment: it serves the same local
  server and caches no data. A Chrome/Edge install is limited to
  `127.0.0.1`; iOS Add to Home Screen still works over the plain-HTTP LAN
  address, without the offline shell.
- Update restart overlay: installing an update stops the local server, so the
  browser tab would look frozen (the page still runs, every request fails). The
  renderer shows a full-screen overlay (indeterminate progress, restart steps,
  elapsed seconds) and a background watch polls `/api/health` until a *different*
  instance answers — then the tab reloads itself (`src/renderer/lib/restart.ts`,
  `src/renderer/components/restart-overlay.tsx`). The same watch is used for
  settings restarts (Network access / database folder): `app:restart` starts its
  own successor in-process (no helper `.bat`, no second `--restart` instance,
  no console window from the installed GUI exe) and then shuts down gracefully
  after the HTTP answer. The relaunch comes back on the same port and opens no
  second tab: the successor gets `INVENTORY_RELAUNCH=1` + `INVENTORY_RELAUNCH_PORT`
  (from `blood-backend/handlers_lifecycle.blood` / `server/index.ts` for a
  restart, from the installer's `[Run]` entry for an install —
  `blood-backend/updater.blood` / `server/updater.ts` pass them to Setup.exe),
  plus `INVENTORY_RELAUNCH_PID` on the Blood restart path so it waits for the
  old process to exit before reading the settings DB, and `main.blood` /
  `boot.blood` (or `server/boot.ts`) honour them. Boot retries the settings
  read briefly when SQLite is still locked by the draining old process instead
  of falling back to defaults (which would silently bind `127.0.0.1` and drop
  LAN access until the exe is killed and relaunched).
- Reports: extra insight reports beside the spec's 5 (§8) — reorder, dead stock,
  basket, discounts, card fees, frequently bought together, low margin, stock
  value by category/supplier, and year-over-year (own year picker; revenue and
  profit per month against the same months of the previous year, plus totals).
  The full list and groups are features §8.6–§8.15.
- Stock price-history chart + silent `stock_adjustments` log incl. prices. §5.4
  forbids shown history; the log has no UI except this chart.
- Expense category manager dialog (§7.1 names only Add buttons; edit/delete
  needs a list).
- Sales/expenses default filter window is the Last 1 Month preset
  (`presetRange` = trailing 30 days), not the current calendar month (§6.2, §7.4).
- Tax rows omitted everywhere: no tax source exists, so `> 0` never fires
  (§6.3, §6.4).
- Sidebar quick backup and sync badge (features §1.9): writes to the same
  `inventory-YYYY-MM-DD-HHMM.xlsx` naming and one-file-per-day retention as
  scheduled backups, with no dialog. The sidebar reports the newest Excel
  backup's name and cloud state from the Windows shell overlay index
  (`SHGetFileInfoW` + `SHGFI_OVERLAYINDEX` in `win_native.c`; PowerShell from
  the Bun reference) compared with a file that has not changed for 10 minutes. No cloud API
  or account is contacted, and an absent badge is reported as unavailable rather
  than guessed. File badges are painted by provider shell extensions, not a
  queryable cloud API, so the state is only as current as Explorer's.
- LAN sharing (features §1.11): `Network access (LAN)` switch, LAN URL + QR code,
  a UAC firewall helper for TCP 5178 (the exe self-elevates with
  `--add-firewall-rule --port N`; `scripts/enable-lan.ps1` remains the fallback
  when bundled beside the exe), and an automatic server restart when the
  setting changes. The host binds `0.0.0.0` instead of `127.0.0.1`; the LAN IP
  prefers `192.168.*` > `10.*` > `172.16–31.*`. No account, relay or cloud.
- `Start with Windows` (features §9.1) replaces the old Electron
  `startMaximized` flag: per-user `HKCU\...\Run` value pointing at the installed
  exe, reconciled at every launch by `src/main/autostart.ts`.
- About tab (features §9.5) with version + manual update check; the
  `Restart server` card lives in Settings > General (features §1.10/§9.1). The CLI modes
  `Inventory Pro.exe --restart | --stop` and the bundled
  `server-control.bat` / `server-restart.bat` provide the same control outside
  the app.
- Native file/folder dialogs come from the Win32 shim (`win_native.c` +
  `win.blood` in Blood, using `GetOpenFileNameW`/`GetSaveFileNameW` and
  `SHBrowseForFolderW`; the Bun reference in `server/dialogs.ts` uses
  PowerShell + WinForms) because a browser cannot return an absolute path.
  Deterministic file operations (exports, imports, folder pickers) still show
  Windows dialogs; there are no browser file inputs (`INVENTORY_TEST_DIALOG_RESPONSE`
  is a test-only hook).

## 6. Legacy import mapping (old-app Excel → current DB)

- Source sheets use lowercase names (`categories`, `products`, `sales`, `sale_items`, `expense_categories`, `expenses`, `stock_adjustments`, `product_price_history`, `settings`); required: categories, products, sales, sale_items, settings.
- Core column mappings: `stock_quantity` → `stock_qty`, `min_stock_threshold` → `min_stock`, `receipt_number` → `receipt_no`, `discount_amount` → `discount`, `total_amount` → `total`, `quantity` → `qty`, `total_price` → `line_total`, `historical_cost_price` → `unit_cost`, `expense_date` → `date`, `reference_number` → `reference`.
- Status flags: `is_deleted`/`deleted_at` → `archived_at`; `is_returned` → sale `status` (`canceled` + `canceled_at` parsed from the `CANCELED:` note timestamp, else `updated_at`). Stock-adjustment `reference` is merged into the current `reason` text.
- Settings: legacy key/value/type rows map onto the nested sections (language, currency, date format, notifications, card fee, business identity, receipt header/footer); unmapped keys fall back to current defaults. Expense `transfer`/`bankTransfer`/`bank_transfer` → `bank`, anything outside the current payment lists → `other`. Sales accept only cash/card/split and reject anything else before any write.
- Price history: legacy `product_price_history` rows become zero-quantity priced `stock_adjustments` (the stock price chart reads that table); one `initial` baseline per product (current stock minus legacy movements, at current prices) anchors the chart. The chart orders by (`created_at`, `id`).
- Intentionally unsupported (no current column): supplier `tax_id`/`website`/`notes`, product `image_path`, sale `cashier`/split details, expense `receipt_image_path`, category `updated_at`.

## 7. Runtime and operations

Start-up order in `blood-backend/main.blood` (Bun reference `server/boot.ts`):

1. Handle `--add-firewall-rule --port N` (netsh rule for TCP N, then exit).
2. Handle `--restart` / `--stop` (stop the running instance, then exit or
   continue).
3. Clean leftover installer temp files and `<exe>.old` from a previous update.
4. Pick the port: a relaunch waits for its old port up to 20 s, then for the
   old pid (`INVENTORY_RELAUNCH_PID`) up to 10 s before reading settings; an
   explicit `PORT` is reused if healthy or free; otherwise scan 5178–5188 for a
   healthy instance (reopen its tab and exit) or a free port.
5. Read `general.networkAccess` to choose the bind host (`0.0.0.0` /
   loopback), retrying briefly if the draining old process still holds the
   settings database. Reconcile the Start-with-Windows Run entry with
   `general.autoStartOnLogin` (non-fatal).
6. Open the SQLite database (same schema with `IF NOT EXISTS`; no runtime
   migrations), start the Exchange HTTP server + SSE hub + ticker, which also
   runs the hourly backup check.
7. Open a Chrome/Edge tab (skipped on a relaunch that reclaimed its port).

Environment variables (development/testing; the installed app needs none):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | unset | Explicit HTTP port to try first (range is `PORT`…`PORT+10`) |
| `HOST` | from `networkAccess` | Override the bind address |
| `VITE_PORT` | `5173` | HMR dev server |
| `HMR` | unset | `0` disables Vite HMR and serves `out/web` statically |
| `INVENTORY_WEB_ROOT`, `WEB_ROOT` | `web/` beside the exe, else `out/web` | Renderer build to serve |
| `INVENTORY_DATA_DIR` | `%LOCALAPPDATA%\Inventory Pro` (existing `%APPDATA%\Inventory Pro` reused) | DB and default backups |
| `INVENTORY_DRIZZLE_DIR` | `drizzle/` beside the exe | Bun reference only |
| `INVENTORY_UPDATE_API_URL` | GitHub `releases/latest` | Local updater mock |
| `INVENTORY_NO_OPEN` | unset | `1` skips opening a browser (headless E2E) |
| `INVENTORY_TEST_DIALOG_RESPONSE` | unset | Test hook: canned path for `showNativeDialog()` (empty string = Cancel) — never set by the app |
| `INVENTORY_RELAUNCH`, `INVENTORY_RELAUNCH_PORT` | unset | Internal restart/install handover |
| `INVENTORY_RELAUNCH_PID` | unset | Internal: pid of the restarting old process to wait for before reading settings |

Logs go to `%APPDATA%\Inventory Pro\launcher.log` (the exe has no console);
fatal start-up errors also show a Windows message box. The single instance is
detected through `/api/health`; `--restart`/`--stop` stop it gracefully through
`/api/app:stop` and fall back to terminating the pid after 4 s.
