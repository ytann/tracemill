# Uninstalling Tracemill

Removing the Tracemill plugin does **not** delete your recorded data. Your logs, config, backups, reports, and trajectory database in `~/.claude/pipeline/` stay on disk until you delete them yourself or run `forget` for a project.

## 1. Remove the plugin

### If installed via npm (`npx tracemill`)

```sh
npx tracemill@beta uninstall
```

This runs:

1. `claude plugin uninstall pipeline@pipeline`
2. `claude plugin marketplace remove pipeline`
3. Removes the plugin install folder (`~/.claude/pipeline-plugin`, or `$CLAUDE_PROCESS_VIEW_HOME` if you set it).

If `npx tracemill@beta uninstall` warns that the folder is not an earlier Tracemill install, it leaves that folder untouched.

### If installed from the Claude Code marketplace

```sh
claude plugin uninstall pipeline@pipeline
claude plugin marketplace remove pipeline
```

Start a new Claude Code session afterward so the hooks are no longer loaded.

`npx tracemill@beta uninstall` also removes the `agy` plugin when you installed it. If `agy` is not on your `PATH`, nothing is removed, so put it there first. If you only use `agy`, this removes everything but your logs.

### Antigravity (agy) only

```sh
npx tracemill@beta uninstall agy
```

This runs `agy plugin uninstall tracemill`. The program folder (`~/.claude/pipeline-plugin`) and your logs are kept. To remove the program too, run `npx tracemill@beta uninstall` instead.

Rules you added with `apply` stay in `~/.gemini/config/rules/tracemill.md`. Take one back with `undo <id>`, or delete the file.

## 2. What stays on your machine

Everything under `~/.claude/pipeline/` stays untouched until you choose to delete it:

- `~/.claude/pipeline/events/` — recorded event logs (`*.jsonl`, `*.jsonl.gz`, `*.backfill.jsonl`)
- `~/.claude/pipeline/trajectories.db` (plus `-wal` and `-shm`) — local trajectory database
- `~/.claude/pipeline/backups/` — backups taken by `migrate` and `restore`
- `~/.claude/pipeline/viewer/` — generated HTML/Markdown reports
- `~/.claude/pipeline/process-config.json` — your settings
- `~/.claude/pipeline/judge-samples.json` — marked steps for testing the judge
- `~/.claude/pipeline/task-marks.json` (and `.bak`) — marked tasks for testing the judge
- `~/.claude/pipeline/signal-probe/` — probe files written by the recorder

Saved session groups in the viewer live in your browser's local storage; clear site/browser data to remove them.

## 3. Delete your data (optional)

### Delete one project

This shows what would go; add `--yes` to delete it:

```sh
npx tracemill@beta forget <project>
```

Close any Claude Code session in that project first: an open session can write its lines again.

Or remove that project's event folder directly:

```sh
rm -rf ~/.claude/pipeline/events/<project>
```

If you have already migrated logs into `trajectories.db`, run `npx tracemill@beta restore` afterward so the database matches the remaining logs (or remove the database as shown below).

### Delete all Tracemill data

```sh
rm -rf ~/.claude/pipeline
```

> **Note:** Check `~/.claude/pipeline/backups/` before deleting if you want to keep a copy of your logs elsewhere. Deleting `~/.claude/pipeline` cannot be undone.
