import { expect, test } from 'bun:test'

import { item, memory, StubHasher, StubRunner } from './fixtures'
import type { Item } from './list-types'
import { LockedList } from './locked-list'

async function setup(items: Item[] = [item('a'), item('b', { needs: ['a'] }), item('c', { needs: ['b'] })]) {
  const files = memory()
  const hasher = new StubHasher()
  const runner = new StubRunner()
  const clock = { now: 1000 }
  const list = new LockedList({ files, pipelineDir: '/pipe', project: 'app', folder: '/p', hasher, now: () => clock.now, run: runner.run })
  await list.draft({ items })
  const approve = async () => list.approve((await list.proposal()).listHash)
  await approve()
  const prove = async (id: string) => {
    expect(await list.next('me')).toMatchObject({ ok: true, item: { id } })
    return list.submit(id)
  }
  const states = async () => (await list.status()).items.map((i) => i.state)
  return { files, hasher, runner, clock, list, approve, prove, states }
}

test('a full run is complete, and a change of the project ends that', async () => {
  const s = await setup()
  for (const id of ['a', 'b', 'c']) expect(await s.prove(id)).toMatchObject({ ok: true, passed: true, state: 'proven' })
  expect((await s.list.status()).complete).toBe(false)
  expect(await s.list.finish()).toMatchObject({ ok: true, moved: false, complete: true })
  s.hasher.change('other.ts', '1')
  expect((await s.list.status()).complete).toBe(false)
})

test('a changed file makes its item stale, and everything that needs it', async () => {
  const s = await setup()
  for (const id of ['a', 'b', 'c']) await s.prove(id)
  s.hasher.change('a.ts', '1')
  expect(await s.states()).toEqual(['stale', 'stale', 'stale'])
})

test('only a reserved item can be submitted', async () => {
  const s = await setup()
  expect(await s.list.submit('a')).toMatchObject({ ok: false })
  expect(s.runner.ran).toEqual([])
})

test('a check that fails then passes on one version is unsteady', async () => {
  const s = await setup([item('a')])
  s.runner.failing.add('check a')
  expect(await s.prove('a')).toMatchObject({ passed: false, state: 'open' })
  s.runner.failing.clear()
  expect(await s.prove('a')).toMatchObject({ passed: true, state: 'open', unsteady: true })
})

test('a reservation runs out', async () => {
  const s = await setup([item('a')])
  await s.list.next('one')
  expect(await s.list.next('two')).toMatchObject({ ok: false })
  s.clock.now = 0
  expect(await s.states()).toEqual(['reserved'])
  s.clock.now = 1000 + 30 * 60_000
  expect(await s.list.next('two')).toMatchObject({ ok: true, item: { id: 'a' } })
})

test('after a check file changed, nothing is run until the user approves again', async () => {
  const s = await setup([item('a', { checkFiles: ['a.spec.ts'] })])
  await s.list.next('me')
  s.hasher.change('a.spec.ts', 'weaker')
  expect(await s.list.submit('a')).toMatchObject({ ok: false })
  expect(await s.list.finish()).toMatchObject({ ok: false })
  expect(s.runner.ran).toEqual([])
  await s.approve()
  expect(await s.list.submit('a')).toMatchObject({ ok: true, passed: true })
})

test('an approval is for what was shown', async () => {
  const s = await setup([item('a')])
  const shown = (await s.list.proposal()).listHash
  await s.list.add(item('b'))
  expect(await s.list.approve(shown)).toMatchObject({ ok: false })
})

test('an added item is not run until approved, and finish waits', async () => {
  const s = await setup([item('a')])
  await s.prove('a')
  expect(await s.list.add(item('z'))).toMatchObject({ ok: true })
  expect(await s.list.next('me')).toMatchObject({ ok: false })
  expect(await s.list.finish()).toMatchObject({ ok: false })
  await s.approve()
  expect(await s.list.next('me')).toMatchObject({ ok: true, item: { id: 'z' } })
})

