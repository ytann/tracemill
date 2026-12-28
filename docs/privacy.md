# Privacy

Your logs stay on your machine. The only network calls Tracemill can make are the judge, if you turn it on, and one optional setup call on first use.

## Antigravity (agy)

The `agy` plugin records your sessions into the same folder, `~/.claude/pipeline/`, even if you do not use Claude Code. Recording and viewing call no model. The judge is off unless you turn it on: `npx tracemill@beta config judge agy --confirm-send-data` sends steps to Google through your `agy`. `npx tracemill@beta uninstall agy` removes the plugin and leaves your logs.

## Judge

The judge is off until you say yes. In Claude Code, Tracemill asks once in your first session; closing the question means no. If you agree, each report build sends a short description of steps not checked yet (stage, tool, command head, file paths, outcome, the start of your request, or the project name when no request was recorded) to your own Claude.

From 1.0.0-beta.2 it also asks once about each finished task as a whole: the first 80 characters of your request, the task type, how many steps it had and how many failed, up to 8 last steps with the same fields as above, whether the last test passed and whether a commit was made.

A yes you gave before covers this too, since the last two are worked out from steps it already covered. The first report after the update says so.

Turn it off with `config judge off`. Nothing goes to Google through agy unless you run `config judge agy --confirm-send-data`.

Steps go only to the company whose agent recorded them. Your Claude reads only steps recorded by Claude Code, and agy only steps recorded by agy: that company already holds them. Steps from your other coding agents, or from a session whose agent is not known yet, are held back and shown as not checked, never as 0.

To let the judge read them too, run `config judge.allow claude --confirm-send-data` (or `agy`) in a terminal, then `judge run <project>` to check the held steps now; `config judge.allow none` takes the yes back.

Jev, a hosted judge or an endpoint off this machine reads steps only with the yes you gave for its exact address: change the address and the yes no longer covers it. A local judge reads everything, since nothing leaves your machine.

## The one setup call

On first use Tracemill asks whether Claude Haiku may read your instruction files to learn how you name the stages of your work. If you say yes, these files are sent once to the Anthropic API through your Claude Code session:

- project `CLAUDE.md`, `.claude/CLAUDE.md`, `AGENTS.md` and `PROJECT_MANIFEST.md`
- your `~/.claude/CLAUDE.md`
- your `~/.claude/skills/*/SKILL.md`

Limits: at most 8 KB per file and 60 KB in all. No logs, prompts or code are sent. If you say no, nothing is sent.

## What is recorded

One event per step, appended to `~/.claude/pipeline/events/<project>/<session>.jsonl`:

- tool name and the first two words of a shell command (`pytest`, `git commit`); the second only when it is a plain subcommand
- file paths, at most 10 per event
- a short hash of the step's arguments, so that a repeated call can be told from a different one. The arguments are not kept. Secrets of a known shape are taken out before the hash is made; someone who can read the log could still test a guess of the whole call against it. The pages that `report` and `view` make hold a running number in its place
- outcome, token counts, cache hits, response delay, duration and timestamp
- for a failed step, one word for the reason from a fixed list (for example `file_not_read`), never the error text
- agent type, model, task name and the git branch
- for a locked list you made with `list`, its items, their check commands, your notes and how each check ended, in `~/.claude/pipeline/lists/`
- for a guard you switched on, which rule fired, on which tool and whether the step then worked, in `~/.claude/pipeline/guards/`
- stage moves, commits, decisions, interruptions and context losses
- permission prompts and answers, hook decisions and MCP call names
- names of the slash commands and skills used
- prompt text, cut to 200 characters; for a longer prompt also the one word after the cut that says what kind of work is asked, from a fixed list such as `fix` or `add`
- the model's reply, cut to 200 characters, when the reply used no tool
- shell/agent description, refusal reason, and questions put to you with your choice, cut to 200 characters
- commit subjects
- thinking text only when you set `"thinking": true` under `signals` in `~/.claude/pipeline/process-config.json`; otherwise only its length
- why a hook or a permission stopped a call only when content capture is on (`signals.content`); content capture also lets `query` answers include prompt text

## The trajectory database

Tracemill keeps a derived index of your event logs at `~/.claude/pipeline/trajectories.db` (with SQLite `-wal` and `-shm` files beside it). It holds the same redacted fields as the logs plus the file path and offset of each step.

- Permissions: mode 0600 (readable by your user only), matching the logs.
- Size: roughly 66 MB per million steps.
- Rebuildable: delete it and run `npx tracemill@beta restore` to rebuild it from the event logs.

## What a judge is sent

The judge says whether a step served the task's goal, and whether a finished task was done. It reads up to 8 recent steps from each task, whether or not a rule flagged them, and each step once. Each field is cut to 200 characters and redacted before it leaves.

| Judge | What is sent | Where it goes | When |
|---|---|---|---|
| Your Claude (Haiku) | Redacted step text (200 chars), tool/command head, outcome, stage, up to 10 paths, task goal (the start of your request), fixed rubric | Anthropic via your local `claude -p` on your Claude plan | Only after you say yes, or run `config judge claude` |
| Your `agy` CLI (Gemini Hydrogen) | Same redacted fields and rubric | Google / Antigravity via your local `agy -p` on your account | Only when you select `judge agy` |
| Local open model | Same redacted fields and rubric | A server on your own machine (Ollama or LM Studio) | Only when you select `judge local` (never switched silently) |
| Jev (TypeSafe) | Same redacted fields and rubric | `https://api.typesafe.ai`, with your key. On the pages we read, TypeSafe says it does not train on customer data and does not say how long it keeps it | Only after `config judge jev --confirm-send-data` in a terminal |
| Hosted judge (incl. `gemini` / `deepseek` presets) | Same redacted fields and rubric | The vendor HTTPS address you configure | Only after terminal setup with `--confirm-send-data` |
| Your own endpoint | Same redacted fields and rubric | The address you configure | Only after terminal setup with `--confirm-send-data` |

