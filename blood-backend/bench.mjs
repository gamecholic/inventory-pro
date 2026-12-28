// Benchmark harness: compares the Blood backend with the compiled Bun backend.
//
// Both processes run sequentially against the *same exact* SQLite file (one
// temporary copy of databasetest/inventory.db). Sequential execution is
// required on Windows because the Blood backend opens the database read-write
// and bsqlite's writer holds an exclusive main-file lock until close; the
// workload is read-only, so the shared file is byte-identical before and after.
// SQLite WAL sidecars left behind by a terminated Bun process are removed
// before each run so both backends start from the same on-disk DB state
// (main file only); bsqlite takes a different/faster path when stale -wal/-shm
// files are already present, so leaving them would bias the Blood run.
//
// Usage: bun bench.mjs [path-to-compiled-bun-backend.exe]

import { Database } from 'bun:sqlite'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const here = import.meta.dir
const repo = resolve(here, '..')
const srcDb = join(repo, 'databasetest', 'inventory.db')
const bloodExe = join(here, 'inventory-blood.exe')
const bunExe = process.argv[2] ?? join(tmpdir(), 'inventory-bun-backend.exe')

for (const [label, p] of [['blood exe', bloodExe], ['bun exe', bunExe]]) {
  if (!existsSync(p)) {
    console.error(`Missing ${label}: ${p}`)
    process.exit(2)
  }
}

// Pick a stable read-only lookup id before creating the shared benchmark copy.
const lookup = new Database(srcDb, { readonly: true })
const saleId = lookup.query('SELECT sale_id AS id FROM sale_items ORDER BY sale_id LIMIT 1').get()?.id ?? 1
lookup.close()

const runDir = mkdtempSync(join(tmpdir(), 'inventory-bench-'))
const dataDir = join(runDir, 'data')
mkdirSync(dataDir, { recursive: true })
const dbPath = join(dataDir, 'inventory.db')
cpSync(srcDb, dbPath)

const sha256 = (path) => new Bun.CryptoHasher('sha256').update(readFileSync(path)).digest('hex')
const dbHashBefore = sha256(dbPath)

const port = 5295
const baseEnv = { ...process.env, HOST: '127.0.0.1', HMR: '0', INVENTORY_NO_OPEN: '1' }

const allRange = { from: '2020-01-01T00:00:00.000Z', to: '2030-01-01T00:00:00.000Z' }
const cases = [
  { name: 'app:ping', channel: 'app:ping', payload: {} },
  { name: 'settings:get', channel: 'settings:get', payload: {} },
  { name: 'products:list', channel: 'products:list', payload: { page: 1 } },
  { name: 'products:search', channel: 'products:search', payload: { query: 'a', limit: 50 } },
  { name: 'categories:list', channel: 'categories:list', payload: {} },
  { name: 'suppliers:list', channel: 'suppliers:list', payload: {} },
  { name: 'sales:list', channel: 'sales:list', payload: allRange },
  { name: 'sales:get', channel: 'sales:get', payload: { id: saleId } },
  { name: 'analytics:financial', channel: 'analytics:financial', payload: allRange },
  { name: 'analytics:top-products', channel: 'analytics:top-products', payload: { ...allRange, limit: 10 } },
  { name: 'analytics:payment', channel: 'analytics:payment', payload: allRange },
  { name: 'analytics:category', channel: 'analytics:category', payload: allRange },
  { name: 'analytics:revenue-trend', channel: 'analytics:revenue-trend', payload: { months: 6 } },
  { name: 'analytics:inventory-overview', channel: 'analytics:inventory-overview', payload: {} }
].map((c) => ({ ...c, body: JSON.stringify({ payload: c.payload }) }))

function percentile(sorted, p) {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = sorted.reduce((a, b) => a + b, 0)
  return {
    n: sorted.length,
    mean: sum / sorted.length,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    min: sorted[0],
    max: sorted[sorted.length - 1]
  }
}

function client(port) {
  return async (c) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/${c.channel}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: c.body
    })
    const text = await r.text()
    if (r.status !== 200) throw new Error(`${c.name} -> ${r.status} ${text}`)
    return text
  }
}

function fmt(n) {
  return typeof n === 'number' ? n.toFixed(3) : String(n)
}
function msRow(st) {
  return `${fmt(st.mean)} / ${fmt(st.p50)} / ${fmt(st.p95)} / ${fmt(st.p99)}`
}
function mb(bytes) {
  return +(bytes / 1024 / 1024).toFixed(2)
}

