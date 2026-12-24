import { afterAll, beforeAll, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const REPO = resolve(import.meta.dir, '..')
const root = mkdtempSync(join(tmpdir(), 'tm-installed-'))
const home = join(root, 'home')
const plugin = join(home, '.claude', 'pipeline-plugin')
const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_BIN: '', CLAUDE_PROCESS_VIEW_HOME: plugin, TRACEMILL_JUDGE: 'off', PATH: `${join(root, 'bin')}:${join(root, 'agy-bin')}:${process.env.PATH ?? ''}` }
const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: 'utf8', env, cwd: root, input: '', timeout: 60_000 })
const cli = (...args: string[]) => run(process.execPath, [join(plugin, 'cli', 'main.ts'), ...args])

const npx = (...args: string[]) => run('node', [join(REPO, 'bin', 'install.mjs'), ...args])

beforeAll(() => {
  mkdirSync(join(root, 'bin'), { recursive: true })
  mkdirSync(home)
  writeFileSync(join(root, 'bin', 'claude'), '#!/bin/sh\nexit 0\n')
  chmodSync(join(root, 'bin', 'claude'), 0o755)
  mkdirSync(join(root, 'agy-bin'), { recursive: true })
  writeFileSync(join(root, 'agy-bin', 'agy'), `#!/bin/sh\necho "$@" >> "${join(root, 'agy.log')}"\n[ -f "${join(root, 'agy-fail')}" ] && { echo "plugin install failed: bad manifest" >&2; exit 1; }\nexit 0\n`)
  chmodSync(join(root, 'agy-bin', 'agy'), 0o755)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

test('demo works before anything is installed, so a person can look first', () => {
  const out = join(root, 'first.html')
  const done = npx('demo', '--out', out)
  expect(done.stderr).toBe('')
  expect(done.status).toBe(0)
  expect(existsSync(out)).toBe(true)
  expect(existsSync(plugin)).toBe(false)
  const other = npx('score')
  expect([other.status, other.stderr]).toEqual([1, 'tracemill: score needs the installed program. Run first: npx tracemill@beta install\n'])
}, 60_000)

for (const step of ['install', 'update']) {
  test(`after ${step} the commands run from the installed folder alone`, () => {
    const done = run('node', [join(REPO, 'bin', 'install.mjs'), step])
    expect(done.stderr).toBe('')
    expect(done.status).toBe(0)
    const report = cli('report', '--demo', '--out', join(root, `${step}.html`))
    expect(report.stderr).toBe('')
    expect(report.status).toBe(0)
    expect(existsSync(join(root, `${step}.html`))).toBe(true)
    const doctor = cli('doctor')
    expect(`${doctor.stdout}${doctor.stderr}`).not.toContain('Cannot find module')
    expect(doctor.stdout).toMatch(/ok.*version: \d/)
  }, 60_000)
}

const claude = (body: string): void => {
  writeFileSync(join(root, 'bin', 'claude'), `#!/bin/sh\n${body}\n`)
  chmodSync(join(root, 'bin', 'claude'), 0o755)
}

test('any other command goes to the installed program, with its exit code', () => {
  const ok = npx('help', 'all')
  expect(ok.status).toBe(0)
  expect(ok.stdout).toContain('migrate')
  const bad = npx('nosuchcommand')
  expect(bad.status).toBe(2)
  expect(bad.stderr).toContain('unknown command: nosuchcommand')
}, 60_000)

test('uninstall says removed only when claude took the plugin out', () => {
  claude('[ "$1" = "--version" ] && exit 0; echo "settings are read-only" >&2; exit 1')
  const failed = npx('uninstall')
  expect(failed.status).toBe(1)
  expect(failed.stderr).toContain('settings are read-only')
  expect(failed.stdout).not.toContain('removed.')
  expect(existsSync(plugin)).toBe(true)
  for (const said of ['/usr/bin/env: node: not found', 'settings file not found', 'Failed to uninstall plugin: plugin dependency resolver module not found', 'marketplace cache: git: not found']) {
    claude(`[ "$1" = "--version" ] && exit 0; echo "${said}" >&2; exit 127`)
    expect([said, npx('uninstall').status, existsSync(plugin)]).toEqual([said, 1, true])
  }
  claude('[ "$1" = "--version" ] && exit 0; echo "Plugin not found in installed plugins" >&2; exit 1')
  expect(npx('uninstall').stdout).toContain('removed.')
  expect(existsSync(plugin)).toBe(false)
  const gone = npx('migrate')
  expect(gone.status).toBe(1)
  expect(gone.stderr).toContain('install')
}, 60_000)

// a PATH with agy and the tools the installer needs, but no Claude Code
const noClaudeEnv = { ...env, PATH: [join(root, 'agy-bin'), ...[Bun.which('node'), process.execPath].filter((p): p is string => typeof p === 'string').map((p) => dirname(p))].join(':') }
const runWith = (e: typeof env, cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: 'utf8', env: e, cwd: root, input: '', timeout: 60_000 })
const agyCalls = (): string[] => (existsSync(join(root, 'agy.log')) ? readFileSync(join(root, 'agy.log'), 'utf8').split('\n').filter((l) => l.length > 0) : [])
const agyPlugin = join(home, '.claude', 'pipeline-plugin', 'agy-plugin')

test('install agy works with no Claude Code, and writes the agy plugin', () => {
  const done = runWith(noClaudeEnv, 'node', [join(REPO, 'bin', 'install.mjs'), 'install', 'agy'])
  expect(done.stderr).toBe('')
  expect(done.stdout).toContain('installed for agy. Every new agy session is recorded; the page is ~/.claude/pipeline/viewer/<project folder>.html and is rebuilt after each turn.')
  expect(done.status).toBe(0)
  expect(existsSync(join(plugin, 'cli', 'main.ts'))).toBe(true)
  expect(JSON.parse(readFileSync(join(agyPlugin, 'plugin.json'), 'utf8'))).toEqual({ name: 'tracemill' })
  expect(readFileSync(join(agyPlugin, 'hooks.json'), 'utf8')).toContain('agy-hook')
  // agy may run the hook with a PATH that has no bun, so the hook names it in full
  expect(JSON.parse(readFileSync(join(agyPlugin, 'hooks.json'), 'utf8')).tracemill.Stop[0].command).toMatch(/^'\/[^']+' /)
  expect(agyCalls()).toContain(`plugin install ${agyPlugin}`)
}, 60_000)

test('install agy says what to do when agy is not on PATH', () => {
  const noAgy = { ...noClaudeEnv, PATH: noClaudeEnv.PATH.split(':').filter((p) => p !== join(root, 'agy-bin')).join(':') }
  const done = runWith(noAgy, 'node', [join(REPO, 'bin', 'install.mjs'), 'install', 'agy'])
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('agy was not found')
}, 60_000)

test('plain install with no Claude Code points to install agy', () => {
  const done = runWith(noClaudeEnv, 'node', [join(REPO, 'bin', 'install.mjs')])
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('If you use Antigravity, run: npx tracemill@beta install agy')
}, 60_000)

test('uninstall agy removes the agy plugin and keeps the program and the logs', () => {
  const done = runWith(noClaudeEnv, 'node', [join(REPO, 'bin', 'install.mjs'), 'uninstall', 'agy'])
  expect(done.status).toBe(0)
  expect(done.stdout).toContain('kept')
  expect(agyCalls()).toContain('plugin uninstall tracemill')
  expect(existsSync(join(plugin, 'cli', 'main.ts'))).toBe(true)
}, 60_000)

test('plain update reinstalls an existing agy plugin', () => {
  claude('exit 0')
  expect(runWith(noClaudeEnv, 'node', [join(REPO, 'bin', 'install.mjs'), 'install', 'agy']).status).toBe(0)
  const before = agyCalls().filter((l) => l.startsWith('plugin install ')).length
  const done = npx('update')
  expect(done.stderr).toBe('')
  expect(done.status).toBe(0)
  expect(agyCalls().filter((l) => l.startsWith('plugin install ')).length).toBe(before + 1)
  expect(existsSync(join(agyPlugin, 'hooks.json'))).toBe(true)
}, 60_000)

test('plain uninstall takes the agy plugin out too', () => {
  claude('exit 0')
  const done = npx('uninstall')
  expect(done.status).toBe(0)
  expect(agyCalls()).toContain('plugin uninstall tracemill')
  expect(existsSync(plugin)).toBe(false)
}, 60_000)

const installer = (e: typeof env, ...args: string[]) => runWith(e, 'node', [join(REPO, 'bin', 'install.mjs'), ...args])
const installs = (): number => agyCalls().filter((l) => l.startsWith('plugin install ')).length
const agy = (body: string): void => {
  writeFileSync(join(root, 'agy-bin', 'agy'), `#!/bin/sh\necho "$@" >> "${join(root, 'agy.log')}"\n${body}\n`)
}

test('an agy plugin the user removed does not come back with a plain update', () => {
  claude('exit 0')
  expect(installer(env, 'install').status).toBe(0)
  expect(installer(noClaudeEnv, 'install', 'agy').status).toBe(0)
  expect(installer(noClaudeEnv, 'uninstall', 'agy').status).toBe(0)
  const before = installs()
  expect(installer(env, 'update').status).toBe(0)
  expect(installs()).toBe(before)
  expect(existsSync(agyPlugin)).toBe(false)
}, 60_000)

test('an agy failure that only mentions something not found is not taken for removed', () => {
  expect(installer(noClaudeEnv, 'install', 'agy').status).toBe(0)
  agy('[ "$1" = "--version" ] && exit 0; echo "Error: config file not found" >&2; exit 1')
  const done = installer(noClaudeEnv, 'uninstall', 'agy')
  expect(done.status).toBe(1)
  expect(existsSync(agyPlugin)).toBe(true)
  agy('[ "$1" = "--version" ] && exit 0; echo \'plugin "tracemill" is not installed\' >&2; exit 1')
  expect(installer(noClaudeEnv, 'uninstall', 'agy').status).toBe(0)
  agy('exit 0')
}, 60_000)

test('plain uninstall keeps everything when agy has the plugin but cannot be found', () => {
  expect(installer(noClaudeEnv, 'install', 'agy').status).toBe(0)
  claude('exit 0')
  const done = installer({ ...env, AGY_BIN: join(root, 'nowhere') }, 'uninstall')
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('agy was not found')
  expect(existsSync(join(agyPlugin, 'hooks.json'))).toBe(true)
}, 60_000)

test('with only agy, plain uninstall removes the plugin and the program', () => {
  expect(installer(noClaudeEnv, 'install', 'agy').status).toBe(0)
  const done = installer(noClaudeEnv, 'uninstall')
  expect(done.stderr).toBe('')
  expect(done.status).toBe(0)
  expect(agyCalls()).toContain('plugin uninstall tracemill')
  expect(existsSync(plugin)).toBe(false)
}, 60_000)
