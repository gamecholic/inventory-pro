## Summary
<!-- What changed and why. Link the issue/spec section if applicable. -->

## Type of change
- [ ] Bug fix
- [ ] New feature
- [ ] Refactor (no behavior change)
- [ ] Docs / infra only

## Verification
- [ ] `npm run verify:fast` passes locally
- [ ] `npm run verify` passes locally (if UI/flow touched)
- [ ] New/changed behavior covered by tests (Vitest / `blood test` / Playwright)
- [ ] No new `any` across the renderer↔backend boundary
- [ ] Renderer still imports no Node `fs`/DB modules

## Docs
- [ ] `docs/features.md` updated if user-visible behavior changed
- [ ] `docs/architecture.md` updated if system/IPC/DB changed
- [ ] `AGENTS.md` updated if workflow/commands changed

## Notes for reviewers / agents
<!-- Risks, migration steps, follow-ups. -->
