import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { NodeFileStore } from '../node-file-store'
import { TokenGoalStore } from './token-goal-store'

let dir = ''
let path = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tm-goals-')); path = TokenGoalStore.pathFor(dir, 'my app/../x') })
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const store = (): TokenGoalStore => new TokenGoalStore(new NodeFileStore(), path)

test('the file stays in its folder, is for its owner only, and leaves no temporary file', async () => {
  await store().leaveOut('s/T-1')
  expect(path.startsWith(`${dir}/token-goals/`) && !path.slice(dir.length + 13).includes('/')).toBe(true)
  expect(statSync(path).mode & 0o777).toBe(0o600)
  expect(readdirSync(join(dir, 'token-goals')).length).toBe(1)
})

test('the last word on a task counts, and a task is in one goal at most', async () => {
  expect(await store().load()).toEqual({ goals: [], aside: [], keep: [] })
  await store().leaveOut('s/T-1')
  await store().putBack('s/T-1')
  expect(await store().load()).toEqual({ goals: [], aside: [], keep: ['s/T-1'] })
  await store().name('Search', ['s/T-1', 's/T-2'])
  await store().name('Themes', ['s/T-2'])
  expect((await store().load()).goals).toEqual([{ name: 'Search', taskIds: ['s/T-1'] }, { name: 'Themes', taskIds: ['s/T-2'] }])
  await store().leaveOut('s/T-2')
  expect(await store().load()).toEqual({ goals: [{ name: 'Search', taskIds: ['s/T-1'] }], aside: ['s/T-2'], keep: ['s/T-1'] })
  await store().name('Search', ['s/T-2'])
  expect(await store().load()).toEqual({ goals: [{ name: 'Search', taskIds: ['s/T-2'] }], aside: [], keep: ['s/T-1'] })
})

test('a file that is not right is refused and never written over', async () => {
  mkdirSync(join(dir, 'token-goals'))
  for (const text of ['{', '[]', '{"version":2}', '{"version":1,"goals":[{"name":1,"taskIds":[]}],"aside":[],"keep":[]}', '{"version":1,"goals":[],"aside":[3],"keep":[]}']) {
    writeFileSync(path, text)
    await expect(store().load()).rejects.toThrow('nothing was changed')
    await expect(store().putBack('s/T-1')).rejects.toThrow('is not valid')
    expect(readFileSync(path, 'utf8')).toBe(text)
  }
})

test('a task put back needs no pin when the rule keeps it, and a named goal can be taken back', async () => {
  await store().leaveOut('s/T-1')
  await store().putBack('s/T-1', false)
  await store().name('Search', ['s/T-2'])
  expect(await store().unname('other')).toBe(false)
  expect(await store().unname('SEARCH')).toBe(true)
  expect(await store().load()).toEqual({ goals: [], aside: [], keep: [] })
})
