import { describe, expect, test } from 'bun:test'

import { MemoryFileStore } from '../fixtures/memory-file-store'
import { GuardEngine } from './guard-engine'
import type { LiveGuard } from './guard-file'
import { GuardHistory, type GuardCall } from './guard-history'
import { GuardRecorder } from './guard-recorder'
import type { GuardRule } from './guard-rule'
import { GuardRuleReader } from './guard-rule-reader'
import { LiveGuards } from './live-guards'

const call = (o: Partial<GuardCall> = {}): GuardCall => ({ tool: 'Bash', head: 'bunx', sub: 'foo', files: [], ok: true, ...o })

const history = (...calls: GuardCall[]): GuardHistory => {
  const h = new GuardHistory()
  for (const c of calls) h.add(c)
  return h
}

const rule = (o: Partial<GuardRule> = {}): GuardRule => ({
  v: 1,
  id: 'new-rule',
  title: 'New rule',
  on: { tools: ['Bash'], heads: ['bunx'] },
  condition: { kind: 'failed-before', errors: ['command_not_found', 'module_not_found'] },
  action: 'hint',
  message: 'It failed before.',
  fromMistakes: [],
  ...o,
})

const live = (r: GuardRule): LiveGuard => ({ mode: 'on', rule: r })

describe('GuardEngine: failed-before', () => {
  const engine = new GuardEngine([rule()])
  const next = { tool: 'Bash', head: 'bunx', sub: 'foo', files: [] }

  test('fires when the last matching call failed with one of the errors', () => {
    const h = history(call({ ok: false, error: 'command_not_found' }), call({ head: 'ls', sub: '', ok: true }))
    expect(engine.decide(next, h)?.ruleId).toBe('new-rule')
    expect(engine.decide(next, history(call({ ok: false, error: 'module_not_found' })))?.action).toBe('hint')
  })

  test('does not fire for another error, missing error, or different sub', () => {
    expect(engine.decide(next, history(call({ ok: false, error: 'timeout' })))).toBeNull()
    expect(engine.decide(next, history(call({ ok: false })))).toBeNull()
    expect(engine.decide(next, history(call({ sub: 'bar', ok: false, error: 'command_not_found' })))).toBeNull()
  })

  test('does not fire when the same command worked in between', () => {
    const h = history(call({ ok: false, error: 'command_not_found' }), call({ ok: true }))
    expect(engine.decide(next, h)).toBeNull()
  })

  test('does not fire when the last call of that step had an unknown outcome (ok: null)', () => {
    const h = history(call({ ok: false, error: 'command_not_found' }), call({ ok: null, error: 'command_not_found' }))
    expect(engine.decide(next, h)).toBeNull()
  })
})

describe('GuardEngine: needs-reread', () => {
  const rereadRule = rule({
    id: 'read-again',
    on: { tools: ['Edit', 'MultiEdit'] },
    condition: { kind: 'needs-reread' },
    action: 'deny',
    message: 'Read again first.',
  })
  const engine = new GuardEngine([rereadRule])
  const editStep = { tool: 'Edit', head: '', sub: '', files: ['src/a.ts'] }

  test('fires when the last call on that file was an edit that failed with a reread error', () => {
    for (const error of ['text_not_found', 'text_not_unique', 'file_changed'] as const) {
      const h = history(call({ tool: 'Edit', head: '', sub: '', files: ['src/a.ts'], ok: false, error }))
      expect(engine.decide(editStep, h)?.ruleId).toBe('read-again')
    }
    const otherFileRead = history(
      call({ tool: 'MultiEdit', head: '', sub: '', files: ['src/a.ts'], ok: false, error: 'text_not_found' }),
      call({ tool: 'Read', head: '', sub: '', files: ['src/b.ts'], ok: true }),
    )
    expect(engine.decide(editStep, otherFileRead)?.action).toBe('deny')
  })

  test('does not fire after an ok Read of the same file, ok edit, or other error', () => {
    const reread = history(
      call({ tool: 'Edit', head: '', sub: '', files: ['src/a.ts'], ok: false, error: 'text_not_found' }),
      call({ tool: 'Read', head: '', sub: '', files: ['src/a.ts'], ok: true }),
    )
    const editedOk = history(
      call({ tool: 'Edit', head: '', sub: '', files: ['src/a.ts'], ok: false, error: 'text_not_found' }),
      call({ tool: 'Edit', head: '', sub: '', files: ['src/a.ts'], ok: true }),
    )
    const wrongError = history(call({ tool: 'Edit', head: '', sub: '', files: ['src/a.ts'], ok: false, error: 'permission' }))
    const noError = history(call({ tool: 'Edit', head: '', sub: '', files: ['src/a.ts'], ok: false }))
    expect(engine.decide(editStep, reread)).toBeNull()
    expect(engine.decide(editStep, editedOk)).toBeNull()
    expect(engine.decide(editStep, wrongError)).toBeNull()
    expect(engine.decide(editStep, noError)).toBeNull()
    expect(engine.decide({ ...editStep, files: [] }, history())).toBeNull()
  })
})

