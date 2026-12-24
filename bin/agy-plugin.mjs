import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NAME = 'tracemill';

/** Writes the Antigravity (agy) plugin that records each session and runs the user's live rules, and installs or removes it with agy. */
export class AgyPlugin {
  constructor(run, home, bunPath) {
    this.run = run;
    this.home = home;
    this.bunPath = bunPath;
  }

  get dir() {
    return join(this.home, 'agy-plugin');
  }

  write() {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, 'plugin.json'), `${JSON.stringify({ name: NAME }, null, 2)}\n`);
    const run = (command) => [{ type: 'command', command, timeout: 10 }];
    // around every call: the rules switched on with `guards`, and the event log's own guard
    const tools = [{ matcher: '*', hooks: run(this.liveCommand()) }];
    const hooks = { [NAME]: { Stop: run(this.command()), PreToolUse: tools, PostToolUse: tools, PreInvocation: run(this.liveCommand()) } };
    writeFileSync(join(this.dir, 'hooks.json'), `${JSON.stringify(hooks, null, 2)}\n`);
  }

  install() {
    return this.run('agy', ['plugin', 'install', this.dir]);
  }

  uninstall() {
    return this.run('agy', ['plugin', 'uninstall', NAME]);
  }

  /** the hook runs with sh -c: both paths are single-quoted so spaces and quotes survive */
  command() {
    return `${this.script('main.ts')} agy-hook`;
  }

  liveCommand() {
    return this.script('agy', 'agy-live-hook.ts');
  }

  script(...file) {
    return `${quote(this.bunPath)} ${quote(join(this.home, 'cli', ...file))}`;
  }
}

const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;
