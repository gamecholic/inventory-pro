import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import { join } from 'node:path'
import { Database } from 'bun:sqlite'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import * as schema from './schema'
import type { AppDb, DbHandles } from './client'
import { completeSale, getSale, updateSaleDate } from './sales'

let db: AppDb
let sqlite: Database
let handles: DbHandles

const now = () => new Date().toISOString()

beforeAll(() => {
  sqlite = new Database(':memory:')
  db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder: join(process.cwd(), 'drizzle') })
  handles = { db, sqlite }
  db.insert(schema.settings)
    .values({ key: 'general', value: JSON.stringify({ lowStockNotifications: false }), updatedAt: now() })
    .run()
})

const makeProduct = (stockQty: number, sellingPrice: number): number =>
  db
    .insert(schema.products)
    .values({
      name: `Checkout Widget ${stockQty}@${sellingPrice}`,
      barcode: null,
      categoryId: null,
      unit: 'pcs',
      sellingPrice,
      costPrice: 8,
      stockQty,
      minStock: 5,
      supplierId: null,
      description: null,
      archivedAt: null,
      createdAt: now(),
      updatedAt: now()
    })
    .returning({ id: schema.products.id }).get()!.id

describe('checkout payment math', () => {
  it('splits exact payment across cash and card with no change', () => {
    const id = makeProduct(10, 20)
    const receipt = completeSale(
      {
        lines: [{ productId: id, qty: 1 }],
        discount: { type: 'fixed', value: 0 },
        paymentMethod: 'split',
        cashAmount: 12,
        cardAmount: 8
      },
      handles
    )
    expect(receipt.total).toBe(20)
    expect(receipt.cashAmount).toBe(12)
    expect(receipt.cardAmount).toBe(8)
    expect(receipt.changeAmount).toBe(0)
  })

  it('rejects split payments below the total', () => {
    const id = makeProduct(10, 20)
    expect(() =>
      completeSale(
        {
          lines: [{ productId: id, qty: 1 }],
          discount: { type: 'fixed', value: 0 },
          paymentMethod: 'split',
          cashAmount: 5,
          cardAmount: 5
        },
        handles
      )
    ).toThrow('Combined payment is less than total')
  })

  it('returns change on cash overpay', () => {
    const id = makeProduct(10, 20)
    const receipt = completeSale(
      {
        lines: [{ productId: id, qty: 1 }],
        discount: { type: 'fixed', value: 0 },
        paymentMethod: 'cash',
        cashAmount: 50,
        cardAmount: null
      },
      handles
    )
    expect(receipt.cashAmount).toBe(50)
    expect(receipt.changeAmount).toBe(30)
  })

  it('rejects cash payments below the total', () => {
    const id = makeProduct(10, 20)
    expect(() =>
      completeSale(
        {
          lines: [{ productId: id, qty: 1 }],
          discount: { type: 'fixed', value: 0 },
          paymentMethod: 'cash',
          cashAmount: 5,
          cardAmount: null
        },
        handles
      )
    ).toThrow('Cash amount is less than total')
  })

  it('charges the full total on card with no cash leg', () => {
    const id = makeProduct(10, 20)
    const receipt = completeSale(
      {
        lines: [{ productId: id, qty: 2 }],
        discount: { type: 'fixed', value: 0 },
        paymentMethod: 'card',
        cashAmount: null,
        cardAmount: null
      },
      handles
    )
    expect(receipt.total).toBe(40)
    expect(receipt.cashAmount).toBeNull()
    expect(receipt.cardAmount).toBe(40)
    expect(receipt.changeAmount).toBe(0)
  })

  it('applies discounts before splitting', () => {
    const id = makeProduct(10, 20)
    const receipt = completeSale(
      {
        lines: [{ productId: id, qty: 2 }],
        discount: { type: 'percent', value: 10 },
        paymentMethod: 'split',
        cashAmount: 20,
        cardAmount: 16
      },
      handles
    )
    expect(receipt.subtotal).toBe(40)
    expect(receipt.discount).toBe(4)
    expect(receipt.total).toBe(36)
    expect(receipt.changeAmount).toBe(0)
  })
})

describe('backdated and edited sale dates', () => {
  it('records a backdated POS sale with matching createdAt and receiptNo', () => {
    const id = makeProduct(10, 20)
    const past = new Date(2026, 1, 10, 14, 30, 0)
    const receipt = completeSale(
      {
        lines: [{ productId: id, qty: 1 }],
        discount: { type: 'fixed', value: 0 },
        paymentMethod: 'cash',
        cashAmount: 20,
        cardAmount: null,
        saleDate: past.toISOString()
      },
      handles
    )
    expect(receipt.createdAt).toBe(past.toISOString())
    expect(receipt.receiptNo).toBe('INV-20260210-143000')
  })

  it('rejects a future saleDate at checkout', () => {
    const id = makeProduct(10, 20)
    const future = new Date(Date.now() + 3600_000)
    expect(() =>
      completeSale(
        {
          lines: [{ productId: id, qty: 1 }],
          discount: { type: 'fixed', value: 0 },
          paymentMethod: 'cash',
          cashAmount: 20,
          cardAmount: null,
          saleDate: future.toISOString()
        },
        handles
      )
    ).toThrow('Sale date cannot be in the future')
  })

  it('updates an active sale date while preserving its receiptNo', () => {
    const id = makeProduct(10, 20)
    const receipt = completeSale(
      {
        lines: [{ productId: id, qty: 1 }],
        discount: { type: 'fixed', value: 0 },
        paymentMethod: 'cash',
        cashAmount: 20,
        cardAmount: null
      },
      handles
    )
    const saleRow = db
      .select({ id: schema.sales.id })
      .from(schema.sales)
      .all()
      .find((_, idx, arr) => idx === arr.length - 1)!
    const yesterday = new Date(Date.now() - 86_400_000)
    const updated = updateSaleDate({ id: saleRow.id, createdAt: yesterday.toISOString() }, handles)
    expect(updated.createdAt).toBe(yesterday.toISOString())
    expect(updated.receiptNo).toBe(receipt.receiptNo)
    expect(getSale(saleRow.id, db).createdAt).toBe(yesterday.toISOString())
  })

  it('rejects future dates and canceled sales when updating sale date', () => {
    const id = makeProduct(10, 20)
    completeSale(
      {
        lines: [{ productId: id, qty: 1 }],
        discount: { type: 'fixed', value: 0 },
        paymentMethod: 'cash',
        cashAmount: 20,
        cardAmount: null
      },
      handles
    )
    const saleRow = db
      .select({ id: schema.sales.id })
      .from(schema.sales)
      .all()
      .find((_, idx, arr) => idx === arr.length - 1)!

    const future = new Date(Date.now() + 3600_000)
    expect(() => updateSaleDate({ id: saleRow.id, createdAt: future.toISOString() }, handles)).toThrow(
      'Sale date cannot be in the future'
    )

    db.update(schema.sales).set({ status: 'canceled', canceledAt: now() }).where(eq(schema.sales.id, saleRow.id)).run()
    expect(() =>
      updateSaleDate({ id: saleRow.id, createdAt: new Date(Date.now() - 86_400_000).toISOString() }, handles)
    ).toThrow('Cannot change the date of a canceled sale')
  })
})

afterAll(() => {
  sqlite.close()
})
