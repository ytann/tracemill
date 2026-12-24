import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { HistoryOffer } from './history-offer.mjs'

const HOME = '/opt/tracemill-home'
const MAIN = join(HOME, 'cli', 'main.ts')
const LATER = `To import past sessions later: bun ${MAIN} backfill --recent 30`
const ASK = 'Read your past Claude Code sessions on this computer, so there is something to look at now? Nothing is sent anywhere.'

/** A machine where `run` answers with the given result and records every call. */
function machine(opts: { answer: boolean; result?: { status: number | null; stdout?: string; error?: Error }; open?: boolean; platform?: string; runThrows?: boolean }) {
  const calls: { cmd: string; args: string[]; options?: Record<string, unknown> }[] = []
  const said: string[] = []
  const asked: string[] = []
  const answers = [opts.answer, opts.open ?? false]
  const run = (cmd: string, args: string[], options?: Record<string, unknown>) => {
    calls.push({ cmd, args, options })
    if (opts.runThrows) throw new Error('spawn exploded')
    return opts.result ?? { status: 0, stdout: '' }
  }
  const confirm = async (question: string) => {
    asked.push(question)
    return answers.shift() ?? false
  }
  return {
    offer: () => new HistoryOffer(run, (m: string) => said.push(m), confirm, opts.platform ?? 'linux').offer(HOME),
    calls,
    get said() {
      return said.join('\n')
    },
    asked,
  }
}

describe('HistoryOffer for agy', () => {
  test('asks about agy sessions, runs the agy import with its view, and says the agy later command', async () => {
    const asked: string[] = [];
    const calls: { cmd: string; args: string[] }[] = [];
    const said: string[] = [];
    const offer = new HistoryOffer(
      (cmd: string, args: string[]) => {
        calls.push({ cmd, args });
        return { status: 0, stdout: 'page: /home/me/.claude/pipeline/viewer/agy.html\n' };
      },
      (m: string) => said.push(m),
      async (q: string) => {
        asked.push(q);
        return asked.length === 1;
      },
      'linux',
      {
        question: 'Read your past agy sessions on this computer, so there is something to look at now? Nothing is sent anywhere.',
        args: ['import-agy', '--recent', '30', '--view'],
        later: 'import-agy --recent 30 --view',
      },
    );
    await offer.offer(HOME);
    expect(asked[0]).toBe('Read your past agy sessions on this computer, so there is something to look at now? Nothing is sent anywhere.');
    expect(calls[0]).toEqual({ cmd: 'bun', args: [MAIN, 'import-agy', '--recent', '30', '--view'] });
    expect(said).toContain('page: /home/me/.claude/pipeline/viewer/agy.html');
    const no = new HistoryOffer(() => ({ status: 0 }), (m: string) => said.push(m), async () => false, 'linux', { question: 'q', args: ['import-agy'], later: 'import-agy --recent 30 --view' });
    await no.offer(HOME);
    expect(said).toContain(`To import past sessions later: bun ${MAIN} import-agy --recent 30 --view`);
  });
});

describe('HistoryOffer', () => {
  test('no, or no terminal to answer: nothing runs and the later command is shown', async () => {
    const m = machine({ answer: false })
    await m.offer()
    expect(m.calls).toEqual([])
    expect(m.asked).toEqual([ASK])
    expect(m.said).toContain(LATER)
  })

  test('yes: runs the import for 30 days, at most 10 projects, with stderr shown and stdout captured', async () => {
    const m = machine({ answer: true, result: { status: 0, stdout: '' } })
    await m.offer()
    expect(m.calls).toEqual([
      {
        cmd: 'bun',
        args: [MAIN, 'backfill', '--recent', '30', '--max', '10'],
        options: { stdio: ['inherit', 'pipe', 'inherit'] },
      },
    ])
  })

  test('yes and a page is printed: it is echoed and the user is asked to open it', async () => {
    const m = machine({ answer: true, result: { status: 0, stdout: 'app: 3 sessions, 40 events\ngoing back to 2026-11-01\npage: /home/me/.claude/pipeline/viewer/app.html\n' } })
    await m.offer()
    expect(m.said).toContain('page: /home/me/.claude/pipeline/viewer/app.html')
    expect(m.asked).toEqual([ASK, 'Open it now?'])
  })

  test('opening the page passes the path as an argument on linux', async () => {
    const path = '/home/me/my pages/it\'s "here".html'
    const m = machine({ answer: true, open: true, result: { status: 0, stdout: `page: ${path}\n` }, platform: 'linux' })
    await m.offer()
    const open = m.calls[1]
    expect(open.cmd).toBe('xdg-open')
    expect(open.args).toEqual([path])
    expect(open.options?.shell).toBeUndefined()
  })

  test('opening the page uses open on macOS', async () => {
    const m = machine({ answer: true, open: true, result: { status: 0, stdout: 'page: /tmp/a.html\n' }, platform: 'darwin' })
    await m.offer()
    expect(m.calls[1]).toMatchObject({ cmd: 'open', args: ['/tmp/a.html'] })
  })

  test('opening the page on Windows starts it through cmd start with the path as an argument', async () => {
    const m = machine({ answer: true, open: true, result: { status: 0, stdout: 'page: C:\\pages\\a.html\n' }, platform: 'win32' })
    await m.offer()
    expect(m.calls[1]).toMatchObject({ cmd: 'cmd', args: ['/c', 'start', '', 'C:\\pages\\a.html'] })
  })

  test('the page is not opened unless the user says so', async () => {
    const m = machine({ answer: true, open: false, result: { status: 0, stdout: 'page: /tmp/a.html\n' } })
    await m.offer()
    expect(m.calls).toHaveLength(1)
  })

  test('a failed import says what failed and the later command, and does not throw', async () => {
    const m = machine({ answer: true, result: { status: 1, stdout: '' } })
    await m.offer()
    expect(m.said).toContain('import failed')
    expect(m.said).toContain(LATER)
    expect(m.asked).toEqual([ASK])
  })

  test('an import that cannot start says what failed and the later command', async () => {
    const m = machine({ answer: true, result: { status: null, error: new Error('spawn bun ENOENT') } })
    await m.offer()
    expect(m.said).toContain('spawn bun ENOENT')
    expect(m.said).toContain(LATER)
  })

  test('an import that throws says what failed and the later command', async () => {
    const m = machine({ answer: true, runThrows: true })
    await m.offer()
    expect(m.said).toContain('spawn exploded')
    expect(m.said).toContain(LATER)
  })
})
