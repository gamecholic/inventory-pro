// Parity harness: runs the Bun backend and the Blood backend on separate copies
// of databasetest/inventory.db and compares status, content-type and body for
// the 15 ported channels plus HTTP error/validation cases.

import { Database } from 'bun:sqlite'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const here = import.meta.dir
const repo = resolve(here, '..')
const srcDb = join(repo, 'databasetest', 'inventory.db')
const bloodExe = join(here, 'inventory-blood.exe')

if (!existsSync(bloodExe)) {
  console.error(`Missing ${bloodExe}; run: blood build --release -o inventory-blood.exe`)
  process.exit(2)
}

const runDir = mkdtempSync(join(tmpdir(), 'inventory-parity-'))
const bunData = join(runDir, 'bun')
const bloodData = join(runDir, 'blood')
mkdirSync(bunData, { recursive: true })
mkdirSync(bloodData, { recursive: true })
cpSync(srcDb, join(bunData, 'inventory.db'))
cpSync(srcDb, join(bloodData, 'inventory.db'))

const bunPort = 5291
const bloodPort = 5292

// Sample ids from the copied DB.
const sampleDb = new Database(join(bunData, 'inventory.db'), { readonly: true })
const saleId = sampleDb.query('SELECT id FROM sales ORDER BY id LIMIT 1').get()?.id ?? 1
const saleWithItems = sampleDb.query('SELECT sale_id AS id FROM sale_items ORDER BY sale_id LIMIT 1').get()?.id ?? saleId
const productId = sampleDb.query('SELECT id FROM products WHERE archived_at IS NULL AND stock_qty > 0 ORDER BY id LIMIT 1').get()?.id ?? 1
const crossingProduct = sampleDb
  .query('SELECT id, stock_qty, min_stock FROM products WHERE archived_at IS NULL AND stock_qty > min_stock AND stock_qty - min_stock <= 2 ORDER BY id LIMIT 1')
  .get()
const productForSale = crossingProduct?.id ?? productId
sampleDb.close()

const commonEnv = {
  ...process.env,
  HOST: '127.0.0.1',
  HMR: '0',
  INVENTORY_NO_OPEN: '1'
}
const bunProc = Bun.spawn([process.execPath, 'run', '--tsconfig-override', './tsconfig.bun.json', 'server/boot.ts'], {
  cwd: repo,
  env: { ...commonEnv, PORT: String(bunPort), INVENTORY_DATA_DIR: bunData },
  stdout: 'pipe',
  stderr: 'pipe'
})
const bloodProc = Bun.spawn([bloodExe], {
  cwd: runDir,
  env: { ...commonEnv, PORT: String(bloodPort), INVENTORY_DATA_DIR: bloodData },
  stdout: 'pipe',
  stderr: 'pipe'
})

