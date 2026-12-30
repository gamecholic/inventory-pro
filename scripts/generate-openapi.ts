/**
 * Regenerates `openapi.yaml` from the Blood backend (`src/backend/openapi.blood`).
 * The committed spec is the input for the frontend contract test and E2E Ajv
 * validation; `blood test` fails if it goes stale.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

function which(name: string): string | undefined {
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const exts = process.platform === 'win32' ? ['', ...(process.env.PATHEXT ?? '.EXE').split(';')] : ['']
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, name + ext)
      if (existsSync(candidate)) return candidate
    }
  }
  return undefined
}

const root = process.cwd()
const bloodDir = join(root, 'src', 'backend')
const blood =
  [
    process.env.BLOOD_BIN ?? '',
    join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Blood', 'bin', 'blood.exe')
  ].find((candidate) => candidate.length > 0 && existsSync(candidate)) ?? which('blood')
if (!blood) {
  throw new Error(
    'Blood toolchain not found. Install Blood 0.0.28 (https://blood-lang.org) or set BLOOD_BIN to blood.exe.'
  )
}

const env: Record<string, string | undefined> = { ...process.env }
const llvmBin = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'LLVM', 'bin')
if (existsSync(join(llvmBin, 'clang.exe'))) {
  env.PATH = `${llvmBin};${env.PATH ?? ''}`
}

const tmpExe = join(tmpdir(), `inventory-pro-openapi-${process.pid}.exe`)
const output = join(root, 'openapi.yaml')
try {
  const build = spawnSync(blood, ['build', '-o', tmpExe], { cwd: bloodDir, env, stdio: 'inherit' })
  if (build.status !== 0) throw new Error(`blood build failed with exit code ${build.status}`)
  const write = spawnSync(tmpExe, ['--write-openapi', output], { cwd: root, env, stdio: 'inherit' })
  if (write.status !== 0) throw new Error(`--write-openapi failed with exit code ${write.status}`)
  console.log(`wrote ${output}`)
} finally {
  rmSync(tmpExe, { force: true })
}
