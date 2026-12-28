# Configuration

Optional. Create `~/.claude/pipeline/process-config.json` with only the keys you want to change.

```json
{
  "viewer": { "autoBuild": true, "openOnStart": false },
  "thresholds": { "idleMs": 600000, "awayMs": 3600000, "loopCount": 3, "loopFailures": 2, "costTokens": 50000, "costMs": 900000, "too_few": 5, "stallCalls": 25 },
  "judge": { "kind": "claude", "budgetTokens": 100000 },
  "signals": { "permissions": true, "hooks": true, "mcp": true, "cache": true, "timing": true, "git": true, "tests": true, "content": false, "thinking": false },
  "allowedSkips": ["Beta", "Release"],
  "allowedLoops": [["Test loop", "Approvals"]],
  "stages": {
    "detect": "done",
    "tracker": { "file": "PLAN.md", "prefix": "Phase:", "names": ["Design", "Code"] },
    "commands": { "code-review": "Review" }
  }
}
```

## Config keys

The first 15 keys can be updated with `tracemill config <key> <value>` or `/tracemill <key> <value>`. Writes are atomic (mode 0600, previous file kept as `process-config.json.bak`) and take effect at once (judge settings apply on the next build). Other keys are edited by hand. A key with the wrong type falls back to its default.

| Key | Default | Effect |
|---|---|---|
| `judge` | off until you answer | Judge backend: `off`, `claude`, `agy`, `gemini`, `deepseek`, `jev`, `local`, `hosted`, or `endpoint`. Off-machine options (`agy`, `gemini`, `deepseek`, `jev`, `hosted`, `endpoint`) are terminal-only with `--confirm-send-data`. |
| `judge.budgetTokens` | `100000` | Most tokens the judge may use per build (whole number, 0 to 10,000,000). |
| `judge.keyEnv` | none | Name of the environment variable holding the judge API key (capitals, digits and `_`, starting with a capital). Key value is never stored. Set it with `--key-env` when you choose the judge: choosing `endpoint` or `jev` without it clears the name, so one judge's key never goes to another; so does a new `judge.url`, so name the key after the address. |
| `judge.model` | none | Optional judge model name (letters, digits and `. _ : / -`). |
| `judge.allow` | none | Let the judge read steps recorded by your other coding agents too, not only by its own company's agent: `claude`, `agy` or `none`. Needs `--confirm-send-data` in a terminal. |
| `judge.url` | none | Judge endpoint URL (`https://...`, or `http://` for localhost only). Non-local URLs require `--confirm-send-data`. |
| `thresholds.awayMs` | `3600000` (1 hour) | Gap in ms that means you had left; not counted as a wait (1,000 to 864,000,000). |
| `thresholds.costMs` | `900000` (15 min) | Time limit in ms for a high-cost finding (1,000 to 864,000,000). |
| `thresholds.costTokens` | `50000` | Token limit for a high-cost finding (1 to 1,000,000,000). |
| `thresholds.idleMs` | `600000` (10 min) | Gap in ms that counts as an idle or user wait (1,000 to 864,000,000). |
| `thresholds.loopCount` | `3` | Runs of the same step in one task before it can be a loop (1 to 1,000). |
| `thresholds.loopFailures` | `2` | How many of those runs must fail; `0` counts every repeat (0 to 1,000). |
| `thresholds.stallCalls` | `25` | Tool calls with no edit, commit or passing test before an Off track finding (1 to 10,000). |
| `thresholds.too_few` | `5` | Fewer tasks than this shows as "too few" in comparisons (1 to 1,000). |
| `viewer.autoBuild` | `true` | Rebuild the report at session start and end. `false` builds only with `/process-view`. |
| `viewer.openOnStart` | `false` | Also open the report in the browser at session start. |
| `stageOrder` | SoftDev stages | Expected order of stages. |
| `allowedSkips` | `["Beta", "Release"]` | Stages that may be skipped without a finding. |
| `allowedLoops` | `[["Test loop", "Approvals"]]` | Moves back that are not deviations. |
| `stages` | asked once | How stages are named. Delete the key to be asked again. |
| `stages.tracker` | none | A file in your project; the last line starting with `prefix` names the current stage. |
| `stages.commands` | none | Command or skill name to the stage it starts, used when stages are inferred. |
| `rules.off` | none | Built-in rules to switch off: `test-before-commit`, `read-before-edit`, `stop-after-two-failures`. |
| `rules.custom` | none | Your own rules, such as `{ "name": "Look before commit", "before": "Commit", "needs": "Read code" }`. |
| `warnings` | `true` | A notice on screen when a step of the current task keeps failing, and the one line at session start (Claude Code). |
| `mapping` | built in | Rules that turn tool calls into named steps such as "Run tests". |
| `signals` | metadata on, text off | Booleans: `permissions`, `hooks`, `mcp`, `cache`, `timing`, `git`, `tests` (on), `content`, `thinking` (off). |
| `rotation` | 50 MB, keep 5 | Log rotation (`maxBytes`, `keep`). |
| `scale` | `200000` | `maxEvents` loaded into a single report HTML file before taking a recent subset. |
| `tagger` | built in | Regex patterns for `approval` and `correction` prompts. |
| `intentMax` | `200` | Maximum characters kept for prompt and intent text fields. |

