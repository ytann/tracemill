import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { ConfigPlanner } from '../../fixtures/config-planner'
import { OldTabScan } from '../../../evidence/old-tab-scan'
import { FakeDocument, FakeNode } from '../../../viewer/fixtures/fake-dom'
import { JudgeFixture, type JudgeFixtureState } from '../../fixtures/judge-fixture'
import { makeReportFixture } from '../../fixtures/report-fixture'
import type { ReportData } from '../../report-data'
import { DefaultPages } from '../default-pages'
import { ReportShell } from '../report-shell'

const g = globalThis as { document?: unknown; location?: unknown; localStorage?: unknown; window?: unknown; fetch?: unknown }
let saved: unknown[]

const all = (root: FakeNode, pred: (n: FakeNode) => boolean): FakeNode[] => [
  ...(pred(root) ? [root] : []),
  ...root.children.flatMap((c) => all(c, pred)),
]
const cls = (root: FakeNode, name: string): FakeNode[] =>
  all(root, (n) => (n.attributes.class ?? '').split(' ').includes(name))
const serialize = (n: FakeNode): string => {
  if (n.nodeName === '#text') return n.textContent
  const attrs = Object.entries(n.attributes).map(([k, v]) => ` ${k}="${v.replace(/"/g, '&quot;')}"`).join('')
  return `<${n.nodeName}${attrs}>${n.children.map(serialize).join('')}</${n.nodeName}>`
}

beforeEach(() => {
  saved = [g.document, g.location, g.localStorage, g.window, g.fetch]
  const store = new Map<string, string>()
  const doc = new FakeDocument(['app'])
  ;(doc as unknown as { documentElement: FakeNode }).documentElement = new FakeNode('html')
  g.document = doc
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
  g.window = { onkeydown: null, onhashchange: null }
  g.fetch = () => { throw new Error('the report never calls the network') }
})
afterEach(() => {
  ;[g.document, g.location, g.localStorage, g.window, g.fetch] = saved
})

function render(data: ReportData | JudgeFixtureState, hash = '#score/judge'): FakeNode {
  g.location = { hash }
  const root = (g.document as FakeDocument).createElement('div')
  ReportShell.render(root as unknown as HTMLElement, typeof data === 'string' ? JudgeFixture.data(data) : data, DefaultPages.create())
  return root
}
const page = (root: FakeNode): FakeNode => cls(root, 'tm-page-host')[0]!
const panel = (data: ReportData | JudgeFixtureState, more = 'how'): FakeNode => cls(render(data, `#score/judge?more=${more}`), 'tm-side-panel')[0]!
const headline = (root: FakeNode): string => cls(root, 'tm-answer-h')[0]!.textContent
const row = (root: FakeNode, by: string): FakeNode => all(root, (n) => n.attributes['data-settled'] === by)[0]!
const choices = (root: FakeNode): FakeNode[] => all(root, (n) => n.attributes['data-choice'] !== undefined)
const openChoices = (root: FakeNode): string[] => choices(root)
  .filter((c) => all(c, (n) => n.attributes['aria-expanded'] === 'true').length === 1)
  .map((c) => c.attributes['data-choice']!)
const visibleCommands = (root: FakeNode): string[] => all(root, (n) => n.nodeName === 'code')
  .filter((code) => !all(root, (n) => n.attributes.hidden !== undefined && all(n, (x) => x === code).length > 0).length)
  .map((n) => n.textContent)
const withJudge = (state: JudgeFixtureState, extra: Partial<ReportData['judge']>): ReportData => {
  const data = JudgeFixture.data(state)
  return { ...data, judge: { ...data.judge, ...extra } }
}