API keys for hosted judges or custom endpoints are read from the environment variable you name (`config judge.keyEnv`). Keys are never written to `process-config.json`, logs, or reports.

Results (yes, no or unsure, plus a short reason) are cached in `trajectories.db` per step or task and judge version. A token budget applies per build (default 100,000; `config judge.budgetTokens`) shared by both questions, and is shown on the Judge page. With no working judge, the AI-judged parts are left out.

## Errors and notices

When an import or the judge fails, Tracemill appends one redacted line to `~/.claude/pipeline/errors.log` (mode 0600, rotated to `errors.log.1` at 1 MB) and updates `~/.claude/pipeline/notice.json`. A short notice appears on the report page and in the status line. Nothing in `errors.log` is sent anywhere.

## Marked steps and tasks

`npx tracemill@beta judge mark` stores up to 30 marked steps once, globally, in `~/.claude/pipeline/judge-samples.json`. Each entry holds the project title and the start of the task prompt and goal (cut to 200 characters and redacted).

`judge mark --tasks` stores marked tasks the same way in `task-marks.json`, with their last steps. Neither file is deleted by `forget`. `judge test` sends the marked steps or tasks to the judge you chose, under the same rules as above.

## Secrets

Common shapes are replaced with `[redacted]` before anything is written: provider API keys and tokens, `Bearer` tokens, passwords in web addresses, values named like `API_KEY=` or `password:`, and private keys. Logs written by earlier versions are cleaned when read.

It does not catch every secret. A password written in a sentence, or a token with no known shape, is stored as typed. Read a page or report before you share it.

## What is not recorded

File contents and command output. The report renders prompt text as text, never as HTML.

## Session titles and branches

When building the report, Tracemill reads each session's title and git branch from your Claude Code transcripts and embeds them in the HTML file. Both can describe your work, so check them before sharing the file. The event log does not store them.

## The written report

Beside each page, Tracemill writes a Markdown report (`<project>.md`), and the page can copy or download it. It holds prompt text, commands, file paths and session names. It stays on your machine unless you share it or paste it into a model.

## Exports

The CSV and XES downloads hold times, steps, stages, outcomes and who acted, with no prompts or commands. `export --with-text` adds them.

## Past sessions at install

Only if you answer yes (Enter means yes; with no terminal it means no), the installer reads your Claude Code transcripts under `~/.claude/projects`, and the git history and `PROJECT_MANIFEST.md` of those folders. What it keeps is cut and redacted like recorded events.

`install agy` offers the same for your `agy` sessions from the past 30 days, read from `~/.gemini/antigravity-cli` without changing them.

## Imported logs

`import` reads the file you name and nothing it mentions. `import-agy` reads `~/.gemini/antigravity-cli` (or the file you name) read-only and never modifies those logs. Text is redacted and cut like recorded text, and stored in the same place with the same permissions. See [import-format.md](import-format.md).

## Saved groups

Groups of sessions and the theme choice you save in the report are kept in your browser's local storage, not in a file. Clearing browser data removes them.

## Backups and restore

`npx tracemill@beta migrate` copies your event logs to `~/.claude/pipeline/backups/` before building `trajectories.db`. `npx tracemill@beta restore` rebuilds `trajectories.db` from the current logs; `restore --logs <backupDir> --force` replaces the event logs from a backup after taking another backup first.

## Where it lives

Everything lives in `~/.claude/pipeline/`, outside your repositories. A session's log goes on in a new file (`<session>.part2.jsonl`) at 3.5 MB; logs written by an import rotate at 50 MB, keeping five. Logs, `trajectories.db`, `errors.log`, pages and reports are mode 0600 (readable by your user account only on Linux and macOS).

The event log is append-only for the agent: Tracemill refuses agent edits, writes and deletes there. This does not stop you from editing your own files.

`query` answers carry metadata only; prompt text and thinking are included only when content capture is on.

## Delete it

Run `npx tracemill@beta forget <case>` to preview what will be deleted (event folder, database rows, reports and what you said about its goals). Add `--yes` to delete them.

- Backups in `~/.claude/pipeline/backups/` are separate copies and stay until you delete them by hand.
- Marked steps in `judge-samples.json` and marked tasks in `task-marks.json` are kept for testing judges across projects.
- Guards you switched on (`guards/<case>.json`), their test results (`proofs/<case>.jsonl`) and a locked list (`lists/<project>.jsonl`) stay. The preview names them.
- Claude Code keeps its own transcripts. A later `backfill` in that folder reads them again.
- Browser local storage (saved groups, theme choice) stays in your browser.
- `npx tracemill uninstall` leaves logs in place.

Windows is untested; nothing here is claimed to work there.

Source for what is captured and stored: `hooks/process/`, `cli/trajectory/`, and `cli/judge/`.
