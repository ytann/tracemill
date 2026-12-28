import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { EventLine, type ProcessEvent } from '../../hooks/process/event'
import { MemoryFileStore } from '../../hooks/process/fixtures/memory-file-store'
import type { FilmStory } from '../film/film-story'
import { StoryFixture } from '../film/story/story-fixture'
import type { TokenEfficiency } from '../tokens/token-efficiency'
import type { CliEnv } from './cli-env'
import { FilmCommand, type FilmDeps } from './film-command'

// builds the whole demo report: about 2 s here, over 5 s on a busy CI machine. The speed tests are elsewhere
setDefaultTimeout(30_000)

const PAGE = '/p/viewer/shop-film.html'
const detour = (): ProcessEvent[] => new StoryFixture().ask('build').work(9).ask('no, wrong colour', 'correction').events
const mistakes = (): ProcessEvent[] => new StoryFixture().ask('a').work(3, {}, { outcome: { status: 'fail' } }).ask('b').work(3, {}, { outcome: { status: 'fail' } }).work(4).events

const TOKENS: TokenEfficiency = {
  method: 1, aside: [], tasks: { total: 9, measured: 0 }, goals: [],
  project: { id: 'p', name: 'p', from: 'outcome', proof: null, tally: { reached: 0, unproven: 0, aside: 0, wasted: { failed: 0, repeated: 0, redone: 0, corrected: 0, dropped: 0 } }, low: null, high: null, taskIds: [], worst: [] },
}
const saved = (goal: string): FilmStory => ({
  v: 1, title: 'Tokens', source: 'logs', covers: 'Most went to add a cart.', logText: ['add a cart', 'fix the mail'],
  scenes: [{ kind: 'columns', heading: 'Goals', columns: [{ label: goal, amount: { low: 2 }, text: '2' }, { label: 'fix the mail', amount: { low: 1 }, text: '1' }, { label: 'main', amount: { low: 1 }, text: '1' }] }],
})

async function run(args: string[], events: ProcessEvent[] = detour(), video: Awaited<ReturnType<FilmDeps['video']>> = { ok: true }, tokens = TOKENS) {
  const files = new MemoryFileStore()
  const out: string[] = []
  const err: string[] = []
  const pages: { story: FilmStory; captions: boolean }[] = []
  if (events.length > 0) await files.write('/p/events/shop/s1.jsonl', `${events.map((e) => EventLine.serialize(e)).join('\n')}\n`)
  await files.write('/p/own.json', JSON.stringify({ v: 1, title: 'Tea', source: 'own', covers: '', scenes: [{ kind: 'grid', heading: 'Cups', amount: { low: 9 }, noun: 'cups' }] }))
  await files.write('/p/saved.json', JSON.stringify(saved('add a cart')))
  await files.write('/p/edited.json', JSON.stringify({ ...saved('make the cart'), covers: '' }))
  await files.write('/p/odd.json', JSON.stringify({ v: 1, title: 'Tea', source: 'own', covers: '', scenes: [{ kind: 'grid', heading: 'Cups', amount: { low: 4 }, noun: 'cups', figure: { value: '9', sub: 'cups' } }] }))
  const env: CliEnv = { pipelineDir: '/p', eventsRoot: '/p/events', files, now: () => 0, out: (s) => void out.push(s), err: (s) => void err.push(s) }
  const deps: FilmDeps = {
    page: (story, o) => { pages.push({ story, captions: o.captions }); return '<html>' },
    video: async () => video,
    tokens: async () => tokens,
    cuts: () => (args.includes('/p/long.html') ? ['a very long line'] : []),
  }
  const code = await FilmCommand.run(args, env, deps)
  return { code, files, pages, out: out.join('\n'), err: err.join('\n') }
}

