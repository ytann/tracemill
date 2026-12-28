import type { Trace } from '../../hooks/process/analysis/trace-builder'
import type { ErrorKind } from '../../hooks/process/error-kind'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import { GuardCalls } from './guard-calls'

const MIN_TASKS = 2
const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Write']
const REREAD_ERRORS: readonly ErrorKind[] = ['text_not_found', 'text_not_unique', 'file_changed']

/** offers a hint when an edit fails and another edit of the same file fails next with no ok Read between, in at least 2 tasks */
export class RereadTemplate {
  static propose(traces: Trace[]): GuardRule | null {
    const tasks = new Set<string>()
    for (const t of traces) {
      const failed = new Set<string>()
      for (const { event, agent, call } of GuardCalls.of(t.events)) {
        for (const file of call.files) {
          const key = `${event.session_id}\0${agent}\0${file}`
          if (EDIT_TOOLS.includes(call.tool) && call.ok === false && call.error !== undefined && REREAD_ERRORS.includes(call.error)) {
            if (failed.has(key)) tasks.add(t.id)
            failed.add(key)
          } else {
            failed.delete(key)
          }
        }
      }
    }
    if (tasks.size < MIN_TASKS) return null
    // a hint, not a stop: live, a look through the shell (`cat`, `sed -n`) names no file, so the rule cannot see that the file was read again
    return {
      v: 1,
      id: 'read-again-after-failed-edit',
      title: 'Read a file again after a failed edit',
      on: { tools: ['Edit', 'MultiEdit'] },
      condition: { kind: 'needs-reread' },
      action: 'hint',
      message: 'Your last edit of this file did not match its text. Look at the file again before you edit it.',
      fromMistakes: [],
    }
  }
}
