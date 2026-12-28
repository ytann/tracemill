import { TraceBuilder } from '../../hooks/process/analysis/trace-builder'
import { GuardFile, type GuardMode, type LiveGuard } from '../../hooks/process/guard/guard-file'
import { GuardFireLog, type LiveCount } from '../../hooks/process/guard/guard-fire-log'
import type { GuardRule } from '../../hooks/process/guard/guard-rule'
import { HandCheck } from '../handcheck/hand-check'
import { COMMIT_MIN, GuardProposer, TEST_COMMANDS } from '../guards/guard-proposer'
import { GuardReplay, type ReplayResult } from '../guards/guard-replay'
import { InstallLog } from '../installs/install-log'
import { PlanBook } from '../proof/plan-book'
import { changeLock, ProofBook } from '../proof/proof-book'
import { MistakeMiner } from '../mining/mistake-miner'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: guards <case> [--watch <id> | --on <id> | --off <id>] [--root <eventsRoot>] [--json]'
const MIN_CASES = 5
const WORTH_TRYING = 'worth trying'
const WORTH = 0.6
const IN_THE_WAY = 0.5
const FOOTER = 'A rule does nothing until you switch it on: --watch <id> only counts, --on <id> lets it act. These numbers come from past logs; a live run can differ, because a stopped step changes what comes next.'
const COMMIT_GUARD = 'test-before-commit'
const NONE = 'No guard fits what the logs show.'

interface Found { rule: GuardRule; replay: ReplayResult; verdict: string }

