import { ErrorKinds } from '../../hooks/process/error-kind'
import type { FrictionKind, ProcessEvent } from '../../hooks/process/event'
import type { GuardCall } from '../../hooks/process/guard/guard-history'

export interface GuardCallEvent { event: ProcessEvent; agent: string; call: GuardCall; refused: boolean }

const FAILING = new Set<FrictionKind>(['permission_denial', 'hook_block', 'tool_error'])

/** the calls in a list of events, each with its agent, whether it worked (ok true, failed false, unknown null), and whether permission refused it */
export class GuardCalls {
  static of(events: ProcessEvent[]): GuardCallEvent[] {
    const failed = new Set<string>()
    const refused = new Set<string>()
    for (const e of events) {
      // the recorder writes a friction line next to a failed call, with the call's id plus a suffix
      if (e.event_type === 'friction' && e.friction_kind !== undefined && FAILING.has(e.friction_kind)) {
        const id = e.id.slice(0, e.id.lastIndexOf(':'))
        failed.add(id)
        if (e.friction_kind === 'permission_denial') refused.add(id)
      }
    }
    const commitCalls = new Set(events.filter((e) => e.event_type === 'tool_call' && e.command_head === 'git' && e.command_sub === 'commit').map((e) => e.id))
    // a commit is logged beside the call that made it: it counts only when the call is not itself seen as one, as in `git add . && git commit`
    const again = (e: ProcessEvent): boolean => e.event_type === 'commit' && commitCalls.has(e.id.slice(0, e.id.lastIndexOf(':')))
    return events.filter((e) => GuardCalls.isCall(e) && !again(e)).map((event) => ({
      event,
      agent: event.actor.agent_id ?? 'main',
      refused: event.permission?.answer !== 'allow' && (refused.has(event.id) || event.friction_kind === 'permission_denial'),
      call: {
        tool: event.raw_tool,
        head: event.command_head ?? '',
        sub: event.command_sub ?? '',
        files: [...(event.file_paths ?? [])],
        ok: GuardCalls.ok(event, failed),
        ...(ErrorKinds.known(event.error_kind) ? { error: event.error_kind } : {}),
      },
    }))
  }

  private static isCall(e: ProcessEvent): boolean {
    return e.event_type === 'tool_call' || e.event_type === 'commit'
  }

  private static ok(e: ProcessEvent, failed: Set<string>): boolean | null {
    // the user stopped it: that says nothing about the step
    if (e.error_kind === 'cancelled') return null
    if (failed.has(e.id) || (e.friction_kind !== undefined && FAILING.has(e.friction_kind))) return false
    if (e.outcome.status === 'ok') return true
    return e.outcome.status === 'fail' ? false : null
  }
}
