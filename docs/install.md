# Install

```
npx tracemill@beta    # 1.0.0 beta
npx tracemill         # stable 0.8
```

This is for Claude Code. For `agy`, see [Antigravity (agy)](#antigravity-agy).

The installer offers to read your past Claude Code sessions (projects used in the last 30 days, at most 10) and builds a page from one right away. It reads them on your machine and sends nothing.

Then start a new Claude Code session. The first one tells you recording is on and how to open the report.

## What you need

Node 18+ and Claude Code (CLI or VS Code extension). Recording works with just those. Seeing the page also needs [bun](https://bun.sh), because your machine builds the report. If bun is missing, the installer asks before adding it with `npm install -g bun`. Tested versions are in [Compatibility](compatibility.md).

## VS Code and other editors

If `claude` is not on your `PATH`, the installer looks inside common editor extension folders (`.vscode`, `.vscode-insiders`, `.vscode-oss`, `.cursor`, `.windsurf`). You can also set `CLAUDE_BIN=/path/to/claude`.

## From inside Claude Code

```
/plugin install pipeline --marketplace ytann/tracemill
```

## Antigravity (agy)

```
npx tracemill@beta install agy
```

You need `agy`, Node 18+ and [bun](https://bun.sh) (the installer offers to add it). You do not need Claude Code.

This installs an `agy` plugin named `tracemill`. It then offers to read your `agy` sessions from the past 30 days and open the page.

After that, every `agy` session is recorded by itself. After each turn the page is rebuilt at:

```
~/.claude/pipeline/viewer/<project folder name>.html
```

The folder is under `~/.claude` even if you only use `agy`. Open the file and refresh it. `agy` has no slash command for it.

| To | Run |
| --- | --- |
| Update | `npx tracemill@beta update agy` |
| Uninstall (removes the `agy` plugin; your logs stay) | `npx tracemill@beta uninstall agy` |
| Run any other command | `npx tracemill@beta <command>` |

`apply` writes an approved rule for an `agy` project to `~/.gemini/config/rules/tracemill.md`, which `agy` reads in every project. Tracemill does not make that file; the first `apply` shows the command that does. `undo` takes the rule back. For a project both agents worked on, `apply` picks the one used last; `--agent claude` or `--agent agy` picks.

Recording and viewing call no model. The judge is off unless you turn it on. This sends steps to Google through your `agy`:

```
npx tracemill@beta config judge agy --confirm-send-data
```

Guards you switch on with `guards` act in `agy` sessions too. A rule that asks has no effect when `agy` is set to always proceed; rules that block still do. The status line and on-screen warnings are Claude Code only for now.

### Import from a clone

To import without the plugin (read-only on `~/.gemini/antigravity-cli`):

```
bun cli/main.ts import-agy --recent 30 --build
bun cli/main.ts import-agy <transcript.jsonl> --case <project> --build
```

Re-running is safe: already-imported events are skipped automatically.

## Where the report is

In Claude Code, at the start and end of a session, Tracemill builds one HTML file at `~/.claude/pipeline/viewer/<project>.html`. Bookmark it and refresh. `/process-view` opens it, and `/process-view <project>` opens another project. Both print to your screen only (Claude Code 2.1.326 or later).

The **Copy for an LLM** button, and the `.md` file beside the page, give the same report as plain text. Read it before you share it, because it includes your prompts.

To see it with made-up data first, run `npx tracemill@beta demo --out demo.html` and open the file. It needs bun, but not Claude Code, and installs nothing.

## The judge

It is off until you say yes. It reads up to 8 recent steps from each task, and each finished task as a whole. What it sends is redacted: tool, command name, file paths, result, the first 80 characters of your request, and for a task also its type, how many steps it had, whether the last test passed and whether there was a commit. About 1,200 tokens an answer, at most 100,000 per report. Turn it off with `config judge off`. Pick where it runs:

| Harness / Provider | Command | Default fast model | Where it runs |
| --- | --- | --- | --- |
| Claude Code (CLI / VS Code) | `config judge claude` | `haiku` | Your Claude (`claude -p`) |
| Antigravity (`agy` CLI) | `config judge agy --confirm-send-data` | `gemini-4-hydrogen-low` | Your `agy` (`agy -p`) |
| Gemini API | `config judge gemini --confirm-send-data` | `gemini-2.5-flash` | Off-machine (`GEMINI_API_KEY`) |
| DeepSeek API | `config judge deepseek --confirm-send-data` | `deepseek-chat` (`--model deepseek-flash`) | Off-machine (`DEEPSEEK_API_KEY`) |
| Jev (TypeSafe) | `config judge jev --confirm-send-data` | `jev-1.14.0` | Off-machine (`TYPESAFE_API_KEY`) |
| Local open model | `config judge local` | Selene Mini 8B / Flow Judge 3.8B | This machine (Ollama / LM Studio) |

`--model <name>` picks another model. `config judge hosted` or `endpoint` takes any OpenAI-compatible server. Options that leave your machine always need `--confirm-send-data` in a terminal. A judge changes your score only after it passes a test on [your own marks](guide.md#judge).

## Update

For `agy`, see [Antigravity (agy)](#antigravity-agy).

Tracemill does not check for updates on its own.

```
npx tracemill@beta update
```

Start a new session afterwards. Your logs and config are kept. Run `bun cli/main.ts migrate` once if the report says the trajectory database is missing or old.

If you installed from the marketplace:

```
claude plugin marketplace update pipeline
claude plugin update pipeline@pipeline
```

To get these automatically, run `/plugin`, open Marketplaces, select `pipeline` and choose Enable auto-update.

## Uninstall

See [Uninstall](uninstall.md). For `agy`: `npx tracemill@beta uninstall agy`.
