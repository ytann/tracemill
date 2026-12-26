import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { EventLine } from '../../../../hooks/process/event'
import { MemoryFileStore } from '../../../../hooks/process/fixtures/memory-file-store'
import { TokensCommand } from '../../../commands/tokens-command'
import { HISTORIES } from '../../../tokens/histories.fixture'
import type { TokenEfficiency } from '../../../tokens/token-efficiency'
import { STYLE } from '../../../viewer/client/style'
import { Theme } from '../../../viewer/client/theme'
import { FakeDocument, FakeNode } from '../../../viewer/fixtures/fake-dom'
import { makeReportFixture } from '../../fixtures/report-fixture'
import type { ReportData } from '../../report-data'
import { ContrastCheck } from '../contrast-check'
import { DefaultPages } from '../default-pages'
import { ReportShell } from '../report-shell'
import { REPORT_STYLE } from '../report-style'
import { TokenPageFixture as F } from './token-page-fixture'

const g = globalThis as { document?: unknown; location?: unknown; localStorage?: unknown; window?: unknown }
let saved: unknown[]

const all = (root: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] => [...(pred(root) ? [root] : []), ...root.children.flatMap((c) => all(c, pred))]
const cls = (root: FakeNode, name: string): FakeNode[] => all(root, (n) => (n.attributes.class ?? '').split(/\s+/).includes(name))
const attr = (root: FakeNode, name: string, value: string): FakeNode => all(root, (n) => n.attributes[name] === value)[0]!

function page(tokenEfficiency: TokenEfficiency | undefined, over: Partial<ReportData> = {}, hash = '#score/tokens'): FakeNode {
  g.location = { hash }
  const root = (g.document as FakeDocument).createElement('div')
  ReportShell.render(root as unknown as HTMLElement, makeReportFixture({ tokenEfficiency, ...over }), DefaultPages.create())
  return root
}
const headline = (root: FakeNode): string => cls(root, 'tm-answer-h')[0]!.textContent
const panel = (data: TokenEfficiency, id: string, over: Partial<ReportData> = {}): FakeNode => cls(page(data, over, `#score/tokens?more=${id}`), 'tm-side-panel')[0]!
const rows = (root: FakeNode): FakeNode[] => cls(root, 'tm-te-row').filter((r) => !r.textContent.startsWith('in no feature'))

beforeEach(() => {
  saved = [g.document, g.location, g.localStorage, g.window]
  const doc = new FakeDocument(['app'])
  ;(doc as unknown as { documentElement: FakeNode }).documentElement = new FakeNode('html')
  g.document = doc
  g.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  g.window = { onkeydown: null, onhashchange: null }
})
afterEach(() => { [g.document, g.location, g.localStorage, g.window] = saved })

