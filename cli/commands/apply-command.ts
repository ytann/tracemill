import { homedir } from 'node:os'
import { join } from 'node:path'

import type { ProcessConfig } from '../../hooks/process/config'
import { AppliedFile } from '../applied-file'
import { InstallLog } from '../installs/install-log'
import { ProposalWriter } from '../proposal-writer'
import { RuleTarget } from '../rule-target'
import { CaseAnalysis } from './case-analysis'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: apply <proposal id> --text "<text>" [--case <case>] [--agent claude|agy] [--root <eventsRoot>]'

export class ApplyCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const a = new CliArgs(args)
    const [id] = a.positional
    const text = a.flag('--text')
    const asked = a.flag('--agent')
    if (id === undefined || text === undefined || a.positional.length !== 1 || (asked !== undefined && asked !== 'claude' && asked !== 'agy')) {
      env.err(USAGE)
      return 2
    }
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const name = a.flag('--case') ?? (await ApplyCommand.latestCase(env, config))
    if (name === null) {
      env.err('no case found')
      return 1
    }
    const events = await CaseData.events(env, name, config)
    const found = CaseAnalysis.proposals(events, config, await CaseData.dismissed(env)).find((p) => p.id === id)
    if (found === undefined) {
      env.err(`no proposal ${id} in ${name}`)
      return 1
    }
    const choice = RuleTarget.choose(events, found.target, asked)
    const proposal = { ...found, target: choice.target }
    const path = join(homedir(), proposal.target.slice(2))
    const current = await env.files.read(path)
    if (current === null) {
      const make = choice.agent === 'agy' ? `Make one with: ${RuleTarget.AGY_MAKE}` : `Make an empty one with: touch ${proposal.target}`
      env.err(`You have no ${proposal.target} yet, and Tracemill does not make one for you. ${make}\nThen run this command again.`)
      return 1
    }
    if (current.split(/\r?\n/).includes(`- ${text}`)) {
      env.err(`That line is already in ${proposal.target}. Nothing written.`)
      return 1
    }
    if (choice.other !== null) env.out(`Both agents worked on ${name}. This is for ${choice.agent}; for ${choice.other}, run it again with: --agent ${choice.other}`)
    env.out(`target: ${proposal.target}`)
    env.out(`text: ${text}`)
    env.out(`Type APPLY ${id} to write it:`)
    const answer = env.readLine === undefined ? null : await env.readLine()
    if (answer === null) {
      env.out('nothing written')
      return 1
    }
    const result = await new ProposalWriter(env.files, new InstallLog(env.files, env.pipelineDir, env.now)).apply(proposal, text, answer)
    if (!result.ok) {
      env.out(`nothing written: ${result.message}`)
      return 1
    }
    env.out(result.message)
    env.out(`Take it back with: undo ${proposal.id}`)
    await AppliedFile.record(env, { id: proposal.id, text, target: proposal.target, kinds: proposal.kinds, ts: env.now() })
    return 0
  }

  /** The case whose latest event is the newest; null when there are no cases. */
  static async latestCase(env: CliEnv, config: ProcessConfig): Promise<string | null> {
    let best: { name: string; ts: number } | null = null
    for (const name of await env.files.list(env.eventsRoot)) {
      const events = await CaseData.events(env, name, config)
      const ts = Math.max(0, ...events.map((e) => e.ts))
      if (best === null || ts > best.ts) best = { name, ts }
    }
    return best?.name ?? null
  }
}
