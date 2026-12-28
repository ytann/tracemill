<h1 align="center">Tracemill</h1>

<p align="center"><b>See what your coding agent really does. Fix what keeps going wrong. Check whether it helped.</b></p>

<p align="center">
<a href="https://www.npmjs.com/package/tracemill"><img src="https://img.shields.io/npm/v/tracemill/beta?label=npm%20beta" alt="npm beta"></a>
<a href="LICENSE"><img src="https://img.shields.io/github/license/ytann/tracemill" alt="License"></a>
</p>

<p align="center">
<a href="https://ytann.github.io/tracemill/demo/"><picture>
<source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/overview-dark.gif">
<img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/overview-light.gif"
alt="The Tracemill overview of a made-up project: a score of 90, the things to fix first, and the steps the agent takes with a red loop between running tests and fixing" width="100%">
</picture></a>
</p>

<p align="center"><a href="https://ytann.github.io/tracemill/demo/"><b>Open the live demo →</b></a></p>

```
npx tracemill@beta               # Claude Code
npx tracemill@beta install agy   # Antigravity (agy)
```

<p align="center"><a href="#get-going">Getting started</a> · <a href="#where-things-are">Where things are</a> · <a href="#claude-code-and-agy">Claude Code and agy</a></p>

Tracemill records your Claude Code or Antigravity (`agy`) sessions and turns them into one page you can open offline. Say yes when it offers to read your past sessions, and you have a report right away. Your logs stay on your machine.

## See where it goes round in loops

Every prompt, edit and test run becomes a map of how your agent works. Red shows where it fails and where it goes back.

<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/flow-dark.png">
<img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/flow-light.png" alt="A map of the steps from start to end. The test loop is marked in red: the agent runs the tests, they fail, it fixes and runs them again" width="620">
</picture>
</p>

## Fix what keeps coming back

Each repeated mistake gets one story: when it was seen, why it happens, the fix, and whether the fix helped. Copy the fix, change it, or turn it down.

<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/mistakes-dark.gif">
<img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/mistakes-light.gif" alt="Two repeated mistakes, one after the other: the story of each from seen to kept, a line for CLAUDE.md to copy, and the time it cost" width="100%">
</picture>
</p>

Want something firmer than a line in `CLAUDE.md`? A **guard** checks steps while the agent works. Tracemill tries it on your past sessions first, `prove` tests it on tasks with and without it, and `undo` takes it back.

## Follow the tokens

See what the agent was doing, where a step kept failing, and which tasks were finished in the end. Click a name to follow only its tokens, or switch to time.

<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/cost-dark.gif">
<img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/cost-light.gif" alt="Output tokens flowing from what the agent was doing to finished and unfinished tasks. Then only the tasks where a step kept failing are followed" width="100%">
</picture>
</p>

## Check whether a change helped

Changed a rule, a model or a branch? **Before and after** puts the two side by side with a dot for every task, and says so when there are too few tasks to tell.

<p align="center">
<picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/before-after-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/before-after-light.png" alt="Two groups of tasks compared side by side: the change on every row, and a dot for each task" width="100%"></picture>
</p>

<sub>All pictures are recorded from the real report, filled with a made-up project. They follow your light or dark theme, and so does the report.</sub>

## Your data stays yours

- **Local.** Logs are plain files in `~/.claude/pipeline`. No account, no upload.
- **0 tokens.** Recording and viewing call no model.
- **You decide.** The judge (an AI that checks steps and tasks) is off until you say yes. [What is recorded, and what can call a model](docs/privacy.md)
- **Nothing is guessed.** What was not measured says "not measured". A small sample is marked as one.

## Get going