describe('Score › Token efficiency', () => {
  test('question, one answer, the stream and its labels', () => {
    const root = page(F.normal())
    expect(root.textContent).toContain('How much of what the model wrote reached the goal?')
    expect(headline(root)).toBe('58% to 71% of the output reached a result that stood.')
    expect(root.textContent).toContain('All output, 1.2M tokens')
    expect(cls(root, 'tm-te-label').map((b) => b.textContent)).toEqual([
      '58%reached a result that stood', '13%no trace to a result',
      '12%you corrected it', '9%written, then replaced', '5%same step again', '3%failed calls',
    ])
    expect(root.textContent).toContain('Not part of your score yet.')
  })

  test('one figure when low equals high', () => {
    expect(headline(page(F.data(F.goal('p', { reached: 3, wasted: { failed: 1 } }))))).toBe('75% of the output reached a result that stood.')
  })

  test('no proof anywhere: says so, with the most it may be', () => {
    const goal = F.goal('spike', { unproven: 40, wasted: { failed: 10 } })
    const root = page(F.data(goal, [goal]))
    expect(headline(root)).toBe('No result in this project has a proof yet, so up to 80% may have counted.')
    expect(rows(root)[0]!.textContent).toContain('up to 80%')
    expect(rows(root)[0]!.textContent).toContain('no proof yet')
  })

  test('nothing but waste never reads as a range', () => {
    expect(headline(page(F.data(F.goal('p', { wasted: { dropped: 9 } }))))).toBe('None of the output reached a result that stood.')
  })

  test('not measured gives the reason and never a percent', () => {
    const none = F.data(F.goal('p', {}), [], { tasks: { total: 12, measured: 0 } })
    for (const [data, why] of [[undefined, 'Make the report again'], [none, 'No output tokens are recorded for any of the 12 tasks']] as const) {
      const host = cls(page(data), 'tm-te')[0]!
      expect(host.textContent).toContain('Not measured')
      expect(host.textContent).toContain(why)
      expect(host.textContent).not.toMatch(/\d%/)
      expect(cls(host, 'tm-te-stream').length).toBe(0)
    }
  })

  test('all output off topic: no share, and the way to put a task back is still there', () => {
    const root = page({ ...F.normal(), project: F.goal('p', { aside: 14_000 }), goals: [] })
    expect(root.textContent).toContain('All output was left out')
    expect(root.textContent).toContain('Off topic: 2 tasks, 11k tokens; left out by you: 1 task, 3,000 tokens ›')
  })

  test('says how many tasks the figures rest on when some had no tokens', () => {
    expect(page(F.data(F.goal('p', { reached: 1 }), [], { tasks: { total: 40, measured: 31 } })).textContent).toContain('31 of 40 tasks had output tokens recorded.')
  })

  test('40 features: four, then all, then four again; 300M tokens stay short', () => {
    const goals = Array.from({ length: 40 }, (_, i) => F.goal(`feat/${i}`, { reached: 7_500_000 }))
    const root = page(F.data(F.goal('p', { reached: 300_000_000 }), goals))
    expect(root.textContent).toContain('All output, 300M tokens')
    expect(rows(root).length).toBe(4)
    const button = attr(root, 'data-control', 'token-goals-all')
    expect(button.textContent).toBe('Show all 40 ›')
    button.dispatch('click')
    expect(rows(root).length).toBe(40)
    button.dispatch('click')
    expect(rows(root).length).toBe(4)
  })

  test('the last row is the work in no feature, so the rows add up to the project; features without tokens are left out', () => {
    const data = F.data(F.goal('p', { reached: 60_000, unproven: 40_000 }), [F.goal('a', { reached: 60_000 }), F.goal('empty', {})])
    for (const d of [data, { ...data, rest: F.goal('', { unproven: 40_000 }) }]) {
      const all_ = cls(page(d), 'tm-te-row')
      expect(all_.map((r) => cls(r, 'tm-te-name')[0]!.textContent)).toEqual(['a', 'in no feature'])
      expect(all_[1]!.textContent).toContain('up to 100%40k')
    }
    expect(cls(page({ ...data, project: F.goal('p', { reached: 60_000 }), rest: null }), 'tm-te-row').length).toBe(1)
  })

  test('a row opens the panel of its feature: split, dates, tasks, steps, open work and the key for the command', () => {
    const ev = makeReportFixture().events
    const data = F.normal()
    const task = `${ev[0]!.session_id}/${ev[0]!.task_id}`
    data.goals[3] = { ...data.goals[3]!, taskIds: [task], worst: [{ stepId: ev[2]!.id, taskId: task, reason: 'corrected', tokens: 12_000 }] }
    const row = rows(page(data))[3]!
    expect(cls(row, 'tm-te-date')[0]!.textContent).toBe('15 Dec')
    expect(cls(row, 'tm-te-name')[0]!.attributes['data-more']).toBe('goal-g4')
    const text = panel(data, 'goal-g4').textContent
    for (const part of ['spike/search', '15 Dec', 'a git branch', '88%no trace to a result86,000 tokens', '12%you corrected it12,000 tokens', 'Each percent is rounded on its own.', 'try a search index50,000 tokens',
      'The largest 2, 70,000 of 86,000 tokens.', 'This is not waste. The log does not show whether it helped.', 'The only one, 12,000 tokens.', '1 task', 'tokens demo-shop --goal g4']) expect(text).toContain(part)
  })

  test('a link to the panel of a row that is not shown yet still opens it', () => {
    const goals = Array.from({ length: 9 }, (_, i) => F.goal(`feat/${i}`, { reached: 10 }, { key: `g${i + 1}` }))
    expect(panel(F.data(F.goal('p', { reached: 90 }), goals), 'goal-g9').textContent).toContain('feat/8')
  })

  test('a wide range says why, and gives the command that may help; a narrow one does not', () => {
    const goal = F.goal('p', { reached: 5, unproven: 90, wasted: { failed: 5 } })
    const proofs = { commits: 0, countedTestPasses: 2, approvals: 0, marks: 0 }
    const root = page(F.data(goal, [], { proofs }))
    expect(root.textContent).toContain('The range is wide: this log holds 0 commits and 2 counted test passes')
    expect(all(root, (n) => n.attributes['data-command'] === 'npx tracemill@beta backfill <project folder> --out <new folder>').length).toBe(1)
    expect(cls(page({ ...F.normal(), proofs }), 'tm-te-wide').length).toBe(0)
  })

  test('the lists of a panel say what they leave out, and the features with the rest add up to the band', () => {
    const goals = Array.from({ length: 9 }, (_, i) => F.goal(`feat/${i}`, { unproven: 1_000 - i }))
    const named = goals.reduce((n, g) => n + g.tally.unproven, 0)
    const project = F.goal('p', { unproven: named + 700 }, { unproven: [{ stepId: 'x', taskId: 't', name: 'look around', tokens: 900 }] })
    const box = panel(F.data(project, goals), 'use-unproven')
    expect(box.textContent).toContain(`The largest one, 900 of ${(named + 700).toLocaleString('en-US')} tokens.`)
    expect(box.textContent).toContain('The largest 5 of 9, 4,990 of ')
    expect(box.textContent).toContain('4 smaller features')
    const nums = cls(box, 'tm-te-line').slice(1).map((l) => Number(cls(l, 'tm-te-line-n')[0]!.textContent.replace(/\D/g, '')))
    expect(nums.reduce((a, b) => a + b, 0)).toBe(named + 700)
  })

  test('Sessions and Filters, which change nothing here, are not offered here and are elsewhere', () => {
    const has = (root: FakeNode): boolean => attr(root, 'data-control', 'sessions') !== undefined
    expect(has(page(F.normal()))).toBe(false)
    expect(has(page(F.normal(), {}, '#score/score'))).toBe(true)
  })

  test('the link to Troubleshoot is there only when a mistake flagged one of the steps, and names that one', () => {
    const base = makeReportFixture()
    const [a] = base.events.map((e) => e.id)
    const flagged = base.failureModes.map((m, i) => ({ ...m, stepIds: i === 1 ? [a!] : [] }))
    const link = (failureModes: typeof flagged): FakeNode | undefined => all(panel(F.normal([a!]), 'use-corrected', { failureModes }), (n) => (n.attributes.href ?? '').startsWith('#problems'))[0]
    expect(link(flagged)!.attributes.href).toBe(`#problems/mistakes/${flagged[1]!.id}`)
    expect(link(flagged)!.textContent).toContain(flagged[1]!.name)
    expect(link(flagged.map((m) => ({ ...m, stepIds: [] })))).toBeUndefined()
  })

  test('the panel of what is left out keeps the user and the rule apart, and says how to take a task out', () => {
    const text = panel(F.normal(), 'aside').textContent
    expect(text.indexOf('Left out by you')).toBeLessThan(text.indexOf('write a birthday poem'))
    expect(text.indexOf('write a birthday poem')).toBeLessThan(text.indexOf('Off topic, by the rule'))
    expect(text).toContain('tokens demo-shop --aside <task>')
    const none = { ...F.normal(), aside: [] }
    expect(page(none).textContent).toContain('Nothing is left out ›')
    expect(panel(none, 'aside').textContent).toContain('--aside <task>')
  })

  for (const [name, make] of Object.entries(HISTORIES)) {
    test(`every percent is the command's: ${name}`, async () => {
      const files = new MemoryFileStore()
      const events = make().events
      await files.write('/events/demo/s1.jsonl', events.map((e) => `${EventLine.serialize(e)}\n`).join(''))
      const out: string[] = []
      const env = { pipelineDir: '/p', eventsRoot: '/events', out: (s: string) => out.push(s), err: () => {}, files, now: () => 0 }
      await TokensCommand.run(['demo'], env)
      await TokensCommand.run(['demo', '--json'], env)
      const data = JSON.parse(out[1]!) as TokenEfficiency
      const root = page(data)
      const percents = (text: string): string[] => text.match(/(?:under |over )?\d+%/gi)?.map((p) => p.toLowerCase()) ?? []
      const text = out[0]!
      const part = (from: string): string => text.split(from)[1]?.split('\n\n')[0] ?? ''
      const shown = cls(root, 'tm-te-label').flatMap((b) => percents(cls(b, 'tm-te-pct')[0]!.textContent))
      expect(shown.sort()).toEqual(percents(part('Where it went')).filter((p) => p !== '0%').sort())
      const answer = text.split('\n')[0]!
      if (data.project.low !== null) expect(percents(headline(root))).toEqual(percents(answer))
      const goals = new Set(percents(part('\nGoals')))
      for (const cell of rows(root).flatMap((r) => all(r, (n) => n.attributes.class === 'c-share'))) for (const p of percents(cell.textContent)) expect(goals).toContain(p)
    })
  }

  test('hover and focus on a band say what it is and its tokens; leaving takes it back', () => {
    const root = page(F.normal())
    const readout = cls(root, 'tm-te-readout')[0]!
    const idle = readout.textContent
    const band = attr(root, 'data-band', 'corrected')
    const button = attr(root, 'data-use', 'corrected')
    for (const [el, on, off] of [[band, 'mouseenter', 'mouseleave'], [button, 'mouseenter', 'mouseleave'], [button, 'focus', 'blur']] as const) {
      el.dispatch(on)
      expect(readout.textContent).toBe('Work you turned down, from your last prompt to the correction: 144k tokens.')
      el.dispatch(off)
      expect(readout.textContent).toBe(idle)
    }
    expect(button.attributes['aria-label']).toBe('12% you corrected it. Work you turned down, from your last prompt to the correction: 144k tokens.')
  })

  test('a band opens its worst steps, each linked to its step; a step the report lacks is no link', () => {
    const ids = makeReportFixture().events.slice(0, 4).map((e) => e.id)
    const known = panel(F.normal(ids), 'use-corrected')
    const links = all(known, (n) => n.nodeName === 'a' && n.attributes.href!.startsWith('#work/event/'))
    expect(links.map((a) => a.attributes.href)).toEqual([ids[0], ids[3]].map((id) => `#work/event/${encodeURIComponent(id!)}`))
    expect(known.textContent).toContain('12% of the output: you corrected it')
    const gone = panel(F.normal(['gone']), 'use-corrected')
    expect(all(gone, (n) => n.nodeName === 'a' && n.attributes.href!.startsWith('#work/event/')).length).toBe(0)
    expect(gone.textContent).toContain('step not in this report')
  })

  test('every band and link has a panel that opens', () => {
    for (const id of ['method', 'aside', 'use-reached', 'use-unproven', 'use-redone', 'use-repeated', 'use-failed']) expect(panel(F.normal(), id)).toBeDefined()
    expect(panel(F.normal(), 'method').textContent).toContain('What is not seen')
  })

  test('hostile text stays text, and never becomes a command', () => {
    const evil = `<img src=x onerror=alert(1)>'; rm -rf ~`
    const data = { ...F.normal(), aside: [{ taskId: evil, name: evil, tokens: 5, by: 'rule' as const }], goals: [F.goal(evil, { reached: 5 })] }
    const root = page(data, { caseName: evil })
    expect(rows(root)[0]!.textContent).toContain(evil)
    expect(all(root, (n) => n.nodeName === 'img').length).toBe(0)
    const quoted = `'<img src=x onerror=alert(1)>'\\''; rm -rf ~'`
    expect(all(panel(data, 'aside', { caseName: evil }), (n) => n.nodeName === 'code')[0]!.textContent).toBe(`npx tracemill@beta tokens ${quoted} --keep ${quoted}`)
  })

  test('the colours of the page reach the contrast they need, light and dark', () => {
    const token = (name: string): string => STYLE.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))![1]!
    const tan = Number(REPORT_STYLE.match(/--te-tan: color-mix\(in srgb, var\(--node-outline\) (\d+)%/)![1]) / 100
    const mix = (a: string, b: string): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * tan + parseInt(b.slice(i, i + 2), 16) * (1 - tan)).toString(16).padStart(2, '0')).join('')}`
    const d = Theme.DARK
    for (const [page, good, bad, outline, muted] of [[token('--page'), token('--good'), token('--fail'), token('--node-outline'), token('--muted')], [d.page, d.good, d.bad, d.edge, d.muted]] as const) {
      expect(ContrastCheck.ratio(good, page)).toBeGreaterThanOrEqual(3)
      expect(ContrastCheck.ratio(bad, page)).toBeGreaterThanOrEqual(3)
      expect(ContrastCheck.ratio(mix(outline, muted), page)).toBeGreaterThanOrEqual(2)
    }
  })

  test('the drawing stands still with reduced motion', () => {
    expect(REPORT_STYLE).toMatch(/prefers-reduced-motion: reduce\) \{ \.tm-te-stream\.in/)
  })
})
