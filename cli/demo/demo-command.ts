import { FactsFile } from '../report/facts/facts-file'
import { ReportDate } from '../report/facts/report-date'
import { ReportExporter } from '../report/report-exporter'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CliArgs } from '../commands/cli-args'
import type { CliEnv } from '../commands/cli-env'
import type { ReportBuildInput } from '../report/report-data'
import { ReportMarkdown } from '../report/report-markdown'
import { ReportFile } from '../viewer/report-file'
import { DemoDatabase } from './demo-database'
import { DemoHistory } from './demo-history'
import { DemoMarks } from './demo-marks'
import { DemoOffTopic } from './demo-off-topic'
import { DemoJudge } from './demo-judge'

const USAGE = 'usage: demo [--out <file>]'

/** Builds the v0.9 report and Markdown export from made-up data, offline and with zero stray files. */
export class DemoCommand {
  static async run(args: string[], env: CliEnv): Promise<number> {
    if (args.includes('--help') || args.includes('-h')) {
      env.out(USAGE)
      return 0
    }
    const wrong = args[0] !== '--out' ? args[0] : args.length === 1 ? '--out without a file' : args[2]
    if (wrong !== undefined) {
      env.err(`demo does not know ${wrong}. ${USAGE}`)
      return 2
    }
    const demo = DemoOffTopic.add(DemoHistory.build())
    const path = new CliArgs(args).flag('--out') ?? `${env.pipelineDir}/viewer/${demo.caseName}.html`
    const tmpDir = mkdtempSync(join(tmpdir(), 'tm-demo-'))

    try {
      const dbPath = await DemoDatabase.build(tmpDir, demo)
      const input: ReportBuildInput = {
        caseName: demo.caseName,
        periodLabel: 'all history',
        dbPath,
        events: demo.events,
        config: demo.config,
        dismissed: [],
        applied: demo.applied,
        sessionNames: demo.sessionNames,
        sessionBranches: demo.sessionBranches,
        generatedAt: ReportDate.of(demo.events, () => env.now()),
        maxEvents: demo.config.scale.maxEvents,
        cliPath: 'cli/main.ts',
        eventsRoot: '/demo/events',
        pipelineDir: '~/.claude/pipeline',
        demo: true,
        judgeRun: DemoJudge.run,
        taskMarks: new DemoMarks(dbPath, demo.caseName),
      }

      const data = await ReportExporter.writeHtml(env, path, input, (html) => html.replaceAll(tmpDir, '/demo'))
      const mdPath = ReportFile.path(path)
      const md = ReportMarkdown.build(data).replaceAll(tmpDir, '/demo')
      await env.files.write(mdPath, md)

      env.out(`wrote ${path}`)
      env.out(`${demo.events.length} events, all made up`)
      env.out(`report ${mdPath}`)
      env.out(`figures ${FactsFile.path(path)}`)
      return 0
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  }
}
