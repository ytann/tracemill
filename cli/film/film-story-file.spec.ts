import { mkdtempSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test } from 'bun:test'

import { NodeFileStore } from '../node-file-store'
import type { FilmStory } from './film-story'
import { FilmStoryFile } from './film-story-file'

const dir = mkdtempSync(join(tmpdir(), 'tm-film-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const files = new NodeFileStore()
const STORY: FilmStory = { v: 1, title: 'T', source: 'own', covers: '', scenes: [{ kind: 'grid', heading: 'Cups', amount: { low: 9 }, noun: 'cups' }] }

test('writes for the owner only, reads back, and never overwrites', async () => {
  const path = join(dir, 'a.json')
  expect(await FilmStoryFile.create(files, path, STORY)).toBe(true)
  expect(statSync(path).mode & 0o777).toBe(0o600)
  expect(await FilmStoryFile.read(files, path)).toEqual({ ok: true, story: STORY })
  expect(await FilmStoryFile.create(files, path, { ...STORY, title: 'other' })).toBe(false)
  expect(await FilmStoryFile.read(files, path)).toEqual({ ok: true, story: STORY })
  mkdirSync(join(dir, 'folder'))
  expect(await FilmStoryFile.create(files, join(dir, 'folder'), STORY)).toBe(false)
})

test('missing, broken, wrong and unreadable files are one sentence', async () => {
  writeFileSync(join(dir, 'b.json'), '{ "v": 1,')
  writeFileSync(join(dir, 'c.json'), '{ "v": 1 }')
  const reason = async (name: string): Promise<string> => {
    const r = await FilmStoryFile.read(files, join(dir, name))
    return r.ok ? '' : r.reason
  }
  expect(await reason('none.json')).toContain('There is no story file')
  expect(await reason('b.json')).toContain('not valid JSON')
  expect(await reason('c.json')).toContain('title must be text')
  expect(await reason('.')).toContain('cannot be read')
})