describe('Judge page: the headline follows the data, by need', () => {
  const total = Object.keys(JudgeFixture.data('off').judge.tasks!.by).length
  const settled = (state: JudgeFixtureState): string => `Tests and commits settled ${JudgeFixture.data(state).judge.tasks!.counts.logs} of ${total} tasks.`

  test('one sentence pair per state', () => {
    const passed = JudgeFixture.data('passed').judge.tasks!.counts.judge
    const expected: Record<JudgeFixtureState, string> = {
      'not-asked': `${settled('not-asked')} The judge is off until you say yes.`,
      off: `${settled('off')} The judge is off.`,
      stopped: `${settled('stopped')} The judge is turned on, but it did not run.`,
      untested: `${settled('untested')} The judge is on, but not tested yet.`,
      'short-test': `${settled('short-test')} The judge is on, but not fully tested yet.`,
      failed: `${settled('failed')} The judge did not pass your test, so it settles none.`,
      passed: `${settled('passed')} The judge settled ${passed} more.`,
      'passed-none': `${settled('passed-none')} The judge passed your test, but has settled none so far.`,
      'marks-error': 'Your task marks could not be read.',
      notice: `${settled('notice')} The judge settled ${JudgeFixture.data('notice').judge.tasks!.counts.judge} more.`,
      'no-tasks': 'How each task was settled is not measured. The judge is on.',
      demo: `${settled('demo')} The judge settled ${JudgeFixture.data('demo').judge.tasks!.counts.judge} more.`,
    }
    for (const state of JudgeFixture.STATES) expect([state, headline(render(state))]).toEqual([state, expected[state]])
  })

  test('unreadable marks come before every other state, also with the judge off', () => {
    const tasks = JudgeFixture.data('marks-error').judge.tasks
    expect(headline(render(withJudge('off', { tasks })))).toBe('Your task marks could not be read.')
  })

  test('with no task at all it does not count 0 of 0', () => {
    const data = JudgeFixture.data('off')
    const tasks = { ...data.judge.tasks!, counts: { mark: 0, logs: 0, judge: 0, open: 0 }, by: {} }
    expect(headline(render(withJudge('off', { tasks })))).toBe('No task to settle yet. The judge is off.')
  })
})

describe('Judge page: how each task was settled', () => {
  test('four rows with counts from the data; each opens its tasks in Work, Tasks', () => {
    const data = JudgeFixture.data('passed')
    const root = render(data)
    for (const by of ['mark', 'logs', 'judge', 'open'] as const) {
      const n = data.judge.tasks!.counts[by]
      expect(row(root, by).textContent).toContain(`${n} ${n === 1 ? 'task' : 'tasks'}`)
      expect(row(root, by).attributes.href).toBe(`#work/tasks?settled=${by}`)
    }
    expect(all(root, (n) => n.attributes['data-settled'] !== undefined).map((n) => n.attributes['data-settled'])).toEqual(['mark', 'logs', 'judge', 'open'])
  })

  test('the bar has no segment for a count of 0, and that row is no link', () => {
    const root = render('off')
    const bar = cls(root, 'tm-judge-settled')[0]!
    expect(bar.children.map((s) => s.attributes.class)).toEqual(['tm-judge-seg logs', 'tm-judge-seg open'])
    expect(bar.attributes['aria-label']).toContain('0 judge')
    expect(row(root, 'judge').attributes.href).toBeUndefined()
    expect(row(root, 'judge').textContent).toContain('0 tasks')
  })

  test('without the data the part says not measured, never 0, and the page still opens', () => {
    const root = render('no-tasks')
    expect(cls(root, 'tm-judge-settled').length).toBe(0)
    for (const by of ['mark', 'logs', 'judge', 'open']) {
      expect(row(root, by).textContent).toContain('not measured')
      expect(row(root, by).textContent).not.toContain('0 tasks')
      expect(row(root, by).attributes.href).toBeUndefined()
    }
    expect(cls(root, 'tm-judge-trust')[0]!.textContent).toContain('not measured')
    expect(choices(root).length).toBe(6)
  })
})

