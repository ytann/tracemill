import { Format } from './format'
import { GraphView } from './graph-view'
import type { ActivityMapper } from '../../../hooks/process/activity-map'
import type { Flag } from '../../../hooks/process/analysis/flags'
import { TaskTags } from '../../../hooks/process/analysis/task-tags'
import { TestResult } from '../../../hooks/process/analysis/test-result'
import type { ProcessEvent } from '../../../hooks/process/event'

/** one thing that was done, as a reader would say it */
export interface Step { id: string; time: string; verb: string; detail: string; outcome: '' | 'failed' | 'passed' }
export interface Context { prompt: string; promptId: string; session: string; day: string; time: string; others: number; steps: Step[] }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EVENTS: Partial<Record<ProcessEvent['event_type'], string>> = {
  user_prompt: 'You asked', model_turn: 'Replied', commit: 'Committed', decision: 'Asked you', agent_spawn: 'Started an agent',
  agent_return: 'Agent answered', context_loss: 'Lost context', friction: 'Was blocked', session_start: 'Session started', session_end: 'Session ended',
}
const GROUPS: Record<string, string> = { 'Run tests': 'Ran tests', 'Edit code': 'Edited code', 'Edit test': 'Edited a test', 'Read code': 'Read code' }
const DETAIL_MAX = 80

/** Where a finding happened: the task it began in, and the steps that are its evidence. */
export class FindingContext {
  private readonly byId: Map<string, ProcessEvent>
  private readonly prompts = new Map<string, ProcessEvent>()
  /** for each stage change, the first thing done after it in the same session, replies aside */
  private readonly after = new Map<string, ProcessEvent>()

  constructor(log: ProcessEvent[], private readonly mapper: ActivityMapper, private readonly names: Record<string, string> = {}) {
    this.byId = new Map(log.map((e) => [e.id, e]))
    const moved = new Map<string, string>()
    for (const e of [...log].sort((a, b) => a.ts - b.ts)) {
      if (e.event_type === 'user_prompt' && e.intent !== '' && !this.prompts.has(TaskTags.key(e))) this.prompts.set(TaskTags.key(e), e)
      if (e.event_type === 'stage_move') moved.set(e.session_id, e.id)
      // a reply is not yet anything done, so the step after it is told instead
      else if (e.event_type !== 'model_turn' && moved.has(e.session_id)) {
        this.after.set(moved.get(e.session_id)!, e)
        moved.delete(e.session_id)
      }
    }
  }

  of(f: Flag): Context {
    const events = f.evidence.flatMap((id) => this.byId.get(id) ?? []).sort((a, b) => a.ts - b.ts)
    const first = events[0]
    const prompt = first && this.prompts.get(TaskTags.key(first))
    const at = new Date(first?.ts ?? f.at)
    return {
      prompt: prompt?.intent ?? '',
      promptId: prompt?.id ?? first?.id ?? '',
      session: first ? this.names[first.session_id] ?? `Session ${first.session_id.slice(0, 8)}` : '',
      day: FindingContext.day(at.getTime()),
      time: FindingContext.clock(at.getTime()),
      others: Math.max(0, new Set(events.map((e) => TaskTags.key(e))).size - 1),
      steps: this.steps(events),
    }
  }

  private steps(events: ProcessEvent[]): Step[] {
    const days = new Set(events.map((e) => FindingContext.day(e.ts))).size > 1
    return events.map((e) => {
      const done = e.event_type === 'stage_move' ? this.after.get(e.id) : undefined
      const step = this.step(done ?? e)
      const verb = done ? `Back in ${e.stage}: ${step.verb}` : step.verb
      return { ...step, verb, time: days ? `${FindingContext.day(e.ts)} ${step.time}` : step.time }
    })
  }

  private step(e: ProcessEvent): Step {
    const group = e.event_type === 'tool_call' ? this.mapper.map(e).group : ''
    const verb = e.event_type === 'stage_move' ? `Moved to ${e.stage}` : EVENTS[e.event_type] ?? GROUPS[group] ?? GraphView.words(group || Format.step(e.event_type))
    const outcome = e.outcome.status === 'fail' ? 'failed' : TestResult.of(e, group === 'Run tests') === 'pass' ? 'passed' : ''
    return { id: e.id, time: FindingContext.clock(e.ts), verb, detail: FindingContext.detail(e), outcome }
  }

  private static detail(e: ProcessEvent): string {
    const what = e.file_paths[0]?.split('/').slice(-2).join('/') || [e.command_head, e.command_sub].filter(Boolean).join(' ') || e.intent
    return what.length > DETAIL_MAX ? `${what.slice(0, DETAIL_MAX - 1)}…` : what
  }

  private static day(ts: number): string {
    const at = new Date(ts)
    return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`
  }

  private static clock(ts: number): string {
    return new Date(ts).toISOString().slice(11, 16)
  }
}
