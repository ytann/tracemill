import type { Trace } from '../../hooks/process/analysis/trace-builder'
import type { ErrorKind } from '../../hooks/process/error-kind'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import { GuardCalls } from './guard-calls'

const MIN_TASKS = 2
// not a missing module: that is about what the script loads, and the log does not say which script ran
const MISSING: readonly ErrorKind[] = ['command_not_found']

/** offers a hint when the same Bash command fails twice with command_not_found in at least 2 tasks */
export class MissingCommandTemplate {
  static propose(traces: Trace[]): GuardRule | null {
    const tasks = new Set<string>()
    const heads = new Set<string>()
    const errors = new Set<ErrorKind>()
    for (const t of traces) {
      const last = new Map<string, ErrorKind>()
      for (const { event, agent, call } of GuardCalls.of(t.events)) {
        if (call.tool !== 'Bash' || call.head === '') continue
        const key = `${event.session_id}\0${agent}\0${call.head}\0${call.sub}`
        if (call.ok === false && call.error !== undefined && MISSING.includes(call.error)) {
          if (last.get(key) === call.error) {
            tasks.add(t.id)
            heads.add(call.head)
            errors.add(call.error)
          }
          last.set(key, call.error)
        } else {
          last.delete(key)
        }
      }
    }
    if (tasks.size < MIN_TASKS) return null
    return {
      v: 1,
      id: 'known-missing-command',
      title: 'Warn about a command that was not found',
      on: { tools: ['Bash'], heads: [...heads].sort() },
      condition: { kind: 'failed-before', errors: [...errors].sort() },
      action: 'hint',
      message: 'This command was not found earlier in this session. If it is still missing, install it or use another one.',
      fromMistakes: [],
    }
  }
}
