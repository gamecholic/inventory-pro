import { defineConfig } from '@playwright/test'

/**
 * E2E tests boot the real Blood backend exe per spec file (see e2e/fixtures.ts)
 * on a random port with a throwaway SQLite DB. No shared DB, no `webServer` —
 * the fixture owns the app lifecycle so parallel spec files can never see each
 * other's data.
 *
 * Requires a built app first — `npm run test:e2e` chains
 * `npm run app:build && playwright test` explicitly. Do not run
 * `npx playwright test` directly from a clean clone.
 */
const isCI = !!process.env.CI

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: isCI ? 1 : 0,
  workers: isCI ? 2 : undefined,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  }
})
