# AGENTS.md — inventory-pro

Always-loaded. Keep tight.

## Stack
Bun (Windows single-process server) + Vite + React + TypeScript + Tailwind + shadcn/ui + Recharts + react-i18next + Zustand + Drizzle + bun:sqlite (server only) + React Hook Form + Zod + Vitest + Playwright. Details in `docs/architecture.md`.

## Sources of truth
- `docs/features.md` — what the app does. Never contradict it. Theme toggle is the only addition (not in spec).
- `docs/architecture.md` — system, IPC, DB, updater, tests. Read before coding.
- `docs/ui.md` — shadcn-only UI rules, theme, forms, charts. Read before touching renderer.

## Boundaries
- Renderer never imports `main/*`, `fs`, DB, ExcelJS. All data via `window.api.*` (fetch-based `renderer/lib/http-api.ts`), validated with Zod in `shared/`.
- UI uses shadcn components + CSS vars only. No custom colors that break dark/light.
- Turkish `normalizeTR()` on every product search path. Money/dates via `shared/` helpers.

## Test layers
- `npm run test` (Vitest): pure `src/shared/*` + renderer libs on Node.
- `npm run test:bun`: DB + `POST /api/<channel>` contract tests (`src/server/api.integration.test.ts`) on temp SQLite.
- `npm run test:e2e`: builds web, spawns an isolated Bun server + temp DB per spec file (`e2e/fixtures.ts`), fails on uncaught browser errors. Never reuse a running app instance.
- `.husky/pre-push` runs `npm run verify` on every `git push` (escape hatch: `git push --no-verify`); the release workflow re-checks with `verify:fast`.

## Workflow
1. Use `package.json` scripts; don't invent. 2. Smallest diff per `docs/features.md`.
3. Install libs via the package-manager CLI (`npm i -S/-D <pkg>`, `npx shadcn@latest add <component>`) — never hand-write version numbers into `package.json`.
4. Verify: `npm run verify:fast` while iterating; `npm run verify` before declaring done (adds web build + isolated Playwright E2E). Never claim success on a red suite.

## Running one thing (targeted, no full suite)
- Single Vitest file: `npx vitest run src/shared/money.test.ts`.
- Single bun test file: `bun test --tsconfig-override ./tsconfig.bun.json src/main/db/products.test.ts` (if present).
- Single E2E spec: `npm run build:web && npx playwright test e2e/pos.spec.ts`.
- Typecheck only: `npm run typecheck`. Lint only: `npm run lint`.

## Definition of done (merge gate)
- `npm run verify` green on the change (enforced locally by `.husky/pre-push` on every `git push`; the release workflow re-checks with `verify:fast`).
- No uncommitted generated artifacts (`out/`, `dist/`, `test-results/`) in the diff.
- Docs updated when behavior or contracts change (see PR template).
- New IPC channel = entry in `shared/api.ts` + `shared/api-surface.ts` + handler + Zod schema + contract test in `src/server/api.integration.test.ts`.
- New user-visible string added to both `en` and `tr` i18n bundles.

## Merge confidence rules
- Never push with `--no-verify` except the release workflow (already does). If pre-push fails, fix; do not bypass.
- Work on a feature branch; open a PR; let CI run before merging. Do not commit directly to `master`.
- Keep diffs small and scoped; one concern per commit. Squash on merge.
- If a change touches DB schema, add a Drizzle migration and confirm `test:bun` passes on a fresh DB.
