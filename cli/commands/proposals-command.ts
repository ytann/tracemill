import { AppliedFile } from '../applied-file'
import { RuleTarget } from '../rule-target'
import { ApplyCommand } from './apply-command'
import { CaseAnalysis } from './case-analysis'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = [
  'usage: proposals <case> [--root <eventsRoot>]',
  '       proposals applied <id> --on <date> [--case <case>] [--root <eventsRoot>]',
].join('\n')

export class ProposalsCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const a = new CliArgs(args)
    const [name, id] = a.positional
    if (name === 'applied' && id !== undefined && a.positional.length === 2) return ProposalsCommand.applied(a, id, env)
    if (name === undefined || a.positional.length !== 1) {
      env.err(USAGE)
      return 2
    }
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(env, name, config)
    const proposals = CaseAnalysis.proposals(events, config, await CaseData.dismissed(env))
    if (proposals.length === 0) env.out('no proposals')
    for (const p of proposals) env.out(`${p.id} | ${p.finding} | ${RuleTarget.choose(events, p.target).target} | ${p.text} | ${p.saving.basis}`)
    return 0
  }

  /** records a guardrail the user added by hand, so that its effect can be measured */
  private static async applied(a: CliArgs, id: string, env: CliEnv): Promise<number> {
    const ts = Date.parse(a.flag('--on') ?? '')
    if (Number.isNaN(ts)) {
      env.err(USAGE)
      return 2
    }
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const name = a.flag('--case') ?? (await ApplyCommand.latestCase(env, config))
    const events = name === null ? [] : await CaseData.events(env, name, config)
    const p = CaseAnalysis.proposals(events, config, []).find((x) => x.id === id)
    if (p === undefined) {
      env.err(`no proposal ${id} in ${name ?? 'any case'}`)
      return 1
    }
    if (!(await AppliedFile.record(env, { id, text: p.text, target: RuleTarget.choose(events, p.target).target, kinds: p.kinds, ts }))) return 1
    env.out(`recorded ${id} as applied on ${new Date(ts).toISOString().slice(0, 10)}`)
    return 0
  }
}