async function waitHealth(port, proc, name) {
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      const out = await new Response(proc.stdout).text()
      const err = await new Response(proc.stderr).text()
      throw new Error(`${name} exited early (${proc.exitCode})\nstdout:\n${out}\nstderr:\n${err}`)
    }
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`)
      if (r.ok) return
    } catch {}
    await Bun.sleep(100)
  }
  throw new Error(`${name} did not become healthy on port ${port}`)
}

function normHealth(body) {
  try {
    const j = JSON.parse(body)
    delete j.pid
    return JSON.stringify(j)
  } catch {
    return body
  }
}

let failures = 0
let checks = 0

async function compare(name, { method = 'POST', path, body, raw = false, health = false }) {
  const req = (port) => {
    const init = { method, headers: {} }
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json'
      init.body = typeof body === 'string' ? body : JSON.stringify(body)
    }
    return fetch(`http://127.0.0.1:${port}${path}`, init)
  }
  let a, b
  try {
    ;[a, b] = await Promise.all([req(bunPort), req(bloodPort)])
  } catch (e) {
    failures++
    console.log(`FAIL ${name}: request error ${e}`)
    return
  }
  const [aBody, bBody] = await Promise.all([a.text(), b.text()])
  const aCt = a.headers.get('content-type') ?? ''
  const bCt = b.headers.get('content-type') ?? ''
  const aBodyNorm = health ? normHealth(aBody) : aBody
  const bBodyNorm = health ? normHealth(bBody) : bBody
  // Parse JSON for better diff messages when both parse.
  let ok = a.status === b.status && aBodyNorm === bBodyNorm
  if (raw) {
    // still require exact
  }
  const ctOk = aCt === bCt
  checks++
  if (!ok || !ctOk) {
    failures++
    console.log(`\nFAIL ${name}`)
    if (a.status !== b.status) console.log(`  status: bun=${a.status} blood=${b.status}`)
    if (!ctOk) console.log(`  content-type: bun=${JSON.stringify(aCt)} blood=${JSON.stringify(bCt)}`)
    if (aBodyNorm !== bBodyNorm) {
      console.log(`  bun   (${aBody.length}): ${aBody.slice(0, 1200)}`)
      console.log(`  blood (${bBody.length}): ${bBody.slice(0, 1200)}`)
      const aj = safeJson(aBodyNorm), bj = safeJson(bBodyNorm)
      if (aj && bj) {
        console.log(`  parsed equal? ${JSON.stringify(aj) === JSON.stringify(bj)}`)
        const diff = firstDiff(aj, bj)
        if (diff) console.log(`  first diff: ${diff}`)
      }
    }
  } else {
    console.log(`ok   ${name} (${a.status}, ${aCt}, ${aBody.length}b)`)
  }
}

function safeJson(s) {
  try {
    return { v: JSON.parse(s) }
  } catch {
    return null
  }
}

function firstDiff(a, b, p = '$') {
  if (typeof a !== typeof b) return `${p}: type ${typeof a} vs ${typeof b}`
  if (a === null || b === null) return a === b ? null : `${p}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`
  if (typeof a !== 'object') return a === b ? null : `${p}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`
  if (Array.isArray(a) !== Array.isArray(b)) return `${p}: array mismatch`
  if (Array.isArray(a)) {
    if (a.length !== b.length) return `${p}.length: ${a.length} vs ${b.length}`
    for (let i = 0; i < a.length; i++) {
      const d = firstDiff(a[i], b[i], `${p}[${i}]`)
      if (d) return d
    }
    return null
  }
  const ka = Object.keys(a), kb = Object.keys(b)
  if (ka.join('\0') !== kb.join('\0')) return `${p} keys: ${JSON.stringify(ka)} vs ${JSON.stringify(kb)}`
  for (const k of ka) {
    const d = firstDiff(a[k], b[k], `${p}.${k}`)
    if (d) return d
  }
  return null
}

const range = { from: '2020-01-01T00:00:00.000Z', to: '2030-01-01T00:00:00.000Z' }

