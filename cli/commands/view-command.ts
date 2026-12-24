import { ReportDate } from '../report/facts/report-date'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { AppliedFile } from '../applied-file'
import { NoticeBuilder } from '../notices/notice-builder'
import { GuardStatus } from '../guards/guard-status'
import { ReportDatabase } from '../report/report-database'
import type { ReportBuildInput } from '../report/report-data'
import { ReportExporter } from '../report/report-exporter'
import { ReportFile } from '../viewer/report-file'
import { ViewerBuilder } from '../viewer/viewer-builder'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: view <case> [--out <file>] [--compare <case2>] [--root <eventsRoot>] [--legacy]'
const LEGACY = '--legacy'

export class ViewCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const legacy = args.includes(LEGACY)
    const a = new CliArgs(args.filter((x) => x !== LEGACY))
    const [name] = a.positional
    if (name === undefined || a.positional.length !== 1) {
      env.err(USAGE)
      return 2
    }
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(env, name, config)
    const dismissed = await CaseData.dismissed(env)
    const applied = await AppliedFile.read(env)
    const compare = a.flag('--compare')
    const other = compare === undefined ? undefined : { caseName: compare, events: await CaseData.events(env, compare, config) }
    if (other !== undefined && other.events.length === 0) {
      await CaseData.unknown(env, other.caseName)
      return 1
    }
    const ids = [...new Set(events.map((e) => e.session_id))]
    const sessionNames = await env.sessionNames?.(ids)
    const sessionBranches = await env.sessionBranches?.(ids)
    const path = a.flag('--out') ?? `${env.pipelineDir}/viewer/${ViewCommand.fileName(name)}.html`
    const cliPath = join(import.meta.dir, '..', 'main.ts')

    if (legacy) {
      const html = await new ViewerBuilder().build({
        caseName: name,
        events,
        config,
        dismissed,
        applied,
        generatedAt: env.now(),
        maxEvents: config.scale.maxEvents,
        other,
        sessionNames,
        sessionBranches,
        apply: { cli: cliPath, caseName: name, root: env.eventsRoot },
      })
      await env.files.write(path, html)
      env.out(`wrote ${path}`)
      env.out(`${events.length} events`)
      if (events.length === 0) env.out(`no events found for ${name}`)
      else await ReportFile.write(env, path, { caseName: name, events, config, dismissed, applied, sessionNames, sessionBranches })
      if (events.length > config.scale.maxEvents) {
        env.out(`warning: viewer shows a subset, the last ${config.scale.maxEvents} of ${events.length} events`)
      }
      return 0
    }

    const dbPath = join(env.pipelineDir, 'trajectories.db')
    if (events.length > 0) await ReportDatabase.refresh(env, dbPath)

    const input: ReportBuildInput = {
      caseName: name,
      periodLabel: 'all history',
      dbPath: existsSync(dbPath) ? dbPath : '',
      events,
      config,
      dismissed,
      applied,
      sessionNames,
      sessionBranches,
      generatedAt: ReportDate.of(events, () => env.now()),
      maxEvents: config.scale.maxEvents,
      other,
      cliPath,
      eventsRoot: env.eventsRoot,
      pipelineDir: env.pipelineDir,
      judgeRun: env.judgeRun,
      guards: await GuardStatus.of(env.files, env.pipelineDir, name, env.now),
    }
    const data = await ReportExporter.writeHtml(env, path, input)
    env.out(`wrote ${path}`)
    env.out(`${events.length} events`)
    if (events.length === 0) {
      env.out(`no events found for ${name}`)
    } else {
      const mdPath = ReportFile.path(path)
      await ReportExporter.writeMarkdown(env, mdPath, data)
      env.out(`report ${mdPath}`)
    }
    // the project's own page, from its own logs: not a copy asked for elsewhere or a comparison
    if (compare === undefined && a.flag('--out') === undefined && env.eventsRoot === `${env.pipelineDir}/events`) {
      try {
        await NoticeBuilder.run(env, { caseName: name, events, config, finishedTotal: data.score?.counts.finishedTotal ?? null })
      } catch (e) {
        // the page is written: the line for the next start is not worth failing it
        env.err(`session notice not written: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    if (events.length > config.scale.maxEvents) {
      env.out(`warning: viewer shows a subset, the last ${config.scale.maxEvents} of ${events.length} events`)
    }
    return 0
  }

  private static fileName(caseName: string): string {
    return caseName.replace(/[^A-Za-z0-9._-]/g, '_')
  }
}
