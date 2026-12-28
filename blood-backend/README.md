# inventory-pro — Blood backend

Standalone native Windows port of the inventory-pro backend, written in
[Blood](https://blood-lang.org) 0.0.23. It is the backend that ships in
`Inventory Pro.exe` (~8.5 MB release build, no Node/Bun/Electron runtime on the
shop PC), serves the built renderer from `web/` and implements the complete
`/api` contract of `src/shared/api.ts` (75 channels) on the same SQLite
file/schema as the Bun reference in `server/`.

The shop PC only needs this exe plus Chrome/Edge (or any browser). The app runs
as a local HTTP server on `127.0.0.1:5178` (tries 5178–5188; `PORT` overrides
the first port tried) or `0.0.0.0` when Network access (LAN) is enabled, and
opens a new tab in the user's browser.

## Files

| File | Purpose |
| --- | --- |
| `main.blood` | Entry point: CLI modes (`--stop`, `--restart`, `--add-firewall-rule`), service layers, boot/relaunch flow |
| `boot.blood` | Paths (`user_data_dir` with legacy `%APPDATA%` fallback, `resolve_web_root`), single-instance/health probe, relaunch, stop, firewall, browser open, `<exe>.old` cleanup |
| `runtime.blood` | Shareable `Runtime` service: bound port/host and shutdown hook |
| `app_server.blood` | `http.Exchange` routes: `POST /api/<channel>`, `GET /api/health`, `GET /api/network-info`, SSE `/api/backup-events`, static fallback, hourly ticker (`AppTicker`) |
| `web.blood` | Static serving for GET/HEAD: content types, `.br`/`.gz` negotiation, cache headers, traversal rejection, SPA fallback |
| `win.blood` + `win_native.c` | Native Win32 shim used through Blood FFI: file/folder dialogs, shell open, spawn with env, HKCU Run autostart, firewall/UAC, LAN IP, process kill, shell sync overlay |
| `db.blood` | DB path resolution (`INVENTORY_DATA_DIR`, `db-location.json`, `%LOCALAPPDATA%`/legacy `%APPDATA%`), `bsqlite` setup, schema `CREATE TABLE/INDEX IF NOT EXISTS`, row helpers |
| `handlers.blood` | Channel dispatch table (all 75 API channels + internal `app:stop`) |
| `handlers_lifecycle.blood` | App/network/db/updater/backup channels |
| `handlers_catalog.blood` | Products, categories, suppliers, stock, sales |
| `handlers_expenses.blood` | Expenses and expense categories |
| `handlers_analytics_a.blood`, `handlers_analytics_b1.blood`, `handlers_analytics_b2.blood` | Analytics channels |
| `settings.blood` | Settings read/write, validation, defaults |
| `util.blood` | Money math, stock status, Turkish normalization, JSON string/number formatting, validators, time helpers |
| `backup.blood` | JSON backup collect/replace (SQL-literal inserts in one transaction) |
| `backup_status.blood` | Backup directory info, sync badge / shell overlay reader, scheduled-backup bookkeeping |
| `zip.blood` | Minimal ZIP writer (stored + CRC32) and reader (deflate via stdlib) + XLSX parser |
| `excel.blood` | XLSX backup writer/reader: 9 sheets (Settings, Categories, Suppliers, Products, Sales, SaleItems, ExpenseCategories, Expenses, StockAdjustments) |
| `legacy.blood` | Old-app Excel workbook → current backup contract mapping |
| `updater.blood` | GitHub Releases check/download/SHA-256 checksum/installer spawn (`Updater` service) |
| `*_tests.blood` | `blood test` suites: handlers, static path rules, math/validators, updater checksum, JSON/Excel round-trips, legacy mapping |
| `compare.mjs`, `bench.mjs`, `bench-results.json` | Early 15-channel parity/benchmark harnesses (historical; the portable build now covers all channels) |
| `ui-web-example/` | Separate Blood package demonstrating `ui.web` (not part of the backend build) |
| `package.blood`, `package.lock` | Blood manifest/dependency lock (`bsqlite`, `http`) |

## HTTP contract

- `POST /api/<channel>` with JSON body `{"payload": ...}` → JSON result.
- `GET /api/health` → `{"ok":true,"version":"1.3.18","pid":...}`.
- `GET /api/network-info` → LAN IP, port, bind state, URL.
- `GET /api/backup-events` → SSE stream for scheduled-backup failures (15 s heartbeat).
- Non-POST on a channel path → `405` plain text `Use POST`.
- Unknown channel → `404` plain text `Unknown channel: <channel>`.
- Body parsing mirrors TS: missing/malformed/non-object body or missing `payload`
  passes `undefined`; `"payload": null` is explicit JSON null.
- Validation errors → `400` plain text with the Zod-compatible first-issue message.
- Runtime/business errors → `500` plain text with the error message.

### Static frontend

GET/HEAD outside `/api` is served from the web root (other methods `405` with
`Allow: GET, HEAD`):

- `/` and directory paths serve `index.html`; precompressed `.br`/`.gz` twins are
  content-negotiated with `Vary: Accept-Encoding`.
- Hashed `assets/` are `public, max-age=31536000, immutable`; the HTML shell is
  `no-store`; `sw.js` and `manifest.webmanifest` are `no-cache`; the manifest
  is served as `application/manifest+json`.
- Extension-less missing paths fall back to the SPA shell (`HashRouter`);
  missing extension files, traversal attempts, percent-encoded separators and
  reserved Windows device names stay `404`; a missing `index.html` gives `503`.

Web root resolution: `INVENTORY_WEB_ROOT`, then `WEB_ROOT`, then `web/` beside
the executable, then `out/web` beside/under the working directory.

## Database resolution

Order used by `resolve_db_path()`:

1. `INVENTORY_DATA_DIR` (append `inventory.db` if the value is a directory path).
2. `dir` in `db-location.json` in the current working directory.
3. `dir` in `db-location.json` next to the executable.
4. `%LOCALAPPDATA%\Inventory Pro\inventory.db`, or the legacy
   `%APPDATA%\Inventory Pro\inventory.db` when that older folder still holds an
   `inventory.db` and the LocalAppData copy does not exist (so existing shop
   installs keep their data and default backups).

`open_database()` sets WAL, `synchronous=NORMAL`, `foreign_keys=ON`,
`busy_timeout=5000`, 8000 KiB cache and applies the schema with
`CREATE TABLE/INDEX IF NOT EXISTS` (`bsqlite` refuses `temp_store=MEMORY`).
`launcher.log` stays in `%APPDATA%\Inventory Pro\launcher.log`.

## Build, run and verify

Requires Blood 0.0.23 and, on Windows, LLVM's `clang` on `PATH` (e.g.
`C:\Program Files\LLVM\bin`). `npm run app:build` at the repo root builds the
renderer, runs `blood pkg fetch` to populate/verify the locked official Blood
packages, compiles this backend to `dist/app/Inventory Pro.exe`, patches the PE
subsystem to GUI and copies `web/`, `icon.ico`, `vcruntime140.dll` and helper
scripts beside it.

