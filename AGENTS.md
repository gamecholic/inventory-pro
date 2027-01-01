# AGENTS.md — inventory-pro

Keep this file tight: only rules and cold-start routing no check can enforce. Everything checkable lives in `eslint.config.js` or a test.

## Cold start (do not survey the repo)
Go straight to the file for the task below. Do not `ls`/grep the tree, open `package.json`, or read whole docs first.
- `docs/features.md` (~50 KB) and `docs/architecture.md` (~23 KB): grep the heading and read only the matching section.
- `openapi.yaml` (~134 KB, generated): never read or edit it. Edit `src/backend/openapi.blood` / `src/backend/openapi_schemas.blood`, then `npm run api:openapi`.
- Run only the affected test while iterating: `npm test -- <test-file>` (vitest), `npm run test:backend` (Blood). Before done: `npm run verify:fast`, then `npm run verify`.
- Blood edits (`src/backend`): load the `blood` skill for language/API details; don't read Blood std sources. Inner loop from `src/backend`: `blood test` (targeted; auto-picks sibling `*_tests.blood` + callers, no `blood check` per edit). Look up APIs with `blood map --sig '<pattern>'` / `blood show --sig <sym>`; other commands via `blood --help`. Backend is pinned to Blood 0.0.30.

## Task router
- Page/UI: `src/renderer/pages` (one folder per page) + matching `src/renderer/hooks`; shared UI `src/renderer/components`; i18n `src/renderer/i18n`; rules `docs/ui.md`.
- Domain math/validation: `src/renderer/domain` (Zod schema + colocated test).
- API channel: `src/renderer/domain/api.ts` (channel + Zod) → `src/renderer/domain/api-surface.ts` → dispatch in `src/backend/handlers.blood` + handler (`src/backend/handlers_catalog.blood`, `src/backend/handlers_expenses.blood`, `src/backend/handlers_lifecycle.blood`) → test in `src/backend/handlers_tests.blood` → `src/backend/openapi_schemas.blood` → `npm run api:openapi`.
- Analytics: `src/backend/handlers_analytics_a.blood`, `src/backend/handlers_analytics_b1.blood`, `src/backend/handlers_analytics_b2.blood`.
- DB/schema/pool: `src/backend/db.blood`, `src/backend/db_pool.blood`, `src/backend/migrations.blood`, `src/backend/migrations/`.
- Backup/Excel/legacy import: `src/backend/backup.blood`, `src/backend/excel.blood`, `src/backend/legacy.blood`.
- Updater/restart/LAN/boot: `src/backend/updater.blood`, `src/backend/boot.blood`, `src/backend/app_server.blood`.
- Backend file guide: `src/backend/README.md`. Contract/E2E: `tests`, `e2e`.

## Sources of truth
- `docs/features.md` — product behavior. Never contradict it.
- `docs/architecture.md` — system, IPC, DB, updater and test decisions.
- `docs/ui.md` — shadcn-only UI rules.
- `openapi.yaml` — HTTP contract generated from `src/backend/openapi.blood`; frontend contract test + E2E Ajv keep it honest.

## Workflow
Use `package.json` scripts. `npm run verify:fast` while iterating; `npm run verify` before declaring done. Never claim success on a red suite.

- `npm run verify:fast` gates the backend too (runs `blood check` + `blood test` in `src/backend`). Never claim success on a red suite.
- Smallest diff per the spec; one concern per commit; feature branch + PR; never push `--no-verify`.
- Install packages with `npm i -S/-D` or `npx shadcn@latest add`; never hand-write versions.
- Schema change: add a new SQL file + journal entry in `src/backend/migrations/` (never edit applied migrations), keep existing DBs opening, prove `blood check` + `blood test`; `src/backend/migrations_tests.blood` covers upgrade paths.
- New channel: `src/renderer/domain/api.ts` + `src/renderer/domain/api-surface.ts` + Blood handler + validation + test; update OpenAPI schemas and run `npm run api:openapi`.
- Behavior or contract change: update the matching doc.
