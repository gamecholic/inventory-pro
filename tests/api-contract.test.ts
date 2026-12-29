/**
 * Frontend contract verification against the backend-generated OpenAPI file.
 * `src/backend/openapi.blood` owns `openapi.yaml`; this test proves the
 * renderer's channel list and Zod input schemas agree with it, and that every
 * backend dispatch branch is documented.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { zodToJsonSchema } from 'zod-to-json-schema'
import type { ZodTypeAny } from 'zod'
import SwaggerParser from '@apidevtools/swagger-parser'
import { channels, dbDirInput, idInput, type Channel } from '../src/renderer/domain/api'
import {
  affinityInput,
  deadStockInput,
  inventoryGroupInput,
  lowMarginInput,
  monthsInput,
  rangeInput,
  topProductsInput,
  yearInput
} from '../src/renderer/domain/analytics'
import {
  expenseCategoryInput,
  expenseFilter,
  expenseInput,
  updateExpenseCategoryInput,
  updateExpenseInput
} from '../src/renderer/domain/expenses'
import {
  categoryInput,
  productInput,
  productListFilter,
  productSearchInput,
  supplierInput,
  updateCategoryInput,
  updateProductInput,
  updateSupplierInput
} from '../src/renderer/domain/products'
import { checkoutInput } from '../src/renderer/domain/sale'
import { saleListFilter, updateSaleDateInput } from '../src/renderer/domain/sales'
import { settingsUpdateInput, settingsValues } from '../src/renderer/domain/settings'
import { priceHistoryInput, stockAdjustInput } from '../src/renderer/domain/stock'

const root = process.cwd()
const specPath = join(root, 'openapi.yaml')

interface ContentMap {
  schema?: Record<string, unknown>
}

interface Operation {
  tags?: string[]
  requestBody?: { required?: boolean; content?: Record<string, ContentMap> }
  responses?: Record<string, { content?: Record<string, ContentMap> }>
}

interface OpenApiDoc {
  openapi: string
  info: { title: string; version: string }
  paths: Record<string, { get?: Operation; post?: Operation }>
  components: { schemas: Record<string, unknown> }
}

const doc = parse(readFileSync(specPath, 'utf8')) as OpenApiDoc

/** Zod input schemas documented by OpenAPI components (SettingsValues is the response of settings:get/update). */
const zodSchemas: Record<string, ZodTypeAny> = {
  IdInput: idInput,
  DbDirInput: dbDirInput,
  SettingsUpdateInput: settingsUpdateInput,
  ProductInput: productInput,
  UpdateProductInput: updateProductInput,
  ProductSearchInput: productSearchInput,
  ProductListInput: productListFilter,
  CategoryInput: categoryInput,
  UpdateCategoryInput: updateCategoryInput,
  SupplierInput: supplierInput,
  UpdateSupplierInput: updateSupplierInput,
  StockAdjustInput: stockAdjustInput,
  PriceHistoryInput: priceHistoryInput,
  CheckoutInput: checkoutInput,
  SaleListInput: saleListFilter,
  UpdateSaleDateInput: updateSaleDateInput,
  ExpenseInput: expenseInput,
  UpdateExpenseInput: updateExpenseInput,
  ExpenseCategoryInput: expenseCategoryInput,
  UpdateExpenseCategoryInput: updateExpenseCategoryInput,
  ExpenseListInput: expenseFilter,
  RangeInput: rangeInput,
  TopProductsInput: topProductsInput,
  DeadStockInput: deadStockInput,
  MonthsInput: monthsInput,
  InventoryGroupInput: inventoryGroupInput,
  YearInput: yearInput,
  AffinityInput: affinityInput,
  LowMarginInput: lowMarginInput,
  SettingsValues: settingsValues
}

/** Channel -> OpenAPI input component; omitted channels take no payload. */
const channelInputs: Partial<Record<Channel, string>> = {
  'settings:update': 'SettingsUpdateInput',
  'db:set-dir': 'DbDirInput',
  'products:list': 'ProductListInput',
  'products:create': 'ProductInput',
  'products:update': 'UpdateProductInput',
  'products:archive': 'IdInput',
  'products:restore': 'IdInput',
  'categories:create': 'CategoryInput',
  'categories:update': 'UpdateCategoryInput',
  'categories:delete': 'IdInput',
  'suppliers:create': 'SupplierInput',
  'suppliers:update': 'UpdateSupplierInput',
  'suppliers:delete': 'IdInput',
  'products:search': 'ProductSearchInput',
  'stock:adjust': 'StockAdjustInput',
  'stock:history': 'PriceHistoryInput',
  'sales:complete': 'CheckoutInput',
  'sales:list': 'SaleListInput',
  'sales:get': 'IdInput',
  'sales:cancel': 'IdInput',
  'sales:update-date': 'UpdateSaleDateInput',
  'expenses:list': 'ExpenseListInput',
  'expenses:create': 'ExpenseInput',
  'expenses:update': 'UpdateExpenseInput',
  'expenses:delete': 'IdInput',
  'expense-categories:create': 'ExpenseCategoryInput',
  'expense-categories:update': 'UpdateExpenseCategoryInput',
  'expense-categories:delete': 'IdInput',
  'analytics:financial': 'RangeInput',
  'analytics:top-products': 'TopProductsInput',
  'analytics:supplier': 'RangeInput',
  'analytics:payment': 'RangeInput',
  'analytics:card-fees': 'RangeInput',
  'analytics:category': 'RangeInput',
  'analytics:expenses': 'RangeInput',
  'analytics:dead-stock': 'DeadStockInput',
  'analytics:basket': 'RangeInput',
  'analytics:discounts': 'RangeInput',
  'analytics:monthly-expenses': 'MonthsInput',
  'analytics:inventory-value': 'InventoryGroupInput',
  'analytics:revenue-trend': 'MonthsInput',
  'analytics:weekday': 'RangeInput',
  'analytics:monthly': 'YearInput',
  'analytics:hourly': 'RangeInput',
  'analytics:affinity': 'AffinityInput',
  'analytics:low-margin': 'LowMarginInput',
  'analytics:year-comparison': 'YearInput'
}

