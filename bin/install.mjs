#!/usr/bin/env node
// Installs the pipeline plugin into Claude Code, or the agy plugin into Antigravity (`install agy`). No dependencies.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgyPlugin } from './agy-plugin.mjs';
import { BunPrerequisite } from './bun-prerequisite.mjs';
import { ClaudeFinder } from './claude-finder.mjs';
import { HistoryOffer } from './history-offer.mjs';
import { InstallFolder } from './install-folder.mjs';
import { TerminalQuestion } from './terminal-question.mjs';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const home = process.env.CLAUDE_PROCESS_VIEW_HOME || join(homedir(), '.claude', 'pipeline-plugin');
const parts = ['.claude-plugin/plugin.json', '.claude-plugin/marketplace.json', 'package.json', 'bin', 'hooks', 'cli', 'types', 'tsconfig.json', 'LICENSE', 'README.md'];
const AGY_ASK = 'Read your past agy sessions on this computer, so there is something to look at now? Nothing is sent anywhere.';

const exec = (c, a, o) => spawnSync(c, a, { encoding: 'utf8', ...o });
const say = (m) => console.log(`tracemill: ${m}`);
const die = (m) => { console.error(`tracemill: ${m}`); process.exit(1); };

const cmd = process.argv[2] || 'install';
const target = process.argv[3];
const found = new ClaudeFinder(exec).find();
const claudeBin = found ? found.path : 'claude';
const run = (args) => spawnSync(claudeBin, args, { encoding: 'utf8' });
const agyBin = process.env.AGY_BIN || 'agy';
// AgyPlugin names the program `agy`; AGY_BIN replaces it
const agyRun = (_cmd, args) => exec(agyBin, args);
const agyFound = () => exec(agyBin, ['--version']).status === 0;
// agy may start the hook with a PATH that has no bun
const bunPath = () => {
  const found = exec('bun', ['-e', 'console.log(process.execPath)']);
  return found.status === 0 && found.stdout.trim() ? found.stdout.trim() : 'bun';
};
const agyPlugin = () => new AgyPlugin(agyRun, home, bunPath());
const agyOutput = (r) => `${r.stderr ?? ''}${r.stdout ?? ''}${r.error?.message ?? ''}`.trim();
const requireAgy = () => {
  if (!agyFound()) die(`agy was not found on PATH, so the plugin cannot be changed. Put agy on your PATH, or set AGY_BIN=/path/to/agy, and run this again.`);
};
const uninstallAgy = () => {
  const done = agyPlugin().uninstall();
  // already gone is what was asked for
  if (done.status !== 0 && !/plugin ["']?tracemill["']? (?:is )?not (?:found|installed)/i.test(agyOutput(done))) die(`not removed, agy plugin uninstall failed:\n${agyOutput(done)}`);
};
const hasAgyPlugin = () => existsSync(join(home, 'agy-plugin'));
// claude itself may be missing now, so its own list says whether the Claude Code plugin was ever installed here
const claudeListsIt = () => {
  try {
    return readFileSync(join(homedir(), '.claude', 'plugins', 'installed_plugins.json'), 'utf8').includes('"pipeline');
  } catch {
    return false;
  }
};
const removeHome = () => {
  if (!new InstallFolder(home).mayReplace()) die(`${home} is not empty and is not an earlier install, so it is left alone. If it is a broken Tracemill install, delete that folder and run this again; or set CLAUDE_PROCESS_VIEW_HOME to a new folder.`);
  rmSync(home, { recursive: true, force: true });
};
const copyProgram = () => {
  mkdirSync(home, { recursive: true });
  for (const p of parts) if (existsSync(join(pkg, p))) cpSync(join(pkg, p), join(home, p), { recursive: true });
};

if (target === 'agy' && cmd === 'uninstall') {
  requireAgy();
  uninstallAgy();
  // without its folder a later update has nothing to bring back
  rmSync(join(home, 'agy-plugin'), { recursive: true, force: true });
  say('removed the agy plugin. The program and your logs in ~/.claude/pipeline are kept.');
} else if (target === 'agy' && (cmd === 'install' || cmd === 'update')) {
  console.log('\nTracemill: local telemetry for coding harnesses\n');
  requireAgy();
  const question = new TerminalQuestion();
  const bun = await new BunPrerequisite(exec, say, (q) => question.yes(q)).ensure();
  if (!bun) die('bun is needed to record and build the page. Install it with: npm install -g bun, then run this again.');
  removeHome();
  copyProgram();
  const plugin = agyPlugin();
  plugin.write();
  const inst = plugin.install();
  if (inst.status !== 0) die(`agy plugin install failed:\n${agyOutput(inst)}`);
  say('installed for agy. Every new agy session is recorded; the page is ~/.claude/pipeline/viewer/<project folder>.html and is rebuilt after each turn.');
  if (cmd === 'install') {
    await new HistoryOffer(exec, say, (q) => question.yes(q), process.platform, {
      question: AGY_ASK,
      args: ['import-agy', '--recent', '30', '--view'],
      later: 'import-agy --recent 30 --view',
    }).offer(home);
  }
} else if (cmd === 'uninstall' && !found && hasAgyPlugin() && !claudeListsIt()) {
  requireAgy();
  uninstallAgy();
  removeHome();
  say('removed. Your event logs in ~/.claude/pipeline are untouched.');
} else if (cmd === 'uninstall') {
  if (!found) die('Claude Code was not found, so nothing was removed: it has to take the plugin out of its own settings. Put claude on your PATH, or set CLAUDE_BIN=/path/to/claude, and run this again.');
  // removing the program would leave agy running hooks that point at nothing
  if (hasAgyPlugin()) requireAgy();
  for (const args of [['plugin', 'uninstall', 'pipeline@pipeline'], ['plugin', 'marketplace', 'remove', 'pipeline']]) {
    const done = run(args);
    const said = `${done.stderr ?? ''}${done.stdout ?? ''}${done.error?.message ?? ''}`.trim();
    // already gone is what was asked for
    if (done.status !== 0 && !/\b(?:plugin|marketplace) (?:["'][^"'\n]+["'] )?(?:is )?not (?:found|installed)\b/i.test(said)) die(`not removed, claude ${args.join(' ')} failed:\n${said}`);
  }
  // the agy plugin runs this program's hook, so it goes too when agy is here to take it out
  if (hasAgyPlugin()) uninstallAgy();
  removeHome();
  say('removed. Your event logs in ~/.claude/pipeline are untouched.');
} else if (cmd === 'install' || cmd === 'update') {
  console.log('\nTracemill: local telemetry for coding harnesses\n');
  if (!found) {
    die('Claude Code not found on PATH or in VS Code extensions. Install it from https://claude.com/claude-code, set CLAUDE_BIN=/path/to/claude, or import existing VS Code/agy logs directly with bun cli/main.ts backfill --recent 30 (or import-agy --recent 30). If you use Antigravity, run: npx tracemill@beta install agy');
  }
  if (found.source === 'vscode-extension') {
    say(`using Claude Code binary from VS Code extension: ${found.path}`);
  }
  // an agy plugin written before is written again: the program folder is replaced
  const hadAgy = existsSync(join(home, 'agy-plugin'));
  removeHome();
  copyProgram();
  run(['plugin', 'marketplace', 'remove', 'pipeline']);
  const add = run(['plugin', 'marketplace', 'add', home]);
  if (add.status !== 0) die(`marketplace add failed:\n${add.stderr || add.stdout}`);
  const inst = run(['plugin', 'install', 'pipeline@pipeline']);
  if (inst.status !== 0) die(`plugin install failed:\n${inst.stderr || inst.stdout}`);
  if (hadAgy) {
    const plugin = agyPlugin();
    plugin.write();
    if (!agyFound()) say('the agy plugin was written again, but agy was not found, so it is not reinstalled. Run npx tracemill@beta install agy once agy is on PATH.');
    else {
      const agyInst = plugin.install();
      if (agyInst.status !== 0) say(`warning: the agy plugin was not reinstalled:\n${agyOutput(agyInst)}`);
    }
  }
  say(cmd === 'update' ? 'updated. Start a new Claude Code session to use it.' : 'installed. Start a new Claude Code session; every project is now recorded.');
  say(`The program is in ${home}. Run its commands from there: bun cli/main.ts`);
  const question = new TerminalQuestion();
  const bun = await new BunPrerequisite(exec, say, (q) => question.yes(q)).ensure();
  if (bun) say('Run /process-view in a project to open its process graph.');
  if (cmd === 'install' && bun) await new HistoryOffer(exec, say, (q) => question.yes(q)).offer(home);
  else if (cmd === 'install') say(`To import past sessions later: bun ${join(home, 'cli', 'main.ts')} backfill --recent 30`);
} else {
  const installed = join(home, 'cli', 'main.ts');
  // the demo uses made-up data and no part of Claude Code, so it runs from this package before anything is installed
  const program = cmd === 'demo' && !existsSync(installed) ? join(pkg, 'cli', 'main.ts') : installed;
  const help = cmd === 'help' || cmd === '--help' || cmd === '-h';
  if (help) console.log('usage: npx tracemill@beta [install|update|uninstall] [agy], or any command of the installed program\n       npx tracemill@beta install agy records Antigravity (agy) sessions; it needs no Claude Code\n       npx tracemill@beta demo works before installing: a report on made-up data\n');
  if (!existsSync(program)) {
    if (!help) console.error(`tracemill: ${cmd} needs the installed program. Run first: npx tracemill@beta install`);
    process.exit(help ? 0 : 1);
  }
  const done = spawnSync('bun', [program, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (done.error) die('bun was not found. Install it with: npm install -g bun');
  process.exit(done.status ?? 1);
}
