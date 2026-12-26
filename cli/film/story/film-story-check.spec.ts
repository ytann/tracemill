import { expect, test } from 'bun:test'

import { FilmStoryCheck } from './film-story-check'

const text = { heading: 'What happened' }
const row = { label: 'Dec 5', minutes: 9, context: [], from: 0.2, to: 0.7 }
const story = (scene: object, over: object = {}): unknown => ({ v: 1, title: 'T', source: 'own', covers: '', scenes: [{ ...text, ...scene }], ...over })

test.each([
  [{ kind: 'path', rows: [{ ...row, marker: { text: 'Rule', when: 'before' } }], opening: { start: text } }],
  [{ kind: 'path', rows: [{ ...row, marker: { text: '', when: 'after' } }] }],
  [{ kind: 'count', total: 5, sizes: [1, 2] }],
  [{ kind: 'grid', amount: { low: 1, high: 3 }, noun: 'minutes' }],
  [{ kind: 'split', parts: [{ label: 'a', percent: 100, tone: 'good' }] }],
  [{ kind: 'columns', columns: [{ label: 'a', amount: { low: 1 }, text: '$1' }] }],
  [{ kind: 'columns', noun: 'cups', columns: [{ label: 'a', amount: { low: 1 }, text: '1' }] }],
  [{ kind: 'count', total: 5, sizes: [1, 0, 2] }],
  [{ kind: 'field', part: { low: 1 }, whole: 9, noun: 'minutes' }],
])('%j can be played', (scene) => expect(FilmStoryCheck.problem(story(scene))).toBeNull())

test.each([
  [[], 'the story must be an object'],
  [story({}, { v: 2 }), 'v must be 1'],
  [story({}, { scenes: [] }), 'scenes must be a list'],
  [story({}, { colors: { good: 'url(x)' } }), 'colors.good'],
  [story({}, { source: 'x' }), 'source must be one of'],
  [story({ kind: 'pie' }), 'scenes[0].kind must be one of'],
  [story({ kind: 'path', rows: [{ ...row, from: 0.8 }] }), 'scenes[0].rows[0].from'],
  [story({ kind: 'path', rows: [{ ...row, minutes: '9' }] }), 'scenes[0].rows[0].minutes must be a number'],
  [story({ kind: 'path', rows: [row], opening: { begin: text } }), 'scenes[0].opening must be one of'],
  [story({ kind: 'count', total: 1, sizes: [1, 2] }), 'scenes[0].sizes has 2'],
  [story({ kind: 'grid', amount: { low: 0 }, noun: 'x' }), 'scenes[0].amount must be more than 0'],
  [story({ kind: 'grid', amount: { low: 5, high: 2 }, noun: 'x' }), 'scenes[0].amount.high'],
  [story({ kind: 'split', parts: [{ label: 'a', percent: 90, tone: 'good' }] }), 'they add up to 90'],
  [story({ kind: 'columns', columns: [{ amount: { low: 1 }, text: 'x' }] }), 'scenes[0].columns[0].label'],
  [story({ kind: 'field', part: { low: 9 }, whole: 3, noun: 'x' }), 'scenes[0].whole'],
  [story({ kind: 'grid', heading: ' ', amount: { low: 1 }, noun: 'x' }), 'scenes[0].heading'],
  [story({ kind: 'grid', headng: 'x', amount: { low: 1 }, noun: 'x' }), 'scenes[0] has a field "headng" that a film does not know, did you mean "heading"?'],
  [story({ kind: 'grid', amount: { low: 1, hi: 2 }, noun: 'x' }), 'did you mean "high"?'],
  [story({}, { peroid: '1 May' }), 'the story has a field "peroid" that a film does not know, did you mean "period"?'],
  [story({ kind: 'grid', amount: { low: 1 }, noun: 'x', soundtrack: 1 }), 'it can have: kind, heading'],
  [story({}, { period: 5 }), 'period must be text'],
  [story({}, { logText: 'x' }), 'logText must be a list'],
])('%j names the field', (value, message) => expect(FilmStoryCheck.problem(value)).toContain(message))