/** the guards that would have fitted one case, with how they would have done on its past sessions */
export class GuardsCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const changes = ['--watch', '--on', '--off'].some((f) => args.includes(f))
    if (!changes || env.lock === undefined) return GuardsCommand.act(args, env)
    try {
      return await env.lock(changeLock(env.pipelineDir), () => GuardsCommand.act(args, env))
    } catch (e) {
      env.err(`Not finished: ${e instanceof Error ? e.message : String(e)}`)
      return 1
    }
  }

  private static async act(args: string[], env: CliEnv): Promise<number> {
    const json = args.includes('--json')
    const a = new CliArgs(args.filter((arg) => arg !== '--json'))
    const [name] = a.positional
    if (name === undefined || a.positional.length !== 1) {
      env.err(USAGE)
      return 2
    }
    const path = GuardFile.path(env.pipelineDir, name)
    const text = await env.files.read(path)
    const live = GuardFile.parse(text)
    if (!GuardFile.whole(text)) {
      const changes = ['--watch', '--on', '--off'].some((f) => args.includes(f))
      env.err(`${path} holds something that this version cannot read. Such a rule does nothing.${changes ? ' Nothing was changed, so that it is not lost: put the file right or move it away first.' : ''}`)
      if (changes) return 1
    }
    const off = a.flag('--off')
    if (off !== undefined) return GuardsCommand.switchOff(off, live, name, path, env)
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(env, name, config)
    if (events.length === 0) {
      env.err(`No events for ${name}.${await CaseData.known(env)}`)
      return 1
    }
    const tasks = TraceBuilder.build(events, 'task')
    const sessions = TraceBuilder.build(events, 'session')
    const rules = GuardProposer.propose(MistakeMiner.mine(tasks), tasks)
    const proofs = new ProofBook(env.files, env.pipelineDir, name, env.now, env.lock)
    const found: Found[] = rules.map((rule) => {
      const replay = GuardReplay.run(rule, sessions)
      return { rule, replay, verdict: GuardsCommand.verdict(rule, replay) }
    })
    const watch = a.flag('--watch')
    const on = a.flag('--on')
    if (watch !== undefined && on !== undefined) {
      env.err(USAGE)
      return 2
    }
    const counts = await new GuardFireLog(env.files, env.pipelineDir).counts(name)
    const few = GuardProposer.tooFewCommits(tasks)
    const why = few === null ? null : `The guard ${COMMIT_GUARD} needs at least ${COMMIT_MIN} commits in the logs; ${name} has ${few}. Older versions missed many. To look for them: tracemill recover commits ${name}`
    if (watch !== undefined || on !== undefined) {
      const id = (on ?? watch)!
      const code = await GuardsCommand.switchOn(id, on !== undefined ? 'on' : 'watch', found, live, counts, name, path, env)
      if (code !== 0 && id === COMMIT_GUARD) {
        if (why !== null) env.err(why)
        else if (GuardProposer.noPassedTest(tasks)) env.err(`The guard ${COMMIT_GUARD} needs a test run that is known to have passed; ${name} has none. It knows ${TEST_COMMANDS.join(', ')}. A piped test run does not count: its result is hidden.`)
      }
      return code
    }
    if (json) {
      env.out(JSON.stringify({ case: name, guards: found.map((f) => ({ rule: f.rule, replay: f.replay, verdict: f.verdict })), live: live.map((g) => ({ id: g.rule.id, mode: g.mode, ...GuardsCommand.count(counts, g) })) }, null, 2))
      return 0
    }
    if (why !== null) env.err(why)
    if (found.length === 0 && live.length === 0) {
      env.out(NONE)
      return 0
    }
    const lines: string[] = [`Guards that would fit ${name}`]
    found.forEach((f, i) => {
      const r = f.replay
      lines.push(`${i + 1}. ${f.rule.title} (${f.rule.id})`)
      if (f.rule.action === 'ask') lines.push(`   In your past sessions it would have asked on ${r.fired} of ${r.applied} such steps.`)
      else lines.push(`   In your past sessions it would have stepped in ${r.fired} ${r.fired === 1 ? 'time' : 'times'}: ${r.caught} on ${r.caught === 1 ? 'a step' : 'steps'} that failed, ${r.falseAlarms} on ${r.falseAlarms === 1 ? 'a step' : 'steps'} that worked.`)
      lines.push(`   Verdict: ${f.verdict}.`)
    })
    if (found.length === 0) lines[0] = NONE
    for (const g of live) {
      const c = GuardsCommand.count(counts, g)
      lines.push(`Live: ${g.rule.title} (${g.rule.id}), ${g.mode === 'on' ? 'on' : 'watching'}. Fired ${c.fired} ${c.fired === 1 ? 'time' : 'times'} in real sessions: ${c.failed} failed, ${c.worked} worked, ${c.fired - c.failed - c.worked} did not run or unknown.`)
      if (g.mode === 'on') lines.push(`   Proof: ${await GuardsCommand.proof(proofs, g.rule, name)}`)
    }
    lines.push(FOOTER)
    env.out(lines.join('\n'))
    return 0
  }

  private static async proof(proofs: ProofBook, rule: GuardRule, name: string): Promise<string> {
    const status = await proofs.status(rule)
    if (status === 'rejected') return `it was tested, and the test did not show that it helps. Switch it off with: guards ${name} --off ${rule.id}`
    if (await proofs.damaged()) return 'not known, the record of tests is damaged.'
    if (ProofBook.proven(status)) return 'proven in a test.'
    if (rule.action === 'ask') return 'none. It is on because you chose it. A rule that asks you cannot be tested with nobody there.'
    return `none yet. It is on because you chose it. To test it: prove ${name} ${rule.id} --plan <plan.json>`
  }

  private static count(counts: Map<string, LiveCount>, g: LiveGuard): LiveCount {
    return counts.get(g.rule.id) ?? { fired: 0, failed: 0, worked: 0 }
  }

  /** the same bar as for past sessions, met by what was seen while watching */
  private static earned(c: LiveCount | undefined): boolean {
    const sum = c === undefined ? 0 : c.failed + c.worked
    return c !== undefined && sum >= MIN_CASES && HandCheck.wilsonLower(c.failed, sum) >= WORTH
  }

  private static async switchOff(id: string, live: LiveGuard[], name: string, path: string, env: CliEnv): Promise<number> {
    if (!live.some((g) => g.rule.id === id)) {
      env.err(`${id} is not switched on.`)
      return 1
    }
    await GuardsCommand.save(id, `${id} switched off`, GuardFile.text(live.filter((g) => g.rule.id !== id)), name, path, env)
    env.out(`${id} is off from the next session. Its record is kept.`)
    return 0
  }

  private static async save(id: string, what: string, after: string, caseName: string, path: string, env: CliEnv): Promise<void> {
    const before = await env.files.read(path)
    await new InstallLog(env.files, env.pipelineDir, env.now).around({ kind: 'guards', id, path, caseName, what, before, after }, () => env.files.write(path, after))
    await new ProofBook(env.files, env.pipelineDir, caseName, env.now, env.lock).sync(GuardFile.parse(after))
  }

  /** a rule that refuses calls may act only when its past numbers earned it; watching is always allowed */
  private static async switchOn(id: string, mode: GuardMode, found: Found[], live: LiveGuard[], counts: Map<string, LiveCount>, name: string, path: string, env: CliEnv): Promise<number> {
    const f = found.find((x) => x.rule.id === id)
    if (f === undefined) {
      env.err(`No guard called ${id} fits what the logs show. Run guards ${name} for the list.`)
      return 1
    }
    const book = new ProofBook(env.files, env.pipelineDir, name, env.now)
    const proof = await book.status(f.rule)
    const now = live.find((g) => g.rule.id === id)
    if (now?.mode === mode && ProofBook.fixId(now.rule) === ProofBook.fixId(f.rule)) {
      env.out(`${id} is already ${mode === 'on' ? 'on' : 'watched'}. Nothing changed.`)
      return 0
    }
    if (mode === 'on' && await book.damaged()) {
      env.err(`The record of tests of ${name} is damaged, so it is not known whether ${id} failed one. Put it back from a copy. --watch ${id} is still possible.`)
      return 1
    }
    if (mode === 'on' && proof === 'rejected') {
      env.err(`${id} was tested, and the test did not show that it helps, so it stays off. --watch ${id} is still possible.`)
      return 1
    }
    if (mode === 'on' && proof === null) {
      const plan = await new PlanBook(env.files, env.pipelineDir, name, env.now).started(ProofBook.fixId(f.rule))
      if (plan !== null) {
        env.err(`A test of ${id} has results but no verdict, so it stays off. Get the verdict with: prove ${name} ${id} --plan ${plan}. --watch ${id} is still possible.`)
        return 1
      }
    }
    if (mode === 'on' && f.rule.action === 'deny' && !ProofBook.proven(proof) && f.verdict !== WORTH_TRYING && !GuardsCommand.earned(counts.get(id))) {
      env.err(`${id} would refuse steps, and its verdict is: ${f.verdict}. Use --watch ${id} to collect real numbers first.`)
      return 1
    }
    await GuardsCommand.save(id, mode === 'on' ? `${id} switched on` : `${id} watched`, GuardFile.text([...live.filter((g) => g.rule.id !== id), { mode, rule: f.rule }]), name, path, env)
    if (mode === 'on' && f.rule.action === 'ask') env.out('It asks you each time. With nobody at the screen, the step does not run.')
    env.out(mode === 'on' ? `${id} is on from the next session.` : `${id} is watched from the next session: it counts, and changes nothing.`)
    return 0
  }

  /** an ask is a habit, not a prediction that the step fails, so its past outcomes cannot say whether it is right */
  private static verdict(rule: GuardRule, r: ReplayResult): string {
    if (rule.action === 'ask') return r.fired === 0 ? 'you already do this' : 'your choice, the logs cannot say if it helps'
    if (r.caught + r.falseAlarms < MIN_CASES) return 'too few cases to say'
    if (r.rightLow !== null && r.rightLow >= WORTH) return WORTH_TRYING
    if (r.right !== null && r.right < IN_THE_WAY) return 'would get in your way'
    return 'not clear yet'
  }
}
