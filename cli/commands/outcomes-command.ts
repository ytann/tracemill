import { JudgeText } from '../judge/judge-text'
import { CiResults } from '../outcomes/ci-results'
import type { CommitOutcome } from '../outcomes/commit-outcome'
import { GitHistory } from '../outcomes/git-history'
import { OutcomeFinder } from '../outcomes/outcome-finder'
import { CaseData } from './case-data'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: outcomes <case> --repo <folder> [--ci <file.json>] [--json] [--root <eventsRoot>]'
const VALUES = new Set(['--repo', '--ci', '--root'])
const CI_HINT = 'gh run list --limit 200 --json headSha,conclusion,status > ci.json'
const CLOSING = 'Lines that are gone may have been improved or replaced: this does not say the work was wrong.'

interface OutcomesSummary {
  recorded: number
  found: number
  inBranch: number
  takenBack: number
  notInBranch: number
  unknown: number
  linesAdded: number | null
  linesLeft: number | null
  linesMeasuredCommits: number
  noAddedLines: number
  ci: { passed: number; failed: number; other: number; none: number } | null
}

/** Read-only report of what happened to recorded commits in a git repo and CI. */
export class OutcomesCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const flags = new Map<string, string>()
    const names: string[] = []
    let json = false
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!
      if (arg === '--json') json = true
      else if (VALUES.has(arg) && args[i + 1]?.startsWith('--') === false && !flags.has(arg)) flags.set(arg, args[++i]!)
      else if (arg.startsWith('--')) return OutcomesCommand.usage(env)
      else names.push(arg)
    }
    const [name] = names
    const repo = flags.get('--repo')
    if (name === undefined || names.length !== 1 || repo === undefined) return OutcomesCommand.usage(env)

    const root = flags.get('--root')
    const activeEnv: CliEnv = root === undefined ? env : { ...env, eventsRoot: root }
    const { config, warning } = await CaseData.config(activeEnv)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(activeEnv, name, config)
    if (events.length === 0) {
      env.err(`No events for ${JudgeText.clean(name)}.${await CaseData.known(activeEnv)}`)
      return 1
    }

    const git = new GitHistory(repo)
    if (!git.isRepo()) {
      env.err(`Not a git folder: ${JudgeText.clean(repo)}.`)
      return 1
    }

    const ciPath = flags.get('--ci')
    let ci: CiResults | null = null
    if (ciPath !== undefined) {
      const loaded = await OutcomesCommand.loadCi(ciPath, env)
      if (loaded === null) return 1
      ci = loaded
    }

    let commits: CommitOutcome[]
    try {
      commits = OutcomeFinder.find(events, git, ci)
    } catch (e) {
      env.err(`Not measured: ${JudgeText.clean(e instanceof Error ? e.message : String(e))}`)
      return 1
    }
    const summary = OutcomesCommand.summarize(commits, ci !== null)
    if (json) {
      env.out(JSON.stringify({ case: name, summary, commits }, null, 2))
      return 0
    }
    env.out(OutcomesCommand.text(name, summary, ci !== null).join('\n'))
    return 0
  }

  private static usage(env: CliEnv): number {
    env.err(USAGE)
    return 2
  }

  private static async loadCi(path: string, env: CliEnv): Promise<CiResults | null> {
    const cleanPath = JudgeText.clean(path)
    let content: string | null
    try {
      content = await env.files.read(path)
    } catch (e) {
      const detail = JudgeText.clean(e instanceof Error ? e.message : String(e))
      env.err(`Cannot read CI file ${cleanPath}: ${detail}`)
      return null
    }
    if (content === null) {
      env.err(`Cannot read CI file ${cleanPath}.`)
      return null
    }
    try {
      return CiResults.parse(content)
    } catch (e) {
      const detail = JudgeText.clean(e instanceof Error ? e.message : String(e))
      env.err(`Invalid CI file ${cleanPath}: ${detail}`)
      return null
    }
  }

  private static summarize(commits: CommitOutcome[], hasCi: boolean): OutcomesSummary {
    const bothKnown = commits.filter((c) => c.linesAdded !== null && c.linesLeft !== null)
    let linesAdded: number | null = null
    let linesLeft: number | null = null
    if (bothKnown.length > 0) {
      linesAdded = 0
      linesLeft = 0
      for (const c of bothKnown) {
        linesAdded += c.linesAdded!
        linesLeft += c.linesLeft!
      }
    }
    const found = commits.filter((c) => c.state !== 'unknown').length
    return {
      recorded: commits.length,
      found,
      inBranch: commits.filter((c) => c.state === 'in-branch').length,
      takenBack: commits.filter((c) => c.state === 'taken-back').length,
      notInBranch: commits.filter((c) => c.state === 'not-in-branch').length,
      unknown: commits.length - found,
      linesAdded,
      linesLeft,
      linesMeasuredCommits: bothKnown.filter((c) => c.linesAdded! > 0).length,
      noAddedLines: commits.filter((c) => c.linesAdded === 0).length,
      ci: hasCi ? {
        passed: commits.filter((c) => c.ci === 'passed').length,
        failed: commits.filter((c) => c.ci === 'failed').length,
        other: commits.filter((c) => c.ci === 'other').length,
        none: commits.filter((c) => c.ci === null).length,
      } : null,
    }
  }

  private static text(name: string, s: OutcomesSummary, hasCi: boolean): string[] {
    const cleanName = JudgeText.clean(name)
    const lines = [`Recorded commits in ${cleanName}: ${s.recorded}`]
    if (s.recorded === 0) {
      lines.push(`No commits were recorded for ${cleanName}.`, CLOSING)
      return lines
    }
    lines.push(`Found in this folder: ${s.found} of ${s.recorded}`)
    if (s.found === 0) {
      lines.push('Taken back: not measured', 'Not in the branch now: not measured')
    } else {
      lines.push(`Taken back: ${s.takenBack} of ${s.found}`, `Not in the branch now: ${s.notInBranch} of ${s.found}`)
    }
    if (s.linesAdded === null || s.linesLeft === null || s.linesAdded === 0) {
      lines.push('Lines still there: not measured')
    } else {
      const pct = Math.round((s.linesLeft / s.linesAdded) * 100)
      // commits that added nothing have no lines to lose, so they are counted apart
      const none = s.noAddedLines === 0 ? '' : ` (${s.noAddedLines} more added no lines)`
      lines.push(`Lines still there: ${s.linesLeft} of ${s.linesAdded} (${pct}%) across ${s.linesMeasuredCommits} of ${s.recorded - s.noAddedLines} commits${none}`)
    }
    if (hasCi && s.ci !== null) {
      lines.push(`CI: ${s.ci.passed} passed, ${s.ci.failed} failed, ${s.ci.other} other, ${s.ci.none} no result`)
    } else {
      lines.push(`CI: not measured. To make the file: ${CI_HINT}`)
    }
    lines.push(CLOSING)
    return lines
  }
}
