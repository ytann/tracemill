import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { GuardFile, type GuardMode } from '../../hooks/process/guard/guard-file'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import { ImportAgyCommand } from '../commands/import-agy-command'
import { NodeFileStore } from '../node-file-store'
import { AgyCase } from './agy-case'
import { AgyLiveGuard } from './agy-live-guard'

const temps: string[] = []
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

const rule = (over: Partial<GuardRule>): GuardRule => ({
  v: 1, id: 'read-first', title: 't', on: { tools: ['Edit'] }, action: 'deny', message: 'read it first', fromMistakes: [],
  condition: { kind: 'needs', before: { tools: ['Read'] }, sameFile: true, since: 'session' }, ...over,
})
const commit = rule({ id: 'test-first', action: 'ask', message: 'no test ran', on: { heads: ['git'], subs: ['commit'] }, condition: { kind: 'needs', before: { commands: ['bun test'] }, sameFile: false, since: 'last-edit' } })
const hint = rule({ id: 'again', action: 'hint', message: 'failed twice', on: { tools: ['Bash'] }, condition: { kind: 'repeat', times: 2 } })

const world = (guards: [GuardRule, GuardMode][] = []) => {
  const home = mkdtempSync(join(tmpdir(), 'tm-agy-live-'))
  temps.push(home)
  const dir = join(home, '.claude', 'pipeline')
  if (guards.length > 0) {
    const path = GuardFile.path(dir, 'app')
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, GuardFile.text(guards.map(([r, mode]) => ({ mode, rule: r }))))
  }
  // a new object each time, as each hook is its own process
  const ask = (hookEventName: string, extra: Record<string, unknown> = {}, conversationId = 'c1') =>
    new AgyLiveGuard({ home, pipelineDir: dir, files: new NodeFileStore(), now: () => 1000 }).answer(JSON.stringify({ hookEventName, conversationId, workspacePaths: ['/work/app'], ...extra }))
  let n = 0
  /** a whole call: the question before it and, when it ran, what came of it */
  const run = async (name: string, args: Record<string, unknown>, post: Record<string, unknown> = { error: '', result: 'Command exited with code 0.' }, conversationId = 'c1') => {
    const toolCall = { id: `id${n++}`, name, args }
    const before = await ask('PreToolUse', { toolCall }, conversationId)
    if (before.decision !== 'deny') await ask('PostToolUse', { toolCall, ...post }, conversationId)
    return before
  }
  const fires = (): any[] => {
    const file = join(dir, 'guards', 'app', 'agy-c1.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  }
  return { home, dir, ask, run, fires }
}

const edit = (path: string) => ({ Path: path, Target: 'a', Replacement: 'b' })

describe('AgyLiveGuard', () => {
  test('no guard file: every hook answers {} and nothing is written', async () => {
    const w = world()
    expect(await w.run('edit_file', edit('/a.ts'))).toEqual({})
    expect(await w.ask('PreInvocation')).toEqual({})
    expect(existsSync(w.dir)).toBe(false)
  })

  test('a rule that is on denies the call, and remembers across processes that the file was read since', async () => {
    const w = world([[rule({}), 'on']])
    expect(await w.run('edit_file', edit('/a.ts'))).toEqual({ decision: 'deny', reason: 'read it first' })
    expect(w.fires()).toMatchObject([{ rule: 'read-first', mode: 'on', tool: 'Edit', ok: null }])
    expect(await w.run('read_file', { Path: '/a.ts' })).toEqual({})
    expect(await w.run('edit_file', edit('/a.ts'))).toEqual({})
    expect(await w.run('edit_file', edit('/b.ts'))).toEqual({ decision: 'deny', reason: 'read it first' })
  })

  test('one conversation does not see what another one read', async () => {
    const w = world([[rule({}), 'on']])
    await w.run('read_file', { Path: '/a.ts' }, { error: '' }, 'other')
    expect((await w.run('edit_file', edit('/a.ts'))).decision).toBe('deny')
  })

  test('a watched rule changes nothing and counts how the call went', async () => {
    const w = world([[rule({}), 'watch']])
    expect(await w.run('edit_file', edit('/secret-name.ts'), { error: 'target content not found in the file', result: '' })).toEqual({})
    expect(w.fires()).toMatchObject([{ rule: 'read-first', mode: 'watch', ok: false }])
    expect(JSON.stringify(w.fires())).not.toContain('secret-name')
  })

  test('an ask rule asks every time, never allows, and a failed test run does not satisfy it', async () => {
    const w = world([[commit, 'on']])
    const git = { CommandLine: 'git commit -m x' }
    await w.run('run_command', { CommandLine: 'bun test' }, { error: '', result: 'Command exited with code 1.\n\nCommand output:\n' })
    expect(await w.run('run_command', git)).toEqual({ decision: 'force_ask', reason: 'no test ran' })
    expect(w.fires()).toMatchObject([{ rule: 'test-first', action: 'ask', tool: 'Bash', ok: true }])
    await w.run('run_command', { CommandLine: 'bun test' })
    expect(await w.run('run_command', git)).toEqual({})
  })

  test('a command still running has no exit code, so it is not taken as a pass', async () => {
    const w = world([[commit, 'on']])
    await w.run('run_command', { CommandLine: 'bun test' }, { error: '', result: 'Command is running in the background' })
    expect((await w.run('run_command', { CommandLine: 'git commit -m x' })).decision).toBe('force_ask')
  })

  test('a call the person declined has no PostToolUse: it is counted as not run at the next model call', async () => {
    const w = world([[commit, 'on']])
    await w.ask('PreToolUse', { toolCall: { id: 'x', name: 'run_command', args: { CommandLine: 'git commit -m x' } } })
    expect(w.fires()).toEqual([])
    await w.ask('PreInvocation')
    await w.ask('PreInvocation')
    expect(w.fires()).toMatchObject([{ rule: 'test-first', ok: null }])
    expect(w.fires().length).toBe(1)
  })

  test('a hint is said once, at the next model call', async () => {
    const w = world([[hint, 'on']])
    const failed = { error: '', result: 'Command exited with code 2.' }
    for (let i = 0; i < 3; i++) expect(await w.run('run_command', { CommandLine: 'npm run x' }, failed)).toEqual({})
    expect(await w.ask('PreInvocation')).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'failed twice' } }] })
    expect(await w.ask('PreInvocation')).toEqual({})
  })

  test('a write to the event log is denied with no guard file at all', async () => {
    const w = world()
    const out = await w.ask('PreToolUse', { toolCall: { id: 'x', name: 'write_file', args: { Path: `${w.dir}/events/app/s.jsonl`, Content: '' } } })
    expect(out.decision).toBe('deny')
    expect(out.reason).toContain('append-only')
    const shell = await w.ask('PreToolUse', { toolCall: { id: 'y', name: 'run_command', args: { CommandLine: `rm -rf ${w.dir}/events` } } })
    expect(shell.decision).toBe('deny')
  })

  test('any fault answers {}', async () => {
    const w = world([[rule({}), 'on']])
    const guard = new AgyLiveGuard({ home: w.home, pipelineDir: w.dir, files: new NodeFileStore(), now: () => 1 })
    for (const stdin of ['', 'nonsense', '[]', 'null', '{}', '{"hookEventName":"PreToolUse"}', '{"hookEventName":"PreToolUse","conversationId":"c","toolCall":{"name":5}}']) expect(await guard.answer(stdin)).toEqual({})
  })

  test('the case name is the one the recorder uses', () => {
    for (const raw of ['/home/me/my app', '/x/y/', 'file:///tmp/a%20b', '', '/', undefined, '/w/.hidden']) expect(AgyCase.name(raw)).toBe(ImportAgyCommand.caseName(raw))
  })
})
