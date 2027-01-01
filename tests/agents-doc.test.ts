/**
 * Repo-contract test: AGENTS.md is always loaded into agent context, so it must
 * stay small, point at things that exist, and never drift from package.json.
 */
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const agents = readFileSync(join(root, 'AGENTS.md'), 'utf8')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }

describe('AGENTS.md', () => {
  it('stays within its always-on context budget', () => {
    // ~4 KB (~1k tokens) pays for itself by removing cold-start repo exploration.
    expect(Buffer.byteLength(agents, 'utf8')).toBeLessThanOrEqual(4096)
  })

  it('only references real package scripts', () => {
    const referenced = [...agents.matchAll(/npm run ([a-z:]+)/g)].map((match) => match[1])
    expect(referenced.filter((script) => !(script in pkg.scripts))).toEqual([])
  })

  it('only references real repo paths', () => {
    const tokens = [...agents.matchAll(/`([^`]+)`/g)].map((match) => match[1])
    const paths = tokens.filter(
      (token) =>
        !token.includes(' ') &&
        !token.includes('*') &&
        /[./]/.test(token) &&
        !token.startsWith('npm ') &&
        !token.startsWith('npx ')
    )
    expect(paths.filter((path) => !existsSync(join(root, path)))).toEqual([])
  })
})
