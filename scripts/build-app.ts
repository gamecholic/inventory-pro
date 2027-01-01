/**
 * Builds the shippable app folder: native Blood exe + renderer.
 *
 *   dist/app/
 *     Inventory Pro.exe   (Blood release build, GUI subsystem)
 *     web/                (renderer build)
 *     migrations/         (SQL migrations + meta/_journal.json)
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'

/** Resolve an executable on PATH (adds PATHEXT extensions on Windows). */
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
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')) as { version: string }

const outDir = join(root, 'dist/app')
const exePath = join(outDir, 'Inventory Pro.exe')
const iconPath = join(root, 'packaging/icon.ico')
const bloodDir = join(root, 'src/backend')

console.log(`building Inventory Pro ${pkg.version}`)
// The backend reports APP_VERSION on /api/health, app:version and updater
// checks; bake the package.json version into its source before building.
const versionFile = join(bloodDir, 'version.blood')
const versionSource = readFileSync(versionFile, 'utf-8')
const nextVersionSource = versionSource.replace(
  /pub const APP_VERSION: str = "[^"]*"/,
  `pub const APP_VERSION: str = "${pkg.version}"`
)
if (nextVersionSource !== versionSource) writeFileSync(versionFile, nextVersionSource)
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

// 1. Renderer (served from <app>/web).
const vite = spawnSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.web.config.ts'], {
  cwd: root,
  stdio: 'inherit'
})
if (vite.status !== 0) throw new Error(`renderer build failed with exit code ${vite.status}`)

// 2. Native Blood backend. Locate the toolchain without requiring the caller to
//    modify PATH: BLOOD_BIN, then the per-user Blood install, then PATH. clang
//    from the default LLVM install is prepended when present.
const bloodCandidates = [
  process.env.BLOOD_BIN ?? '',
  join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Blood', 'bin', 'blood.exe')
].filter((p) => p.length > 0)
const blood = bloodCandidates.find((p) => existsSync(p)) ?? which('blood')
if (!blood) {
  throw new Error(
    'Blood toolchain not found. Install Blood 0.0.30 (https://blood-lang.org) or set BLOOD_BIN to blood.exe.'
  )
}
const buildEnv: Record<string, string | undefined> = { ...process.env }
const llvmBin = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'LLVM', 'bin')
if (existsSync(join(llvmBin, 'clang.exe'))) {
  buildEnv.PATH = `${llvmBin};${buildEnv.PATH ?? ''}`
}
// Blood does not look up git on PATH for `pkg fetch`; it expects BLOOD_GIT to
// point at an absolute executable path. Resolve it from PATH or the standard
// Git for Windows locations (GitHub's windows runner has git on PATH).
if (!buildEnv.BLOOD_GIT) {
  const git =
    which('git') ??
    [
      join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'cmd', 'git.exe'),
      join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'git.exe'),
      join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Git', 'cmd', 'git.exe')
    ].find((p) => existsSync(p))
  if (git) buildEnv.BLOOD_GIT = git
}
// Verify/fetch the locked official Blood packages (bsqlite, http, ...) into
// the workspace store. On a fresh machine/CI runner `blood build` refuses to
// verify package.lock until this has run once.
const fetch = spawnSync(blood, ['pkg', 'fetch'], {
  cwd: bloodDir,
  env: buildEnv,
  stdio: 'inherit'
})
if (fetch.status !== 0) throw new Error(`blood pkg fetch failed with exit code ${fetch.status}`)
const build = spawnSync(blood, ['build', '--release', '-o', exePath], {
  cwd: bloodDir,
  env: buildEnv,
  stdio: 'inherit'
})
if (build.status !== 0) throw new Error(`blood build failed with exit code ${build.status}`)
if (!existsSync(exePath)) throw new Error(`Blood build did not produce ${exePath}`)

