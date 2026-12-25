import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { EventLine } from '../hooks/process/event'
import { call } from './mining/mining-test-data'

const MAIN = join(import.meta.dir, 'main.ts')
let home = ''
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'apply-agy-')) })
afterEach(() => rmSync(home, { recursive: true, force: true }))

async function run(args: string[], answer = ''): Promise<{ code: number; out: string; err: string }> {
  const p = Bun.spawn([process.execPath, MAIN, ...args], { env: { ...process.env, HOME: home }, stdin: new Blob([answer]), stdout: 'pipe', stderr: 'pipe' })
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()])
  return { code: await p.exited, out, err }
}

function seed(harness: (session: number) => string | undefined): void {
  const events = join(home, '.claude', 'pipeline', 'events', 'demo')
  mkdirSync(events, { recursive: true })
  for (let i = 0; i < 12; i++) {
    const h = harness(i)
    const lines = Array.from({ length: 4 }, (_, k) => EventLine.serialize({ ...call({ tool: 'Edit', path: 'src/a.ts', status: 'fail', friction: 'tool_error' }), id: `s${i}:${k}`, session_id: `s${i}`, task_id: 't', case: 'demo', ts: 1_766_000_000_000 + i * 1e6 + k * 1000, ...(h === undefined ? {} : { harness: h }) }))
    writeFileSync(join(events, `s${i}.jsonl`), `${lines.join('\n')}\n`)
  }
}

const TEXT = 'Read a file before editing it.'
const rulesFile = (): string => join(home, '.gemini', 'config', 'rules', 'tracemill.md')
const claudeFile = (): string => join(home, '.claude', 'CLAUDE.md')
const propose = async (): Promise<{ id: string; line: string }> => {
  const line = (await run(['proposals', 'demo'])).out.split('\n')[0]!
  return { id: line.split(' ')[0]!, line }
}

test('for a project agy worked on, apply writes to the agy rules file after the typed yes, and undo takes it back', async () => {
  seed(() => 'agy')
  mkdirSync(join(home, '.gemini', 'config', 'rules'), { recursive: true })
  const before = '---\ntrigger: always_on\n---\n'
  writeFileSync(rulesFile(), before)
  const { id, line } = await propose()
  expect(line).toContain('~/.gemini/config/rules/tracemill.md')
  const apply = ['apply', id, '--case', 'demo', '--text', TEXT]
  expect((await run(apply, 'no\n')).code).toBe(1)
  expect(readFileSync(rulesFile(), 'utf8')).toBe(before)
  expect((await run(apply, `APPLY ${id}\n`)).code).toBe(0)
  expect(readFileSync(rulesFile(), 'utf8')).toContain(`- ${TEXT}\n`)
  expect(existsSync(claudeFile())).toBe(false)
  expect((await run(['undo', id])).code).toBe(0)
  expect(readFileSync(rulesFile(), 'utf8')).toBe(before)
}, 30_000)

test('a missing agy rules file is not made; the command that makes one is shown', async () => {
  seed(() => 'agy')
  const { id } = await propose()
  const r = await run(['apply', id, '--case', 'demo', '--text', TEXT], `APPLY ${id}\n`)
  expect(r.code).toBe(1)
  expect(r.err).toContain("mkdir -p ~/.gemini/config/rules && printf -- '---\\ntrigger: always_on\\n---\\n' > ~/.gemini/config/rules/tracemill.md")
  expect(existsSync(rulesFile())).toBe(false)
}, 30_000)

test('a project both agents worked on goes to the one used last, says so, and --agent picks the other', async () => {
  seed((i) => (i < 6 ? 'agy' : undefined))
  mkdirSync(join(home, '.claude'), { recursive: true })
  writeFileSync(claudeFile(), '# Mine\n')
  mkdirSync(join(home, '.gemini', 'config', 'rules'), { recursive: true })
  writeFileSync(rulesFile(), '')
  const { id } = await propose()
  const apply = ['apply', id, '--case', 'demo', '--text', TEXT]
  const first = await run(apply, `APPLY ${id}\n`)
  expect(first.code).toBe(0)
  expect(first.out).toContain('--agent agy')
  expect(readFileSync(claudeFile(), 'utf8')).toContain(TEXT)
  expect((await run([...apply, '--agent', 'agy'], `APPLY ${id}\n`)).code).toBe(0)
  expect(readFileSync(rulesFile(), 'utf8')).toContain(TEXT)
}, 30_000)
