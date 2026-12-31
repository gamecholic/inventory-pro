# AGENTS.md — inventory-pro

Keep this file tight: only rules no check can enforce. Everything checkable lives in `eslint.config.js` or a test.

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
- Schema change: update `src/backend/db.blood` (`CREATE TABLE/INDEX IF NOT EXISTS`), keep existing DBs opening, prove `blood check` + `blood test`.
- New channel: `src/renderer/domain/api.ts` + `src/renderer/domain/api-surface.ts` + Blood handler + validation + test; update OpenAPI schemas and run `npm run api:openapi`.
- Behavior or contract change: update the matching doc.
