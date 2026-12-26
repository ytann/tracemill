import { expect, test } from 'bun:test'

import type { ProcessEvent, PromptTag } from '../../hooks/process/event'
import { MadeUpHistory } from './history.fixture'
import { PromptReader } from './prompt-reader'

const prompt = (tag: PromptTag, intent: string): ProcessEvent => new MadeUpHistory().ask(intent, { prompt_tag: tag }).events[0]!

test('a correction turns work down only when it says so', () => {
  for (const t of ["no, that's wrong", 'that is not what i asked for', 'I hate the boxes', 'undo that', 'use a list instead', 'the sound is way too loud', "it's still not working"]) expect(PromptReader.rejects(prompt('correction', t)), t).toBe(true)
  for (const t of ["don't stop when the limit is near", 'why does it take so long', "yes, fix it, don't commit yet", 'two more things, it should not block', 'no problem, stop there', 'fix the label and render a video instead',
    "changed my mind, let's do lists instead", "actually let's make it a page"]) expect(PromptReader.rejects(prompt('correction', t)), t).toBe(false)
  expect(PromptReader.rejects(prompt('new_request', 'that is wrong'))).toBe(false)
})

test('an approval speaks for the result only when it judges it', () => {
  const says = (t: string): string | null => PromptReader.accepts(prompt('approval', t))
  expect(['yes it looks good', 'approved, save it', 'yes, commit and push'].map(says)).toEqual(['said', 'said', 'said'])
  expect(['yes', 'ok, thanks!'].map(says)).toEqual(['yes', 'yes'])
  expect(['go', 'continue', 'yes, add the second one'].map(says)).toEqual([null, null, null])
})

test('what a program wrote is not the person speaking', () => {
  expect(PromptReader.isPerson(prompt('new_request', '<task-notification> done'))).toBe(false)
  expect(PromptReader.isPerson(prompt('new_request', '<note-by-others/> The summarized conversation included text by others'))).toBe(false)
})
