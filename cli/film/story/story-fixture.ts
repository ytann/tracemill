import type { ProcessEvent, PromptTag, Tokens } from '../../../hooks/process/event'

const MIN = 60_000

/** a made-up session for the story specs; time moves on with `wait` */
export class StoryFixture {
  readonly events: ProcessEvent[] = []
  private task = 1

  constructor(readonly session = 's1', private now = new Date(2026, 11, 5, 12, 0).getTime()) {}

  wait(minutes: number): this {
    this.now += minutes * MIN
    return this
  }

  ask(text: string, tag: PromptTag = 'new_request'): this {
    if (tag === 'new_request') this.task++
    return this.add({ event_type: 'user_prompt', intent: text, prompt_tag: tag })
  }

  /** `n` steps, one a minute */
  work(n: number, tokens: Partial<Tokens> = {}, over: Partial<ProcessEvent> = {}): this {
    for (let i = 0; i < n; i++) this.wait(1).add({ event_type: 'tool_call', raw_tool: 'Read', tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0, ...tokens }, ...over })
    return this
  }

  add(over: Partial<ProcessEvent>): this {
    this.events.push({
      v: 1, id: `${this.session}:${this.events.length}`, ts: this.now, run_id: 'r', session_id: this.session, task_id: `T-${this.task}`, case: 'shop', stage: '',
      event_type: 'tool_call', raw_tool: '', command_head: '', command_sub: '', file_paths: [], actor: { kind: 'main' }, intent: '',
      outcome: { status: 'ok' }, tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, duration_ms: 0, commit_sha: '', source: 'live', approximate: false, ...over,
    })
    return this
  }
}