function normalizedZod(schema: ZodTypeAny): Record<string, unknown> {
  const json = zodToJsonSchema(schema, { $refStrategy: 'none', target: 'jsonSchema7' }) as Record<string, unknown>
  delete json.$schema
  return json
}

function postOf(channel: string): Operation {
  const path = doc.paths[`/api/${channel}`]
  expect(path, `missing path /api/${channel}`).toBeDefined()
  expect(path.post, `missing POST /api/${channel}`).toBeDefined()
  return path.post as Operation
}

function responseSchema(channel: string): Record<string, unknown> {
  const schema = postOf(channel).responses?.['200']?.content?.['application/json']?.schema
  expect(schema, `missing 200 JSON schema for ${channel}`).toBeDefined()
  return schema as Record<string, unknown>
}

describe('OpenAPI contract', () => {
  it('is a valid OpenAPI 3.1 document generated by the backend', async () => {
    expect(doc.openapi).toBe('3.1.0')
    expect(doc.info.title).toBe('Inventory Pro API')
    await expect(SwaggerParser.validate(specPath)).resolves.toBeTruthy()
  })

  it('keeps package.json, backend APP_VERSION and openapi.yaml on one version', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }
    const versionSource = readFileSync(join(root, 'src', 'backend', 'version.blood'), 'utf8')
    expect(versionSource).toContain(`pub const APP_VERSION: str = "${pkg.version}"`)
    expect(doc.info.version).toBe(pkg.version)
  })

  it('documents exactly the renderer channels plus the system endpoints', () => {
    const expected = [
      ...channels.map((channel) => `/api/${channel}`),
      '/api/health',
      '/api/network-info',
      '/api/backup-events'
    ].sort()
    expect(Object.keys(doc.paths).sort()).toEqual(expected)
    for (const channel of channels) {
      const post = postOf(channel)
      expect(post.responses?.['200']?.content?.['application/json']).toBeDefined()
      for (const status of ['400', '405', '500']) {
        expect(post.responses?.[status]?.content?.['text/plain']?.schema, `${channel} ${status}`).toEqual({
          type: 'string'
        })
      }
    }
  })

  it('matches every backend dispatch branch', () => {
    const source = readFileSync(join(root, 'src', 'backend', 'handlers.blood'), 'utf8')
    const dispatched = [...source.matchAll(/if channel == "([^"]+)"/g)].map((match) => match[1])
    expect(dispatched.sort()).toEqual([...channels, 'app:stop'].sort())
  })

  it('mirrors every renderer Zod input schema', () => {
    const referencedInputs = new Set<string>()
    for (const channel of channels) {
      const post = postOf(channel)
      const bodySchema = post.requestBody?.content?.['application/json']?.schema as
        | { properties?: { payload?: { $ref?: string } }; required?: string[] }
        | undefined
      expect(bodySchema, `${channel} requestBody`).toBeDefined()
      const inputName = channelInputs[channel]
      if (inputName) {
        expect(post.requestBody?.required, `${channel} payload required`).toBe(true)
        expect(bodySchema?.properties?.payload?.$ref).toBe(`#/components/schemas/${inputName}`)
        expect(bodySchema?.required).toEqual(['payload'])
        referencedInputs.add(inputName)
      } else {
        expect(post.requestBody?.required, `${channel} payload optional`).toBe(false)
        expect(bodySchema?.required, `${channel} no required payload`).toBeUndefined()
      }
    }

    for (const [name, schema] of Object.entries(zodSchemas)) {
      const component = doc.components.schemas[name]
      expect(component, `missing component ${name}`).toBeDefined()
      expect(component, `component ${name} drifted from Zod`).toEqual(normalizedZod(schema))
    }

    const inputNames = Object.keys(zodSchemas).filter((name) => name !== 'SettingsValues')
    expect([...referencedInputs].sort()).toEqual(inputNames.sort())
    expect(responseSchema('settings:get')).toEqual({ $ref: '#/components/schemas/SettingsValues' })
    expect(responseSchema('settings:update')).toEqual({ $ref: '#/components/schemas/SettingsValues' })
  })

  it('resolves every response schema reference', () => {
    const names = Object.keys(doc.components.schemas)
    for (const channel of channels) {
      const ref = responseSchema(channel).$ref
      expect(typeof ref, `${channel} response $ref`).toBe('string')
      const name = String(ref).replace('#/components/schemas/', '')
      expect(names, `${channel} response ${name}`).toContain(name)
    }
  })
})