// Blood links a console-subsystem exe without Windows resources. Embed our
// .ico as the executable's icon group (Explorer, taskbar, shortcuts) and switch
// the PE optional header to IMAGE_SUBSYSTEM_WINDOWS_GUI (2) so the installed
// app opens without a black console window.
function applyWindowsResources(path: string, iconFile: string): void {
  const exe = NtExecutable.from(readFileSync(path))
  const resources = NtExecutableResource.from(exe)
  const ico = Data.IconFile.from(readFileSync(iconFile))
  const icons = ico.icons.map((item) => item.data)
  if (icons.length === 0) throw new Error(`icon file has no images: ${iconFile}`)
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, 0x0409, icons)
  resources.outputResource(exe)
  writeFileSync(path, Buffer.from(exe.generate()))
}

function setWindowsGuiSubsystem(path: string): void {
  const buf = readFileSync(path)
  const peOffset = buf.readUInt32LE(0x3c)
  if (buf.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    throw new Error('unexpected executable format: missing PE signature')
  }
  const optionalHeader = peOffset + 24
  const magic = buf.readUInt16LE(optionalHeader)
  if (magic !== 0x10b && magic !== 0x20b) {
    throw new Error(`unexpected PE optional header magic 0x${magic.toString(16)}`)
  }
  const subsystemOffset = optionalHeader + 68
  if (buf.readUInt16LE(subsystemOffset) !== 2) {
    buf.writeUInt16LE(2, subsystemOffset)
    writeFileSync(path, buf)
  }
}

if (existsSync(iconPath)) applyWindowsResources(exePath, iconPath)
setWindowsGuiSubsystem(exePath)

// 3. Assets the server reads at runtime.
cpSync(join(root, 'out/web'), join(outDir, 'web'), { recursive: true })
cpSync(join(bloodDir, 'migrations'), join(outDir, 'migrations'), { recursive: true })

if (existsSync(iconPath)) cpSync(iconPath, join(outDir, 'icon.ico'))

// 4. App-local VC runtime. The Blood exe imports VCRUNTIME140.dll, which is
//    not part of a fresh Windows 10 image (the UCRT api-ms-win-crt-* DLLs are
//    OS components). Ship Microsoft's redistributable copy beside the exe so
//    the loader finds it before System32 and no VC++ Redistributable install
//    is needed on the shop PC.
function findVcRuntime140(): string {
  const explicit = process.env.VCRUNTIME140_DLL ?? ''
  if (explicit && existsSync(explicit)) return explicit
  const pf86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const vswhere = join(pf86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
  if (existsSync(vswhere)) {
    try {
      const result = spawnSync(
        vswhere,
        [
          '-latest',
          '-products',
          '*',
          '-requires',
          'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
          '-property',
          'installationPath'
        ],
        { stdio: ['ignore', 'pipe', 'ignore'] }
      )
      const installPath = (result.stdout ? String(result.stdout) : '').trim()
      const redistRoot = join(installPath, 'VC', 'Redist', 'MSVC')
      if (installPath && existsSync(redistRoot)) {
        const versions = readdirSync(redistRoot).sort().reverse()
        for (const version of versions) {
          const dll = join(redistRoot, version, 'x64', 'Microsoft.VC143.CRT', 'vcruntime140.dll')
          if (existsSync(dll)) return dll
        }
      }
    } catch {
      // fall through to the system copy
    }
  }
  const systemDll = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'vcruntime140.dll')
  if (existsSync(systemDll)) return systemDll
  throw new Error(
    'vcruntime140.dll not found. Install Visual Studio C++ Build Tools or set VCRUNTIME140_DLL to the x64 redistributable DLL.'
  )
}
const vcRuntime140 = findVcRuntime140()
cpSync(vcRuntime140, join(outDir, 'vcruntime140.dll'))
console.log(`vc runtime: ${vcRuntime140}`)

const sizeMb = (path: string): string => `${(statSync(path).size / 1024 / 1024).toFixed(1)} MB`

console.log(`\nexe:   ${exePath} (${sizeMb(exePath)})`)
console.log(`app:   ${outDir}`)