describe('Judge page: can you trust it', () => {
  const trust = (state: JudgeFixtureState): string => cls(render(state), 'tm-judge-trust')[0]!.textContent

  test('before a test it says so and what it needs', () => {
    for (const state of ['not-asked', 'off', 'untested'] as const) {
      expect(trust(state)).toContain('Not tested yet')
      expect(trust(state)).toContain('it needs 27 of 30')
      expect(trust(state)).toContain('Until then they are shown, not scored.')
    }
    expect(trust('untested')).toContain('12 of 30')
    expect(trust('off')).toContain('0 of 30')
  })

  test('a test shows its share with the range', () => {
    expect(trust('passed')).toContain('28 of 30')
    expect(trust('passed')).toContain('79% to 98% right at 95% confidence')
    expect(trust('passed')).toContain('It passed')
    expect(trust('failed')).toContain('20 of 30')
    expect(trust('failed')).toContain('49% to 81% right at 95% confidence')
    expect(trust('failed')).toContain('It did not pass: it needs 27 of 30.')
    expect(trust('failed')).not.toContain('It passed')
    expect(trust('short-test')).toContain('11 of 12')
    expect(trust('short-test')).toContain('A full test needs 30 marked tasks')
  })

  test('more marks than needed do not read as 45 of 30', () => {
    const tasks = { ...JudgeFixture.data('passed').judge.tasks!, marked: { sure: 45, needed: 30 } }
    const text = cls(render(withJudge('passed', { tasks })), 'tm-judge-trust')[0]!.textContent
    expect(text).not.toContain('45 of 30')
    expect(text).toContain('45')
    expect(text).toContain('30 needed')
  })

  test('unreadable marks are said here, and no count of marks is shown', () => {
    expect(trust('marks-error')).toContain('task-marks.json is not valid JSON')
    expect(trust('marks-error')).toContain('not measured')
    expect(trust('marks-error')).not.toContain('0 of 30')
    const root = render('marks-error')
    expect(row(root, 'mark').textContent).toContain('not measured')
    expect(cls(root, 'tm-judge-settled')[0]!.attributes['aria-label']).toContain('your own mark not measured')
    expect(row(root, 'logs').textContent).toMatch(/\d+ tasks?/)
  })

  test('the two commands of the test are on the page and can be copied', () => {
    const root = render('untested')
    const box = cls(root, 'tm-judge-trust')[0]!
    for (const command of ['npx tracemill@beta judge mark --tasks', 'npx tracemill@beta judge test --tasks']) {
      expect(visibleCommands(box)).toContain(command)
      expect(all(box, (n) => n.nodeName === 'button' && n.attributes['data-command'] === command).length).toBe(1)
    }
  })

  test('the notice of the judge is on the page', () => {
    expect(trust('notice')).toContain('Judge is working in the background on 4 more tasks.')
    expect(trust('stopped')).toContain('the claude command was not found')
  })

  test('disagreements open in the side panel, with links to the task and the step', () => {
    const data = JudgeFixture.data('passed')
    expect(cls(render(data), 'tm-judge-trust')[0]!.textContent).toContain('Where it disagrees: 2 tasks ›')
    const side = panel(data, 'disagreements')
    const [first, second] = data.judge.tasks!.disagreements
    expect(side.textContent).toContain('Add a discount code field')
    expect(side.textContent).toContain('Your mark says done. The judge says not done.')
    expect(side.textContent).toContain('The logs say not done. The judge says done.')
    expect(side.textContent).toContain('never changes the score')
    const hrefs = all(side, (n) => n.nodeName === 'a').map((a) => a.attributes.href)
    expect(hrefs).toEqual([
      `#work/tasks?task=${encodeURIComponent(first!.taskId)}`,
      `#work/event/${encodeURIComponent(first!.evidenceStepId!)}`,
      `#work/tasks?task=${encodeURIComponent(second!.taskId)}`,
    ])
    expect(panel('passed-none', 'disagreements').textContent).toContain('None so far.')
    expect(panel('no-tasks', 'disagreements').textContent).toContain('not measured')
    expect(panel('off', 'disagreements').textContent).toContain('no answers to compare')
  })
})