These settings send data off this machine: `judge agy`, `judge jev`, `judge hosted` (including `gemini` and `deepseek` presets), `judge endpoint`, a `judge.url` that is not localhost, and `judge.allow`. They print what is sent and where, and apply only in a terminal with `--confirm-send-data`.

Default fast models per harness/provider: `claude` uses `haiku` (`claude -p`), `agy` uses `gemini-4-hydrogen-low` (`agy -p`), `gemini` uses `gemini-2.5-flash` (`GEMINI_API_KEY`), `deepseek` uses `deepseek-chat` (`DEEPSEEK_API_KEY`; override with `--model deepseek-flash`), `jev` uses `jev-1.14.0` (`TYPESAFE_API_KEY`), and `local` uses an allowlisted Apache-2.0 model on Ollama or LM Studio.

## Commands

Registered inside Claude Code by `hooks/register.tsx`:

| Command | What it does |
|---|---|
| `/process-view` | Build the report for the current project and open it. |
| `/process-view <project>` | Same, for another project. |
| `/tracemill` | Print help and list every writable setting. |
| `/tracemill <setting> <value>` | Change one allowed setting (same rules as `config`). |
| `/tracemill judge off` | Turn the judge off. |
| `/tracemill judge claude` | Use your own Claude (Haiku, headless `claude -p`). |
| `config judge agy --confirm-send-data` | Terminal only. Use your own Antigravity CLI (`gemini-4-hydrogen-low`); steps go to Google. |
| `/tracemill judge local` | Use a local open model (Ollama or LM Studio; optional `--model NAME`). |
| `/tracemill judge gemini` | Refused in chat: prints the terminal command with `--confirm-send-data`. |
| `/tracemill judge deepseek` | Refused in chat: prints the terminal command with `--confirm-send-data`. |
| `/tracemill judge jev` | Refused in chat: prints the terminal command with `--confirm-send-data`. |
| `/tracemill judge hosted` | Refused in chat: prints the terminal command with `--confirm-send-data`. |
| `/tracemill judge endpoint` | Refused in chat: prints the terminal command with `--confirm-send-data`. |

Passing `--confirm-send-data` to `/tracemill` is always refused; settings that send data off your machine must be run in a terminal.

A session is filed under the name of the folder it started in, or of the project a `PROJECT_MANIFEST.md` edit moved it to. The report and `/process-view` use the same name.

## CLI

