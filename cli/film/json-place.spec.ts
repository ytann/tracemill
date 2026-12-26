import { expect, test } from 'bun:test'

import { JsonPlace } from './json-place'

test.each([
  ['{\n  "v": 1\n  "title": "x"\n}', 'line 3, column 3: a comma or a } is missing'],
  ['{\n  "v": 1,\n}', 'line 2, column 9: there is a comma too many before the }'],
  ['{"a": [1, 2', 'line 1, column 12: the file ends too early, a ] is missing'],
  ["{'a': 1}", 'line 1, column 2: a field name in "double quotes" is expected'],
  ['{"a" 1}', 'line 1, column 6: a colon is missing'],
  ['{"a": \'x\'}', 'line 1, column 7: text needs straight "double quotes"'],
  ['{"a": "x\n"}', 'line 1, column 7: this text has no closing quote'],
  ['{"a": 01}', 'line 1, column 7: a value is expected'],
  ['', 'line 1, column 1: the file ends too early'],
  ['{} x', 'line 1, column 4: nothing should come after'],
])('%j', (text, message) => {
  expect(() => JSON.parse(text)).toThrow()
  expect(JsonPlace.problem(text)).toContain(message)
})

test('JSON is left alone', () => {
  for (const v of [{ a: [1, -2.5e3, true, null, 'x\n"\\ü'], b: {} }, [], 'x', 0]) expect(JsonPlace.problem(JSON.stringify(v, null, 2))).toBeNull()
})
