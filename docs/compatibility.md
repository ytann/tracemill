# Compatibility

This document lists the tested runtimes, required Claude Code plugin host capabilities, supported operating systems, and path expectations for Tracemill.

## Tested versions

| Component | Tested version | Notes |
| --- | --- | --- |
| Bun | `1.3.14` | Used to run the CLI (`cli/main.ts`) and `bun test`. Older Bun versions were not tested in this environment. |
| Node.js | `v24.22.1` | `package.json` declares `"engines": { "node": ">=18" }`. Used by the installer (`bin/install.mjs`). |
| Claude Code | `2.1.353` | Plugin host version available in the test environment. |
| Antigravity `agy` | `1.6.4` | Transcript import, the recording plugin's files, rules loading and lab hooks, on Linux. |

## Additional supported editors & CLIs

- **Claude Code for VS Code** (and Insiders, VSCodium, Cursor, Windsurf) — shares `~/.claude/` config, hooks, plugins, and `projects/*.jsonl` transcripts with the CLI. When `claude` is not on `PATH`, `npx tracemill` auto-detects the bundled extension binary (or accepts `CLAUDE_BIN=/path/to/claude`).
- **Antigravity (`agy` CLI)** — `npx tracemill@beta install agy` records every session; `import-agy` reads past ones. It needs no Claude Code. See [Antigravity (agy)](install.md#antigravity-agy).

## Antigravity (agy): what works

| Works | Not yet |
| --- | --- |
| Recording, the report page, `gaps`, `guards` (also acting in your sessions), `compare`, `export`, `lab`, `prove`, `apply` and `undo`, the judge | The status line, on-screen warnings, slash commands |

`backfill` and `recover commits` read Claude Code transcripts only. For `agy`, `import-agy` does what `backfill` does.

## Required Claude Code plugin host capabilities

Tracemill's plugin entry point (`hooks/register.tsx`) relies on the following core host capabilities:

- **`tool.call` deny** — `on('tool.call', ...)` returning `{ deny: reason }` to enforce the append-only log guard (`hooks/log-guard.ts`) on `~/.claude/pipeline/events/`.
- **`ui.render`** — `on('ui.render', { component: 'StatusLine' }, ...)` to append friction count and hotspot rank to the status line. Errors are caught so the original status line is returned unchanged.
- **`command.register`** — `$.command.register(...)` to register `/process-view` and `/tracemill` slash commands.
- **`tool.run`** — `on('tool.run', ...)` to record tool execution timestamps for calls that triggered a permission prompt (`tool.check`).

Supporting host APIs also used in `hooks/register.tsx`:

- Lifecycle and agent events: `session.start`, `session.end`, `turn.complete`, `tool.check`, `agent.spawn`, `agent.report`, `command.run`.
- Engine interfaces: `$.fs` (`read`, `write`, `stat`, `list`), `$.env.get('HOME')`, `$.clock` (`now`, `every`), `$.session` (`info`, `cwd`, `machine`), `$.ui` (`toast`, `ask`), `$.model.complete`, `$.process.run`, and plugin state (`atom`, `read`, `update`).

## Operating systems and paths

### Supported: Linux and macOS

- **Linux** — Tested directly on Linux with Bun `1.3.14`, Node.js `v24.22.1`, and Claude Code `2.1.353`.
- **macOS** — Supported by path and command design (`os.homedir()`, `os.tmpdir()`, `$HOME`, `CLAUDE_PROCESS_VIEW_HOME`, and `open` instead of `xdg-open`), though no macOS CI matrix job was added to `.github/workflows/ci.yml` (skipped per approved default to avoid extra CI minutes).
- **No hard-coded `/home` paths** — Shipped code under `bin/`, `hooks/`, and `cli/` does not hard-code `/home/`. (The only match in the repository is the test fake `hooks/status-line/status-line-fake.ts`.)
- **Browser opening** — Uses `open` on macOS (`darwin` / `Darwin`) and `xdg-open` on Linux (`bin/history-offer.mjs`, `hooks/register.tsx`).
- **Permissions** — Data directories and files under `~/.claude/pipeline/` are restricted with POSIX modes (`0700` for directories, `0600` for files; `chmod -R go-rwx` from `hooks/register.tsx`).

### Unsupported: Windows

> **Windows is untested, not supported.** (Proof list row `P-10`.)

Nothing in Tracemill claims Windows support. While a few helper branches check `process.platform === 'win32'` (for example, `bin/bun-prerequisite.mjs` passing `shell: true` for `npm`, `bin/history-offer.mjs` calling `cmd /c start`, and `cli/commands/doctor-command.ts` skipping POSIX file-mode checks), Windows has not been tested and is not supported.

## Missing `bun` behavior

- Recording hooks run inside the Claude Code plugin host and do **not** require `bun`.
- Building reports, running migrations, and using the CLI require `bun`.
- When `bun` is missing, `bin/install.mjs` and `/process-view` print a single plain message naming `bun` and `https://bun.sh`.