test('a locked list cannot be drafted again, and a bad draft is refused', async () => {
  const s = await setup([item('a')])
  expect(await s.list.draft({ items: [item('b')] })).toMatchObject({ ok: false })
  const fresh = new LockedList({ files: memory(), pipelineDir: '/pipe', project: 'x', folder: '/p', hasher: s.hasher, now: () => 1, run: s.runner.run })
  for (const bad of [[item('a', { needs: ['b'] }), item('b', { needs: ['a'] })], [item('a', { needs: ['q'] })], [item('a'), item('a')], [item('A!')], [item('a', { files: ['../x'] })]]) {
    expect(await fresh.draft({ items: bad })).toMatchObject({ ok: false })
  }
})

test('a check that changes the project is reported and no final run is written', async () => {
  const s = await setup([item('a')])
  await s.prove('a')
  s.runner.during = () => s.hasher.change('made.txt', '1')
  expect(await s.list.finish()).toMatchObject({ ok: true, moved: true, complete: false })
  expect(await s.files.read('/pipe/lists/app.jsonl')).not.toContain('final_run')
})

test('another folder is not accepted', async () => {
  const s = await setup([item('a')])
  const other = new LockedList({ files: s.files, pipelineDir: '/pipe', project: 'app', folder: '/elsewhere', hasher: s.hasher, now: () => 1, run: s.runner.run })
  await expect(other.status()).rejects.toThrow('folder')
})

test('block, give back and assume', async () => {
  const s = await setup([item('a'), item('b')])
  await s.list.next('me')
  expect(await s.list.giveBack('a')).toMatchObject({ ok: true })
  expect(await s.list.block('b', 'no key')).toMatchObject({ ok: true })
  expect(await s.list.assume('b', 'fine')).toMatchObject({ ok: true })
  expect(await s.states()).toEqual(['open', 'assumed'])
})

test('a blocked item can be opened again; nothing else can', async () => {
  const s = await setup()
  expect(await s.list.unblock('a')).toMatchObject({ ok: false })
  await s.list.block('a', 'waits for a key')
  expect(await s.list.unblock('a')).toEqual({ ok: true })
  expect(await s.states()).toEqual(['open', 'open', 'open'])
})

test('a changed check proves nothing until the user approves it and it has run', async () => {
  const s = await setup([item('a')])
  await s.prove('a')
  await s.list.finish()
  expect((await s.list.status()).complete).toBe(true)
  expect(await s.list.changeCheck('a', 'true')).toEqual({ ok: true })
  expect(await s.states()).toEqual(['stale'])
  expect(await s.list.next('me')).toMatchObject({ ok: false })
  expect(await s.list.finish()).toMatchObject({ ok: false })
  await s.approve()
  expect((await s.list.status()).complete).toBe(false)
  await s.prove('a')
  expect(await s.list.finish()).toMatchObject({ complete: true })
})

const ran = async (s: Awaited<ReturnType<typeof setup>>) => ((await s.files.read('/pipe/lists/app.jsonl')) ?? '').split('\n').filter((l) => l.includes('"check_ran"')).length

test('a result does not count when the item changed hands or its check changed while it ran', async () => {
  const meanwhile: ((s: Awaited<ReturnType<typeof setup>>) => Promise<void>)[] = [
    async (s) => { await s.list.giveBack('a'); await s.list.next('other') },
    async (s) => { s.clock.now += 31 * 60_000; await s.list.next('me') },
    async (s) => { s.clock.now += 31 * 60_000 },
    async (s) => { await s.list.changeCheck('a', 'strict') },
    async (s) => { await s.list.changeCheck('a', 'strict'); await s.approve() },
  ]
  for (const change of meanwhile) {
    const s = await setup([item('a')])
    await s.list.next('me')
    let release = () => {}
    const slow = new Promise<void>((r) => { release = r })
    const late = new LockedList({ files: s.files, pipelineDir: '/pipe', project: 'app', folder: '/p', hasher: s.hasher, now: () => s.clock.now, run: async (c) => { await slow; return s.runner.run(c) } })
    const answer = late.submit('a')
    await Bun.sleep(5)
    await change(s)
    release()
    expect(await answer).toMatchObject({ ok: false, why: expect.stringContaining('does not count') })
    expect(await ran(s)).toBe(0)
    expect(await s.states()).not.toContain('proven')
  }
})

