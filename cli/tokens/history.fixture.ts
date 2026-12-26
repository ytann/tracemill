import type { ProcessEvent, PromptTag } from '../../hooks/process/event'
import type { TokenEfficiencyInput } from './token-efficiency-input'

/** the use a token should get, written down from the definition; '' for a step that wrote none */
export type Expected = 'reached' | 'unproven' | 'aside' | 'failed' | 'repeated' | 'corrected' | 'redone' | 'dropped' | ''

const START = 1_700_000_000_000
const zeros = { input: 0, output: 0, cache_read: 0, cache_write: 0 }

/** Writes a made-up history step by step, each step with the use its tokens should get. */
export class MadeUpHistory {
  readonly events: ProcessEvent[] = []
  readonly expected = new Map<string, Expected>()
  extra: Partial<TokenEfficiencyInput> = {}
  private n = 0
  private session = 's1'
  private task = 0

  input(): TokenEfficiencyInput {
    return { events: this.events, ...this.extra }
  }

  in(session: string): this {
    this.session = session
    this.task = 0
    return this
  }

  ask(intent: string, over: Partial<ProcessEvent> = {}): this {
    this.task += 1
    return this.prompt('new_request', intent, over)
  }

  correct(intent: string): this {
    return this.prompt('correction', intent)
  }

  approve(intent: string): this {
    return this.prompt('approval', intent)
  }

  say(tokens: number, expected: Expected, intent = ''): this {
    return this.add({ event_type: 'model_turn', intent }, tokens, expected)
  }

  read(path: string, tokens: number, expected: Expected, over: Partial<ProcessEvent> = {}): this {
    return this.add({ raw_tool: 'Read', file_paths: [path], ...over }, tokens, expected)
  }

  edit(path: string, tokens: number, expected: Expected, over: Partial<ProcessEvent> = {}): this {
    return this.add({ raw_tool: 'Edit', file_paths: [path], ...over }, tokens, expected)
  }

  write(path: string, tokens: number, expected: Expected, over: Partial<ProcessEvent> = {}): this {
    return this.add({ raw_tool: 'Write', file_paths: [path], ...over }, tokens, expected)
  }

  bash(command: string, tokens: number, expected: Expected, over: Partial<ProcessEvent> = {}): this {
    const [head = '', sub = ''] = command.split(' ')
    return this.add({ raw_tool: 'Bash', command_head: head, command_sub: sub, intent: `Run ${command}`, ...over }, tokens, expected)
  }

  tests(passed: number, failed: number, tokens: number, expected: Expected, over: Partial<ProcessEvent> = {}): this {
    return this.bash('bun test', tokens, expected, { outcome: { status: failed > 0 ? 'fail' : 'ok', tests_passed: passed, tests_failed: failed }, ...over })
  }

  fail(tool: string, path: string, tokens: number, expected: Expected = 'failed'): this {
    return this.add({ raw_tool: tool, file_paths: [path], outcome: { status: 'fail' }, error_kind: 'text_not_found' }, tokens, expected)
  }

  commit(): this {
    return this.add({ event_type: 'commit', raw_tool: 'Bash', command_head: 'git', command_sub: 'commit', commit_sha: 'abc1234' }, 0, '')
  }

  step(over: Partial<ProcessEvent>, tokens: number, expected: Expected): this {
    return this.add(over, tokens, expected)
  }

  /** the id of the last step */
  get last(): string {
    return this.events.at(-1)!.id
  }

  get taskId(): string {
    return `${this.session}/T-${this.task}`
  }

  private prompt(tag: PromptTag, intent: string, over: Partial<ProcessEvent> = {}): this {
    return this.add({ event_type: 'user_prompt', prompt_tag: tag, intent, ...over }, 0, '')
  }

  private add(over: Partial<ProcessEvent>, output: number, expected: Expected): this {
    this.n += 1
    const id = `${this.session}:e${this.n}`
    this.events.push({
      v: 1, id, ts: START + this.n * 1000, run_id: 'r', session_id: this.session, task_id: `T-${this.task}`, case: 'demo', stage: 'build',
      event_type: 'tool_call', raw_tool: '', command_head: '', command_sub: '', file_paths: [], actor: { kind: 'main' }, intent: '',
      outcome: { status: 'ok' }, tokens: { ...zeros, output }, duration_ms: 0, commit_sha: '', source: 'live', approximate: false, ...over,
    })
    this.expected.set(id, expected)
    return this
  }
}
