import { api, expect, test } from './fixtures'

test('network access toggle applies immediately and restarts without Save', async ({ page, appUrl }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await api(appUrl, 'settings:update', { section: 'general', patch: { networkAccess: true } })
  await page.goto(appUrl)
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('tab', { name: 'General' })).toBeVisible()

  const toggle = page.locator('#networkAccess')
  await expect(toggle).toBeChecked()
  const save = page.getByRole('button', { name: 'Save Changes' }).first()
  await expect(save).toBeDisabled()

  const before = (await (await fetch(`${appUrl}/api/health`)).json()) as { pid: number }
  // Toggling saves + restarts the server automatically; the restart overlay
  // reloads the tab once the new instance answers.
  const reloaded = page.waitForEvent('load', { timeout: 30_000 })
  await toggle.click()
  await reloaded
  const after = (await (await fetch(`${appUrl}/api/health`)).json()) as { pid: number }
  expect(after.pid).not.toBe(before.pid)
  await expect(toggle).not.toBeChecked()
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
  await expect(save).toBeDisabled()

  const settings = await api<{ general: { networkAccess: boolean } }>(appUrl, 'settings:get')
  expect(settings.general.networkAccess).toBe(false)
})

test('settings language switch persists across reload (SQLite)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('tab', { name: 'General' })).toBeVisible()

  await page.locator('#language').click()
  await page.getByRole('option', { name: 'Türkçe' }).click()
  // Spec §1.2: language applies immediately and persists without Save.
  await expect(page.getByRole('link', { name: 'Ayarlar' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('link', { name: 'Ayarlar' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Genel' })).toBeVisible()

  // Cleanup: back to English for other tests (UI is Turkish at this point).
  await page.getByRole('link', { name: 'Ayarlar' }).click()
  await page.locator('#language').click()
  await page.getByRole('option', { name: 'English' }).click()
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible()
})
