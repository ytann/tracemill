import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const NAME = 'tracemill';

/** Writes the Antigravity (agy) plugin that records each session, and installs or removes it with agy. */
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
    const hooks = { [NAME]: { Stop: [{ type: 'command', command: this.command(), timeout: 10 }] } };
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
    return `${quote(this.bunPath)} ${quote(join(this.home, 'cli', 'main.ts'))} agy-hook`;
  }
}

const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;
