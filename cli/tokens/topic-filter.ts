import type { ProcessEvent } from '../../hooks/process/event'
import { StepKind } from './step-kind'
import type { TokenLog, TokenTask } from './token-log'

/** words that say nothing about a topic */
const PLAIN = new Set((
  'about above after again all also am an and any anything are as ask at away back be because been before being below best better big both but by came can cannot cant come could did didnt does doesnt doing done dont down each easy else even ever every few find first for from get give given go going good got had has have having hello help her here hey him his how i if in into is isnt it its just keep kind know last less let lets like little long look looking lot made make makes making many may maybe me mean might mine more most much must my need needs never new next no not nothing now of off ok okay old on once one only or other our out over own please put quick quickly really right said same say see seem shall she should show since small so some something soon still such sure take tell than thank thanks that the their them then there these they thing things think this those though thought through time to today tonight tomorrow too try trying two under until up us use used using very want wanted was way we well were what whats when where which while who why will with without wont work works would yes yet you your'
).split(' '))
/** talks about what is already on the table */
const POINTS_BACK = /\b(?:this|that|these|those|we|we're|our|ours|us|above|earlier|previous|you (?:did|made|said|wrote))\b|\b(?:do|did|does|is|was|install|use|change|explain|fix|make|run|add|try) it\b/i
/** starts in the middle of a conversation */
const CARRIES_ON = /^\s*(?:it|he|she|they|also|and|but|or|so|then|explain|wdym|what do you mean|no|not|same|still|instead)\b/i
const FEWEST_WORDS = 3
const LOOK_BACK = 5

/**
 * Picks the tasks that have nothing to do with the project. It leaves one out only when every sign says so;
 * whatever is unclear stays in.
 */
export class TopicFilter {
  private readonly uses = new Map<string, number>()
  private readonly own = new Map<string, Set<string>>()
  private hasWork = false

  constructor(private readonly log: TokenLog, branches: Iterable<string>) {
    for (const task of log.tasks.values()) {
      const words = TopicFilter.words(task.at.map((i) => log.events[i]!).filter((e) => e.event_type === 'user_prompt').map((e) => e.intent).join(' '))
      this.own.set(task.id, words)
      for (const w of words) this.count(w)
    }
    const paths = new Set<string>()
    for (const e of log.events) {
      if (e.file_paths.length > 0 || StepKind.isEdit(e) || e.event_type === 'commit') this.hasWork = true
      for (const p of e.file_paths) paths.add(p)
      if (e.agent_task) for (const w of TopicFilter.words(e.agent_task)) this.count(w)
    }
    // the last two parts of a path: the folders above them name the machine, not the project
    for (const p of paths) for (const w of TopicFilter.words(p.split('/').slice(-2).join(' '))) this.count(w, 2)
    for (const b of [...branches, log.events[0]?.case ?? '']) for (const w of TopicFilter.words(b)) this.count(w, 2)
  }

  isAside(task: TokenTask): boolean {
    // a project with no work in its log has no topic to compare with
    if (!this.hasWork || task.request === null) return false
    const events = task.at.map((i) => this.log.events[i]!)
    if (events.some((e) => TopicFilter.leavesTrace(e))) return false
    if (events.some((e) => e.event_type === 'user_prompt' && (e.prompt_tag !== 'new_request' || POINTS_BACK.test(e.intent) || CARRIES_ON.test(e.intent)))) return false
    const words = this.own.get(task.id)!
    if (words.size < FEWEST_WORDS || this.answers(task, words)) return false
    return [...words].every((w) => (this.uses.get(w) ?? 0) <= 1)
  }

  /** picks up a word the model used just before, in the same session */
  private answers(task: TokenTask, words: Set<string>): boolean {
    let looked = 0
    for (let i = task.at[0]! - 1; i >= 0 && looked < LOOK_BACK; i--) {
      const e = this.log.events[i]!
      if (e.session_id !== task.sessionId || !StepKind.isWork(e)) continue
      looked++
      for (const w of TopicFilter.words(e.intent)) if (words.has(w)) return true
    }
    return false
  }

  private static leavesTrace(e: ProcessEvent): boolean {
    if (e.file_paths.length > 0) return true
    if (e.event_type === 'tool_call') return !StepKind.isLookup(e)
    return e.event_type === 'commit' || e.event_type === 'decision' || e.event_type === 'agent_spawn' || e.event_type === 'agent_return'
  }

  /** a word counted once is only in its own request */
  private count(word: string, by = 1): void {
    this.uses.set(word, (this.uses.get(word) ?? 0) + by)
  }

  static words(text: string): Set<string> {
    const parts = text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u)
    return new Set(parts.filter((w) => w.length > 2 && !/^\d+$/.test(w) && !PLAIN.has(w)).map(TopicFilter.stem))
  }

  /** "invoices" and "invoice", "building" and "build" are one word */
  private static stem(word: string): string {
    return word.length > 4 ? word.replace(/(?:ing|ed|es|s|e)$/, '') : word
  }
}
