import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DemoCommand } from '../demo/demo-command'
import { DemoData } from '../demo/demo-data'
import { OldTabScan } from '../evidence/old-tab-scan'
import { NodeFileStore } from '../node-file-store'
import { ReportBuilder } from './report-builder'

// builds the whole demo report: about 2 s here, over 5 s on a busy CI machine. The speed tests are elsewhere
setDefaultTimeout(30_000)

describe('Report export', () => {
  test('demo HTML is self-contained, offline, passes OldTabScan, and has rich non-early-estimate data', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tm-export-31-'))
    try {
      const outPath = join(dir, 'demo.html')
      const mdPath = join(dir, 'demo.md')
      const out: string[] = []
      const err: string[] = []
      const env = {
        pipelineDir: dir,
        eventsRoot: join(dir, 'events'),
        files: new NodeFileStore(),
        out: (s: string) => out.push(s),
        err: (s: string) => err.push(s),
        now: () => Date.UTC(2026, 11, 20, 12, 0, 0),
      }
      const code = await DemoCommand.run(['--out', outPath], env)
      expect(code).toBe(0)
      expect(out[0]).toBe(`wrote ${outPath}`)

      const html = readFileSync(outPath, 'utf8')
      const md = readFileSync(mdPath, 'utf8')

      expect(html.length).toBeLessThan(3_000_000)
      expect(html).toContain('<title>Tracemill Report</title>')
      expect(html).toMatch(/default-src 'none'; script-src 'sha256-[^']+'/)
      expect(html).not.toMatch(/<script\b[^>]*\bsrc=/i)
      expect(html).not.toMatch(/<link\b[^>]*\brel=["']stylesheet["']/i)
      expect(html).not.toMatch(/<img\b[^>]*\bsrc=["']https?:/i)
      expect(html).not.toMatch(/\b(fetch|XMLHttpRequest|sendBeacon)\s*\(/)
      expect(OldTabScan.find(html)).toEqual([])

      const dataMatch = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)
      expect(dataMatch).not.toBeNull()
      const data = JSON.parse(dataMatch![1])
      expect(data.demo).toBe(true)
      expect(data.score).not.toBeNull()
      expect(data.score.earlyEstimate).toBe(false)
      expect(data.score.counts.finishedTotal).toBeGreaterThanOrEqual(20)
      expect(data.hotspots.all.rankedFiles).toBeGreaterThanOrEqual(5)
      expect(data.failureModes.length).toBeGreaterThanOrEqual(4)
      expect(Object.keys(data.scoresByMode).filter((k) => data.scoresByMode[k] !== null).length).toBeGreaterThanOrEqual(2)
      expect(data.dbStats).not.toBeNull()
      expect(data.dbStats.tasks).toBeGreaterThanOrEqual(20)
      expect(data.benchmarks).not.toBeNull()

      expect(md).toStartWith('# Process report: demo-shop')
      expect(md).toContain('## Six axes')
      expect(md).toContain('## Top failure modes')
      expect(md).toContain('## Ranked hotspots')
      expect(md).toContain('@')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('escapes hostile <script> tags injected inside event payloads', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tm-xss-31-'))
    try {
      const demo = DemoData.build()
      const hostile = '<script>alert(1)</script>'
      const events = demo.events.map((e, i) => (i === 0 ? { ...e, intent: hostile } : e))
      const html = await new ReportBuilder().build({
        caseName: 'xss-case',
        periodLabel: 'last 30 days',
        dbPath: join(dir, 'none.db'),
        events,
        config: demo.config,
        dismissed: [],
        sessionNames: demo.sessionNames,
        sessionBranches: demo.sessionBranches,
        generatedAt: Date.UTC(2026, 11, 20),
        maxEvents: demo.config.scale.maxEvents,
        cliPath: '/tmp/cli/main.ts',
        eventsRoot: dir,
        pipelineDir: dir,
      })
      expect(html).not.toContain(hostile)
      expect(html).toContain('\\u003cscript>alert(1)\\u003c/script>')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