describe('Judge page: the list of judges', () => {
  test('six judges, one open at a time, the one in use first open', () => {
    const root = render('passed')
    expect(choices(root).map((c) => c.attributes['data-choice'])).toEqual(['claude', 'agy', 'local', 'jev', 'hosted', 'endpoint'])
    expect(openChoices(root)).toEqual(['claude'])
    const jev = choices(root)[3]!
    all(jev, (n) => n.nodeName === 'button' && n.attributes['aria-expanded'] !== undefined)[0]!.dispatch('click')
    expect(openChoices(root)).toEqual(['jev'])
    expect(visibleCommands(jev)).toEqual(['npx tracemill@beta config judge jev --confirm-send-data'])
    expect(jev.textContent).toContain('TYPESAFE_API_KEY')
    expect(jev.textContent).toContain('TypeSafe')
    expect(visibleCommands(choices(root)[0]!)).toEqual([])
  })

  test('the judge in use is marked and opened, whichever it is', () => {
    const root = render(withJudge('passed', { active: 'agy' as never, activeLabel: 'Gemini Hydrogen (your agy)' }))
    expect(openChoices(root)).toEqual(['agy'])
    expect(choices(root)[1]!.textContent).toContain('in use')
    expect(choices(root)[0]!.textContent).not.toContain('in use')
  })

  test('Claude Haiku is suggested for Claude Code sessions, Gemini Hydrogen for agy ones', () => {
    const suggested = (harnesses: string[]): string[] => {
      const base = makeReportFixture()
      const events = base.events.map((e, i) => ({ ...e, harness: harnesses[i % harnesses.length]! }))
      return choices(render(JudgeFixture.data('off', { ...base, events }))).filter((c) => c.textContent.includes('suggested')).map((c) => c.attributes['data-choice']!)
    }
    expect(suggested(['claude-code'])).toEqual(['claude'])
    expect(suggested(['agy'])).toEqual(['agy'])
    expect(suggested(['agy', 'claude-code'])).toEqual(['claude', 'agy'])
    expect(suggested(['codex'])).toEqual([])
  })

  test('every command is one the config accepts, only the own address and its model are left to fill in; what sends data off the machine is a terminal command with the yes', () => {
    const root = render('off')
    const commands = choices(root).flatMap((c) => all(c, (n) => n.nodeName === 'code').map((n) => n.textContent))
    expect(commands).toEqual([
      '/tracemill judge claude',
      'npx tracemill@beta config judge agy --confirm-send-data',
      '/tracemill judge local',
      'npx tracemill@beta config judge jev --confirm-send-data',
      'npx tracemill@beta config judge gemini --confirm-send-data',
      'npx tracemill@beta config judge deepseek --confirm-send-data',
      'npx tracemill@beta config judge endpoint <address> --model <model> --confirm-send-data',
    ])
    for (const command of commands) {
      const sends = ConfigPlanner.judge(command.replace('<address>', 'https://judge.example.com/v1').replace('<model>', 'm')).send !== null
      expect([command, sends]).toEqual([command, command.includes('--confirm-send-data')])
    }
    for (const c of choices(root)) for (const code of all(c, (n) => n.nodeName === 'code')) {
      expect(all(c, (n) => n.nodeName === 'button' && n.attributes['data-command'] === code.textContent).length).toBe(1)
    }
  })

  test('a judge tested before shows its result on tasks, never "not tested"', () => {
    const data = JudgeFixture.data('passed')
    data.judge.tasks!.tests = { claude: { right: 28, of: 30 }, jev: { right: 25, of: 30 } }
    const row = (id: string) => choices(render(data)).find((c) => c.attributes['data-choice'] === id)!.textContent
    expect(row('jev')).toContain('25 of 30 tasks right')
    expect(row('hosted')).toContain('not tested')
  })

  test('Turn it off shows only while a judge is turned on', () => {
    for (const state of JudgeFixture.STATES) {
      const on = !['off', 'not-asked'].includes(state)
      expect([state, visibleCommands(render(state)).includes('/tracemill judge off')]).toEqual([state, on])
    }
  })

  test('a local model found on this machine is offered, and nothing is switched', () => {
    const root = render(withJudge('passed', { localFound: 'Selene Mini 8B' }))
    expect(choices(root)[2]!.textContent).toContain('Selene Mini 8B found on this machine')
    expect(openChoices(root)).toEqual(['claude'])
    expect(choices(render('passed'))[2]!.textContent).toContain('No local model found.')
  })
})

