import type { Trace } from '../../hooks/process/analysis/trace-builder'
import { GuardEngine } from '../../hooks/process/guard/guard-engine'
import { GuardHistory } from '../../hooks/process/guard/guard-history'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import { HandCheck } from '../handcheck/hand-check'
import { GuardCalls } from './guard-calls'

export interface ReplayResult {
  ruleId: string; calls: number; applied: number; fired: number; caught: number; falseAlarms: number; unknown: number
  right: number | null; rightLow: number | null; tasks: number; caughtExamples: string[]; falseExamples: string[]
}

const EXAMPLES = 10

/** runs a rule over past tasks in order: caught = it fires on a call that then failed; false alarm = it fires on a call that then worked */
export class GuardReplay {
  static run(rule: GuardRule, traces: Trace[]): ReplayResult {
    const engine = new GuardEngine([rule])
    const tasks = new Set<string>()
    const caughtExamples: string[] = []
    const falseExamples: string[] = []
    let calls = 0
    let applied = 0
    let fired = 0
    let caught = 0
    let falseAlarms = 0
    let unknown = 0
    for (const t of traces) {
      const histories = new Map<string, GuardHistory>()
      for (const { event, agent, call, refused } of GuardCalls.of(t.events)) {
        calls += 1
        if (GuardEngine.applies(rule, call)) applied += 1
        const history = histories.get(agent) ?? new GuardHistory()
        histories.set(agent, history)
        if (engine.decide(call, history) !== null) {
          fired += 1
          tasks.add(`${event.session_id}/${event.task_id}`)
          const failed = rule.condition.kind === 'always' ? refused : !refused && call.ok === false
          const worked = rule.condition.kind === 'always' ? !refused && call.ok !== null : call.ok === true
          if (failed) {
            caught += 1
            if (caughtExamples.length < EXAMPLES) caughtExamples.push(event.id)
          } else if (worked) {
            falseAlarms += 1
            if (falseExamples.length < EXAMPLES) falseExamples.push(event.id)
          } else unknown += 1
        }
        // a refused call did not run, and a live session does not remember it either
        if (!refused) history.add(call)
      }
    }
    const sum = caught + falseAlarms
    return {
      ruleId: rule.id,
      calls,
      applied,
      fired,
      caught,
      falseAlarms,
      unknown,
      right: sum === 0 ? null : caught / sum,
      rightLow: sum === 0 ? null : HandCheck.wilsonLower(caught, sum),
      tasks: tasks.size,
      caughtExamples,
      falseExamples,
    }
  }
}
