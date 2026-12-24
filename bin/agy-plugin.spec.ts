import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgyPlugin } from './agy-plugin.mjs';

const temps = [];
const makeHome = () => {
  const dir = mkdtempSync(join(tmpdir(), 'tm-agy-plugin-'));
  temps.push(dir);
  return dir;
};

/** records every command and answers with the given result */
const recorder = (result = { status: 0, stdout: '', stderr: '' }) => {
  const calls = [];
  const run = (cmd, args) => {
    calls.push({ cmd, args });
    return result;
  };
  return { run, calls };
};

describe('AgyPlugin', () => {
  test('write creates the plugin manifest and the hooks beside it', () => {
    const home = makeHome();
    try {
      new AgyPlugin(recorder().run, home, '/opt/bun/bin/bun').write();
      const dir = join(home, 'agy-plugin');
      expect(JSON.parse(readFileSync(join(dir, 'plugin.json'), 'utf8'))).toEqual({ name: 'tracemill' });
      const live = [{ type: 'command', command: `'/opt/bun/bin/bun' '${join(home, 'cli', 'agy', 'agy-live-hook.ts')}'`, timeout: 10 }];
      expect(JSON.parse(readFileSync(join(dir, 'hooks.json'), 'utf8'))).toEqual({
        tracemill: {
          Stop: [{ type: 'command', command: `'/opt/bun/bin/bun' '${join(home, 'cli', 'main.ts')}' agy-hook`, timeout: 10 }],
          PreToolUse: [{ matcher: '*', hooks: live }],
          PostToolUse: [{ matcher: '*', hooks: live }],
          PreInvocation: live,
        },
      });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('paths with a space and a single quote are quoted for sh', () => {
    const base = makeHome();
    const home = join(base, 'my home', "it's");
    try {
      new AgyPlugin(recorder().run, home, '/opt/bun bin/bun').write();
      const hooks = JSON.parse(readFileSync(join(home, 'agy-plugin', 'hooks.json'), 'utf8'));
      // a single quote inside single quotes is written as '\''
      expect(hooks.tracemill.Stop[0].command).toBe(`'/opt/bun bin/bun' '${base}/my home/it'\\''s/cli/main.ts' agy-hook`);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('install runs agy plugin install on the written folder and returns the result', () => {
    const home = makeHome();
    try {
      const rec = recorder({ status: 0, stdout: 'installed', stderr: '' });
      const plugin = new AgyPlugin(rec.run, home, 'bun');
      plugin.write();
      const result = plugin.install();
      expect(rec.calls).toEqual([{ cmd: 'agy', args: ['plugin', 'install', join(home, 'agy-plugin')] }]);
      expect(result).toEqual({ status: 0, stdout: 'installed', stderr: '' });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('uninstall runs agy plugin uninstall tracemill', () => {
    const home = makeHome();
    try {
      const rec = recorder();
      new AgyPlugin(rec.run, home, 'bun').uninstall();
      expect(rec.calls).toEqual([{ cmd: 'agy', args: ['plugin', 'uninstall', 'tracemill'] }]);
      expect(existsSync(join(home, 'agy-plugin'))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
