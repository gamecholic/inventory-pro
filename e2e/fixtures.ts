import { spawn, execSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test as base, expect } from '@playwright/test'
import { validateRequest, validateResponse } from './openapi'

const REPO_ROOT = process.cwd()
const APP_EXE = process.env.INVENTORY_APP_EXE ?? join(REPO_ROOT, 'dist', 'app', 'Inventory Pro.exe')

export { expect }

/** POST to a channel on the isolated test server (same contract as window.api). */
export async function api<T>(appUrl: string, channel: string, payload?: unknown): Promise<T> {
  const body = payload === undefined ? {} : { payload }
  validateRequest(channel, body)
  const response = await fetch(`${appUrl}/api/${encodeURIComponent(channel)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!response.ok) {
    throw new Error(`${channel} → ${response.status}: ${await response.text()}`)
  }
  const result: unknown = await response.json()
  validateResponse(`/api/${channel}`, 'post', result)
  return result as T
}

type WorkerFixtures = { appUrl: string }

/**
 * Playwright runs each spec file in its own worker process, so a worker-scoped
 * server gives each file a fresh DB and port. The fixture spawns the real Blood
 * backend exe (`dist/app/Inventory Pro.exe`, built by `npm run test:e2e`) with a
 * throwaway `INVENTORY_DATA_DIR`, so E2E exercises the shipped server.
 */
export const test = base.extend<object, WorkerFixtures>({
  appUrl: [
    // Playwright requires an object-destructuring first parameter here.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      if (!existsSync(APP_EXE)) {
        throw new Error(`Blood app exe not found: ${APP_EXE}. Run: npm run app:build`)
      }
      const dataDir = mkdtempSync(join(tmpdir(), 'inventory-pro-e2e-'))
      const port = 5400 + Math.floor(Math.random() * 500)
      const appUrl = `http://127.0.0.1:${port}`
      const isWindows = process.platform === 'win32'

      const env: NodeJS.ProcessEnv = {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        INVENTORY_WEB_ROOT: join(REPO_ROOT, 'out', 'web'),
        INVENTORY_DATA_DIR: dataDir,
        INVENTORY_NO_OPEN: '1'
      }
      delete env.INVENTORY_RELAUNCH
      delete env.INVENTORY_RELAUNCH_PORT
      delete env.INVENTORY_RELAUNCH_PID

      const proc: ChildProcess = spawn(APP_EXE, [], {
        cwd: REPO_ROOT,
        env,
        stdio: ['ignore', 'pipe', 'pipe']
      })

      let logs = ''
      proc.stdout?.on('data', (chunk) => { logs += String(chunk) })
      proc.stderr?.on('data', (chunk) => { logs += String(chunk) })

      const deadline = Date.now() + 20_000
      let healthy = false
      while (Date.now() < deadline) {
        if (proc.exitCode !== null) break
        try {
          const response = await fetch(`${appUrl}/api/health`, {
            signal: AbortSignal.timeout(500)
          })
          if (response.ok) {
            validateResponse('/api/health', 'get', await response.json())
            healthy = true
            break
          }
        } catch {
          // server not up yet
        }
        await new Promise((resolve) => setTimeout(resolve, 200))
      }

      if (!healthy) {
        proc.kill()
        throw new Error(`E2E Blood backend failed to start on port ${port}.\n${logs}`)
      }

      const networkInfo = await fetch(`${appUrl}/api/network-info`)
      validateResponse('/api/network-info', 'get', await networkInfo.json())

      await use(appUrl)

      try {
        await fetch(`${appUrl}/api/app:stop`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ payload: {} }),
          signal: AbortSignal.timeout(2000)
        })
      } catch {
        // ignore — process exit below is the real cleanup
      }
      for (let i = 0; i < 20 && proc.exitCode === null; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      if (proc.exitCode === null) {
        if (isWindows && proc.pid) {
          try { execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: 'ignore' }) } catch { /* already gone */ }
        }
        proc.kill()
      }
      try {
        rmSync(dataDir, { recursive: true, force: true })
      } catch {
        // ignore
      }
    },
    { scope: 'worker' }
  ],

  page: async ({ page, appUrl }, use) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
    page.on('console', (message) => {
      if (message.type() !== 'error') return
      const text = message.text()
      // The browser logs a generic line for every non-2xx HTTP response.
      // Tests may deliberately trigger 400/500 (duplicate barcode, invalid
      // input) and the app handles them, so those are not runtime errors.
      if (/Failed to load resource/i.test(text)) return
      errors.push(`console.error: ${text}`)
    })

    await page.goto(appUrl)
    await page.waitForLoadState('domcontentloaded')
    await use(page)

    if (errors.length > 0) {
      throw new Error(`Uncaught browser errors during test:\n${errors.join('\n')}`)
    }
  }
})