describe('film', () => {
  test('writes the page and says how many captions come from prompts', async () => {
    const r = await run(['shop'])
    expect(r.code).toBe(0)
    expect(await r.files.read(PAGE)).toBe('<html>')
    expect(r.out).toContain('This film shows 1 text taken from your prompts')
    expect(JSON.stringify(r.pages[0]!.story)).toContain('wrong colour')
  })

  test('--captions off leaves the words out', async () => {
    const r = await run(['shop', '--captions', 'off'])
    expect(r.out).not.toContain('taken from your prompts')
    expect(JSON.stringify(r.pages)).not.toContain('wrong colour')
    expect(r.pages[0]!.captions).toBe(false)
  })

  test('a saved story: the count is shown, and --captions off hides typed text everywhere', async () => {
    expect((await run(['--story', '/p/saved.json'], [])).out).toContain('shows 3 texts taken from your prompts')
    const r = await run(['--story', '/p/saved.json', '--captions', 'off'], [])
    const text = JSON.stringify(r.pages[0]!.story)
    expect(text).not.toContain('add a cart')
    expect(text).not.toContain('fix the mail')
    expect(text).toContain('"Goal 1"')
    expect(text).toContain('"Goal 2"')
    expect(text).toContain('"main"')
    expect(r.out).toContain('Took your prompt text out of: covers, scenes[0].columns[0].label')
  })

  test('a typed text that was edited and still shares words is named', async () => {
    const r = await run(['--story', '/p/edited.json', '--captions', 'off'], [])
    expect(r.out).toContain('Took your prompt text out of: scenes[0].columns[1].label.')
    expect(r.out).toContain('Shares words with your prompts and stays: scenes[0].columns[0].label.')
  })

  test('a story that lists no typed texts says that nothing could be taken out', async () => {
    const r = await run(['--story', '/p/own.json', '--captions', 'off'], [])
    expect(r.out).toContain('does not list which texts came from your prompts (logText), so nothing could be taken out')
    expect((await run(['shop', '--captions', 'off'])).out).not.toContain('logText')
  })

  test('a story changed by hand is played, with a warning when its numbers disagree', async () => {
    const r = await run(['--story', '/p/odd.json'], [])
    expect(r.code).toBe(0)
    expect(r.out).toContain('does not agree with itself: scenes[0].figure.value says "9", but scenes[0].amount is 4')
  })

  test('goals named after prompts have a number on the film and their words in the output only', async () => {
    const goal = (name: string, reached: number): TokenEfficiency['project'] => ({ ...TOKENS.project, name, tally: { ...TOKENS.project.tally, reached } })
    const r = await run(['shop', '--about', 'tokens'], detour(), { ok: true }, { ...TOKENS, tasks: { total: 9, measured: 9 }, project: goal('p', 9), goals: [goal('pour the tea first', 5), goal('wash the cups', 4)] })
    expect(r.out).toContain('Goal 1: pour the tea first')
    expect(r.out).toContain('--init')
    expect(JSON.stringify(r.pages[0]!.story.scenes)).not.toContain('tea')
    expect(r.out).not.toContain('taken from your prompts')
  })

  test('says where the page is, how to open it, and which text is cut', async () => {
    const r = await run(['shop', '--out', 'x/film.html'])
    expect(r.out).toContain(`wrote ${process.cwd()}/x/film.html`)
    expect(r.out).toContain('Open it in a browser.')
    expect((await run(['shop', '--out', '/p/long.html'])).out).toContain('cuts it short: "a very long line"')
  })

  test('too little for one film names what would work', async () => {
    const r = await run(['shop', '--about', 'detours'], [...new StoryFixture().ask('build').work(3).ask('no, wrong', 'correction').events, ...mistakes().map((e) => ({ ...e, session_id: 's9', id: `s9:${e.id}` }))])
    expect(r.err).toContain('Too little to tell in shop')
    expect(r.err).toContain('There is enough for --about mistakes.')
  })

  test('no detours: mistakes instead, and it says so; not when detours were asked for', async () => {
    const r = await run(['shop'], mistakes())
    expect(r.out).toContain('about repeated mistakes instead')
    expect(r.pages[0]!.story.title).toContain('mistakes')
    expect((await run(['shop', '--about', 'detours'], mistakes())).code).toBe(1)
    const none = await run(['shop'], new StoryFixture().ask('a').work(3).events)
    expect([none.code, none.pages.length]).toEqual([1, 0])
    expect(none.err).toContain('nothing else to film')
  })

  test('--init writes the story once and makes no page', async () => {
    const r = await run(['shop', '--init', '/p/new.json'])
    expect(JSON.parse((await r.files.read('/p/new.json'))!).source).toBe('logs')
    expect(r.pages).toEqual([])
    expect(r.out).toContain('npx tracemill@beta film --story /p/new.json')
    const again = await run(['shop', '--init', '/p/own.json'])
    expect(again.code).toBe(1)
    expect(JSON.parse((await again.files.read('/p/own.json'))!).title).toBe('Tea')
  })

  test('--story plays a file about anything; a wrong one is one sentence', async () => {
    const r = await run(['--story', '/p/own.json'], [])
    expect(r.out).toContain('/p/viewer/own-film.html')
    const bad = await run(['--story', '/p/none.json'], [])
    expect([bad.code, bad.err]).toEqual([1, 'There is no story file at /p/none.json.'])
  })

  test('--demo is sample data', async () => {
    const r = await run(['--demo'], [])
    expect(r.code).toBe(0)
    expect(r.pages[0]!.story.source).toBe('sample')
    expect(r.out).toContain('all made up')
  })

  test('--video, --gif and what is missing', async () => {
    expect((await run(['shop', '--gif'])).out).toContain('wrote /p/viewer/shop-film.gif')
    const r = await run(['shop', '--video', '/p/a.mp4'], detour(), { ok: false, reason: 'ffmpeg was not found.' })
    expect(r.code).toBe(1)
    expect(r.err).toContain('ffmpeg was not found. The page has its own "Save video" button')
    expect(await r.files.read(PAGE)).toBe('<html>')
  })

  test('--since and --until are whole days', async () => {
    expect((await run(['shop', '--since', '2026-12-05', '--until', '2026-12-05'])).code).toBe(0)
    expect((await run(['shop', '--since', '2026-12-06'])).err).toContain('no events in that period')
  })

  test.each([
    [[], 'Give a project'], [['shop', '--demo'], 'only one of'], [['a', 'b'], 'one project'], [['shop', '--about', 'x'], '--about is one of'],
    [['shop', '--since', '2026-02-31'], 'needs a date'], [['shop', '--out', 'a.json'], 'ends in .html'], [['shop', '--color'], 'does not know --color'],
    [['shop', '--out'], 'needs a value'], [['shop', '--captions', 'no'], 'on or off'], [['--story', 'a.json', '--init', 'b.json'], 'edit the file'], [['shop', '--init', 'a.json', '--gif'], 'only writes the story'],
  ])('%j is refused', async (args, message) => {
    const r = await run(args as string[])
    expect(r.code).toBe(2)
    expect(r.err).toContain(message as string)
  })

  test('an unknown project names the known ones', async () => expect((await run(['nope'])).err).toContain('Projects here: shop'))
})