describe('Judge page: the side panel keeps what the settings page said', () => {
  test('what is read, of a step and of a whole task', () => {
    for (const state of ['not-asked', 'off', 'passed'] as const) {
      const text = panel(state).textContent
      expect(text).toContain('Up to 8 recent steps of each task, one at a time')
      expect(text).toContain('Each finished task as a whole')
      for (const field of ['first 80 characters of your request', 'type of the task', 'how many steps it took and how many failed', 'last 8 steps', 'last test result', 'whether a commit was made']) expect(text).toContain(field)
      expect(text).toContain('cut to 200 characters')
      expect(text).toContain('No file contents')
    }
    expect(panel('not-asked').textContent).toContain('Nothing is sent until you say yes.')
  })

  test('answers on steps: status, counts, dots and the unsure limit', () => {
    const side = panel('passed')
    expect(side.textContent).toContain('On, and working. Claude Haiku has checked 186 steps.')
    expect(side.textContent).toContain('160 yes · 12 no · 14 unsure (8%)')
    expect(side.textContent).toContain('Unsure should stay under 15%.')
    expect(all(side, (n) => n.nodeName === 'circle').length).toBe(186)
    expect(side.textContent).toContain('one dot per step')
  })

  test('900 answers give one dot per 3 steps', () => {
    const side = panel(withJudge('passed', { answers: { yes: 600, no: 200, unsure: 100 } }))
    expect(side.textContent).toContain('one dot per 3 steps')
    expect(all(side, (n) => n.nodeName === 'circle').length).toBe(300)
  })

  test('unsure on 40% is not called working', () => {
    const text = panel(withJudge('passed', { answers: { yes: 50, no: 10, unsure: 40 } })).textContent
    expect(text).toContain('On, but unsure on 40% of steps.')
    expect(text).not.toContain('On, and working')
  })

  test('no answers: no dots and no answers block; off: not measured', () => {
    const none = panel(withJudge('passed', { answers: { yes: 0, no: 0, unsure: 0 } }))
    expect(all(none, (n) => n.nodeName === 'circle').length).toBe(0)
    expect(none.textContent).toContain('No steps checked yet')
    const off = panel('off')
    expect(all(off, (n) => n.nodeName === 'circle').length).toBe(0)
    expect(off.textContent).toContain('Tokens usednot measured')
  })

  test('the step test: working only after a pass; failed, untested and unknown say so', () => {
    const base = makeReportFixture()
    const rows = base.judge.rows.map((r) => ({ ...r, testedRight: null, testedOf: null }))
    const text = (extra: Partial<ReportData['judge']>): string => cls(panel(withJudge('passed', extra)), 'tm-judge-steps')[0]!.textContent
    expect(text({})).toContain('29 of 30')
    expect(text({})).toContain('passes; we want 29 or more')
    expect(text({ tested: 'failed' })).toContain('It did not pass your marks.')
    for (const tested of ['untested', undefined] as const) {
      expect(text({ tested, rows })).toContain('Not tested against your marks yet.')
      expect(text({ tested, rows })).not.toContain('working')
    }
    expect(text({ tested: 'failed' })).not.toContain('working')
    expect(cls(panel(withJudge('passed', { active: 'nope' })), 'tm-judge-steps')[0]!.textContent).not.toContain('we want 29 or more')
  })

  test('only answers under the newest rules are counted, with a note', () => {
    const answerRows = [
      { answer: 'yes', rubricVersion: '1' }, { answer: 'no', rubricVersion: '1' },
      { answer: 'yes', rubricVersion: '2' }, { answer: 'yes', rubricVersion: '2' },
    ]
    const side = panel(withJudge('passed', { answerRows } as never))
    expect(side.textContent).toContain('Answers from older rules are not counted.')
    expect(all(side, (n) => n.nodeName === 'circle').length).toBe(2)
    expect(panel('passed').textContent).not.toContain('older rules')
  })

  test('tokens, held-back steps and tasks answered', () => {
    expect(panel('passed').textContent).toContain('Tokens used14k')
    expect(panel('notice').textContent).toContain('7 steps were held back and not checked.')
    expect(panel('notice').textContent).toContain('npx tracemill@beta config judge.allow claude --confirm-send-data')
    expect(panel('passed').textContent).toContain('No step was held back.')
    expect(panel(withJudge('passed', { held: undefined })).textContent).toContain('Held-back stepsnot measured')
    expect(panel('passed').textContent).toContain('It has answered 9 tasks.')
  })

  test('every judge with licence, place, cost and step test', () => {
    const data = JudgeFixture.data('passed')
    const side = panel(data)
    const listed = all(side, (n) => n.attributes['data-judge-id'] !== undefined)
    expect(listed.map((n) => n.attributes['data-judge-id'])).toEqual(data.judge.rows.map((r) => r.id))
    data.judge.rows.forEach((r, i) => {
      for (const fact of [r.name, r.subtitle, r.licence, r.runsWhere, r.cost]) expect(listed[i]!.textContent).toContain(fact)
    })
    expect(side.textContent).toContain('28 right of 30, rough (we want 29)')
    expect(side.textContent).toContain('29 right of 30, passes (we want 29)')
    expect(side.textContent).toContain('Not tested yet')
    // a report without rows still lists them
    expect(all(panel(withJudge('passed', { rows: [] })), (n) => n.attributes['data-judge-id'] !== undefined).length).toBe(6)
  })

  test('how to change it, the marks, the bias note and the next page', () => {
    const side = panel('passed')
    const text = side.textContent
    expect(text).toContain('The report is read-only. Paste a command in Claude Code or your terminal.')
    expect(visibleCommands(side)).toEqual(expect.arrayContaining(['/tracemill judge claude', 'npx tracemill@beta config judge claude', 'npx tracemill@beta judge mark', 'npx tracemill@beta judge test']))
    expect(text).toContain("The choices are off, claude, agy (Google's Antigravity command), jev, local, hosted and endpoint; gemini and deepseek are ready-made hosted choices.")
    expect(text).toContain('so they are set only in the terminal, with --confirm-send-data.')
    expect(text).toContain('No local model found.')
    expect(text).toContain('You mark 30 steps once, from your own sessions. They are kept with the project name and task, and used to test every judge.')
    expect(text).toContain('When Claude checks Claude')
    expect(all(side, (n) => n.attributes.class === 'tm-next-a').map((a) => a.attributes.href)).toEqual(['#problems/evidence'])
  })
})

