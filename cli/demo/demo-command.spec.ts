import { describe, expect, setDefaultTimeout, spyOn, test } from 'bun:test'

import { ReportBuilder } from '../report/report-builder'
import { DemoCommand } from './demo-command'
import { DemoJudge } from './demo-judge'
import type { CliEnv } from '../commands/cli-env'

// builds the whole demo report: about 2 s here, over 5 s on a busy CI machine. The speed tests are elsewhere
setDefaultTimeout(30_000)

function env(files: Record<string, string>, out: string[]): CliEnv {
  return {
    pipelineDir: '/p', eventsRoot: '/p/events', now: () => 0, err: () => {}, out: (s) => out.push(s),
    files: { read: async (p: string) => files[p] ?? null, write: async (p: string, d: string) => void (files[p] = d) } as any,
  }
}

describe('demo command', () => {
  test('writes the demo page under the viewer folder and says where', async () => {
    const files: Record<string, string> = {}
    const out: string[] = []
    expect(await DemoCommand.run([], env(files, out))).toBe(0)
    expect(files['/p/viewer/demo-shop.html']).toContain('demo-shop')
    expect(out[0]).toBe('wrote /p/viewer/demo-shop.html')
  })

  test('works out the report data once for the page and the report beside it', async () => {
    const collect = spyOn(ReportBuilder, 'collect')
    try {
      await DemoCommand.run(['--out', '/x/d.html'], env({}, []))
      expect(collect).toHaveBeenCalledTimes(1)
    } finally {
      collect.mockRestore()
    }
  })

  test('writes the report beside the page', async () => {
    const files: Record<string, string> = {}
    await DemoCommand.run(['--out', '/x/d.html'], env(files, []))
    expect(files['/x/d.md']).toStartWith('# Process report: demo-shop')
  })

  test('--help says how to use it and writes nothing', async () => {
    const files: Record<string, string> = {}
    const out: string[] = []
    expect(await DemoCommand.run(['--help'], env(files, out))).toBe(0)
    expect(out).toEqual(['usage: demo [--out <file>]'])
    expect(files).toEqual({})
  })

  test('a misspelled option is refused, and nothing is written', async () => {
    const files: Record<string, string> = {}
    const err: string[] = []
    for (const args of [['--outt', 'z.html'], ['--out'], ['extra']]) expect(await DemoCommand.run(args, { ...env(files, []), err: (s) => void err.push(s) })).toBe(2)
    expect(err[0]).toBe('demo does not know --outt. usage: demo [--out <file>]')
    expect(files).toEqual({})
  })

  test('says every file it wrote', async () => {
    const files: Record<string, string> = {}
    const out: string[] = []
    await DemoCommand.run(['--out', '/x/d.html'], env(files, out))
    for (const path of Object.keys(files)) expect(out.join('\n')).toContain(path)
  })

  test('shows a verdict between two setups and a judge that is on, both marked as made up', async () => {
    const files: Record<string, string> = {}
    await DemoCommand.run(['--out', '/x/d.html'], env(files, []))
    const data = JSON.parse(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(files['/x/d.html']!)![1]!)
    expect(data.demo).toBe(true)
    expect(data.score.counts.inScope).toBeGreaterThanOrEqual(100)
    expect([data.judge.activeLabel, data.judge.tested, data.judge.notice]).toEqual([DemoJudge.NAME, 'passed', DemoJudge.NOTICE])
    expect(data.judge.answers.yes).toBeGreaterThan(data.judge.answers.no)
    expect(data.judge.tokensUsed).toBeGreaterThan(0)
    expect(data.judge.rows.find((r: { id: string }) => r.id === 'claude')).toMatchObject({ testedRight: 29, testedOf: 30 })
  })

  test('shows who decided each task: marks, logs and the sample judge, with disagreements; the score moved only through them', async () => {
    const files: Record<string, string> = {}
    await DemoCommand.run(['--out', '/x/d.html'], env(files, []))
    const data = JSON.parse(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(files['/x/d.html']!)![1]!)
    const t = data.judge.tasks
    expect(t.counts).toEqual({ mark: 30, logs: 79, judge: 1, open: 0 })
    expect([t.standing, t.marked, t.test.right, t.test.of]).toEqual(['passed', { sure: 30, needed: 30 }, 28, 30])
    expect(Object.keys(t.by).length).toBe(data.score.counts.inScope)
    expect(new Set(t.disagreements.map((d: { decidedBy: string }) => d.decidedBy))).toEqual(new Set(['mark', 'logs']))
    expect(t.disagreements.every((d: { request: string }) => d.request !== '')).toBe(true)
    // 89.7 before marks and the judge counted: one task marked otherwise than the logs, one the logs left open
    expect(data.score.composite).toBe(89.6)
    const axis = Object.fromEntries(data.score.axes.map((a: { axis: string; score: number }) => [a.axis, a.score]))
    expect(axis).toEqual({ success: 96.2, reliability: 76, focus: 62.1, efficiency: 73, autonomy: 100, quality: 100 })
    expect(files['/x/d.facts.json']).toContain('settled.judge')
    expect(files['/x/d.md']).toContain('Demo data')
  })

  test('takes --out', async () => {
    const files: Record<string, string> = {}
    await DemoCommand.run(['--out', '/x/d.html'], env(files, []))
    expect(Object.keys(files)).toContain('/x/d.html')
  })

  test('with no hand-check on file, no score area claims to be checked by hand', async () => {
    const files: Record<string, string> = {}
    await DemoCommand.run(['--out', '/x/d.html'], env(files, []))
    const json = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(files['/x/d.html']!)![1]!
    const axes = (JSON.parse(json) as { score: { axes: { axis: string; trust: string }[] } }).score.axes
    expect(axes.filter((a) => a.trust === 'checked').map((a) => a.axis)).toEqual([])
  })
})
