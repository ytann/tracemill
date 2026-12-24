import { expect, mock, test } from 'claude-code/testing'

import { NoticeFile } from './process/notices/notice-file'

const FILE = '/home/u/.claude/pipeline/notices/app.json'
const CONFIG = '/home/u/.claude/pipeline/process-config.json'
const LINE = 'Tracemill: "Bash bun test failed" happened 3 more times since Monday.  /process-view'
const start = { cwd: '/work/app', surface: 'terminal', isInteractive: true } as const
const waiting = (): string => NoticeFile.text({ ...NoticeFile.empty(), pending: { kind: 'more', line: LINE, signature: 's', count: 5 } })

function world(on: any, files: Map<string, string>, toasts: string[]) {
  mock.clock(on)
  on('env.get', () => ({ value: '/home/u' }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('command.register', () => ({ value: { command: 'x' } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('fs.read', (_: unknown, e: { path: string }) => {
    const text = files.get(e.path)
    if (text === undefined) throw new Error('missing')
    return { value: text }
  })
  on('fs.write', (_: unknown, e: { path: string; text: string }) => { files.set(e.path, e.text); return { value: undefined } })
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }))
  on('ui.toast', (_: unknown, e: { text: string }) => { toasts.push(e.text); return { value: undefined } })
}

const lines = (toasts: string[]) => toasts.filter((t) => t === LINE)

test('the waiting line is shown once, on screen, and marked as shown', async ($, on) => {
  const toasts: string[] = []
  const files = new Map([[FILE, waiting()]])
  world(on, files, toasts)
  await $.session.start(start)
  await $.session.start(start)
  expect(lines(toasts).length).toBe(1)
  expect(NoticeFile.parse(files.get(FILE)!)!.shownAt).not.toBe(null)
})

test('warnings off: no line, and it stays waiting', async ($, on) => {
  const toasts: string[] = []
  const files = new Map([[FILE, waiting()], [CONFIG, '{"warnings":false}']])
  world(on, files, toasts)
  await $.session.start(start)
  expect(lines(toasts).length).toBe(0)
  expect(files.get(FILE)).toBe(waiting())
})

test('a session with no screen leaves the line for one that has', async ($, on) => {
  const toasts: string[] = []
  const files = new Map([[FILE, waiting()]])
  world(on, files, toasts)
  await $.session.start({ ...start, isInteractive: false })
  expect(lines(toasts).length).toBe(0)
  await $.session.start(start)
  expect(lines(toasts).length).toBe(1)
})
