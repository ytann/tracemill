import type { CliEnv } from '../commands/cli-env'
import { FactsFile } from './facts/facts-file'
import { ReportBuilder } from './report-builder'
import type { ReportBuildInput, ReportData } from './report-data'
import { ReportMarkdown } from './report-markdown'

/** Writes the single-file static HTML report, its facts.json and its Markdown companion using the env's file store. */
export class ReportExporter {
  /** the page and, beside it, the facts it shows; `rewrite` adjusts the page text (the demo hides its temp folder). Gives back the data the page came from. */
  static async writeHtml(env: CliEnv, path: string, input: ReportBuildInput, rewrite: (html: string) => string = (h) => h): Promise<ReportData> {
    const { html, facts, data } = await new ReportBuilder().render(input)
    await env.files.write(path, rewrite(html))
    if (facts) await env.files.write(FactsFile.path(path), FactsFile.text(facts))
    return data
  }

  static async writeMarkdown(env: CliEnv, path: string, data: ReportData): Promise<void> {
    const md = ReportMarkdown.build(data)
    await env.files.write(path, md)
  }
}
