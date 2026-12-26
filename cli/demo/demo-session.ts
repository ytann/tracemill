import type { ErrorKind } from '../../hooks/process/error-kind'
import type { Actor, ProcessEvent, PromptTag } from '../../hooks/process/event'

type Fields = Partial<ProcessEvent> & Pick<ProcessEvent, 'event_type'>

const DEFAULT_MODEL = 'claude-sonnet-5-5'

/** Writes one made-up session, event by event, on a clock of its own. */
export class DemoSession {
  readonly events: ProcessEvent[] = []
  private ts: number
  private task = 0
  private n = 0
  private stageName = 'Explore'
  private readonly mainActor: Actor

  constructor(readonly id: string, private readonly run: string, start: number, model: string = DEFAULT_MODEL) {
    this.ts = start
    this.mainActor = { kind: 'main', model }
  }

  /** the user was away for this many minutes */
  after(minutes: number): this {
    this.ts += minutes * 60_000
    return this
  }

  prompt(text: string, tag: PromptTag): this {
    this.task += 1
    return this.add({ event_type: 'user_prompt', intent: text, prompt_tag: tag }, 20_000)
  }

  stage(name: string): this {
    if (name === this.stageName && this.events.some((e) => e.event_type === 'stage_move')) return this
    this.stageName = name
    return this.add({ event_type: 'stage_move', intent: name }, 1_000)
  }

  reads(...paths: string[]): this {
    for (const path of paths) this.tool('Read', { file_paths: [path], intent: `Read ${path}` }, 1_400)
    return this
  }

  /** a new file: Claude Code makes it with Write (Edit fails on a file that does not exist yet) */
  creates(...paths: string[]): this {
    for (const path of paths) {
      this.think(`Create ${path}.`)
      this.tool('Write', { file_paths: [path], intent: `Create ${path}` }, 3_100)
    }
    return this
  }

  edits(...paths: string[]): this {
    for (const path of paths) {
      this.think(`Change ${path}.`)
      this.tool('Edit', { file_paths: [path], intent: `Edit ${path}` }, 3_100)
    }
    return this
  }

  /** an answer in words only */
  answer(text: string, output: number): this {
    return this.add({ event_type: 'model_turn', intent: text, tokens: { input: 40, output, cache_read: 30_000, cache_write: 1_200 } }, 14_000)
  }

  tests(status: 'ok' | 'fail', passed: number, failed: number): this {
    return this.tool('Bash', { command_head: 'pytest', intent: 'Run the tests', outcome: { status, tests_passed: passed, tests_failed: failed } }, 11_000)
  }

  syntaxCheck(status: 'ok' | 'fail', path?: string): this {
    return this.tool('Bash', {
      command_head: 'tsc',
      command_sub: '--noEmit',
      file_paths: path ? [path] : [],
      intent: 'Check TypeScript syntax',
      outcome: { status },
    }, 3_200)
  }

  /** head: the command's first word, which the real recorder keeps on a blocked call */
  hookBlocked(tool: string, why: string, head = ''): this {
    return this.add({ event_type: 'friction', raw_tool: tool, command_head: head, intent: why, friction_kind: 'hook_block', outcome: { status: 'fail' } }, 2_500)
  }

  git(sub: string): this {
    return this.tool('Bash', { command_head: 'git', command_sub: sub, intent: `git ${sub}` }, 2_200)
  }

  research(query: string): this {
    return this.tool('WebSearch', { intent: query }, 8_000)
  }

  think(intent: string): this {
    return this.add({ event_type: 'model_turn', intent, tokens: { input: 40, output: 900, cache_read: 30_000, cache_write: 1_200 } }, 9_000)
  }

  bigThink(output: number): this {
    return this.add({ event_type: 'model_turn', intent: 'Long write-up', tokens: { input: 200, output, cache_read: 90_000, cache_write: 6_000 } }, 140_000)
  }

  /** like the real recorder, the question lasts from asking to your answer: waitMinutes is how long you took */
  ask(question: string, options: string[], choice: string, waitMinutes = 0): this {
    return this.add({ event_type: 'decision', raw_tool: 'AskUserQuestion', intent: question, decision: { question, options, choice } }, waitMinutes > 0 ? waitMinutes * 60_000 : 95_000)
  }

  commit(message: string): this {
    return this.add({ event_type: 'commit', intent: message, commit_sha: `${this.id.slice(-1)}c0ffee${this.n}` }, 2_000)
  }

  denied(tool: string, why: string, head = ''): this {
    return this.add({ event_type: 'friction', raw_tool: tool, command_head: head, intent: why, friction_kind: 'permission_denial', outcome: { status: 'fail' } }, 4_000)
  }

  /** like the real recorder: the kind of error is kept, its text never is; `_what` only documents the demo story */
  toolError(tool: string, kind: ErrorKind, _what: string, head = ''): this {
    return this.add({ event_type: 'friction', raw_tool: tool, command_head: head, friction_kind: 'tool_error', error_kind: kind, outcome: { status: 'fail' } }, 3_000)
  }

  compaction(): this {
    return this.add({ event_type: 'context_loss', intent: 'Conversation compacted', context_loss_kind: 'compaction' }, 30_000)
  }

  /** a subagent: the spawn, two steps of its own, and the return */
  agent(type: string, job: string, output: number): this {
    const agent_id = `${this.id}-${type}-${this.n}`
    const actor: Actor = { kind: 'agent', agent_id, agent_type: type, model: type === 'implementer' ? 'claude-haiku-5-5' : 'claude-sonnet-5-5' }
    this.add({ event_type: 'agent_spawn', raw_tool: 'Agent', intent: job, agent_id, agent_task: job, actor: { ...this.mainActor, agent_type: type } }, 2_000)
    this.add({ event_type: 'tool_call', raw_tool: 'Read', intent: `${job}: read`, actor, outcome: { status: 'ok' } }, 6_000)
    this.add({ event_type: 'model_turn', intent: `${job}: work`, actor, tokens: { input: 60, output, cache_read: 120_000, cache_write: 4_000 } }, 70_000)
    return this.add({ event_type: 'agent_return', intent: job, agent_id, actor, outcome: { status: 'ok' }, agent_span_ms: 78_000, agent_calls: 2 }, 1_000)
  }

  private tool(raw_tool: string, fields: Partial<ProcessEvent>, ms: number): this {
    return this.add({ event_type: 'tool_call', raw_tool, outcome: { status: 'ok' }, ...fields }, ms)
  }

  /** like the real recorder, an event is stamped when it starts and lasts duration_ms; the clock then moves past it */
  private add(fields: Fields, ms: number): this {
    this.n += 1
    const start = this.ts
    this.ts += ms
    this.events.push({
      v: 1,
      id: `${this.id}:${this.n}`,
      ts: start,
      run_id: `demo-shop:${this.run}`,
      session_id: this.id,
      task_id: `t${this.task}`,
      case: 'demo-shop',
      stage: this.stageName,
      raw_tool: '',
      command_head: '',
      command_sub: '',
      file_paths: [],
      actor: this.mainActor,
      intent: '',
      outcome: { status: 'unknown' },
      tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
      duration_ms: ms,
      commit_sha: '',
      source: 'live',
      approximate: false,
      ...fields,
    })
    return this
  }
}
