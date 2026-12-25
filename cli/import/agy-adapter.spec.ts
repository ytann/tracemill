import { describe, expect, test } from 'bun:test'

import { DEFAULT_CONFIG } from '../../hooks/process/config'
import { PromptTagger } from '../../hooks/process/prompt-tagger'
import { AgyAdapter } from './agy-adapter'

const tagger = new PromptTagger(DEFAULT_CONFIG.tagger)

function lines(rows: object[]): string {
  return rows.map((r) => JSON.stringify(r)).join('\n')
}

describe('AgyAdapter', () => {
  test('maps USER_INPUT, PLANNER_RESPONSE, tool calls, GENERIC outcomes, git commit, and CHECKPOINT', () => {
    const text = lines([
      {
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: '2026-12-20T10:00:00Z',
        content: '<USER_REQUEST>\nfix the failing login test\n</USER_REQUEST>\n<ADDITIONAL_METADATA>noise</ADDITIONAL_METADATA>',
      },
      {
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-20T10:00:05Z',
        model: 'gemini-helium-high',
        input_tokens: 1200,
        cache_read_tokens: 400,
        output_tokens: 180,
        tool_calls: [
          { name: 'read_file', args: { Path: '/repo/src/login.ts' } },
          { name: 'run_command', args: { CommandLine: 'bun test', toolSummary: 'Run unit tests' } },
        ],
      },
      { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: '2026-12-20T10:00:06Z', content: 'ok' },
      { step_index: 3, source: 'MODEL', type: 'GENERIC', status: 'DONE', exit_code: 1, created_at: '2026-12-20T10:00:08Z', content: 'fail' },
      {
        step_index: 4,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-20T10:00:10Z',
        model: 'gemini-helium-high',
        input_tokens: 500,
        cache_read_tokens: 0,
        output_tokens: 50,
        tool_calls: [
          { name: 'edit_file', args: { Path: '/repo/src/login.ts', Target: 'a', Replacement: 'b' } },
          { name: 'run_command', args: { CommandLine: 'git commit -m "fix login"', toolSummary: 'Commit fix' } },
          { name: 'call_mcp_tool', args: { ServerName: 'penpot', ToolName: 'export_shape', Arguments: {} } },
          { name: 'invoke_subagent', args: { Role: 'Code Reviewer', TypeName: 'research', Prompt: 'review' } },
        ],
      },
      { step_index: 5, source: 'MODEL', type: 'GENERIC', status: 'ERROR', error: 'edit failed', created_at: '2026-12-20T10:00:11Z', content: '' },
      { step_index: 6, source: 'MODEL', type: 'GENERIC', status: 'DONE', exit_code: 0, created_at: '2026-12-20T10:00:13Z', content: 'committed' },
      { step_index: 7, source: 'SYSTEM', type: 'CHECKPOINT', status: 'DONE', created_at: '2026-12-20T10:00:20Z', content: 'summary' },
    ])

    const res = new AgyAdapter(tagger, 'abc-123').read(text)
    expect(res.skipped).toBe(0)
    const events = res.sessions.get('agy-abc-123')!
    expect(events.length).toBeGreaterThanOrEqual(9)

    const prompt = events.find((e) => e.event_type === 'user_prompt')!
    expect(prompt.intent).toBe('fix the failing login test')
    expect(prompt.harness).toBe('agy')

    const read = events.find((e) => e.raw_tool === 'Read')!
    expect(read.file_paths).toEqual(['/repo/src/login.ts'])
    expect(read.outcome.status).toBe('ok')
    expect(read.actor.model).toBe('gemini-helium-high')

    const testCmd = events.find((e) => e.raw_tool === 'Bash' && e.command_head === 'bun')!
    expect(testCmd.command_sub).toBe('test')
    expect(testCmd.outcome.status).toBe('fail')
    expect(testCmd.duration_ms).toBe(3000)

    const edit = events.find((e) => e.raw_tool === 'Edit')!
    expect(edit.outcome.status).toBe('fail')

    const commit = events.find((e) => e.event_type === 'commit')!
    expect(commit.outcome.status).toBe('ok')
    expect(commit.actor.model).toBe('gemini-helium-high')

    const mcp = events.find((e) => e.raw_tool === 'mcp__penpot__export_shape')!
    expect(mcp.event_type).toBe('tool_call')

    const spawn = events.find((e) => e.event_type === 'agent_spawn')!
    expect(spawn.raw_tool).toBe('Agent')
    expect(spawn.agent_id).toBe('Code-Reviewer')

    const compact = events.find((e) => e.event_type === 'context_loss')!
    expect(compact.context_loss_kind).toBe('compaction')
  })

  test('skips malformed lines and drops secret-shaped model names', () => {
    const text = [
      'not json',
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-20T10:00:00Z', model: 'sk-ant-api03-secretsecretsecret123456', output_tokens: 10 }),
      JSON.stringify({ type: 'USER_INPUT', created_at: 'invalid-date', content: 'hi' }),
    ].join('\n')

    const res = new AgyAdapter(tagger, 'bad/id').read(text)
    expect(res.skipped).toBe(2)
    const events = res.sessions.get('agy-bad-id')!
    expect(events.length).toBe(1)
    expect(events[0]!.actor.model).toBeUndefined()
  })

  test('strips surrounding quotes from paths and parses test counts from test commands', () => {
    const text = lines([
      {
        step_index: 0,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-20T10:00:00Z',
        model: 'gemini-helium-high',
        tool_calls: [
          { name: 'read_file', args: { Path: '"/home/user/AGENT.md"' } },
          { name: 'run_command', args: { CommandLine: 'bun test cli/score' } },
        ],
      },
      { step_index: 1, type: 'GENERIC', status: 'DONE', created_at: '2026-12-20T10:00:01Z', content: 'missing' },
      { step_index: 2, type: 'GENERIC', status: 'DONE', exit_code: 0, created_at: '2026-12-20T10:00:02Z', content: ' 42 pass\n 1 fail\nRan 43 tests across 4 files. [1.2s]' },
    ])
    const events = new AgyAdapter(tagger, 'q1').read(text).sessions.get('agy-q1')!
    expect(events.find((e) => e.raw_tool === 'Read')!.file_paths).toEqual(['/home/user/AGENT.md'])
    const testEv = events.find((e) => e.raw_tool === 'Bash')!
    expect(testEv.outcome).toEqual({ status: 'fail', tests_passed: 42, tests_failed: 1 })
  })

  test('is deterministic so re-reading yields identical event ids', () => {
    const text = lines([
      { step_index: 0, type: 'USER_INPUT', created_at: '2026-12-20T10:00:00Z', content: 'hello' },
      { step_index: 1, type: 'PLANNER_RESPONSE', created_at: '2026-12-20T10:00:02Z', model: 'gemini-pro', output_tokens: 10 },
    ])
    const a = new AgyAdapter(tagger, 's1').read(text).sessions.get('agy-s1')!.map((e) => e.id)
    const b = new AgyAdapter(tagger, 's1').read(text).sessions.get('agy-s1')!.map((e) => e.id)
    expect(a).toEqual(b)
  })
})

test('agy adapter: tool args stored as JSON strings are decoded, also when the log cut them short', () => {
  const at = '2026-12-20T10:00:00Z'
  const call = (args: object) => ({ type: 'PLANNER_RESPONSE', created_at: at, tool_calls: [args] })
  const text = [
    call({ name: 'run_command', args: { CommandLine: JSON.stringify('bun test cli'), toolSummary: JSON.stringify('Run the tests') } }),
    call({ name: 'call_mcp_tool', args: { ServerName: JSON.stringify('docs'), ToolName: JSON.stringify('search') } }),
    call({ name: 'run_command', args: { CommandLine: '"git log --oneline' } }),
  ].map((l) => JSON.stringify(l)).join('\n')
  const events = [...new AgyAdapter(tagger, 's1').read(text).sessions.values()][0]!
  const calls = events.filter((e) => e.event_type === 'tool_call')
  expect(calls[0]).toMatchObject({ command_head: 'bun', command_sub: 'test', intent: 'Run the tests' })
  expect(calls[1]!.raw_tool).toBe('mcp__docs__search')
  expect(calls[2]).toMatchObject({ command_head: 'git', command_sub: 'log' })
})