You need Claude Code or Antigravity (`agy`), and Node 18 or newer. The page also needs [bun](https://bun.sh), and the installer asks before adding it.

Want to look first? [Open the live demo](https://ytann.github.io/tracemill/demo/), or run `npx tracemill@beta demo --out demo.html` (needs bun, installs nothing).

<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/getting-started-dark.png">
<img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/getting-started-light.png" alt="Install once with npx tracemill@beta (add install agy for Antigravity), work as usual, open your report with /process-view (agy: open the file), fix what repeats, then check it helped" width="100%">
</picture>

### One run, from your side

<img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/getting-started.gif" alt="A film of one run on a made-up project: install in a terminal, a session that is recorded, /process-view, then the report's overview and its repeated mistakes" width="100%">

A made-up project. The terminal is redrawn, the report is the real page.

| Step | Claude Code | `agy` |
|---|---|---|
| Start | Start a session. The first one says recording is on | Start a session |
| Work | Nothing to do | Nothing to do |
| Page is rebuilt | When a session starts and ends | After each turn |
| Open the page | `/process-view` | Open the file (below) and refresh |
| Worth a look | At most one line when a session starts | Not shown. Look at the page |
| Act on a finding | Copy the fix on the page, or `npx tracemill@beta guards <project>` | Same |
| Take it back | `npx tracemill@beta undo` | Same |

`<project>` is the name of the folder you work in.

### Where things are

| What | Where |
|---|---|
| Your report | `~/.claude/pipeline/viewer/<project>.html` |
| The same report as text | `~/.claude/pipeline/viewer/<project>.md` |
| Your logs | `~/.claude/pipeline/events/` |
| Settings | `~/.claude/pipeline/process-config.json` |
| The program | `~/.claude/pipeline-plugin/` |

The folders are under `~/.claude` even if you only use `agy`.

### Claude Code and `agy`

| | Claude Code | `agy` |
|---|---|---|
| Recording and the report page | Yes | Yes |
| Read past sessions | `backfill` | `import-agy` |
| Findings, `compare`, `export`, `lab`, `prove` | Yes | Yes |
| Guards: block, hint | Yes | Yes |
| Guards: ask you first | Yes | Yes, but not when `agy` is set to always proceed |
| `apply` a rule, `undo` it | Yes | Yes (rules go in `~/.gemini/config/rules/tracemill.md`) |
| Judge (off until you say yes) | Yes | Yes |
| `/process-view`, `/tracemill` | Yes | No |
| Status line, on-screen warnings, session-start line | Yes | No |
| `recover commits` | Yes | No |

Tested on Linux, less on macOS. Windows is untested. More in [Compatibility](docs/compatibility.md).

### Update, change, remove

| To | Claude Code | `agy` |
|---|---|---|
| Update | `npx tracemill@beta update` | `npx tracemill@beta update agy` |
| Change a setting | `/tracemill <setting> <value>` | `npx tracemill@beta config <setting> <value>` |
| Remove it (your logs stay) | `npx tracemill@beta uninstall` | `npx tracemill@beta uninstall agy` |

For VS Code and the stable version, see [Install](docs/install.md).

**Read on:** [Guide](docs/guide.md) · [Configuration](docs/configuration.md) · [Privacy](docs/privacy.md) · [Import other logs](docs/import-format.md) · [Troubleshooting](docs/troubleshooting.md)

## What comes next: a harness that learns from its own mistakes

The same model can do better or worse depending on the harness around it (the rules, tools and checks it works with). We want to measure that, and let the harness improve itself from its own logs: find a repeated mistake, turn the fix into plain code, test it on tasks it has not seen, then keep it or take it back.

<p align="center">
<picture>
<source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/growth-dark.gif">
<img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/readme/growth-light.gif" alt="Sample data: a line rises from 18% to 61% of tasks finished over nine rounds, with each added fix pinned to it, and two fixes that were removed again" width="100%">
</picture>
</p>

<sub>This page is not built yet. Every number in the picture is made up, and the demo labels it as sample data.</sub>

What we have measured so far is small. A local model (9B, on a laptop) built an app, with a harness shaped by earlier builds of a **different** app:

| Same model, same app | Checks passed, of 25 |
|---|---|
| Bare agent | 16 |
| With the harness | 22 and 20 |

That is two builds against one: a reason to test it properly, not a result. Reused code may explain most of it.

| | In this beta | Planned |
|---|---|---|
| Find repeated mistakes and draft a fix | Yes | |
| Test a guard with and without it (`prove`) | Yes | |
| Run the same tasks with two harnesses (`lab`) | Yes, but only tried on one tiny task with `agy` | |
| Fixes that are built, tested and kept or removed on their own | | Shown in the demo with sample data |
| Mistakes across all your projects | | Yes |
| Your own rules checked against what the agent did | | Yes, only after you say yes |

<details>
<summary><b>All screens</b></summary>

<table>
<tr>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/overview-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/overview-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/overview-light.png" alt="Overview" width="100%"></picture></a><br><b>Overview</b><br>The score, what to fix first, the steps and every call.</td>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/score-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/score-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/score-light.png" alt="Score" width="100%"></picture></a><br><b>Score</b><br>What stands between you and 100.</td>
</tr>
<tr>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/flow-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/flow-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/flow-light.png" alt="Flow" width="100%"></picture></a><br><b>Flow</b><br>Your steps from start to end, and where it goes back.</td>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/cost-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/cost-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/cost-light.png" alt="Cost" width="100%"></picture></a><br><b>Cost</b><br>Where tokens and time went, and what came of them.</td>
</tr>
<tr>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/mistakes-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/mistakes-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/mistakes-light.png" alt="Mistakes" width="100%"></picture></a><br><b>Mistakes</b><br>One story per repeated mistake, with a fix to copy.</td>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/evidence-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/evidence-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/evidence-light.png" alt="Evidence" width="100%"></picture></a><br><b>Evidence</b><br>Every finding, with the steps behind it.</td>
</tr>
<tr>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/files-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/files-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/files-light.png" alt="Files" width="100%"></picture></a><br><b>Files</b><br>The files that cause the most trouble per touch.</td>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/before-after-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/before-after-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/before-after-light.png" alt="Before and after" width="100%"></picture></a><br><b>Before and after</b><br>Two groups of tasks, and whether the difference is real.</td>
</tr>
<tr>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/setups-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/setups-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/setups-light.png" alt="Setups" width="100%"></picture></a><br><b>Setups</b><br>Which model or branch takes fewer detours, on which kind of work.</td>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/judge-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/judge-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/judge-light.png" alt="Judge" width="100%"></picture></a><br><b>Judge</b><br>Who decided whether each task was done. Shown with sample answers.</td>
</tr>
<tr>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/agent-access-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/agent-access-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/agent-access-light.png" alt="Agent access" width="100%"></picture></a><br><b>Agent access</b><br>A local database your agent can query, read-only.</td>
<td width="50%"><a href="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/tasks-light.png"><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/tasks-dark.png"><img src="https://raw.githubusercontent.com/ytann/tracemill/v1.0.1-beta.1/docs/screens/tasks-light.png" alt="Tasks" width="100%"></picture></a><br><b>Tasks</b><br>Every task by session, with all its steps.</td>
</tr>
</table>

</details>

<details>
<summary><b>All commands</b></summary>

Run them as `npx tracemill@beta <command>`, or `bun cli/main.ts <command>` from a clone. Every option is in [Configuration](docs/configuration.md#cli).

- `view`, `report`, `demo`: build the HTML report and Markdown summary.
- `config`: view or change allowed settings atomically (`.bak` kept).
- `facts`: print every figure a report shows, with its base and sample size, or `facts --diff` two saved `facts.json` files to see what changed and why.
- `query`: read-only answers (`score`, `failures`, `hotspots`, `steps`) from the local database.
- `migrate`, `restore`, `ingest`: back up logs, build or rebuild the trajectory database, and run background import.
- `recover commits`: find commits that older versions failed to record. It shows them first and changes nothing until you add `--apply`.
- `forget`: preview and delete one project's logs, database rows, reports and named goals (`--yes` to confirm).
- `judge`: mark 30 steps or tasks (`mark`, `mark --tasks`), test the active judge on them (`test`, `test --tasks`), or print judge status (`show`).
- `doctor`: check recorder health, bun, database and permissions.
- `flags`, `proposals`, `apply`, `hotspots`, `fix`: list findings, inspect or apply rule proposals, rank trouble files, and record fix outcomes.
- `gaps`: list mistakes that come back, work you repeat, and what goes with failed tasks.
- `tokens`: how much of what the model wrote reached a result that stood. How it is worked out: [docs/token-efficiency.md](docs/token-efficiency.md).
- `film`: an animated story from your logs, about detours, repeated mistakes or tokens, that you can edit and save as a video. `--story` plays one about anything. See [Film](docs/film.md).
- `outcomes`: what became of your recorded commits: taken back, still in the code, and what CI said.
- `checks`: which tasks changed files after their last test run. A fact, not a verdict.
- `list`: a list of items with checks that you approve. Agents work through it, and only a check that ran can mark an item as proven. See [The locked list](docs/guide.md#the-locked-list).
- `guards`: propose guard rules for a case and try each on its past sessions before anything is turned on.
- `prove <case> <guard> --plan <plan.json>`: test a guard on tasks with and without it, before you trust it. See [Prove a guard](docs/guide.md#prove-a-guard).
- `undo`: list the rule lines and guards you installed, or take one back in one command.
- `compare`, `export`, `import`, `import-agy`, `backfill`, `totals`: compare setups/runs, export CSV/XES, import other logs (including Antigravity `agy` CLI transcripts) or past transcripts, and print event totals.
- `samples`, `handcheck`, `baselines`, `statuscache`: check stored steps against logs, run 30-sample detector checks, store claim baselines, and refresh the status line cache.
- `lab`: run the same tasks with and without a harness, many times, keep every result, and report the lift (resumes after a stop). See [Compare two harnesses](docs/guide.md#compare-two-harnesses).

</details>

<details>
<summary><b>How is this different from <code>/insights</code>?</b></summary>

`/insights` has a model write about your habits across all projects. Tracemill keeps a record of one project: what was run, in what order and how it ended. You can use both.

| You want to know | `/insights` | Tracemill |
|---|---|---|
| How you tend to work, and what to try | Yes | No |
| A score for how the work was done | No | Yes, with its method shown |
| What happened while one feature was built | A summary at most | Pick the sessions on its git branch: every step, in order |
| Why something was flagged | The report's own prose | The events behind it, one click away |
| Whether a new rule in `CLAUDE.md` helped | Not measured | Counts before and after, for rules drafted from findings |
| Which model does better on bugfixes | No | Side by side, with small samples marked |
| A log for an audit or a process-mining tool | No | CSV and XES export |
| Cost in tokens | Uses them | 0 to record or view (optional judge, with its budget shown) |

</details>

<details>
<summary><b>Work on Tracemill</b></summary>

```
bun run test                          # viewer, report and CLI
TRACEMILL_SCALE=1 bun test cli/scale  # large logs
claude plugin test .                  # plugin
claude --plugin-dir .                 # run from this folder
bun scripts/readme-visuals.ts         # record the pictures above again
```

</details>

## Tell us what you think

Something broke, or a finding looks wrong? [Open an issue](https://github.com/ytann/tracemill/issues) with your OS and `claude --version` (or `agy --version`). Read a report before you share it: it contains your prompts.

MIT. See [LICENSE](LICENSE).