describe('Judge page: around it', () => {
  test('the old address opens it, under Score, also with nothing recorded', () => {
    for (const hash of ['#settings/judge', '#settings']) {
      const root = render('off', hash)
      expect(headline(root)).toContain('The judge is off.')
      expect(cls(root, 'tm-section-link').map((a) => [a.textContent, a.attributes['aria-current']])).toEqual([['Score', 'false'], ['Judge', 'page'], ['Token efficiency', 'false']])
    }
    const empty = { ...JudgeFixture.data('off'), events: [] }
    expect(choices(render(empty, '#settings/judge')).length).toBe(6)
  })

  test('Settings in the header keeps an entry that opens it and names the judge', () => {
    const root = render('passed', '#overview')
    all(root, (n) => n.attributes['data-control'] === 'settings')[0]!.dispatch('click')
    const entry = all(root, (n) => n.nodeName === 'a' && n.attributes.class === 'tm-pop-link')[0]!
    expect(entry.textContent).toBe('JudgeClaude Haiku (your Claude) ›')
    expect(entry.attributes.href).toBe('#score/judge')
  })

  test('the demo is labelled as sample, a real report is not', () => {
    expect(page(render('demo')).textContent).toContain('Sample answers')
    expect(page(render('demo')).textContent).not.toContain('in use')
    expect(page(render('passed')).textContent).toContain('in use')
    expect(panel('demo').textContent).toContain('made up')
    expect(page(render('passed')).textContent).not.toContain('Sample')
  })

  test('says judge, never AI check; nothing to write in, no old tabs', () => {
    for (const state of JudgeFixture.STATES) {
      const root = render(state, '#score/judge?more=how')
      expect(root.textContent).not.toMatch(/AI check/i)
      expect(all(root, (n) => ['input', 'textarea', 'select'].includes(n.nodeName.toLowerCase())).length).toBe(0)
      expect(OldTabScan.find(serialize(root))).toEqual([])
    }
  })

  test('hostile text stays text', () => {
    const hostile = '<script>alert(1)</script><img src=x onerror=alert(1)>'
    const tasks = JudgeFixture.data('passed').judge.tasks!
    const data = withJudge('passed', { activeLabel: hostile, active: 'hosted', localFound: hostile, notice: hostile, tasks: { ...tasks, marksError: hostile, disagreements: [{ ...tasks.disagreements[0]!, request: hostile }] } })
    for (const more of ['how', 'disagreements']) {
      const root = render(data, `#score/judge?more=${more}`)
      expect(all(root, (n) => ['script', 'img'].includes(n.nodeName.toLowerCase())).length).toBe(0)
      expect(root.textContent).toContain(hostile)
    }
  })
})
