import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { CallLabels } from '../report/call-labels'
import { EventCodec, type Packed } from './client/event-codec'
import type { ApplyTarget } from './client/graph-view'
import { Theme } from './client/theme'
import { STYLE } from './client/style'
import type { AppliedRule } from '../../hooks/process/analysis/rule-effect'
import { TaskProfiler, type TaskProfile } from '../../hooks/process/analysis/task-profiler'
import type { ProcessConfig } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'

export interface ViewerInput {
  caseName: string
  events: ProcessEvent[]
  config: ProcessConfig
  dismissed: string[]
  applied?: AppliedRule[]
  generatedAt: number
  maxEvents: number
  apply?: ApplyTarget
  /** session id to the session's title */
  sessionNames?: Record<string, string>
  sessionBranches?: Record<string, string>
  other?: { caseName: string; events: ProcessEvent[] }
}

interface EmbeddedData {
  caseName: string
  events: Packed
  /** one per task, worked out before the page's events are cut to size */
  profiles: TaskProfile[]
  config: ProcessConfig
  dismissed: string[]
  applied?: AppliedRule[]
  generatedAt: number
  apply?: ApplyTarget
  sessionNames?: Record<string, string>
  sessionBranches?: Record<string, string>
  truncated: { shown: number; total: number } | null
  other?: { caseName: string; events: Packed }
}

export class ViewerBuilder {
  async build(i: ViewerInput): Promise<string> {
    const { events, truncated } = ViewerBuilder.window(i.events, i.maxEvents)
    // one set of labels for both, so that a call can still be compared across the two projects
    const labels = new CallLabels()
    const data: EmbeddedData = {
      caseName: i.caseName,
      events: EventCodec.encode(labels.of(events)),
      profiles: TaskProfiler.of(i.events, i.config),
      config: i.config,
      dismissed: i.dismissed,
      applied: i.applied,
      apply: i.apply,
      sessionNames: i.sessionNames,
      sessionBranches: i.sessionBranches,
      generatedAt: i.generatedAt,
      truncated,
      other: i.other && { caseName: i.other.caseName, events: EventCodec.encode(labels.of(i.other.events)) },
    }
    const json = JSON.stringify(data).replace(/</g, '\\u003c')
    const client = await ViewerBuilder.bundle()
    return [
      '<!doctype html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8">',
      `<meta http-equiv="Content-Security-Policy" content="${ViewerBuilder.policy(client)}">`,
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<title>Process viewer</title>',
      `<style>${STYLE}</style>`,
      `<style>${Theme.css()}</style>`,
      '</head>',
      '<body>',
      '<div id="app"></div>',
      `<script id="data" type="application/json">${json}</script>`,
      `<script>${client}</script>`,
      '</body>',
      '</html>',
      '',
    ].join('\n')
  }

  /** nothing is loaded from anywhere, and only the script built into the page runs */
  private static policy(script: string): string {
    const hash = createHash('sha256').update(script).digest('base64')
    return `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`
  }

  private static window(events: ProcessEvent[], max: number): { events: ProcessEvent[]; truncated: EmbeddedData['truncated'] } {
    if (events.length <= max) return { events, truncated: null }
    const kept = events.slice().sort((a, b) => a.ts - b.ts).slice(-max)
    return { events: kept, truncated: { shown: kept.length, total: events.length } }
  }

  private static async bundle(): Promise<string> {
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, 'client', 'main.ts')],
      target: 'browser',
      minify: true,
    })
    if (!result.success) throw new Error(result.logs.map(String).join('\n'))
    return await result.outputs[0].text()
  }
}
