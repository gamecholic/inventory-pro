import { describe, expect, it } from 'vitest'
import { en } from './en'
import { tr } from './tr'

type Tree = { [key: string]: string | Tree }

function walk(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out.set(path, value)
    else for (const [child, leaf] of walk(value, path)) out.set(child, leaf)
  }
  return out
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{\s*([^}\s]+)\s*\}\}/g)].map((match) => match[1]).sort()
}

const enKeys = walk(en.translation as Tree)
const trKeys = walk(tr.translation as Tree)

describe('i18n bundles', () => {
  it('define exactly the same keys', () => {
    expect([...trKeys.keys()].filter((key) => !enKeys.has(key))).toEqual([])
    expect([...enKeys.keys()].filter((key) => !trKeys.has(key))).toEqual([])
  })

  it('use the same interpolation placeholders in both languages', () => {
    const mismatched = [...enKeys.entries()]
      .filter(([key, value]) => trKeys.has(key) && placeholders(value).join() !== placeholders(trKeys.get(key)!).join())
      .map(([key]) => key)
    expect(mismatched).toEqual([])
  })

  it('contain no empty strings', () => {
    const empty = [...enKeys.entries(), ...trKeys.entries()]
      .filter(([, value]) => value.trim() === '')
      .map(([key]) => key)
    expect(empty).toEqual([])
  })
})