```powershell
$env:PATH = "C:\Program Files\LLVM\bin;" + $env:PATH
blood pkg fetch
blood check
blood test
blood build --release -o inventory_blood_backend.exe
```

`blood test` reads `INVENTORY_TEST_DB` (default `..\databasetest\inventory.db`).

Run manually against a scratch data dir:

```powershell
$env:PORT = "5192"
$env:INVENTORY_DATA_DIR = "$env:TEMP\ip-data"
$env:INVENTORY_NO_OPEN = "1"
$env:INVENTORY_WEB_ROOT = "C:\Code\inventory-pro\out\web"
.\inventory_blood_backend.exe
```

Useful env vars: `PORT` (first port tried), `HOST` (override bind address),
`INVENTORY_DATA_DIR`, `INVENTORY_WEB_ROOT`/`WEB_ROOT`, `INVENTORY_NO_OPEN=1`
(no browser tab), `INVENTORY_RELAUNCH=1` + `INVENTORY_RELAUNCH_PORT` (+
`INVENTORY_RELAUNCH_PID` for an in-process restart; internal restart/install
handover), `INVENTORY_UPDATE_API_URL` (local updater mock),
`INVENTORY_TEST_DIALOG_RESPONSE` (test-only canned dialog path; empty string =
Cancel).

## Verification status

- `blood check`: ok
- `blood test`: 16/16 tests pass (handlers, static, math/validators, updater
  checksum parsing, JSON backup round-trip, Excel backup round-trip, legacy
  Excel mapping)
- Live smoke verified: `/api/health`, all channel groups, static assets with
  br/gzip + cache headers, SPA fallback, 404/405 errors, `backup:quick` XLSX,
  JSON/Excel export+import round-trip, `db:reset`, `app:restart` + `--stop`
  (including with `PORT` set), updater check/download with valid and mismatched
  SHA-256, `%APPDATA%` legacy DB fallback
- `npm run app:build` → `dist/app/Inventory Pro.exe` (PE subsystem 2, ~8.5 MB);
  `npm run app:installer` → Inno Setup installer installs and runs the exe
  (`/api/health`, `/`, `app:ping`) and uninstalls cleanly
- `npm run verify:fast`: passing (untouched Bun/TS reference side)

## Notes / differences

- `bsqlite` is a pure-Blood SQLite implementation; SQL is parsed per call, so
  raw SQL-heavy endpoints are somewhat slower than native C SQLite while
  still comfortably serving a shop LAN. Memory footprint is ~10 MB working set.
- `percent_decode` leaves malformed `%` escapes literal instead of a JS
  `URIError`.
- One SQLite connection is kept open behind the runtime mutex.
- `server/` (Bun/TypeScript) remains as the reference implementation and
  test/e2e target; the Blood backend is the shipped one.
