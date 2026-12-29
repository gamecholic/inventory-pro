/**
 * Runtime validation of E2E requests/responses against the backend-generated
 * `openapi.yaml`, so the real Blood server is checked against the same contract
 * the renderer's Zod test verifies.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Ajv, { type ValidateFunction } from 'ajv'
import addFormats from 'ajv-formats'
import { parse } from 'yaml'

type Schema = Record<string, unknown>

interface Operation {
  requestBody?: { content?: Record<string, { schema?: Schema }> }
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>
}

interface OpenApiDoc {
  components: { schemas: Record<string, Schema> }
  paths: Record<string, { get?: Operation; post?: Operation }>
}

const doc = parse(readFileSync(join(process.cwd(), 'openapi.yaml'), 'utf8')) as OpenApiDoc
const ajv = new Ajv({ strict: false, allErrors: true })
addFormats(ajv)
const validators = new Map<string, ValidateFunction>()

function operation(path: string, method: 'get' | 'post'): Operation {
  const op = doc.paths[path]?.[method]
  if (!op) throw new Error(`OpenAPI path missing: ${method.toUpperCase()} ${path}`)
  return op
}

function validate(key: string, schema: Schema, value: unknown, label: string): void {
  let fn = validators.get(key)
  if (!fn) {
    fn = ajv.compile({ components: doc.components, ...schema })
    validators.set(key, fn)
  }
  if (!fn(value)) {
    throw new Error(`${label} violates openapi.yaml: ${ajv.errorsText(fn.errors, { separator: '; ' })}`)
  }
}

export function validateRequest(channel: string, body: unknown): void {
  const schema = operation(`/api/${channel}`, 'post').requestBody?.content?.['application/json']?.schema
  if (!schema) throw new Error(`OpenAPI request schema missing for ${channel}`)
  validate(`request:${channel}`, schema, body, `Request ${channel}`)
}

export function validateResponse(path: string, method: 'get' | 'post', value: unknown): void {
  const schema = operation(path, method).responses?.['200']?.content?.['application/json']?.schema
  if (!schema) throw new Error(`OpenAPI response schema missing for ${method.toUpperCase()} ${path}`)
  validate(`response:${method}:${path}`, schema, value, `Response ${method.toUpperCase()} ${path}`)
}