async function waitHealth(port, proc, name) {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      const err = await new Response(proc.stderr).text()
      throw new Error(`${name} exited early (${proc.exitCode}): ${err}`)
    }
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`)
      if (r.ok) return
    } catch {}
    await Bun.sleep(100)
  }
  throw new Error(`${name} not healthy on ${port}`)
}

async function runSequential(req, c, n) {
  const samples = new Array(n)
  for (let i = 0; i < n; i++) {
    const t0 = performance.now()
    await req(c)
    samples[i] = performance.now() - t0
  }
  return stats(samples)
}

async function runMixed(req, n) {
  const samples = new Array(n)
  const t0 = performance.now()
  for (let i = 0; i < n; i++) {
    const c = cases[i % cases.length]
    const s = performance.now()
    await req(c)
    samples[i] = performance.now() - s
  }
  const elapsed = (performance.now() - t0) / 1000
  return { ...stats(samples), reqPerSec: n / elapsed, elapsed }
}

async function runConcurrent(req, concurrency, total) {
  const samples = new Array(total)
  let next = 0
  const t0 = performance.now()
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (;;) {
        const i = next++
        if (i >= total) return
        const c = cases[i % cases.length]
        const s = performance.now()
        await req(c)
        samples[i] = performance.now() - s
      }
    })
  )
  const elapsed = (performance.now() - t0) / 1000
  return { ...stats(samples), reqPerSec: total / elapsed, elapsed }
}

function mem(pid) {
  const script = `$p=Get-Process -Id ${pid}; [pscustomobject]@{WorkingSet64=$p.WorkingSet64;PrivateMemorySize64=$p.PrivateMemorySize64;PeakWorkingSet64=$p.PeakWorkingSet64;Threads=$p.Threads.Count;Handles=$p.HandleCount} | ConvertTo-Json -Compress`
  const res = Bun.spawnSync(['powershell', '-NoProfile', '-Command', script])
  if (res.exitCode !== 0) throw new Error(res.stderr.toString())
  return JSON.parse(res.stdout.toString().trim())
}

const reference = new Map()

function resetSidecars() {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    try { unlinkSync(dbPath + suffix) } catch {}
  }
}

async function runBackend(name, exe) {
  resetSidecars()
  const env = { ...baseEnv, PORT: String(port), INVENTORY_DATA_DIR: dataDir }
  const proc = Bun.spawn([exe], {
    cwd: repo,
    env,
    stdout: 'ignore',
    stderr: 'pipe'
  })
  try {
    await waitHealth(port, proc, name)
    const req = client(port)

    // Warm up and verify response parity against the first backend.
    for (let round = 0; round < 5; round++) {
      for (const c of cases) {
        const text = await req(c)
        if (name === 'bun') {
          reference.set(c.name, text)
        } else if (text !== reference.get(c.name)) {
          throw new Error(`Response mismatch on ${c.name} between Bun and Blood`)
        }
      }
    }

    const memWarm = mem(proc.pid)

    const perEndpoint = {}
    for (const c of cases) {
      perEndpoint[c.name] = await runSequential(req, c, 60)
    }

    const mixed = await runMixed(req, 700)

    const concurrent = {}
    for (const c of [4, 8, 16]) {
      concurrent[c] = await runConcurrent(req, c, 560)
    }

    const memAfter = mem(proc.pid)
    return { perEndpoint, mixed, concurrent, memWarm, memAfter }
  } finally {
    try { proc.kill() } catch {}
    await Promise.race([proc.exited, Bun.sleep(3000)])
    await Bun.sleep(250)
  }
}

let exitCode = 0
try {
  const results = {}
  for (const [name, exe] of [['bun', bunExe], ['blood', bloodExe]]) {
    results[name] = await runBackend(name, exe)
  }

  const dbHashAfter = sha256(dbPath)

  console.log('=== Per-endpoint sequential latency (ms: mean / p50 / p95 / p99), 60 requests each ===')
  console.log('endpoint'.padEnd(32), 'bun'.padEnd(40), 'blood')
  for (const c of cases) {
    const b = results.bun.perEndpoint[c.name]
    const bl = results.blood.perEndpoint[c.name]
    console.log(c.name.padEnd(32), msRow(b).padEnd(40), msRow(bl))
  }

  console.log('\n=== Mixed sequential loop (14 endpoints round-robin, concurrency 1, 700 requests) ===')
  const mixedBun = results.bun.mixed
  const mixedBlood = results.blood.mixed
  console.log(`bun:   ${mixedBun.reqPerSec.toFixed(1)} req/s, ${msRow(mixedBun)} ms, elapsed ${mixedBun.elapsed.toFixed(2)}s`)
  console.log(`blood: ${mixedBlood.reqPerSec.toFixed(1)} req/s, ${msRow(mixedBlood)} ms, elapsed ${mixedBlood.elapsed.toFixed(2)}s`)

  console.log('\n=== Mixed concurrent loop (14 endpoints round-robin, 560 requests each) ===')
  for (const c of [4, 8, 16]) {
    const b = results.bun.concurrent[c]
    const bl = results.blood.concurrent[c]
    console.log(`c=${c} bun:   ${b.reqPerSec.toFixed(1)} req/s, ${msRow(b)} ms, elapsed ${b.elapsed.toFixed(2)}s`)
    console.log(`c=${c} blood: ${bl.reqPerSec.toFixed(1)} req/s, ${msRow(bl)} ms, elapsed ${bl.elapsed.toFixed(2)}s`)
  }

  console.log('\n=== Memory (MiB) ===')
  for (const [label, key] of [['after warmup', 'memWarm'], ['after benchmark', 'memAfter']]) {
    for (const who of ['bun', 'blood']) {
      const x = results[who][key]
      console.log(
        `${label.padEnd(16)} ${who.padEnd(6)} workingSet=${mb(x.WorkingSet64)}  privateCommit=${mb(x.PrivateMemorySize64)}  peakWorkingSet=${mb(x.PeakWorkingSet64)}  threads=${x.Threads}  handles=${x.Handles}`
      )
    }
  }

  const sizes = {
    bunExe: { path: bunExe, bytes: statSync(bunExe).size, mib: mb(statSync(bunExe).size) },
    bloodExe: { path: bloodExe, bytes: statSync(bloodExe).size, mib: mb(statSync(bloodExe).size) }
  }
  console.log('\n=== Executable size ===')
  console.log(`bun:   ${sizes.bunExe.bytes} bytes (${sizes.bunExe.mib} MiB) ${sizes.bunExe.path}`)
  console.log(`blood: ${sizes.bloodExe.bytes} bytes (${sizes.bloodExe.mib} MiB) ${sizes.bloodExe.path}`)
  console.log(`ratio: ${(sizes.bunExe.bytes / sizes.bloodExe.bytes).toFixed(1)}x smaller`)

  console.log(`\n=== Shared benchmark database ===`)
  console.log(`path: ${dbPath}`)
  console.log(`sha256 before: ${dbHashBefore}`)
  console.log(`sha256 after:  ${dbHashAfter}`)
  if (dbHashBefore !== dbHashAfter) throw new Error('Benchmark database changed during benchmark')
  console.log('unchanged: yes')

  const summary = {
    db: 'databasetest/inventory.db (one shared temporary copy; same exact file for both backends)',
    dbSha256: dbHashBefore,
    sameDbFile: true,
    execution: 'sequential (Blood read-write bsqlite writer lock on Windows prevents sharing the exact file concurrently)',
    sidecars: 'reset before each backend run; both start from the same main-file-only DB state',
    node: process.versions.bun,
    perEndpoint: {
      bun: results.bun.perEndpoint,
      blood: results.blood.perEndpoint
    },
    mixed: {
      concurrency: 1,
      requests: 700,
      bun: results.bun.mixed,
      blood: results.blood.mixed
    },
    concurrent: Object.fromEntries(
      [4, 8, 16].map((c) => [
        c,
        {
          concurrency: c,
          requests: 560,
          bun: results.bun.concurrent[c],
          blood: results.blood.concurrent[c]
        }
      ])
    ),
    memoryMiB: {
      warm: {
        bun: { workingSet: mb(results.bun.memWarm.WorkingSet64), privateCommit: mb(results.bun.memWarm.PrivateMemorySize64), peakWorkingSet: mb(results.bun.memWarm.PeakWorkingSet64), threads: results.bun.memWarm.Threads, handles: results.bun.memWarm.Handles },
        blood: { workingSet: mb(results.blood.memWarm.WorkingSet64), privateCommit: mb(results.blood.memWarm.PrivateMemorySize64), peakWorkingSet: mb(results.blood.memWarm.PeakWorkingSet64), threads: results.blood.memWarm.Threads, handles: results.blood.memWarm.Handles }
      },
      after: {
        bun: { workingSet: mb(results.bun.memAfter.WorkingSet64), privateCommit: mb(results.bun.memAfter.PrivateMemorySize64), peakWorkingSet: mb(results.bun.memAfter.PeakWorkingSet64), threads: results.bun.memAfter.Threads, handles: results.bun.memAfter.Handles },
        blood: { workingSet: mb(results.blood.memAfter.WorkingSet64), privateCommit: mb(results.blood.memAfter.PrivateMemorySize64), peakWorkingSet: mb(results.blood.memAfter.PeakWorkingSet64), threads: results.blood.memAfter.Threads, handles: results.blood.memAfter.Handles }
      }
    },
    sizes
  }
  const outPath = join(here, 'bench-results.json')
  await Bun.write(outPath, JSON.stringify(summary, null, 2) + '\n')
  console.log(`\nWrote ${outPath}`)
} catch (e) {
  console.error(e)
  exitCode = 1
} finally {
  try { rmSync(runDir, { recursive: true, force: true }) } catch {}
}
process.exit(exitCode)
