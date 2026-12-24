import { describe, expect, test } from 'bun:test'

import { JsonLinesUsageReader } from './json-lines-usage-reader'

describe('JsonLinesUsageReader', () => {
  test('sums tokens of each assistant message once, counts model steps, and lists failed tool results', () => {
    const stdout = [
      '{"type":"message_end","message":{"id":"m1","role":"assistant","usage":{"input":100,"output":20}}}',
      'not json at all',
      '{"type":"message_end","message":{"id":"m1","role":"assistant","usage":{"input":100,"output":20}}}',
      '{"type":"assistant","message":{"id":"m2","usage":{"input_tokens":30,"output_tokens":5}}}',
      '{"type":"assistant","id":"m3","usage":{"input":1,"output":1}}',
      '{"type":"tool_result","toolName":"bash","isError":true}',
      '{"type":"tool_result","toolName":"edit","is_error":false}',
      '{"type":"tool_result","toolName":"read","is_error":true}',
    ].join('\n')
    const u = new JsonLinesUsageReader().read(stdout)
    expect(u.tokens).toBe(120 + 35 + 2)
    expect(u.modelSteps).toBe(3)
    expect(u.codeSteps).toBe(0)
    expect(u.mistakes).toEqual(['failed|bash', 'failed|read'])
  })

  test('the shape Claude prints: the last line has the true total, and a failed result sits inside a message', () => {
    const stdout = [
      '{"type":"assistant","message":{"id":"a","usage":{"input_tokens":2,"output_tokens":4},"content":[{"type":"thinking"}]}}',
      '{"type":"assistant","message":{"id":"a","usage":{"input_tokens":2,"output_tokens":4},"content":[{"type":"tool_use","id":"t1","name":"Bash"}]}}',
      '{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","is_error":true,"content":"x"}]}}',
      '{"type":"assistant","message":{"id":"b","usage":{"input_tokens":2,"output_tokens":4},"content":[{"type":"text"}]}}',
      '{"type":"result","is_error":false,"usage":{"input_tokens":4,"cache_creation_input_tokens":300,"cache_read_input_tokens":5000,"output_tokens":151}}',
    ].join('\n')
    expect(new JsonLinesUsageReader().read(stdout)).toEqual({ tokens: 5455, modelSteps: 2, codeSteps: 0, mistakes: ['failed|Bash'] })
  })

  test('a usage in a shape we do not know is not measured, never 0', () => {
    for (const usage of ['{"prompt_tokens":900,"completion_tokens":100}', '{"total_tokens":1000}', '{}']) {
      expect(new JsonLinesUsageReader().read(`{"type":"result","usage":${usage}}`).tokens, usage).toBeNull()
    }
  })

  test('when the start of the output was cut, only a final total counts', () => {
    const message = '{"type":"assistant","message":{"id":"a","usage":{"input_tokens":2,"output_tokens":4}}}'
    expect(new JsonLinesUsageReader().read(message, true).tokens).toBeNull()
    expect(new JsonLinesUsageReader().read(`${message}\n{"type":"result","usage":{"input_tokens":9,"output_tokens":1}}`, true).tokens).toBe(10)
  })

  test('output that names no usage is not measured, never 0', () => {
    expect(new JsonLinesUsageReader().read('')).toEqual({ tokens: null, modelSteps: 0, codeSteps: 0, mistakes: [] })
  })
})

describe('JsonLinesUsageReader with agy', () => {
  const usage = (input: number, output: number, cached: number): string => `{"input_tokens":${input},"output_tokens":${output},"thinking_tokens":5,"cache_read_tokens":${cached},"total_tokens":${input + output}}`

  test('--output-format json: the total counts what was read from the cache too; thinking is inside the output', () => {
    const stdout = `{"conversation_id":"c1","status":"SUCCESS","response":"ok","num_turns":1,"usage":${usage(100, 20, 1000)}}\n`
    expect(new JsonLinesUsageReader().read(stdout)).toEqual({ tokens: 1120, modelSteps: 0, codeSteps: 0, mistakes: [] })
  })

  test('--output-format stream-json: the result wins, each answer is one model step, and a failed tool call is listed', () => {
    const stdout = [
      `{"event":"step_update","step_update":{"step_index":1,"state":"DONE","step_type":"agent_response","usage":${usage(10, 2, 0)}}}`,
      '{"event":"step_update","step_update":{"step_index":2,"state":"ACTIVE","step_type":"tool","tool_name":"run_command"}}',
      '{"event":"step_update","step_update":{"step_index":2,"state":"ERROR","step_type":"tool","tool_name":"run_command"}}',
      `{"event":"step_update","step_update":{"step_index":3,"state":"DONE","step_type":"agent_response","usage":${usage(3, 1, 10)}}}`,
      `{"event":"result","result":{"conversation_id":"c1","status":"SUCCESS","usage":${usage(13, 3, 10)}}}`,
    ].join('\n')
    expect(new JsonLinesUsageReader().read(stdout)).toEqual({ tokens: 26, modelSteps: 2, codeSteps: 0, mistakes: ['failed|run_command'] })
  })

  test('without a result line the answers are summed', () => {
    const line = `{"event":"step_update","step_update":{"step_index":1,"state":"DONE","step_type":"agent_response","usage":${usage(10, 2, 8)}}}`
    expect(new JsonLinesUsageReader().read(line).tokens).toBe(20)
    expect(new JsonLinesUsageReader().read(line, true).tokens).toBeNull()
  })
})
