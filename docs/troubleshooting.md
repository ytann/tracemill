# Troubleshooting

Start by running `doctor` to inspect your local Tracemill setup without printing prompt text or secrets:

```sh
npx tracemill@beta doctor
```

For machine-readable output (for bug reports or scripts):

```sh
npx tracemill@beta doctor --json
```

`doctor` exits `0` when every check passes and `1` when any check fails. Always read `doctor --json` output before pasting it into a public issue.

## Symptoms, `doctor` lines, and fixes

| Symptom | `doctor` line | Fix |
| --- | --- | --- |
| `bun: command not found` or report build fails | `[fail] bun: missing` | Install [Bun](https://bun.sh), then open a new terminal and re-run `doctor`. Recording in Claude Code continues without Bun; building reports needs it. |
| Tracemill does not load in Claude Code | `[fail] plugin: not found` | Run `npx tracemill` (or `npx tracemill@latest update`). If you use a custom install folder, set `CLAUDE_PROCESS_VIEW_HOME` to match. Start a new Claude Code session afterward. |
| Report says "Recorder off" or no recent data appears | `[fail] events-7d: 0 events in the last 7 days` | Start a new Claude Code session so hooks run, or import past transcripts with `npx tracemill@beta backfill --recent 30`. |
| Report or `query` says there is no database | `[fail] database: missing` | Build the trajectory database from your logs: `npx tracemill@beta migrate`. |
| `query` or `report` says the database needs migration | `[fail] database: outdated (schema v..., expected v...)` | Upgrade the schema safely (takes a backup first): `npx tracemill@beta migrate`. |
| Commands say database is from a newer Tracemill | `[fail] database: from a newer Tracemill (...)` | Do not delete the database. Update Tracemill with `npx tracemill@latest update` (or marketplace update) so the CLI matches the schema version. |
| SQLite errors or corrupted database | `[fail] database: damaged or unreadable` | Rebuild the database from your append-only event logs: `npx tracemill@beta restore`. |
| Numbers in `query` or report do not match logs | `[fail] counts: mismatch (...)` | Re-ingest logs with `npx tracemill@beta migrate`. If it still mismatches, rebuild cleanly with `npx tracemill@beta restore`. |
| The judge fails with missing model | `[fail] judge: ... (missing model)` | Set a model: `npx tracemill@beta config judge.model <model>`. |
| The judge fails with missing API key variable | `[fail] judge: ... (missing keyEnv)` | Set the **name** of the environment variable holding your key (never the key itself): `npx tracemill@beta config judge.keyEnv <ENV_VAR_NAME>`. |
| The judge rejects endpoint URL | `[fail] judge: ... (missing or invalid url)` or `(invalid url)` | Use `https://...` (or `http://localhost` / `http://127.0.0.1` for local servers) with no embedded password, query string, or fragment: `npx tracemill@beta config judge.url <url>`. |
| Permission warning on local logs or DB | `[fail] modes: too open: ...` | Lock down the folder and files to owner-only: `chmod 700 ~/.claude/pipeline` and `chmod 600` on files inside it (and `0700` on subdirectories). |
| Writes fail with `ENOSPC` / disk full | `[fail] disk: low (... free)` | Free at least 100 MB on the filesystem holding `~/.claude/pipeline`, then re-run the command that failed. Old rotated logs live under `~/.claude/pipeline/events/` and backups under `~/.claude/pipeline/backups/`. |
| No events ever recorded | `[fail] newest-event: none` | Start a Claude Code session in any project, or import history with `npx tracemill@beta backfill --recent 30`. |
| Config ignored / fallback to defaults | `[fail] warnings: process-config.json is invalid (using defaults)` | Fix the JSON syntax in `~/.claude/pipeline/process-config.json` (or inspect with `npx tracemill@beta config`). |
| `judge test` fails to load marked samples | `[fail] warnings: judge-samples.json is invalid` | Fix or delete `~/.claude/pipeline/judge-samples.json`, then re-mark steps with `npx tracemill@beta judge mark`. |
| Marked tasks cannot be read | `[fail] warnings: task-marks.json is invalid` | Fix or delete `~/.claude/pipeline/task-marks.json` (the last good copy is `task-marks.json.bak`), then mark again with `npx tracemill@beta judge mark --tasks`. |
| Logs contain truncated/corrupt lines | `[fail] warnings: N malformed event line(s) skipped` | Malformed lines are safely skipped when reading and never printed by `doctor`. If caused by a sudden crash or full disk, free disk space and run `npx tracemill@beta restore`. |
| Event files cannot be opened | `[fail] warnings: N unreadable event file(s)` | Check file ownership and permissions under `~/.claude/pipeline/events/` and verify the disk is healthy. |

## Antigravity (agy)

The `doctor` fixes above that say to start a Claude Code session are for Claude Code.

| Symptom | Fix |
| --- | --- |
| No page | Check that you ran `npx tracemill@beta install agy` and that bun is installed. Then finish one turn in `agy`. |
| Cannot find the page | It is at `~/.claude/pipeline/viewer/<project folder name>.html`, under `~/.claude` even if you only use `agy`. |
| Page looks old | It is rebuilt after each turn. Refresh it in the browser. |
| No slash command | `agy` has none. Open the file. |
| No status line or on-screen warnings | These are Claude Code only for now. |
| A guard does not act | Run `npx tracemill@beta update agy`, then start a new session in the project folder. |

## An import or the judge failed in the background

An import (`ingest`) or a background judge run (`judge run`) runs with no terminal to show its errors, so it leaves a short notice instead.
The status line names it from the next refresh, `doctor` shows it as a `[fail] notice:` line, and the full error is in `~/.claude/pipeline/errors.log`.
The notice goes away after the next good run of that check: an import that finishes, or a judge run that answers at least once. Choosing another judge, or turning it off, clears the judge's notice too.

## Recover commits that older versions missed

Older versions sometimes did not record a git commit. The transcripts on disk still hold it. To see what is missing (nothing is changed):

```sh
npx tracemill@beta recover commits
```

Close open Claude Code sessions first: an open one rewrites its log and would drop the added commits. If that happens, run the command again.

To add the missing commits, for one case or for every case:

```sh
npx tracemill@beta recover commits --apply
npx tracemill@beta recover commits <case> --apply
```

Before it writes, the command backs up the whole event folder under `~/.claude/pipeline/backups/` and prints where. If the backup fails, nothing is changed. Afterwards, run `npx tracemill@beta migrate`. Existing events are never changed or removed.

## Still stuck?

Open a [bug report](https://github.com/ytann/tracemill/issues/new?template=bug_report.md) with:

- Your OS and `claude --version` (or `agy --version`)
- The output of `npx tracemill@beta doctor --json` (read it first to verify no paths or names you want private appear)
- The exact command and error message
