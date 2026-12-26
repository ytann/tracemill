import type { ProcessEvent } from '../../hooks/process/event'
import { TaskTags } from '../../hooks/process/analysis/task-tags'
import { PromptReader } from './prompt-reader'
import { SessionCopies } from './session-copies'

export interface TokenTask {
  id: string
  sessionId: string
  /** places in TokenLog.events, in time order */
  at: number[]
  /** the person's prompt that started it; null when a program or a new stage did */
  request: ProcessEvent | null
}

/** The steps of a project in time order, each once, with its tasks and the prompts of each session. */
export class TokenLog {
  readonly events: ProcessEvent[]
  /** by first step */
  readonly tasks = new Map<string, TokenTask>()
  /** places of the person's prompts, by session */
  readonly prompts = new Map<string, number[]>()
  /** event id to its place */
  readonly place = new Map<string, number>()

  /** the start of each subagent, by session and agent id */
  readonly spawns = new Map<string, ProcessEvent>()

  constructor(events: ProcessEvent[]) {
    this.events = [...SessionCopies.drop(events)].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    this.events.forEach((e, i) => {
      this.place.set(e.id, i)
      if (e.event_type === 'agent_spawn' && e.agent_id !== undefined) this.spawns.set(`${e.session_id}/${e.agent_id}`, e)
      const id = TaskTags.key(e)
      let task = this.tasks.get(id)
      if (!task) this.tasks.set(id, (task = { id, sessionId: e.session_id, at: [], request: null }))
      task.at.push(i)
      if (!PromptReader.isPerson(e)) return
      task.request ??= e
      const list = this.prompts.get(e.session_id)
      if (list) list.push(i)
      else this.prompts.set(e.session_id, [i])
    })
  }

  /** output tokens of a step; a damaged count is none */
  static output(e: ProcessEvent): number {
    return Number.isFinite(e.tokens.output) && e.tokens.output > 0 ? e.tokens.output : 0
  }

  tokensOf(task: TokenTask): number {
    return task.at.reduce((sum, i) => sum + TokenLog.output(this.events[i]!), 0)
  }
}
