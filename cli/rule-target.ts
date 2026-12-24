import { Harness } from '../hooks/process/harness'
import type { ProcessEvent } from '../hooks/process/event'

export type RuleAgent = 'claude' | 'agy'

export interface RuleChoice { target: string; agent: RuleAgent; /** set when the project was worked on by both */ other: RuleAgent | null }

/** which file a rule is added to, by the agent that worked on the project: agy does not read ~/.claude */
export class RuleTarget {
  /** agy loads every always_on file in this folder, for all projects */
  static readonly AGY = '~/.gemini/config/rules/tracemill.md'
  /** what makes that file: without the front matter a file in this folder is not always on */
  static readonly AGY_MAKE = `mkdir -p ~/.gemini/config/rules && printf -- '---\\ntrigger: always_on\\n---\\n' > ${RuleTarget.AGY}`

  /** the agent asked for, else the one that worked on the project last */
  static choose(events: ProcessEvent[], claudeTarget: string, asked?: RuleAgent): RuleChoice {
    let last: ProcessEvent | undefined
    const seen = new Set<RuleAgent>()
    for (const e of events) {
      seen.add(RuleTarget.agent(e))
      if (last === undefined || e.ts >= last.ts) last = e
    }
    const agent = asked ?? (last === undefined ? 'claude' : RuleTarget.agent(last))
    const other = agent === 'agy' ? 'claude' : 'agy'
    return { target: agent === 'agy' ? RuleTarget.AGY : claudeTarget, agent, other: seen.has(other) ? other : null }
  }

  private static agent(e: ProcessEvent): RuleAgent {
    return Harness.of(e) === 'agy' ? 'agy' : 'claude'
  }
}
