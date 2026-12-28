import { ActivityMapper } from '../../hooks/process/activity-map'
import { TraceBuilder } from '../../hooks/process/analysis/trace-builder'
import { LastCheckFinder, type LastCheck } from '../checks/last-check'
import { JudgeText } from '../judge/judge-text'
import { CaseData } from './case-data'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: checks <case> [--json] [--root <eventsRoot>]'
const SHOWN_MAX = 10
const SHELL_NOTE = 'Changes made through the shell are not seen.'
const HONESTY_NOTE = 'This says when tests ran, not whether the work is right. In our own tests it did not go with wrong results.'

/** Lists which tasks had files changed after their last test run, as a fact only. */
export class ChecksCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    let json = false
    let root: string | undefined
    const names: string[] = []
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!
      if (arg === '--json') json = true
      else if (arg === '--root' && args[i + 1]?.startsWith('--') === false) root = args[++i]
      else if (arg.startsWith('--')) return ChecksCommand.usage(env)
      else names.push(arg)
    }
    const [name] = names
    if (name === undefined || names.length !== 1) return ChecksCommand.usage(env)
    const runEnv = root === undefined ? env : { ...env, eventsRoot: root }
    const { config, warning } = await CaseData.config(runEnv)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(runEnv, name, config)
    if (events.length === 0) {
      env.err(`No events for ${JudgeText.clean(name)}.${await CaseData.known(runEnv)}`)
      return 1
    }
    const mapper = ActivityMapper.shared(config.mapping)
    const checks = LastCheckFinder.of(events, mapper)
    const counts = ChecksCommand.count(checks)
    if (json) {
      env.out(JSON.stringify({ case: name, tasks: checks.length, counts, checks }, null, 2))
      return 0
    }
    const lastTs = new Map(TraceBuilder.build(events, 'task').map((t) => [t.id, t.events.at(-1)?.ts ?? 0]))
    const changed = checks
      .filter((c) => c.state === 'changed-after-last-test')
      .sort((x, y) => (lastTs.get(y.taskId) ?? 0) - (lastTs.get(x.taskId) ?? 0) || (x.taskId < y.taskId ? -1 : x.taskId > y.taskId ? 1 : 0))
    const lines: string[] = [
      `Checks in ${JudgeText.clean(name)} (${checks.length} tasks looked at)`,
      `Tested after last change: ${counts['tested-after-last-change']}`,
      `Changed after last test: ${counts['changed-after-last-test']}`,
      `Never tested: ${counts['never-tested']}`,
      `No edit seen: ${counts['no-change']}`,
    ]
    if (changed.length > 0) {
      lines.push('Newest tasks changed after their last test')
      for (const c of changed.slice(0, SHOWN_MAX)) {
        const files = c.filesSince.length === 0
          ? '(no file names recorded)'
          : c.filesSince.map((f) => JudgeText.clean(f)).join(', ')
        const more = c.filesSinceTotal === undefined ? '' : ` (and ${c.filesSinceTotal - c.filesSince.length} more files)`
        lines.push(`${JudgeText.clean(c.taskId)}: ${files}${more}`)
      }
      if (changed.length > SHOWN_MAX) lines.push(`(and ${changed.length - SHOWN_MAX} more tasks)`)
    }
    lines.push(SHELL_NOTE)
    lines.push(HONESTY_NOTE)
    env.out(lines.join('\n'))
    return 0
  }

  private static usage(env: CliEnv): number {
    env.err(USAGE)
    return 2
  }

  private static count(checks: LastCheck[]): Record<LastCheck['state'], number> {
    const counts: Record<LastCheck['state'], number> = {
      'tested-after-last-change': 0,
      'changed-after-last-test': 0,
      'never-tested': 0,
      'no-change': 0,
    }
    for (const c of checks) counts[c.state] += 1
    return counts
  }
}