After install, type `npx tracemill@beta <command>` from any folder: it runs the installed program, so `bun cli/main.ts report` below is `npx tracemill@beta report`. The forms below are as typed from a clone or the plugin folder (`~/.claude/pipeline-plugin`), and match `USAGE` in `cli/main.ts`:

```
bun cli/main.ts backfill <projectFolder> [--out <eventsRoot>] [--until <ISO time>]       # import past transcripts for one project
bun cli/main.ts backfill --recent <days> [--max <n>]                                     # import recent projects (default max 10)
bun cli/main.ts totals --root <eventsRoot> --case <name> [--until <ISO time>]            # summarize event totals as JSON
bun cli/main.ts view <case> [--root <eventsRoot>] [--out <file>] [--compare <case2>]     # write the HTML report and <case>.md
bun cli/main.ts report [<case>] [--root <eventsRoot>] [--db <path>] [--out <file>] [--demo]  # build report from logs or db
bun cli/main.ts demo [--out <file>]                                                      # build report from made-up data
bun cli/main.ts flags <case> [--root <eventsRoot>]                                       # list findings
bun cli/main.ts gaps <case> [--order seen|rate|expected] [--check order] [--root <eventsRoot>] [--json]                                # repeated mistakes, repeated work, what goes with failed tasks
bun cli/main.ts tokens <case> [--goal <name>] [--weights input=..,output=..,cache-read=..,cache-write=..] [--json] [--root <eventsRoot>]                # how much of the output reached a result that stood, for the project and each goal
bun cli/main.ts tokens <case> --aside <task> | --keep <task> | --name "<goal>" --tasks <task,task> | --unname "<goal>"  # leave a task out as off topic, put it back, name a goal, or take the name back
bun cli/main.ts film <case> [--about detours|mistakes|tokens] [--since <date>] [--until <date>] [--captions off] [--out <file.html>] [--video <file.mp4>] [--gif] [--root <eventsRoot>]  # an animated story from your logs
bun cli/main.ts film <case> --init <story.json> | film --story <story.json> | film --demo  # write the story to edit it, play a story file, or a film from made-up data
bun cli/main.ts outcomes <case> --repo <folder> [--ci <file.json>] [--json] [--root <eventsRoot>]   # what became of recorded commits: taken back, still there, what CI said
bun cli/main.ts checks <case> [--json] [--root <eventsRoot>]   # tasks that changed files after their last test run; a fact, not a verdict
bun cli/main.ts list <project> --folder <path> --draft <items.json> | --approve | --next [--by <name>] | --submit <item> | --give-back <item> | --status | --finish | --mcp  [--json]   # a list of items with checks; only a check that ran can prove an item
bun cli/main.ts list <project> --folder <path> --add <item.json> | --set-check <item> --check "<command>" | --block <item> --reason "<text>" | --unblock <item> | --assume <item> --note "<text>"   # change a list
bun cli/main.ts guards <case> [--watch <id> | --on <id> | --off <id>] [--root <eventsRoot>] [--json]   # guards that would have fitted a case, tried on past sessions; switch one
bun cli/main.ts proposals <case> [--root <eventsRoot>]                                   # list drafted rule proposals
bun cli/main.ts proposals applied <id> --on <date> [--case <case>]                       # record a proposal applied by hand
bun cli/main.ts import <file> --case <name> [--root <eventsRoot>]                        # import a log from another harness
bun cli/main.ts import-agy <transcript.jsonl> --case <name> [--root <eventsRoot>] [--build]  # import one agy transcript
bun cli/main.ts import-agy --recent <days> [--max <n>] [--agy-dir <path>] [--root <eventsRoot>] [--build]  # import recent agy sessions
bun cli/main.ts export <case> --format csv|xes [--with-text] [--out <file>]              # export CSV or XES (--with-text adds prompts)
bun cli/main.ts compare <caseA> <caseB> [--root <eventsRoot>]                            # compare two cases by stage
bun cli/main.ts compare <case> --by harness|model|branch|run [--sides a,b] [--only dim=value] [--format md|csv|json] [--root <eventsRoot>]  # compare by problem type
bun cli/main.ts apply <proposal id> --text "<text>" [--case <case>] [--agent claude|agy] [--root <eventsRoot>]  # append an approved proposal to CLAUDE.md, or for agy to ~/.gemini/config/rules/tracemill.md
bun cli/main.ts undo [<id>] [--case <case>]   # list what was installed (rule lines, guards), or take one back
bun cli/main.ts migrate [--root <eventsRoot>]                                            # back up logs and build trajectories.db
bun cli/main.ts restore [--logs <backupDir>] [--force] [--root <eventsRoot>]             # rebuild db (or restore logs first with --logs)
bun cli/main.ts recover commits [<case>] [--apply] [--root <eventsRoot>]                 # find commits old versions missed; --apply backs up, then adds them
bun cli/main.ts facts <case> [--root <eventsRoot>] [--db <path>] [--out <file>] | facts --demo | facts --diff <a.json> <b.json>  # print a report's figures, or what changed between two facts.json files
bun cli/main.ts hotspots <case> [--root <eventsRoot>] [--window all|30d] [--limit <n>] [--format text|json] [--check stability] [--db <path>]  # rank trouble files
bun cli/main.ts samples [--count <n>] [--seed <n>] [--root <eventsRoot>]                 # verify stored steps against event logs
bun cli/main.ts handcheck draw <detector> --outputs <file> [--out <file>]                # draw a 30-sample set for hand-checking
bun cli/main.ts handcheck run <detector> [--set <file>] [--outputs <file>]               # score a detector on a marked set
bun cli/main.ts handcheck status                                                         # print hand-check pass/fail status
bun cli/main.ts handcheck experiments                                                    # list recorded hand-check experiments
bun cli/main.ts prove <case> <guard> --plan <plan.json>                                 # test a guard on tasks with and without it
bun cli/main.ts lab run <plan.json> [--max-runs N] [--minutes N] [--sealed]              # run the plan's jobs not yet finished; start again to resume
bun cli/main.ts lab report <plan.json> [--open-sealed]                                   # print finished share, lift and wins/losses of a plan's runs
bun cli/main.ts fix <option-id> accept|edit|reject [--text "<text>"] [--note "<text>"]   # record your decision on a fix option
bun cli/main.ts fix outcomes                                                             # list recorded fix decisions
bun cli/main.ts config [<key> [<value>] [--key-env NAME] [--model NAME] [--confirm-send-data]]  # show or update allowed config keys
bun cli/main.ts statuscache <case> [--root <eventsRoot>] [--db <path>]                   # refresh the file the status line reads
bun cli/main.ts baselines [--root <eventsRoot>]                                          # store claim baselines
bun cli/main.ts judge mark                                                               # mark 30 steps for testing judges
bun cli/main.ts judge test                                                               # test the active judge on marked steps
bun cli/main.ts judge mark --tasks [task id]                                             # mark tasks as done or not done, or change one mark
bun cli/main.ts judge test --tasks                                                       # test the active judge on marked tasks
bun cli/main.ts judge show                                                               # show active judge and tested scores
bun cli/main.ts query score|failures|hotspots|steps [--project P] [--session S] [--file F] [--mode M] [--scope session|project|week] [--window all|30d] [--limit N] [--json] [--refresh] [--root <eventsRoot>]  # read-only database queries
bun cli/main.ts doctor [--root <eventsRoot>] [--json]                                    # check hooks, bun, database and permissions
bun cli/main.ts forget <case> [--yes] [--root <eventsRoot>]                              # preview or delete one project
bun cli/main.ts ingest [--wait] [--root <eventsRoot>]                                    # import event logs into trajectories.db
```

Query commands are read-only and run in their own process; they never change a setting or touch a session. Each row carries the log file and offset it came from. The first query builds `trajectories.db` from your logs; `--refresh` reads new log lines first.
