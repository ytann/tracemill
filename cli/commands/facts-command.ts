import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { AppliedFile } from '../applied-file'
import { DemoHistory } from '../demo/demo-history'
import { DemoOffTopic } from '../demo/demo-off-topic'
import type { FactSet } from '../report/facts/fact'
import { FactsDiff } from '../report/facts/facts-diff'
import { FactsFile } from '../report/facts/facts-file'
import schema from '../report/facts/facts.schema.json'
import { ReportDate } from '../report/facts/report-date'
import { SchemaValidator } from '../report/facts/schema-validator'
import { ReportBuilder } from '../report/report-builder'
import type { ReportBuildInput } from '../report/report-data'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: facts <case> [--root <eventsRoot>] [--db <path>] [--out <file>] | facts --demo | facts --diff <a.json> <b.json>'

/**
 * `facts <case>` prints the report facts of a case, the same figures the report shows. It runs no judge:
 * judge figures come from answers already stored. `facts --diff a b` lists what changed between two facts.json files.
 */
export class FactsCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const diffAt = args.indexOf('--diff')
    if (diffAt >= 0) return FactsCommand.diff(args.slice(diffAt + 1), env)
    const isDemo = args.includes('--demo')
    const a = new CliArgs(args.filter((x) => x !== '--demo'))
    const input = isDemo ? FactsCommand.demoInput(env) : await FactsCommand.caseInput(a, env)
    if (input === null) {
      env.err(USAGE)
      return 2
    }
    const { facts } = await new ReportBuilder().render(input)
    const text = FactsFile.text(facts!)
    const out = a.flag('--out')
    if (out) {
      await env.files.write(out, text)
      env.out(`wrote ${out}`)
    } else env.out(text.trimEnd())
    return 0
  }

  private static async diff(paths: string[], env: CliEnv): Promise<number> {
    if (paths.length !== 2) {
      env.err(USAGE)
      return 2
    }
    const sets: FactSet[] = []
    for (const path of paths) {
      const set = await FactsCommand.read(path, env)
      if (set === null) return 1
      sets.push(set)
    }
    const lines = FactsDiff.lines(sets[0], sets[1])
    for (const line of lines.length > 0 ? lines : ['no differences']) env.out(line)
    return 0
  }

  private static async read(path: string, env: CliEnv): Promise<FactSet | null> {
    const text = await env.files.read(path)
    if (text === null) {
      env.err(`${path} not found`)
      return null
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      env.err(`${path} is not a facts file: not JSON`)
      return null
    }
    const errors = SchemaValidator.errors(parsed, schema)
    if (errors.length > 0) {
      env.err(`${path} is not a facts file: ${errors[0]}`)
      return null
    }
    return parsed as FactSet
  }

  private static demoInput(env: CliEnv): ReportBuildInput {
    const demo = DemoOffTopic.add(DemoHistory.build())
    return {
      caseName: demo.caseName, periodLabel: 'last 30 days', dbPath: '', events: demo.events, config: demo.config, dismissed: [],
      sessionNames: demo.sessionNames, sessionBranches: demo.sessionBranches, generatedAt: ReportDate.of(demo.events, () => env.now()),
      maxEvents: demo.config.scale.maxEvents, cliPath: join(import.meta.dir, '..', 'main.ts'), eventsRoot: env.eventsRoot, pipelineDir: env.pipelineDir, demo: true,
    }
  }

  private static async caseInput(a: CliArgs, env: CliEnv): Promise<ReportBuildInput | null> {
    const [name] = a.positional
    if (!name || a.positional.length !== 1) return null
    const dbPath = a.flag('--db') ?? `${env.pipelineDir}/trajectories.db`
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(env, name, config)
    const ids = [...new Set(events.map((e) => e.session_id))]
    return {
      caseName: name, periodLabel: 'last 30 days', dbPath: existsSync(dbPath) ? dbPath : '', events, config,
      dismissed: await CaseData.dismissed(env), applied: await AppliedFile.read(env),
      sessionNames: await env.sessionNames?.(ids), sessionBranches: await env.sessionBranches?.(ids),
      generatedAt: ReportDate.of(events, () => env.now()), maxEvents: config.scale.maxEvents,
      cliPath: join(import.meta.dir, '..', 'main.ts'), eventsRoot: env.eventsRoot, pipelineDir: env.pipelineDir,
    }
  }
}
