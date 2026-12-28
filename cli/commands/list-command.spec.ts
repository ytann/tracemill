import { afterEach, beforeEach, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { item } from '../locked/fixtures'
import { NodeFileStore } from '../node-file-store'
import { FileLock } from '../proof/file-lock'
import type { CliEnv } from './cli-env'
import { ListCommand } from './list-command'

let root = ''
let folder = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'tm-list-'))
  folder = await mkdtemp(join(tmpdir(), 'tm-list-project-'))
  execFileSync('git', ['init', '-q'], { cwd: folder })
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
  await rm(folder, { recursive: true, force: true })
})

async function setup(typed: string | null) {
  const out: string[] = []
  const err: string[] = []
  const env: CliEnv = { pipelineDir: root, eventsRoot: join(root, 'events'), out: (s) => out.push(s), err: (s) => err.push(s), files: new NodeFileStore(), now: () => Date.now(), lock: (p, w) => FileLock.hold(p, w), ...(typed === null ? {} : { readLine: async () => typed }) }
  const run = (...args: string[]) => ListCommand.run(['app', '--folder', folder, ...args], env)
  const draft = join(root, 'items.json')
  await writeFile(draft, JSON.stringify({ items: [item('a', { check: 'test -s a.ts > /dev/null', files: ['a.ts'] })] }))
  return { out, err, env, run, draft }
}

test('draft, approve by typed name, full run to complete, then a change makes it incomplete', async () => {
  const s = await setup('app')
  await writeFile(join(folder, 'a.ts'), 'one')
  expect(await s.run('--draft', s.draft)).toBe(0)
  expect(await s.run('--approve')).toBe(0)
  expect(s.out.join('\n')).toContain('"test -s a.ts > /dev/null"')
  expect(await s.run('--next', '--by', 'me')).toBe(0)
  expect(await s.run('--submit', 'a')).toBe(0)
  expect(await s.run('--status')).toBe(1)
  expect(await s.run('--finish')).toBe(0)
  expect(await s.run('--status', '--json')).toBe(0)
  expect(JSON.parse(s.out.at(-1)!)).toMatchObject({ complete: true })
  await writeFile(join(folder, 'a.ts'), 'two')
  expect(await s.run('--status')).toBe(1)
  expect(s.out.at(-1)).toContain('stale')
})

test('a failed check gives code 1', async () => {
  const s = await setup('app')
  await s.run('--draft', s.draft)
  await s.run('--approve')
  await s.run('--next')
  expect(await s.run('--submit', 'a')).toBe(1)
})

test('approving shows the files behind each check, and says when they changed since', async () => {
  const s = await setup('app')
  await writeFile(join(folder, 'check.sh'), 'test -s a.ts')
  await writeFile(s.draft, JSON.stringify({ items: [
    item('a', { check: 'sh check.sh', checkFiles: ['check.sh'], files: ['a.ts'] }),
    item('b', { check: 'sh other.sh', files: [], needs: ['a'] }),
  ] }))
  await s.run('--draft', s.draft)
  await s.run('--approve')
  const first = s.out.join('\n')
  expect(first).toContain('files of the check: "check.sh"\n')
  expect(first).toContain('is about: "a.ts"')
  expect(first).toContain('needs first: "a"')
  expect(first).toContain('none named, so a change to a script it runs is not noticed')
  expect(first).not.toContain('CHANGED')
  s.out.length = 0
  await writeFile(join(folder, 'check.sh'), 'true')
  await s.run('--approve')
  expect(s.out.filter((l) => l.includes('CHANGED since you approved'))).toEqual(['   files of the check: "check.sh" (CHANGED since you approved: read them again)'])
  s.out.length = 0
  await s.run('--approve')
  expect(s.out.join('\n')).not.toContain('CHANGED')
})

test('without input, or with another name, approve and assume are refused', async () => {
  for (const typed of [null, 'nope']) {
    const s = await setup(typed)
    await s.run('--draft', s.draft)
    expect(await s.run('--approve')).toBe(2)
    expect(await s.run('--assume', 'a', '--note', 'n')).toBe(2)
    expect(await s.run('--next')).toBe(1)
  }
})

test('wrong use gives code 2', async () => {
  const s = await setup('app')
  expect(await ListCommand.run(['app'], s.env)).toBe(2)
  expect(await s.run()).toBe(2)
  expect(await s.run('--status', '--finish')).toBe(2)
  expect(await s.run('--block', 'a')).toBe(2)
  expect(await s.run('--draft', join(root, 'none.json'))).toBe(2)
  expect(await ListCommand.run(['app', '--folder', root, '--draft', s.draft], s.env)).toBe(2)
})

test('mcp answers on its own stream and prints nothing else', async () => {
  const s = await setup('app')
  await s.run('--draft', s.draft)
  const before = s.out.length
  const written: string[] = []
  async function* input() { yield '{"jsonrpc":"2.0","id":1,"method":"ping"}\n' }
  expect(await ListCommand.run(['app', '--folder', folder, '--mcp'], s.env, { input: input(), write: (t) => written.push(t) })).toBe(0)
  expect(written.length).toBe(1)
  expect(s.out.length).toBe(before)
})

test('json gives the check as it is; the terminal view keeps it quoted', async () => {
  const s = await setup('app')
  await s.run('--draft', s.draft)
  await s.run('--approve')
  expect(await s.run('--next', '--json')).toBe(0)
  expect(JSON.parse(s.out.at(-1)!).item.check).toBe('test -s a.ts > /dev/null')
})

test('approve without a list says so and asks nothing', async () => {
  const s = await setup('app')
  let asked = 0
  s.env.readLine = async () => { asked++; return 'app' }
  expect(await s.run('--approve')).toBe(2)
  expect(s.err).toEqual(['There is no list to approve.'])
  expect(s.out).toEqual([])
  expect(asked).toBe(0)
})

test('a project name with a space in front or behind is refused', async () => {
  const s = await setup(' app ')
  for (const name of [' app', 'app ']) expect(await ListCommand.run([name, '--folder', folder, '--draft', s.draft], s.env)).toBe(2)
  expect(s.err.at(-1)).toContain('space')
})