describe('GuardEngine: always', () => {
  test('fires on every matching call for ask or hint, and never fires for deny', () => {
    const ask = new GuardEngine([rule({ id: 'ask-rm', condition: { kind: 'always' }, action: 'ask' })])
    const hint = new GuardEngine([rule({ id: 'hint-rm', condition: { kind: 'always' }, action: 'hint' })])
    const deny = new GuardEngine([rule({ id: 'deny-rm', condition: { kind: 'always' }, action: 'deny' })])
    const next = { tool: 'Bash', head: 'bunx', sub: 'foo', files: [] }
    expect(ask.decide(next, history())?.action).toBe('ask')
    expect(hint.decide(next, history())?.action).toBe('hint')
    expect(deny.decide(next, history())).toBeNull()
    expect(ask.decide({ ...next, head: 'ls' }, history())).toBeNull()
  })
})

describe('GuardRuleReader: new conditions', () => {
  test('accepts valid failed-before, needs-reread, and always rules', () => {
    const failedBefore = rule()
    const reread = rule({ id: 'read-again', on: { tools: ['Edit', 'MultiEdit'] }, condition: { kind: 'needs-reread' }, action: 'deny' })
    const alwaysAsk = rule({ id: 'ask-git-push', on: { tools: ['Bash'], heads: ['git'], subs: ['push'] }, condition: { kind: 'always' }, action: 'ask' })
    const alwaysHint = rule({ id: 'hint-git-push', on: { tools: ['Bash'], heads: ['git'], subs: ['push'] }, condition: { kind: 'always' }, action: 'hint' })
    expect(GuardRuleReader.parse(failedBefore)).toEqual(failedBefore)
    expect(GuardRuleReader.parse(reread)).toEqual(reread)
    expect(GuardRuleReader.parse(alwaysAsk)).toEqual(alwaysAsk)
    expect(GuardRuleReader.parse(alwaysHint)).toEqual(alwaysHint)
  })

  test('refuses unknown error words, empty errors, extra keys, and always with deny', () => {
    const bad: unknown[] = [
      rule({ condition: { kind: 'failed-before', errors: ['made_up' as any] } }),
      rule({ condition: { kind: 'failed-before', errors: [] } }),
      { ...rule(), condition: { kind: 'failed-before', errors: ['command_not_found'], extra: 1 } },
      { ...rule(), condition: { kind: 'needs-reread', extra: true } },
      { ...rule(), condition: { kind: 'always', extra: true }, action: 'ask' },
      rule({ condition: { kind: 'always' }, action: 'deny' }),
    ]
    for (const value of bad) expect(GuardRuleReader.parse(value)).toBeNull()
  })
})

describe('LiveGuards & GuardRecorder: error kinds', () => {
  test('a session with a missing command hints on the second try and keeps agents separate', () => {
    const missing = rule({
      id: 'known-missing-command',
      on: { tools: ['Bash'], heads: ['bunx'] },
      condition: { kind: 'failed-before', errors: ['command_not_found'] },
      action: 'hint',
      message: 'This command was not found earlier in this session.',
    })
    const g = new LiveGuards([live(missing)])
    expect(g.before('Bash', { command: 'bunx missing' }, 'main').hints).toEqual([])
    const added = g.after('Bash', { command: 'bunx missing' }, 'main', false, 'command_not_found')
    expect(added[0].error).toBe('command_not_found')
    expect(g.before('Bash', { command: 'bunx missing' }, 'main').hints).toEqual(['This command was not found earlier in this session.'])
    expect(g.before('Bash', { command: 'bunx missing' }, 'other-agent').hints).toEqual([])
    // once it works, it stops hinting
    g.after('Bash', { command: 'bunx missing' }, 'main', true)
    expect(g.before('Bash', { command: 'bunx missing' }, 'main').hints).toEqual([])
  })

  test('a failed chain never stores an error kind and never fires failed-before', () => {
    const missing = rule({ on: { tools: ['Bash'], heads: ['bunx'] }, condition: { kind: 'failed-before', errors: ['command_not_found'] } })
    const g = new LiveGuards([live(missing)])
    const added = g.after('Bash', { command: 'ls && bunx missing' }, 'main', false, 'command_not_found')
    expect(added.every((c) => c.ok === null && c.error === undefined)).toBe(true)
    expect(g.before('Bash', { command: 'bunx missing' }, 'main').hints).toEqual([])
  })

  test('an older session call without error is treated as unknown and never matches', () => {
    const missing = rule({ on: { tools: ['Bash'], heads: ['bunx'] }, condition: { kind: 'failed-before', errors: ['command_not_found'] } })
    const g = new LiveGuards([live(missing)])
    g.remember('main', [{ tool: 'Bash', head: 'bunx', sub: 'missing', files: [], ok: false }])
    expect(g.before('Bash', { command: 'bunx missing' }, 'main').hints).toEqual([])
  })

  test('GuardRecorder keeps the error kind only when known and failed', async () => {
    const files = new MemoryFileStore()
    const recorder = new GuardRecorder(files, '/pipeline', 'demo', 's1')
    const r = live(rule())
    await recorder.add(10, 'Bash', [r], false, 'command_not_found')
    await recorder.add(20, 'Bash', [r], false, 'other')
    await recorder.add(30, 'Bash', [r], true, 'command_not_found')
    const lines = ((await files.read('/pipeline/guards/demo/s1.jsonl')) ?? '').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines[0].error).toBe('command_not_found')
    expect(lines[1].error).toBeUndefined()
    expect(lines[2].error).toBeUndefined()
  })
})