test('of two submits at once only the first result counts', async () => {
  const s = await setup([item('a')])
  await s.list.next('me')
  // one at a time in the record, as the file lock does it
  let last: Promise<unknown> = Promise.resolve()
  const lock = <T>(_: string, work: () => Promise<T>): Promise<T> => {
    const next = last.then(work)
    last = next.catch(() => {})
    return next
  }
  const locked = new LockedList({ files: s.files, pipelineDir: '/pipe', project: 'app', folder: '/p', hasher: s.hasher, now: () => s.clock.now, run: s.runner.run, lock })
  const both = await Promise.all([locked.submit('a'), locked.submit('a')])
  expect(both.map((r) => r.ok)).toEqual([true, false])
  expect(await ran(s)).toBe(1)
  expect((await s.list.status()).items[0]).toMatchObject({ state: 'proven', unsteady: false })
})

test('finish stops at the first check that changes the project, even when a later one would put it back', async () => {
  const s = await setup([item('a'), item('b')])
  await s.prove('a')
  await s.prove('b')
  s.runner.ran.length = 0
  s.runner.during = () => { s.hasher.version = s.hasher.version === 'h1' ? 'h2' : 'h1' }
  expect(await s.list.finish()).toMatchObject({ ok: true, moved: true, complete: false, blocking: [{ item: '(list)', why: 'the project changed while the check of a ran' }] })
  expect(s.runner.ran).toEqual(['check a'])
})

test('no final run is written when the list changed while the checks ran', async () => {
  const changes = [
    (l: LockedList) => l.add(item('z')),
    (l: LockedList) => l.changeCheck('a', 'strict'),
    async (l: LockedList) => { await l.changeCheck('a', 'strict'); await l.approve((await l.proposal()).listHash) },
  ]
  for (const change of changes) {
    const s = await setup([item('a')])
    await s.prove('a')
    const during = new LockedList({ files: s.files, pipelineDir: '/pipe', project: 'app', folder: '/p', hasher: s.hasher, now: () => s.clock.now, run: async (c) => { await change(s.list); return s.runner.run(c) } })
    expect(await during.finish()).toMatchObject({ ok: true, moved: false, complete: false, blocking: [{ item: '(list)', why: 'the list changed while the checks ran' }] })
    expect(await s.files.read('/pipe/lists/app.jsonl')).not.toContain('final_run')
  }
})

test('a draft from another folder is refused and changes nothing', async () => {
  const files = memory()
  const at = (folder: string) => new LockedList({ files, pipelineDir: '/pipe', project: 'app', folder, hasher: new StubHasher(), now: () => 1 })
  await at('/one').draft({ items: [item('a')] })
  const before = await files.read('/pipe/lists/app.jsonl')
  await expect(at('/two').draft({ items: [item('b')] })).rejects.toThrow('This list is for another folder: /one')
  expect(await files.read('/pipe/lists/app.jsonl')).toBe(before)
})

test('draft and add refuse a path that cannot be hashed, with the item id', async () => {
  class Picky extends StubHasher {
    override files(paths: string[]): string {
      if (paths.includes('bad')) throw new Error('Path is outside folder: bad')
      return super.files(paths)
    }
  }
  const list = new LockedList({ files: memory(), pipelineDir: '/pipe', project: 'app', folder: '/p', hasher: new Picky(), now: () => 1 })
  for (const more of [{ files: ['bad'] }, { checkFiles: ['bad'] }]) {
    expect(await list.draft({ items: [item('a', more)] })).toEqual({ ok: false, why: 'a: Path is outside folder: bad' })
  }
  await list.draft({ items: [item('a')] })
  expect(await list.add(item('b', { checkFiles: ['bad'] }))).toEqual({ ok: false, why: 'b: Path is outside folder: bad' })
})

test('a changed check puts an assumed item back to open, without its note', async () => {
  const s = await setup([item('a')])
  await s.list.assume('a', 'trust me')
  await s.list.finish()
  expect((await s.list.status()).complete).toBe(true)
  await s.list.changeCheck('a', 'new')
  const status = await s.list.status()
  expect(status.complete).toBe(false)
  expect(status.items[0]).toMatchObject({ state: 'open', approved: false, note: null })
})
