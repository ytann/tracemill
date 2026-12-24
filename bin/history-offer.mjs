import { join } from 'node:path';

const ASK = 'Read your past Claude Code sessions on this computer, so there is something to look at now? Nothing is sent anywhere.';
const PAGE = 'page: ';
const CLAUDE = { question: ASK, args: ['backfill', '--recent', '30', '--max', '10'], later: 'backfill --recent 30' };

/** Offers to import the last 30 days of past sessions at install, then to open the page built from them. */
export class HistoryOffer {
  /** options replace the Claude Code defaults: question, args (after the program), later (the command shown for later) */
  constructor(run, say, confirm, platform = process.platform, options = {}) {
    this.run = run;
    this.say = say;
    this.confirm = confirm;
    this.platform = platform;
    this.options = { ...CLAUDE, ...options };
  }

  async offer(home) {
    if (!(await this.confirm(this.options.question))) return this.later(home);
    const main = join(home, 'cli', 'main.ts');
    let result;
    try {
      result = this.run('bun', [main, ...this.options.args], { stdio: ['inherit', 'pipe', 'inherit'] });
    } catch (e) {
      return this.failed(home, e.message);
    }
    if (result.error || result.status !== 0) return this.failed(home, result.error?.message ?? `exit ${result.status}`);
    const lines = (result.stdout ?? '').split('\n').filter((line) => line.length > 0);
    for (const line of lines) this.say(line);
    const page = lines.find((line) => line.startsWith(PAGE));
    if (page === undefined) return;
    const path = page.slice(PAGE.length);
    if (await this.confirm('Open it now?')) this.open(path);
  }

  later(home) {
    this.say(`To import past sessions later: bun ${join(home, 'cli', 'main.ts')} ${this.options.later}`);
  }

  failed(home, reason) {
    this.say(`import failed: ${reason}`);
    this.later(home);
  }

  open(path) {
    const [cmd, args] = this.platform === 'darwin'
      ? ['open', [path]]
      : this.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', path]]
        : ['xdg-open', [path]];
    const result = this.run(cmd, args);
    if (result.error || result.status !== 0) this.say(`could not open it. The page is at ${path}`);
  }
}
