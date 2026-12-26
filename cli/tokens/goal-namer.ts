import type { ProcessEvent } from '../../hooks/process/event'
import { JudgeText } from '../judge/judge-text'
import type { TaskGroup } from './goal-grouper'
import { PromptReader } from './prompt-reader'
import { StepKind } from './step-kind'
import type { TokenLog, TokenTask } from './token-log'
import { TokenWords } from './token-words'
import { TopicFilter } from './topic-filter'
import type { WorkUnit } from './work-unit'

const NAME_MAX = 60
/** a commit that only keeps records says little about what was built */
const RECORDS = /^(?:docs|chore|style|ci|test|build|merge)\b/i

/** Names goals and units of work by what was asked or done, in words a person would know them by. */
export class GoalNamer {
  constructor(private readonly log: TokenLog, private readonly kinds: StepKind) {}

  /** the first prompt that asks for something and says what; "go" and "A" do not. null when there is none */
  static request(tasks: TokenTask[], log: TokenLog): string | null {
    for (const task of tasks) {
      for (const i of task.at) {
        const e = log.events[i]!
        if (e.event_type !== 'user_prompt' || e.prompt_tag !== 'new_request' || !PromptReader.isPerson(e)) continue
        const text = GoalNamer.clean(e.intent)
        if (GoalNamer.says(text)) return text
      }
    }
    return null
  }

  /** what the user would see of one task, for the list of tasks left out */
  static ofTask(task: TokenTask): string {
    const text = task.request === null ? '' : GoalNamer.clean(task.request.intent)
    return text === '' ? 'Work without a request in the log' : GoalNamer.cut(text)
  }

  /** a name for every outcome, and no name twice in the project */
  nameAll(groups: TaskGroup[], keys: Map<string, string>): void {
    for (const g of groups) if (g.from === 'outcome') g.name = this.nameOf(g.tasks)
    this.addWhere(groups, (g) => TokenWords.day(this.start(g)))
    this.addWhere(groups, (g) => keys.get(g.id)!)
  }

  /** what a unit of work did; `i`: its largest step */
  unitName(unit: WorkUnit, i: number): string {
    const e = this.log.events[i]!
    if (unit.agentId !== null) {
      const spawn = this.log.spawns.get(`${e.session_id}/${unit.agentId}`)
      const job = GoalNamer.clean(spawn?.agent_task ?? '')
      if (job !== '') return GoalNamer.cut(job)
    }
    const steps = unit.at.map((k) => this.log.events[k]!)
    const intent = GoalNamer.clean(e.intent)
    return GoalNamer.filesOf(steps, this.kinds) ?? (unit.agentId === null ? GoalNamer.asked(steps) : null) ?? (intent !== '' ? GoalNamer.cut(intent) : GoalNamer.tools(steps))
  }

  private nameOf(tasks: TokenTask[]): string {
    const request = GoalNamer.request(tasks, this.log)
    if (request !== null) return GoalNamer.cut(request)
    const steps = tasks.flatMap((t) => t.at).sort((a, b) => a - b).map((i) => this.log.events[i]!)
    const subjects = steps.filter((e) => e.event_type === 'commit').map((e) => GoalNamer.clean(e.intent)).filter(GoalNamer.says)
    const subject = subjects.find((s) => !RECORDS.test(s)) ?? subjects[0]
    const name = subject !== undefined ? GoalNamer.cut(subject) : GoalNamer.filesOf(steps, this.kinds) ?? GoalNamer.tools(steps)
    return `${name}, ${TokenWords.day(steps[0]!.ts)}`
  }

  /** adds a word to every name that is used more than once, unless it is there already */
  private addWhere(groups: TaskGroup[], word: (g: TaskGroup) => string): void {
    const seen = new Map<string, number>()
    const named = groups.filter((g) => g.from !== null)
    for (const g of named) seen.set(g.name.toLowerCase(), (seen.get(g.name.toLowerCase()) ?? 0) + 1)
    for (const g of named) if (g.from !== 'user' && seen.get(g.name.toLowerCase())! > 1 && !g.name.endsWith(`, ${word(g)}`)) g.name = `${g.name}, ${word(g)}`
  }

  private start(g: TaskGroup): number {
    return Math.min(...g.tasks.map((t) => this.log.events[t.at[0]!]!.ts))
  }

  private static asked(steps: ProcessEvent[]): string | null {
    const e = steps.find((x) => PromptReader.isPerson(x) && GoalNamer.says(GoalNamer.clean(x.intent)))
    return e === undefined ? null : GoalNamer.cut(GoalNamer.clean(e.intent))
  }

  /** "work on a.ts and b.ts": the files changed most often */
  private static filesOf(steps: ProcessEvent[], kinds: StepKind): string | null {
    const count = new Map<string, number>()
    for (const e of steps) if (kinds.mayWrite(e)) for (const name of new Set(e.file_paths.map((p) => p.split('/').at(-1)!))) count.set(name, (count.get(name) ?? 0) + 1)
    const most = [...count].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([name]) => JudgeText.clean(name, 40)).filter((n) => n !== '')
    return most.length === 0 ? null : `work on ${most.join(' and ')}`
  }

  private static tools(steps: ProcessEvent[]): string {
    const count = new Map<string, number>()
    for (const e of steps) if (e.event_type === 'tool_call') count.set(e.raw_tool, (count.get(e.raw_tool) ?? 0) + 1)
    const [most] = [...count].sort((a, b) => b[1] - a[1])
    if (most === undefined) return 'answers in words only'
    return `${most[1]} ${JudgeText.clean(most[0].split('__').at(-1)!, 40)} ${most[1] === 1 ? 'call' : 'calls'}`
  }

  private static says(text: string): boolean {
    return TopicFilter.words(text).size >= 2
  }

  private static clean(text: string): string {
    return JudgeText.clean(text.replace(/<[^>]*>|\[Image #\d+\]/g, ' ')).trim()
  }

  private static cut(text: string): string {
    if (text.length <= NAME_MAX) return text
    const cut = text.slice(0, NAME_MAX)
    return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : NAME_MAX)}...`
  }
}
