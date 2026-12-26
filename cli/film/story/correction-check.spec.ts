import { describe, expect, test } from 'bun:test'

import { CorrectionCheck } from './correction-check'
import { StoryFixture } from './story-fixture'

describe('CorrectionCheck', () => {
  test.each([
    'no, the button goes on the left', 'you didn\'t use the saved colours', 'why did you change the test', 'that\'s not the page I meant',
    'the header looks completely wrong', 'I told you to keep the old name', 'revert this', 'the search does not work',
  ])('%s: the work was off', (text) => expect(CorrectionCheck.saysWrong(text)).toBe(true))

  test.each([
    'yes, fix it, don\'t commit yet', 'okay, let\'s stop here', 'what should we do instead of a table', 'no problem, go on',
    'one more thing: do not send mails to test users', 'why does the page need two columns',
    'make a page <pasted_content id="1">you didn\'t finish</pasted_content>',
  ])('%s: a next step', (text) => expect(CorrectionCheck.saysWrong(text)).toBe(false))

  test('only a prompt tagged as a correction, typed by a person, counts', () => {
    const [plain, tagged, machine] = new StoryFixture().ask('no, wrong').ask('no, wrong', 'correction').ask('<task-notification> you didn\'t', 'correction').events
    expect([plain!, tagged!, machine!].map((e) => CorrectionCheck.is(e))).toEqual([false, true, false])
  })
})
