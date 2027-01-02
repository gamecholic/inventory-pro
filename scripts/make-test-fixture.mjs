// Builds the synthetic SQLite fixture used by the Blood backend tests:
//   src/backend/testdata/inventory.db
// It applies the real SQL migrations from src/backend/migrations/ and seeds a
// small deterministic data set (no real shop data) matching what the tests assert.
// Regenerate with: node scripts/make-test-fixture.mjs
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const migDir = join(root, 'src', 'backend', 'migrations')
const outPath = join(root, 'src', 'backend', 'testdata', 'inventory.db')

mkdirSync(dirname(outPath), { recursive: true })
rmSync(outPath, { force: true })

const db = new DatabaseSync(outPath)
db.exec('PRAGMA foreign_keys = ON')

// Same shape the Drizzle migration runner creates.
db.exec(`CREATE TABLE "__drizzle_migrations" (
  id SERIAL PRIMARY KEY,
  hash text NOT NULL,
  created_at numeric
)`)

const journal = JSON.parse(readFileSync(join(migDir, 'meta', '_journal.json'), 'utf8'))
const insertMig = db.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
for (const entry of journal.entries) {
  const sql = readFileSync(join(migDir, `${entry.tag}.sql`), 'utf8')
  for (const part of sql.split('--> statement-breakpoint')) {
    const stmt = part.trim()
    if (stmt) db.exec(stmt)
  }
  const hash = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex')
  insertMig.run(hash, entry.when)
}

const now = '2026-04-01T11:22:43.000Z'

// Categories (4 so product.category_id has valid parents).
const insertCategory = db.prepare('INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)')
for (let i = 1; i <= 4; i++) insertCategory.run(i, `Category ${i}`, null, now)

// 479 products; id 4 is the one sales/backup tests mutate (price 15, stock 995).
const insertProduct = db.prepare(`INSERT INTO products
  (id, name, barcode, category_id, unit, selling_price, cost_price, stock_qty, min_stock,
   supplier_id, description, archived_at, created_at, updated_at)
  VALUES (?, ?, NULL, ?, 'pcs', ?, ?, ?, 5, NULL, NULL, NULL, ?, ?)`)
for (let i = 1; i <= 479; i++) {
  const isFour = i === 4
  insertProduct.run(
    i,
    `Product ${i}`,
    ((i - 1) % 4) + 1,
    isFour ? 15.0 : 10.0,
    isFour ? 4.0 : 5.0,
    isFour ? 995.0 : 10.0,
    now,
    now
  )
}

db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)`).run(
  'general',
  JSON.stringify({
    language: 'en',
    currency: 'USD',
    dateFormat: 'DD/MM/YYYY',
    lowStockNotifications: false,
    cardFeePercent: 0.5,
    scheduledBackup: false,
    scheduledBackupLastAt: null,
    backupDir: '',
    networkAccess: false,
    autoStartOnLogin: false,
  }),
  now
)
db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)`).run(
  'business',
  JSON.stringify({ name: 'Test Shop', address: 'Test Address', phone: '', email: '', taxId: '' }),
  now
)
db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)`).run(
  'receipt',
  JSON.stringify({ header: '', footer: 'Thank you for your purchase!', showLogo: false }),
  now
)

// Sale id 1 with two distinct line items so analytics:affinity has a pair.
db.prepare(`INSERT INTO sales
  (id, receipt_no, created_at, subtotal, discount, total, payment_method,
   cash_amount, card_amount, change_amount, status, canceled_at)
  VALUES (?, ?, ?, ?, 0, ?, 'cash', ?, 0, 0, 'completed', NULL)`).run(
  1,
  'INV-20260404-014225',
  '2026-08-03T22:42:25.747Z',
  4139.0,
  4139.0,
  4139.0
)
const insertSaleItem = db.prepare(`INSERT INTO sale_items
  (sale_id, product_id, product_name, unit, qty, unit_price, line_total, unit_cost)
  VALUES (1, ?, ?, 'pcs', 1, 10, 10, 5)`)
insertSaleItem.run(1, 'Product 1')
insertSaleItem.run(2, 'Product 2')

db.close()
console.log(`wrote ${outPath}`)
