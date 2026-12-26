import { expect, test, api } from './fixtures'
import type { Page } from '@playwright/test'

test.beforeAll(async ({ appUrl }) => {
  const category = await api<{ id: number }>(appUrl, 'categories:create', {
    name: 'E2E Drinks',
    description: ''
  })
  await api(appUrl, 'products:create', {
    name: 'E2E Cola',
    barcode: '111222',
    categoryId: category.id,
    unit: 'pcs',
    sellingPrice: 25,
    costPrice: 10,
    stockQty: 10,
    minStock: 5,
    supplierId: null,
    description: ''
  })
})

test('cash sale: search → add → pay exact → receipt → stock decremented', async ({ page }: { page: Page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('link', { name: 'Point of Sale' }).click()
  await page.getByPlaceholder('Scan barcode or search products...').fill('cola')
  await page.getByRole('button', { name: /E2E Cola/ }).click()
  await expect(page.getByText('$25.00', { exact: true }).first()).toBeVisible()

  // Exact-barcode submit auto-adds a second unit and clears the search.
  await page.getByPlaceholder('Scan barcode or search products...').fill('111222')
  await page.keyboard.press('Enter')
  await expect(page.getByPlaceholder('Scan barcode or search products...')).toHaveValue('')

  await page.getByRole('button', { name: 'Cash Payment' }).click()
  await expect(page.getByText('Cash Payment').nth(1)).toBeVisible()
  await page.getByRole('button', { name: 'Complete Sale' }).click()

  // Receipt opens with a well-formed number; totals reflect 2 × $25.
  await expect(page.getByText(/INV-\d{8}-\d{6}/).first()).toBeVisible()
  await expect(page.getByText('$50.00').first()).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).first().click()

  // Cart cleared and stock decremented 10 → 8.
  await expect(page.getByText('No items in cart.')).toBeVisible()
  await expect(page.getByText('8 pcs')).toBeVisible()
})

test('backdated cash sale: custom yesterday date updates receipt number and date', async ({ page }: { page: Page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('link', { name: 'Point of Sale' }).click()
  await page.getByRole('button', { name: /E2E Cola/ }).click()

  await page.getByRole('button', { name: 'Cash Payment' }).click()
  await page.getByRole('button', { name: 'Change' }).click()
  await page.getByRole('button', { name: 'Yesterday' }).click()

  const yesterday = new Date(Date.now() - 86_400_000)
  const p = (n: number) => String(n).padStart(2, '0')
  const ymd = `${yesterday.getFullYear()}${p(yesterday.getMonth() + 1)}${p(yesterday.getDate())}`
  const expectedDate = `${p(yesterday.getMonth() + 1)}/${p(yesterday.getDate())}/${yesterday.getFullYear()}`

  await page.getByRole('button', { name: 'Complete Sale' }).click()
  await expect(page.getByText(new RegExp(`INV-${ymd}-\\d{6}`)).first()).toBeVisible()
  await expect(page.getByText(expectedDate).first()).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).first().click()
})

test('narrow window: cart stacks below the product grid instead of overlapping it', async ({ page }: { page: Page }) => {
  await page.setViewportSize({ width: 800, height: 800 })
  await page.getByRole('link', { name: 'Point of Sale' }).click()
  await page.getByPlaceholder('Scan barcode or search products...').fill('cola')
  await page.getByRole('button', { name: /E2E Cola/ }).click()

  const grid = await page.getByTestId('product-grid').boundingBox()
  const cartTitle = await page.getByRole('button', { name: /Current Sale/ }).boundingBox()
  expect(grid).not.toBeNull()
  expect(cartTitle).not.toBeNull()
  // The cart header must start below the grid, never underneath it.
  expect(cartTitle!.y).toBeGreaterThanOrEqual(grid!.y + grid!.height!)

  // On a narrow viewport the cart is a collapsed bar; expand it before
  // checking that the pay buttons are reachable in the single-column layout.
  await page.getByRole('button', { name: /Current Sale/ }).click()
  const pay = page.getByRole('button', { name: 'Cash Payment' })
  await pay.scrollIntoViewIfNeeded()
  await expect(pay).toBeInViewport()
})

test('cart scrolls internally when it has more lines than fit (desktop and mobile)', async ({ page, appUrl }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const category = await api<{ id: number }>(appUrl, 'categories:create', {
    name: 'E2E Scroll',
    description: ''
  })
  for (let i = 1; i <= 15; i++) {
    await api(appUrl, 'products:create', {
      name: `E2E Scroll Item ${String(i).padStart(2, '0')}`,
      barcode: `3000${i}`,
      categoryId: category.id,
      unit: 'pcs',
      sellingPrice: 5,
      costPrice: 2,
      stockQty: 5,
      minStock: 1,
      supplierId: null,
      description: ''
    })
  }

  await page.getByRole('link', { name: 'Point of Sale' }).click()
  for (let i = 1; i <= 15; i++) {
    await page.getByRole('button', { name: new RegExp(`E2E Scroll Item ${String(i).padStart(2, '0')}`) }).click()
  }

  const lines = page.getByTestId('cart-lines')
  await expect(lines).toBeVisible()
  // The lines list must be a bounded scroller, not clipped by the page.
  const metrics = await lines.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight
  }))
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)

  // Totals and payment actions stay pinned inside the viewport while the lines scroll.
  const pay = page.getByRole('button', { name: 'Cash Payment' })
  await expect(pay).toBeInViewport()
  await lines.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  const lastLine = lines.getByText('E2E Scroll Item 15')
  await expect(lastLine).toBeInViewport()

  // Mobile: the cart lives in a bottom sheet; its line list must scroll there too.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /Current Sale/ }).click()
  const sheet = page.getByRole('dialog')
  const sheetLines = sheet.getByTestId('cart-lines')
  await expect(sheetLines).toBeVisible()
  const mobileMetrics = await sheetLines.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight
  }))
  expect(mobileMetrics.scrollHeight).toBeGreaterThan(mobileMetrics.clientHeight)

  const mobilePay = sheet.getByRole('button', { name: 'Cash Payment' })
  await expect(mobilePay).toBeInViewport()
  await sheetLines.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect(sheetLines.getByText('E2E Scroll Item 15')).toBeInViewport()
})
