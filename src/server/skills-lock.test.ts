/**
 * Repo-contract test: skills-lock.json is the only source of truth for which
 * pstack skills are installed. The two skill trees must never grow a skill the
 * lock does not know about, and every locked skill must exist in .agents/skills.
 */
import { describe, expect, it } from 'bun:test'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const lock = JSON.parse(readFileSync(join(root, 'skills-lock.json'), 'utf8')) as { skills: Record<string, unknown> }
const locked = Object.keys(lock.skills)

function skillDirs(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
}

describe('skills-lock.json', () => {
  it('has an installed copy of every locked skill in .agents/skills', () => {
    const dir = join(root, '.agents', 'skills')
    if (!existsSync(dir)) return // trimmed checkouts (e.g. instruction ablations) may omit the tree
    const installed = skillDirs(dir)
    expect(locked.filter((name) => !installed.includes(name))).toEqual([])
  })

  it('keeps .opencode/skills a subset of the lock', () => {
    const installed = skillDirs(join(root, '.opencode', 'skills'))
    expect(installed.filter((name) => !(name in lock.skills))).toEqual([])
  })
})
