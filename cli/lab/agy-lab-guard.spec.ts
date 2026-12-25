import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { GuardFile } from '../../hooks/process/guard/guard-file'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import { AgyLabGuard } from './agy-lab-guard'
import { AgyWorkspaceHook } from './agy-workspace-hook'

const temps: string[] = []
afterEach(() => { while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true }) })

function rules(action: GuardRule['action']): string {
  const dir = mkdtempSync(join(tmpdir(), 'agy-guard-'))
  temps.push(dir)
  const path = join(dir, 'rules-abc.json')
  const rule: GuardRule = { v: 1, id: 'no-push', title: 't', on: { commands: ['git push'] }, condition: { kind: 'needs', before: { commands: ['bun test'] }, sameFile: false, since: 'session' }, action, message: 'do not push', fromMistakes: [] }
  writeFileSync(path, GuardFile.text([{ mode: 'on', rule }]))
  return path
}

const call = (event: string, command: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ hookEventName: event, conversationId: 'c1', toolCall: { id: 't1', name: 'run_command', args: { CommandLine: command } }, ...extra })

describe('AgyLabGuard', () => {
  test('a deny rule stops the call it names, and no other', () => {
    const guard = new AgyLabGuard(rules('deny'))
    expect(guard.answer(call('PreToolUse', 'git push origin'))).toEqual({ decision: 'deny', reason: 'do not push' })
    expect(guard.answer(call('PreToolUse', 'ls'))).toEqual({})
  })

  test('a hint reaches the model once, before its next step', () => {
    const path = rules('hint')
    expect(new AgyLabGuard(path).answer(call('PreToolUse', 'git push'))).toEqual({})
    const next = JSON.stringify({ hookEventName: 'PreInvocation', conversationId: 'c1' })
    expect(new AgyLabGuard(path).answer(next)).toEqual({ injectSteps: [{ systemMessage: { systemMessage: 'do not push' } }] })
    expect(new AgyLabGuard(path).answer(next)).toEqual({})
  })

  test('a run without a rule, a session outside the lab and a payload that cannot be read are left alone', () => {
    for (const path of ['none', '', '/somewhere/else.json']) expect(new AgyLabGuard(path).answer(call('PreToolUse', 'git push'))).toEqual({})
    expect(new AgyLabGuard(rules('deny')).answer('not json')).toEqual({})
  })

  test('a rule that looks at earlier calls sees them across hook processes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agy-guard-'))
    temps.push(dir)
    const path = join(dir, 'rules-abc.json')
    const rule: GuardRule = { v: 1, id: 'read-first', title: 't', on: { tools: ['Edit'] }, condition: { kind: 'needs', before: { tools: ['Read'] }, sameFile: true, since: 'session' }, action: 'deny', message: 'read it first', fromMistakes: [] }
    writeFileSync(path, GuardFile.text([{ mode: 'on', rule }]))
    const tool = (event: string, name: string): string => JSON.stringify({ hookEventName: event, conversationId: 'c1', toolCall: { name, args: { Path: '/a.ts' } } })
    expect(new AgyLabGuard(path).answer(tool('PreToolUse', 'edit_file'))).toEqual({ decision: 'deny', reason: 'read it first' })
    new AgyLabGuard(path).answer(tool('PostToolUse', 'read_file'))
    expect(new AgyLabGuard(path).answer(tool('PreToolUse', 'edit_file'))).toEqual({})
  })

  test('a command that exited with an error does not count as the call a rule waits for', () => {
    const path = rules('deny')
    const after = (code: number): void => { new AgyLabGuard(path).answer(call('PostToolUse', 'bun test', { error: '', result: `Command exited with code ${code}.\n\nNo output.` })) }
    after(1)
    expect(new AgyLabGuard(path).answer(call('PreToolUse', 'git push'))).toEqual({ decision: 'deny', reason: 'do not push' })
    after(0)
    expect(new AgyLabGuard(path).answer(call('PreToolUse', 'git push'))).toEqual({})
  })
})

describe('AgyWorkspaceHook', () => {
  test('knows an agy command, also when a shell starts it', () => {
    for (const command of [['agy', '-p'], ['/usr/bin/agy'], ['sh', '-c', 'cp a b && exec agy -p "$0"', '{prompt}']]) expect(AgyWorkspaceHook.isAgy(command), command.join(' ')).toBe(true)
    for (const command of [['claude', '-p', '{prompt}'], ['my-agent', '--flag=agyle']]) expect(AgyWorkspaceHook.isAgy(command), command.join(' ')).toBe(false)
  })
})
