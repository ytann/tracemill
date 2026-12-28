import type { Trace } from '../../hooks/process/analysis/trace-builder'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import { GuardCalls } from './guard-calls'

const MIN_TASKS = 2
const MAX_RULES = 3
const ID = /^[a-z0-9-]{3,60}$/

interface Stat { head: string; sub: string; id: string; refused: number; total: number; tasks: Set<string> }

/** offers up to 3 ask rules for Bash commands refused in at least 2 tasks and more often than let through */
export class OftenRefusedTemplate {
  static propose(traces: Trace[]): GuardRule[] {
    const stats = new Map<string, Stat>()
    for (const t of traces) {
      for (const { call, refused } of GuardCalls.of(t.events)) {
        if (call.tool !== 'Bash' || call.head === '' || call.sub === '') continue
        const id = `ask-${call.head}-${call.sub}`
        if (!ID.test(id)) continue
        const s = stats.get(id) ?? { head: call.head, sub: call.sub, id, refused: 0, total: 0, tasks: new Set() }
        s.total += 1
        if (refused) {
          s.refused += 1
          s.tasks.add(t.id)
        }
        stats.set(id, s)
      }
    }
    return [...stats.values()]
      .filter((s) => s.tasks.size >= MIN_TASKS && s.refused > s.total - s.refused)
      .sort((a, b) => b.refused - a.refused || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, MAX_RULES)
      .map((s): GuardRule => ({
        v: 1,
        id: s.id,
        title: `Ask before running ${s.head} ${s.sub}`,
        on: { tools: ['Bash'], heads: [s.head], subs: [s.sub] },
        condition: { kind: 'always' },
        action: 'ask',
        message: `This command was refused ${s.refused} of ${s.total} times before.`,
        fromMistakes: [],
      }))
  }
}
