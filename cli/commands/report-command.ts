import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { AppliedFile } from '../applied-file'
import { DemoHistory } from '../demo/demo-history'
import { DemoMarks } from '../demo/demo-marks'
import { DemoOffTopic } from '../demo/demo-off-topic'
import { GuardStatus } from '../guards/guard-status'
import { ReportDatabase } from '../report/report-database'
import { ReportDate } from '../report/facts/report-date'
import { ReportExporter } from '../report/report-exporter'
import { CaseData } from './case-data'
import { CliArgs } from './cli-args'
import type { CliEnv } from './cli-env'

const USAGE = 'usage: report [<case>] [--root <eventsRoot>] [--db <path>] [--out <file>] [--demo]'

export class ReportCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    const isDemo = args.includes('--demo')
    const a = new CliArgs(args.filter((x) => x !== '--demo'))
    const cliPath = join(import.meta.dir, '..', 'main.ts')

    if (isDemo) {
      const demo = DemoOffTopic.add(DemoHistory.build())
      const path = a.flag('--out') ?? `${env.pipelineDir}/viewer/${demo.caseName}-report.html`
      await ReportExporter.writeHtml(env, path, {
        caseName: demo.caseName,
        periodLabel: 'all history',
        dbPath: '',
        events: demo.events,
        config: demo.config,
        dismissed: [],
        sessionNames: demo.sessionNames,
        sessionBranches: demo.sessionBranches,
        generatedAt: ReportDate.of(demo.events, () => env.now()),
        maxEvents: demo.config.scale.maxEvents,
        cliPath,
        eventsRoot: env.eventsRoot,
        pipelineDir: env.pipelineDir,
        demo: true,
        taskMarks: await DemoMarks.without(demo),
      })
      env.out(`wrote ${path}`)
      return 0
    }

    const [name] = a.positional
    if (!name || a.positional.length !== 1) {
      env.err(USAGE)
      return 2
    }
    const named = a.flag('--db')
    const dbPath = named ?? `${env.pipelineDir}/trajectories.db`
    // a database named by the user is read as it is
    if (named === undefined) await ReportDatabase.refresh(env, dbPath)
    if (!existsSync(dbPath)) {
      env.err('no database yet: run bun cli/main.ts migrate first')
      return 1
    }
    const { config, warning } = await CaseData.config(env)
    if (warning !== null) env.err(warning)
    const events = await CaseData.events(env, name, config)
    if (events.length === 0) {
      await CaseData.unknown(env, name)
      return 1
    }
    const dismissed = await CaseData.dismissed(env)
    const applied = await AppliedFile.read(env)
    const ids = [...new Set(events.map((e) => e.session_id))]
    const sessionNames = await env.sessionNames?.(ids)
    const sessionBranches = await env.sessionBranches?.(ids)
    const path = a.flag('--out') ?? `${env.pipelineDir}/viewer/${name.replace(/[^A-Za-z0-9._-]/g, '_')}-report.html`
    await ReportExporter.writeHtml(env, path, {
      caseName: name,
      periodLabel: 'all history',
      dbPath,
      events,
      config,
      dismissed,
      applied,
      sessionNames,
      sessionBranches,
      generatedAt: ReportDate.of(events, () => env.now()),
      maxEvents: config.scale.maxEvents,
      cliPath,
      eventsRoot: env.eventsRoot,
      pipelineDir: env.pipelineDir,
      judgeRun: env.judgeRun,
      guards: await GuardStatus.of(env.files, env.pipelineDir, name, env.now),
    })
    env.out(`wrote ${path}`)
    return 0
  }
}
