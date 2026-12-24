import { expect, mock, test } from 'claude-code/testing'

function world(on: any, runs: string[][], bunFails = false, openFails = false) {
  mock.clock(on)
  on('env.get', () => ({ value: '/home/u' }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('command.register', () => ({ value: { command: 'x' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.blit', () => ({ value: {} }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('fs.read', () => { throw new Error('missing') })
  on('fs.write', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/work/app' }))
  on('session.machine', () => ({ value: { system: 'Linux', kernel: '', hardware: '', tools: [] } }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    runs.push(e.argv)
    if (bunFails && e.argv[0] === 'bun') return { value: { exitCode: 127, stdout: '', stderr: 'bun: not found' } }
    if (openFails && e.argv[0] !== 'bun') return { value: { exitCode: 3, stdout: '', stderr: 'no method available' } }
    return { value: { exitCode: 0, stdout: e.argv[0] === 'bun' ? 'wrote /home/u/.claude/pipeline/viewer/app.html\n1812 events\n' : '', stderr: '' } }
  })
}

const start = { cwd: '/work/app', surface: 'terminal', isInteractive: true } as const

test('/process-view builds the viewer for the project folder name and opens it', async ($, on) => {
  const runs: string[][] = []
  world(on, runs)
  await $.session.start(start)
  const out = await $.command.run({ command: 'process-view', args: '', origin: { kind: 'user' } } as any)
  const build = runs.find((a) => a[0] === 'bun' && a[2] === 'view')!
  expect(build.slice(2)).toEqual(['view', 'app'])
  expect(build[1]).toMatch(/cli\/main\.ts$/)
  expect(out.text).toContain('/home/u/.claude/pipeline/viewer/app.html')
  // Claude must not read the reply: the tool costs no tokens
  expect((out as any).isTextDisplayOnly).toBe(true)
  expect(runs.some((a) => ['xdg-open', 'open'].includes(a[0]))).toBe(true)
})

test('/process-view <case> uses the given case', async ($, on) => {
  const runs: string[][] = []
  world(on, runs)
  await $.session.start(start)
  await $.command.run({ command: 'process-view', args: 'other', origin: { kind: 'user' } } as any)
  expect(runs.filter((a) => a[0] === 'bun').at(-1)!.slice(2)).toEqual(['view', 'other'])
})

test('/process-view says what is missing when bun is not installed', async ($, on) => {
  const runs: string[][] = []
  world(on, runs, true)
  await $.session.start(start)
  const out = await $.command.run({ command: 'process-view', args: '', origin: { kind: 'user' } } as any)
  expect(out.text).toContain('bun')
  expect(out.text).toContain('https://bun.sh')
  expect(runs.some((a) => ['xdg-open', 'open'].includes(a[0]))).toBe(false)
})

test('/process-view does not say it opened the page when the opener fails', async ($, on) => {
  const runs: string[][] = []
  world(on, runs, false, true)
  await $.session.start(start)
  const out = await $.command.run({ command: 'process-view', args: '', origin: { kind: 'user' } } as any)
  expect(out.text).not.toContain('Opened in your browser')
  expect(out.text).toContain('Could not open a browser. Open the file yourself.')
  expect(out.text).toContain('/home/u/.claude/pipeline/viewer/app.html')
})
