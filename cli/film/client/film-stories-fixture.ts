import type { FilmStory, FilmScene, PathRow, PathScene } from '../film-story'

/** Made-up stories that cover the film's extremes. No real log is used. */
export class FilmStories {
  static readonly LONG = 'Supercalifragilisticexpialidociousnesses'

  static context(n = 60, drop = 0.55): number[] {
    let v = 40_000
    return Array.from({ length: n }, (_, i) => (v = i === Math.round(n * drop) ? v * 0.3 : v + 900 + (i * 37 % 700)))
  }

  static row(minutes: number, more: Partial<PathRow> = {}): PathRow {
    return { label: 'Dec 3', minutes, context: FilmStories.context(), from: 0.3, to: 0.7, ...more }
  }

  static path(rows: PathRow[], more: Partial<PathScene> = {}): PathScene {
    return { kind: 'path', heading: 'What happened', rows, ...more }
  }

  static story(scenes: FilmScene[], more: Partial<FilmStory> = {}): FilmStory {
    return { v: 1, title: 'A made-up film', source: 'own', covers: 'Made up for a test', scenes, ...more }
  }

  static all(): Record<string, FilmStory> {
    const { row, path, story, LONG } = FilmStories
    const sixty = Array.from({ length: 60 }, (_, i) => row(3 + i * 7 % 40, { from: 0.05 + i % 9 * 0.06, to: 0.4 + i % 11 * 0.05, caption: `Detour ${i}`, label: `Dec ${i % 30 + 1}` }))
    return {
      full: story([
        path([row(48, { marker: { text: 'Use the new parser', when: 'before' }, caption: 'Old parser changed instead' }), row(17, { marker: { text: 'Check added', when: 'after' } }), row(26)], { hold: 1.7 }),
        { kind: 'count', heading: 'Found', total: 14, sizes: [48, 17, 26, 3], hold: 1.3 },
        { kind: 'grid', heading: 'Time lost', amount: { low: 60, high: 94 }, noun: 'minutes', hold: 1.7 },
        { kind: 'split', heading: 'Tokens', hold: 1.3, parts: [{ label: 're-read', percent: 95, tone: 'neutral' }, { label: 'cache write', percent: 3, tone: 'accent' }, { label: 'output', percent: 2, tone: 'bad' }] },
        { kind: 'columns', heading: 'Cost', hold: 1.8, unit: '1 dot = $1', columns: [{ label: 'a', amount: { low: 10, high: 15 }, text: '$10–15' }, { label: 'b', amount: { low: 30, high: 45 }, text: '$30–45' }, { label: 'c', amount: { low: 90, high: 160 }, text: '$90–160' }] },
        { kind: 'field', heading: 'Out of it all', part: { low: 94 }, whole: 2400, noun: 'minutes', hold: 1.4 },
      ]),
      one: story([path([row(14, { caption: 'Wrong file' })]), { kind: 'count', heading: 'Found', total: 1, sizes: [14] }, { kind: 'field', heading: 'Of all', part: { low: 14 }, whole: 300, noun: 'minutes' }], { source: 'sample' }),
      zero: story([path([]), { kind: 'count', heading: 'Found', total: 0, sizes: [] }, { kind: 'grid', heading: 'Lost', amount: { low: 0 }, noun: 'minutes' }, { kind: 'split', heading: 'Tokens', parts: [] }, { kind: 'columns', heading: 'Cost', columns: [] }, { kind: 'field', heading: 'Of all', part: { low: 0 }, whole: 0, noun: 'minutes' }]),
      empty: story([]),
      sixty: story([path(sixty), { kind: 'count', heading: 'Found', total: 60, sizes: sixty.map((r) => r.minutes) }, { kind: 'grid', heading: 'Lost', amount: { low: 1281 }, noun: 'minutes' }]),
      fiveHours: story([path([row(300, { from: 0.2, to: 0.8 }), row(320, { from: 0.1, to: 0.3 }), row(290)]), { kind: 'count', heading: 'Found', total: 3, sizes: [300, 320, 290] }, { kind: 'field', heading: 'Of all', part: { low: 910 }, whole: 60_000, noun: 'minutes' }]),
      longWords: story([
        path([row(20, { caption: `${LONG} ${LONG}`, label: LONG, marker: { text: LONG, when: 'before' } }), row(9, { from: 0, to: 1, caption: LONG, label: LONG, marker: { text: LONG + LONG, when: 'after' } }), row(12, { from: 0.4, to: 0.4, caption: LONG, marker: { text: LONG, when: 'before' } })], { heading: `${LONG} ${LONG}`, unit: LONG + LONG }),
        { kind: 'count', heading: LONG + LONG, total: 8, sizes: [20, 9, 12], figure: { value: LONG, sub: LONG + LONG } },
        { kind: 'split', heading: LONG, parts: [{ label: LONG, percent: 40, tone: 'good' }, { label: LONG, percent: 35, tone: 'bad' }, { label: LONG, percent: 25, tone: 'accent' }] },
        { kind: 'columns', heading: LONG, columns: [3, 13, 23, 33, 43].map((low) => ({ label: LONG, amount: { low }, text: LONG })) },
      ]),
      noContext: story([path([row(20, { context: [] }), row(9, { context: [] }), row(12, { context: [] })]), { kind: 'grid', heading: 'Lost', amount: { low: 20, high: 41 }, noun: 'minutes' }]),
      noPath: story([
        { kind: 'grid', heading: 'Used', amount: { low: 37e6, high: 72e6 }, noun: 'tokens' },
        { kind: 'split', heading: 'Where', parts: [30, 25.4, 20, 14.4, 10, 0.2].map((percent, i) => ({ label: `part ${i}`, percent, tone: 'good' as const })) },
        { kind: 'field', heading: 'Of all', part: { low: 3 }, whole: 5e6, noun: 'tokens' },
      ]),
      twice: story([{ kind: 'count', heading: 'Found', total: 12, sizes: [3, 30, 8] }, path([row(20)]), path([row(8), row(9)], { opening: { leave: { heading: 'Again' } }, figure: { value: '17 min', sub: 'in all' } }), { kind: 'grid', heading: 'Lost', amount: { low: 5 }, noun: 'minutes', hold: 0 }]),
      earlyDrop: story([path([row(48, { context: FilmStories.context(60, 0.2), from: 0.45, to: 0.8, caption: 'Wrong file' }), row(12)])], { source: 'logs' }),
      drops: story([path([row(30, { context: [90_000, 20_000, 80_000, 15_000, 60_000, 70_000, 9_000, 30_000, 40_000], from: 0.6, to: 0.9, marker: { text: 'Keep the tests', when: 'before' } })], { opening: { leave: { heading: 'Off' }, drop: { heading: 'The context was cut to a short summary' } } })], { source: 'logs' }),
      afterNote: story([path([row(25, { from: 0.5, to: 0.95, marker: { text: 'Never change the schema by hand again', when: 'after' }, caption: 'Schema changed by hand' })])]),
      brief: story([path([row(2), row(2, { from: 0.1, to: 0.9 }), row(1), row(3)]), { kind: 'count', heading: 'Found', total: 4, sizes: [2, 2, 1, 3] }]),
      cups: story([
        { kind: 'columns', heading: 'What the output led to', noun: 'cups', columns: ([[1, 'of green tea at home'], [6, 'of coffee at work'], [3, 'of water in between'], [2, 'of juice on Sunday']] as const).map(([low, label]) => ({ label, amount: { low }, text: `${low}` })) },
        { kind: 'field', heading: 'Of the week', part: { low: 12, high: 20 }, whole: 90, noun: 'cups' },
      ]),
    }
  }
}