async function main() {
  await Promise.all([
    waitHealth(bunPort, bunProc, 'bun'),
    waitHealth(bloodPort, bloodProc, 'blood')
  ])

  // Health and HTTP methods
  await compare('health GET', { method: 'GET', path: '/api/health', health: true })
  await compare('health POST', { method: 'POST', path: '/api/health', body: {}, health: true })
  await compare('channel GET -> 405', { method: 'GET', path: '/api/app:ping' })
  await compare('health-like unknown POST', { method: 'POST', path: '/api/nope', body: {} })
  await compare('unknown channel GET', { method: 'GET', path: '/api/nope' })

  // app:ping
  await compare('app:ping no body', { path: '/api/app:ping' })
  await compare('app:ping {}', { path: '/api/app:ping', body: {} })
  await compare('app:ping payload null', { path: '/api/app:ping', body: { payload: null } })
  await compare('app:ping encoded colon', { path: '/api/app%3Aping', body: { payload: {} } })
  await compare('invalid json', { path: '/api/app:ping', body: '{bad' })
  await compare('json string body', { path: '/api/app:ping', body: '"str"' })
  await compare('json null body', { path: '/api/app:ping', body: 'null' })

  // settings
  await compare('settings:get', { path: '/api/settings:get', body: {} })
  await compare('settings:get payload null', { path: '/api/settings:get', body: { payload: null } })

  // catalog
  await compare('products:list default', { path: '/api/products:list', body: { payload: {} } })
  await compare('products:list page2', { path: '/api/products:list', body: { payload: { page: 2 } } })
  await compare('products:list search', { path: '/api/products:list', body: { payload: { search: 'a', page: 1 } } })
  await compare('products:list stock out', { path: '/api/products:list', body: { payload: { stockLevel: 'out' } } })
  await compare('products:list stock low', { path: '/api/products:list', body: { payload: { stockLevel: 'low' } } })
  await compare('products:list stock in', { path: '/api/products:list', body: { payload: { stockLevel: 'in' } } })
  await compare('products:list status deleted', { path: '/api/products:list', body: { payload: { status: 'deleted' } } })
  await compare('products:list status all', { path: '/api/products:list', body: { payload: { status: 'all' } } })
  await compare('products:list category', { path: '/api/products:list', body: { payload: { categoryId: 1 } } })
  await compare('products:list bad enum', { path: '/api/products:list', body: { payload: { stockLevel: 'wat' } } })
  await compare('products:list page 0', { path: '/api/products:list', body: { payload: { page: 0 } } })
  await compare('products:list extra key', { path: '/api/products:list', body: { payload: { bogus: 1 } } })
  await compare('products:list payload array', { path: '/api/products:list', body: { payload: [] } })
  await compare('products:list payload null', { path: '/api/products:list', body: { payload: null } })
  await compare('products:list missing payload', { path: '/api/products:list', body: {} })

  await compare('products:search empty', { path: '/api/products:search', body: { payload: { query: '' } } })
  await compare('products:search a', { path: '/api/products:search', body: { payload: { query: 'a' } } })
  await compare('products:search a limit 3', { path: '/api/products:search', body: { payload: { query: 'a', limit: 3 } } })
  await compare('products:search missing query', { path: '/api/products:search', body: { payload: {} } })
  await compare('products:search limit 0', { path: '/api/products:search', body: { payload: { query: 'a', limit: 0 } } })

  await compare('categories:list', { path: '/api/categories:list', body: { payload: {} } })
  await compare('suppliers:list', { path: '/api/suppliers:list', body: { payload: {} } })

  // sales read
  await compare('sales:list all', { path: '/api/sales:list', body: { payload: { ...range } } })
  await compare('sales:list page2', { path: '/api/sales:list', body: { payload: { ...range, page: 2 } } })
  await compare('sales:list cash search', { path: '/api/sales:list', body: { payload: { ...range, payment: 'cash' } } })
  await compare('sales:list card search INV', { path: '/api/sales:list', body: { payload: { ...range, payment: 'card', search: 'inv' } } })
  await compare('sales:list bad payment', { path: '/api/sales:list', body: { payload: { ...range, payment: 'x' } } })
  await compare('sales:list missing dates', { path: '/api/sales:list', body: { payload: {} } })
  await compare('sales:list bad date', { path: '/api/sales:list', body: { payload: { from: 'nope', to: range.to } } })
  await compare('sales:get existing', { path: '/api/sales:get', body: { payload: { id: saleWithItems } } })
  await compare('sales:get missing', { path: '/api/sales:get', body: { payload: { id: 9999999 } } })
  await compare('sales:get bad id', { path: '/api/sales:get', body: { payload: { id: 0 } } })

  // analytics
  await compare('analytics:financial', { path: '/api/analytics:financial', body: { payload: range } })
  await compare('analytics:financial empty', { path: '/api/analytics:financial', body: { payload: {} } })
  await compare('analytics:financial types', { path: '/api/analytics:financial', body: { payload: { from: 1, to: 2 } } })
  await compare('analytics:top-products default', { path: '/api/analytics:top-products', body: { payload: range } })
  await compare('analytics:top-products profit', { path: '/api/analytics:top-products', body: { payload: { ...range, sort: 'profit', limit: 5 } } })
  await compare('analytics:top-products qty', { path: '/api/analytics:top-products', body: { payload: { ...range, sort: 'quantity', limit: 50 } } })
  await compare('analytics:top-products bad', { path: '/api/analytics:top-products', body: { payload: { ...range, sort: 'x' } } })
  await compare('analytics:top-products limit', { path: '/api/analytics:top-products', body: { payload: { ...range, limit: 51 } } })
  await compare('analytics:payment', { path: '/api/analytics:payment', body: { payload: range } })
  await compare('analytics:category', { path: '/api/analytics:category', body: { payload: range } })
  await compare('analytics:revenue-trend default', { path: '/api/analytics:revenue-trend', body: { payload: {} } })
  await compare('analytics:revenue-trend 12', { path: '/api/analytics:revenue-trend', body: { payload: { months: 12 } } })
  await compare('analytics:revenue-trend bad 0', { path: '/api/analytics:revenue-trend', body: { payload: { months: 0 } } })
  await compare('analytics:revenue-trend bad 25', { path: '/api/analytics:revenue-trend', body: { payload: { months: 25 } } })
  await compare('analytics:revenue-trend missing', { path: '/api/analytics:revenue-trend', body: { payload: {} } })
  await compare('analytics:inventory-overview', { path: '/api/analytics:inventory-overview', body: { payload: {} } })

  // sales:complete (mutates both copies identically)
  const completePayload = {
    lines: [{ productId: productForSale, qty: 1 }],
    discount: { type: 'percent', value: 10 },
    paymentMethod: 'cash',
    cashAmount: 500,
    saleDate: '2026-12-01T10:20:30.000Z'
  }
  await compare('sales:complete valid', { path: '/api/sales:complete', body: { payload: completePayload } })
  await compare('sales:complete insufficient', {
    path: '/api/sales:complete',
    body: { payload: { ...completePayload, lines: [{ productId: productForSale, qty: 999999 }] } }
  })
  await compare('sales:complete missing product', {
    path: '/api/sales:complete',
    body: { payload: { ...completePayload, lines: [{ productId: 9999999, qty: 1 }] } }
  })
  await compare('sales:complete future date', {
    path: '/api/sales:complete',
    body: { payload: { ...completePayload, saleDate: '2035-01-01T00:00:00.000Z' } }
  })
  await compare('sales:complete empty lines', {
    path: '/api/sales:complete',
    body: { payload: { ...completePayload, lines: [] } }
  })
  await compare('sales:complete bad payment', {
    path: '/api/sales:complete',
    body: { payload: { ...completePayload, paymentMethod: 'bitcoin' } }
  })
  await compare('sales:complete split', {
    path: '/api/sales:complete',
    body: {
      payload: {
        lines: [{ productId: productForSale, qty: 1 }],
        discount: { type: 'fixed', value: 1 },
        paymentMethod: 'split',
        cashAmount: 0,
        cardAmount: 99999,
        saleDate: '2026-12-01T11:22:33.000Z'
      }
    }
  })
  await compare('sales:complete card', {
    path: '/api/sales:complete',
    body: {
      payload: {
        lines: [{ productId: productForSale, qty: 1 }],
        discount: { type: 'settotal', value: 1 },
        paymentMethod: 'card',
        saleDate: '2026-12-01T12:00:00.000Z'
      }
    }
  })

  // Post-mutation reads should still match.
  await compare('sales:list after complete', { path: '/api/sales:list', body: { payload: range } })
  await compare('analytics:financial after complete', { path: '/api/analytics:financial', body: { payload: range } })
  await compare('analytics:inventory-overview after complete', { path: '/api/analytics:inventory-overview', body: { payload: {} } })
  await compare('products:list after complete', { path: '/api/products:list', body: { payload: {} } })

  console.log(`\n${checks - failures}/${checks} checks passed; ${failures} failed`)
  console.log(`db copies: ${runDir}`)
}

let exitCode = 0
try {
  await main()
} catch (e) {
  console.error(e)
  exitCode = 1
} finally {
  try { bunProc.kill() } catch {}
  try { bloodProc.kill() } catch {}
  await Bun.sleep(150)
  if (exitCode === 0 && failures === 0) {
    try { rmSync(runDir, { recursive: true, force: true }) } catch {}
  } else {
    exitCode = 1
  }
}
process.exit(exitCode)
