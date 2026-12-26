import type { ProcessEvent } from '../../../hooks/process/event'
import { SessionCopies } from '../../tokens/session-copies'
import { StepKind } from '../../tokens/step-kind'
import { TokenLog } from '../../tokens/token-log'

/** The log every film is made from: each step once, and one way to count tasks, so two films of a project give the same numbers. */
export class StoryLog {
  /** a session that was resumed under a new id starts with a copy of the old one; its steps are counted once */
  static once(events: ProcessEvent[]): ProcessEvent[] {
    return SessionCopies.drop(events)
  }

  /** tasks in which the agent did something; the same count as the token efficiency's */
  static tasks(events: ProcessEvent[]): number {
    const log = new TokenLog(events)
    return [...log.tasks.values()].filter((t) => t.at.some((i) => StepKind.isWork(log.events[i]!))).length
  }
}
