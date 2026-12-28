import { expect, test } from 'bun:test'

import { item, memory, StubHasher, StubRunner } from './fixtures'
import { LockedList } from './locked-list'
import { McpDoor } from './mcp-door'

test('a scripted session; approve is not offered', async () => {
  const list = new LockedList({ files: memory(), pipelineDir: '/pipe', project: 'app', folder: '/p', hasher: new StubHasher(), now: () => 1, run: new StubRunner().run })
  await list.draft({ items: [item('a')] })
  await list.approve((await list.proposal()).listHash)
  const door = new McpDoor(list)
  const say = async (m: unknown) => {
    const out = await door.handle(typeof m === 'string' ? m : JSON.stringify(m))
    return out === null ? null : JSON.parse(out)
  }
  const call = async (name: string, args: unknown = {}) => (await say({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } })).result

  expect((await say({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} } })
  expect((await say({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).result.protocolVersion).toBe('2025-11-25')
  expect(await say({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
  expect((await say({ jsonrpc: '2.0', id: 3, method: 'ping' })).result).toEqual({})
  const tools = (await say({ jsonrpc: '2.0', id: 4, method: 'tools/list' })).result.tools.map((t: { name: string }) => t.name)
  expect(tools).toEqual(['list_next', 'list_submit', 'list_status', 'list_add', 'list_block', 'list_finish'])

  expect(JSON.parse((await call('list_next')).content[0].text)).toMatchObject({ item: { id: 'a' } })
  expect(JSON.parse((await call('list_submit', { item: 'a' })).content[0].text)).toMatchObject({ passed: true })
  expect(JSON.parse((await call('list_finish')).content[0].text)).toMatchObject({ complete: true })
  expect((await call('list_submit', { item: 'a' })).isError).toBe(true)
  expect(JSON.parse((await call('list_add', { item: item('b') })).content[0].text)).toMatchObject({ ok: true })
  expect(JSON.parse((await call('list_block', { item: 'b', reason: 'r' })).content[0].text)).toMatchObject({ ok: true })
  expect(JSON.parse((await call('list_status')).content[0].text).complete).toBe(false)

  expect((await say({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_approve' } })).error.code).toBe(-32602)
  expect((await say({ jsonrpc: '2.0', id: 6, method: 'server/discover' })).error.code).toBe(-32601)
  expect((await say('{nope')).error.code).toBe(-32700)
  expect((await say('[1]')).error.code).toBe(-32600)
  expect(await say({ jsonrpc: '2.0', method: 'notifications/other' })).toBeNull()
})

test('serve answers one line per request, also when chunks cut lines', async () => {
  const list = new LockedList({ files: memory(), pipelineDir: '/pipe', project: 'app', folder: '/p', hasher: new StubHasher(), now: () => 1, run: new StubRunner().run })
  const out: string[] = []
  async function* input() {
    yield '{"jsonrpc":"2.0","id":1,"meth'
    yield 'od":"ping"}\n\n{"jsonrpc":"2.0","id":2,"method":"ping"}'
  }
  await new McpDoor(list).serve(input(), (s) => out.push(s))
  expect(out.map((s) => JSON.parse(s).id)).toEqual([1, 2])
  expect(out.every((s) => s.endsWith('\n'))).toBe(true)
})

test('the check is given as it is, hidden characters in titles are written out, bad calls are refused', async () => {
  const list = new LockedList({ files: memory(), pipelineDir: '/pipe', project: 'app', folder: '/p', hasher: new StubHasher(), now: () => 1, run: new StubRunner().run })
  await list.draft({ items: [item('a', { title: 'ti\u202Etle\u001b', check: 'test "x" != \u202E' })] })
  await list.approve((await list.proposal()).listHash)
  const door = new McpDoor(list)
  const call = async (name: string, args?: unknown) => JSON.parse((await door.handle(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })))!)

  for (const bad of [42, 'a', [], null]) expect((await call('list_next', bad)).error.code).toBe(-32602)
  const next = (await call('list_next')).result.content[0].text as string
  expect(next).not.toContain('\u202E')
  expect(JSON.parse(next).item).toMatchObject({ check: 'test "x" != \u202E', title: 'ti\\u{202e}tle\\u{1b}' })
  for (const reason of ['', '  ']) expect((await call('list_block', { item: 'a', reason })).result.isError).toBe(true)
  await call('list_block', { item: 'a', reason: 'why\u200B' })
  expect(JSON.parse((await call('list_status')).result.content[0].text).items[0]).toMatchObject({ state: 'blocked', reason: 'why\\u{200b}' })
})
