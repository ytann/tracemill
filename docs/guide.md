# Guide

Each tab answers one question. To follow along, build the demo (a month of work on a made-up shop: 20 sessions, 110 tasks) with `npx tracemill@beta demo`.

The header shows the report title, your project, the time period, the **Search**, **Export** and **Settings** menus, and the **Dark** switch. The page only shows things: it never edits your config or calls a model. Whenever a setting or check needs a command, the page shows it with a copy button.

Every page opens with one question, one answer and up to four numbers. Hover a number to see what it counts and what its percentage is a share of. Links such as **How this is worked out ›** open a side panel with the method and the full lists; **Esc** or a click outside closes it.

## If a tab moved

Old links still work and open the page that took over.

| Before | Where it is now |
|---|---|
| Overview | Overview |
| Graph | Work → Flow |
| Timeline | Work → Tasks |
| Variants | Work → Paths |
| Agent runs | Work → Helpers |
| Flags, All findings | Troubleshoot → Evidence |
| Checks, Rules | Troubleshoot → Evidence, under **Rules, what each one checks** |
| Proposals, Causes and fixes | Troubleshoot → Mistakes |
| Harness → Gaps, Harness → Fixes | Troubleshoot → Mistakes |
| Harness → Growth, How it works now | Troubleshoot → Growth, How it works now |
| Compare → Runs | Compare → Before and after |
| Compare → Setups | Compare → Before and after → **Compare setups ›** |
| Usage, Compare → Cost | Work → Cost |
| Score → Method | Score → **How this is worked out ›** |

## Overview: what happened, and what next?

What this tells you: your overall score, the main issue holding it back, and where to look next.

The page opens with one headline sentence and four numbers: your score out of 100 with its grade, the time lost to repeated mistakes, output tokens per finished task, and how many of the tasks you asked for were finished.

Below them:

- **Must fix**: the three things to fix first, each with **Copy the fix**.
- **Every tool call**: one dot per call, in the order they ran. Red ones failed.
- **What your agent actually does**: the usual steps from your request to the commit. A bigger dot means more often; a red arc means it went back.

**Copy for an LLM** and **Download .md** give the report as plain text. **CSV** and **XES** export the raw events. Paste the text report into a model to ask where work was done twice, what you had to correct, or what rule would help. It includes your prompt text and file names.

## Score

What this tells you: how the work was done, across six areas, how the score is built, and how it sits beside public figures.

### Score

Shows your score from 0 to 100 and how many points each area takes off, the largest loss first, with the steps behind it. Under it: the score week by week, and what changed after a rule you added. The letter grade is on Overview only. **How this is worked out ›** lets you switch between **Project**, **Path**, **Session**, **Week** and **Task**. Six areas make up the score:

- **Success**: share of tasks finished cleanly and verified by checks or tests.
- **Reliability**: how often tool calls and repeated runs succeed without surprises.
- **Focus**: how tightly steps stayed on the task goal without loops or redone work.
- **Efficiency**: time and token use compared with your usual pace.
- **Autonomy**: how long runs moved smoothly before needing a prompt or reply.
- **Quality**: code and output quality across recorded edits and checks.

Each task is matched to a mode (**Build features**, **Fix bugs**, **Research**, or **Set up and ops**), and you can pick one to view its weights.

Every area carries a trust word:

- **Counted**: straight from your recorded steps. Nothing is guessed.
- **Checked**: a rule that passed a hand-check on 30 of your own cases (29 or more right). `npx tracemill handcheck status` lists which rules have passed; until one has, its area says Counted.
- **AI-judged**: an AI reads the step and answers. The active judge and its tested result appear under AI-judged areas.

#### Who decides whether a task was done

Success needs to know, for each task, whether it was done. The first of these that has an answer decides:

1. **Your own mark** (`npx tracemill@beta judge mark --tasks`).
2. **The logs**: tests, commits and your corrections.
3. **The judge**, only for tasks the logs cannot settle, and only after it got 27 of 30 of your marked tasks right.

A task nobody can settle is left out of the score. When the judge disagrees with your mark or with the logs, the page lists it and the score stays as it was.

If you have fewer than 20 finished tasks (ended in a commit or passing tests) across your projects, the page shows **Early estimate**: a steady score needs 20 finished tasks. A scope with fewer than 5 tasks shows **Small sample**. Click any area to filter the findings behind it.

### Benchmarks

What this tells you: public results for the models you can use, beside your own areas.

SWE-bench Verified and METR's time horizons show results we checked at the source, each with its date and, where published, its range. tau-bench and Terminal-Bench say "No current result we could check" instead of showing an old one. The page also names the models that did your work. Nothing is fetched while you work; the data ships with each release.

A public score depends on the harness around the model, so it is not your score. Read it as a rough signpost, not a prediction.

### How the score is worked out

What this tells you: how the score is put together, in plain steps. On the page it is in the side panel **How this is worked out ›**.

The same way Google Lighthouse scores a web page:

1. **Measure**: count what happened (loops, failures, tokens, tests).
2. **Compare**: set each number on a fixed scale that is the same for everyone, so 100 is strong and 0 is weak. Your own usual is shown beside it as "vs your usual", and does not change the grade.
3. **Weight**: six areas, weighted by the kind of work.
4. **Add up**: combine the areas into one score out of 100.

#### Reading the method in detail

Weights by mode (each column sums to 100%; an unused area drops out and the rest scale up):

| Area | Build features | Fix bugs | Research | Set up and ops |
|---|---|---|---|---|
| Success | 20% | 30% | 25% | 30% |
| Reliability | 10% | 10% | 10% | 30% |
| Focus | 15% | 25% | 20% | 10% |
| Efficiency | 15% | 10% | 25% | 10% |
| Autonomy | 10% | 5% | 20% | 10% |
| Quality | 30% | 20% | not used | 10% |

Efficiency compares you with your own usual, so it is shown but has no weight in the grade; it counts only in "vs your usual".

A score can have a number and no letter. That happens when nothing in the log shows whether the work was right, or when most tasks counted as done ended in a commit that no test, mark or check confirmed. A commit shows that work was saved, not that it was right. The Score page says which of the two it is.

The score is about how the work was done. It does not tell you that the result is right: on 507 runs of 39 benchmark tasks with hidden tests, all with one small model, the higher score went to the better of two runs of the same task 52% of the time (range 46% to 59%), which is no better than a coin toss.

Grades are fixed rules, not ranked against other people:

| Grade | Rule |
|---|---|
| A | 85 or more, and no area under 60 |
| B | 70 or more, and no area under 50 |
| C | 55 or more |
| D | 40 or more |
| E | under 40 |

**Self-preference note**: Claude judging Claude carries a self-preference risk, because a model family can rate its own work more kindly. Next to each judge you see its tested result on steps and tasks you marked, and you can switch to a local open model or another company's judge on the Judge page.

Use **Copy the method for an LLM** to paste the full rules, weights and active judge into any model. For the statistical terms behind the curves and checks, see [Reading the page in detail](#reading-the-page-in-detail).

## Work

What this tells you: what happened in your sessions, how steps connected, which paths tasks took, what helper agents did, and where the tokens and time went.

### Flow

What this tells you: where your agent's time goes from start to end, and where work goes back.

The headline names the main pattern (for example, a test, fix, test loop). The boxes are steps such as Reads code, Edits code, Runs tests and Commits, read from the top down. Solid lines show what came next (thicker means more often). Dashed red lines show where the agent went back. A shaded **test loop** band appears only when tests failed and were run again.

The right side holds the biggest findings, each as one number with its base. Switch between:

- **Main path**: the way forward only.
- **With go-backs**: adds the return arrows and failure counts.
- **Full view** (the third choice, the full graph of states): every state and move, including work handed to helper agents (see [Reading the page in detail](#reading-the-page-in-detail)).

Click a box and its numbers appear on the right. **More about this step ›** opens the side panel: what it was trying to do, what failed or was repeated, the paths through it, and its findings.

**How to read this ›** explains what each box counts, what the shares are of, and which calls are not drawn.

### Tasks

What this tells you: what happened in each task.

Tasks are grouped by session, newest first. Open a session for its tasks and pick one: the right side shows how long it took, how many events it holds, how many failed, and every event in order. Open an event for every recorded field: when and where, who, what, why, result and cost.

Tabs narrow the list to Prompts, Corrections, Failures, Commits, Decisions, Agents or Context loss. Search covers prompts, files and commands. Time runs from your prompt to the next one, pauses included. A task with one event reads "not measured". Clock times are UTC.

### Paths

What this tells you: the distinct paths tasks took, and how each path ended.

A task starts at your prompt and ends at the next one. **Key steps** compares changing, testing and committing only, so `Change, Test, Commit` is the clean path. **Detailed** compares every step instead, leaving out stage changes and back-to-back repeats.

Each row quotes a task that took the path, counts how many took it, shows mean time, and counts **Went round again** (tasks that tested again). Each task ends one of four ways: corrected, left failing, committed, or no signal. Rows with fewer than 10 tasks show "too few to judge". Open a row to link straight to its tasks.

### Helpers

What this tells you: what subagents ran, what they cost, and what they returned.

Lists each helper agent run with its task, type, model, span, call count, output tokens, new input tokens and cache read tokens. Top counts show total runs, agent output tokens, share of all output, summed time and the heaviest agent type. Open a run to jump to its events.

### Cost

What this tells you: where your output tokens and your active time went, and whether those tasks were finished.

Switch between **Tokens** and **Time**. The chart reads left to right: what the agent was doing, whether a step kept failing in that task, and whether the task was finished. Click a name to follow only its tokens or time; the headline and the numbers follow your pick. **See these tasks ›** opens them in Tasks.

- Not finished does not mean wasted.
- The middle task (the median) leaves out tasks that logged no tokens or time.
- **By agent and model ›** splits the output tokens by agent and by model, and lists the costliest steps when the report found any. Tokens logged without a model name show as **Not recorded**.

## Troubleshoot

What this tells you: what keeps going wrong, how to fix it, the proof behind each finding, and which files give trouble. (Formerly **Diagnostics** and **Harness**; links under `#problems/` and `#harness/` still work.)

### Mistakes

What this tells you: one story per repeated mistake, from the first time it was seen to a fix that stayed.

Pick a mistake on the left. **All**, **Not tested yet** and **Tested** narrow the list. For the one you picked:

- **Its story**: seen, why, fix, tested, kept. A hollow dot is a step not reached yet.
- **The fix**: the text to add, and what it costs in tokens. **More on this mistake ›** has the full chain of reasons and the other fixes.
- **How early it catches the mistake**: a prompt line depends on the model remembering it. A guardrail, a tool or a hook works every time.
- **What it costs**: time lost, tasks and sessions hit, and what the fix could save. Tokens lost read "not measured", because tokens are logged per reply and not per mistake.

The page changes nothing. **Copy the command** gives you a `tracemill fix` command to accept a fix; **Edit it first** and **Reject** do the same for the other choices. A rejected fix is not suggested again. Nothing is written to `CLAUDE.md` or skills until you approve.

### Growth and How it works now

These two pages are not built yet and say "Coming soon". **See how it would look with sample data ›** shows what they will look like, labelled as made up. The demo works the same way.

### Drafted rules

When a `CLAUDE.md` line is drafted automatically:

| Drafted when | What it says |
|---|---|
| A command fails 3 times or more | Names the command |
| You corrected Claude with a lasting wish ("never", "don't", "instead") | Your own words, to edit into a rule |
| A file is read 5 times or more across 2 sessions, and never edited | Names the file |
| A step keeps failing, a task costs much with nothing to show, or a stage is skipped | Says when to stop and check |
| Off track or Rough handoff in 2 tasks or more | Says to stop and re-plan, fix code before the test, or check state after a handoff |

Once a rule drafted from a finding is applied, the page compares how often that finding turned up before and since, per 100 tasks, when both sides have at least 10 tasks. Other things change too, so read it as a hint.

### Evidence

What this tells you: exactly what was flagged, grouped by kind, with the recorded step behind it.

The bar shows how the findings split. Open a group and pick a finding to see the rule that caught it and what was recorded. **More about this finding ›** shows how it was computed and the events behind it.

| Finding | Meaning |
|---|---|
| Idle wait | A long gap between two steps with nothing running. |
| User wait | A long gap before you answered a question. |
| Loop | The same step run three or more times in one task, with at least two failures. |
| Rework | A stage entered more than once in a run, such as back to Plan+build from Test loop. |
| High cost | A step or agent run over the token or time limit. |
| Off track | A test changed right after it failed, with no code change first; or 25 tool calls with no edit, commit or passing test. |
| Rough handoff | A failed step, a correction, or files read again within 5 tool calls of a compaction or an agent's answer. |
| Stage deviation | A stage skipped, or a move back that is not on your allowed list. |
| Context break | A compaction, handoff or restart. |
| Permission denial | A tool call refused before it ran. |
| Hook block | A configured hook stopped a call before it ran. |
| Tool error | A tool ran and returned an error. |

#### Rules, what each one checks

The last group on Evidence says whether work followed your own rules.

Three rules are built in: test before commit, read a file before editing it, and stop after two failures. Each shows how often it held and which tasks broke it. Switch them off or add your own under `rules` in `~/.claude/pipeline/process-config.json`.

While you work, a notice appears when a step fails twice running or keeps going round. Only you see it: nothing is sent to the model, so it costs 0 tokens. Set `"warnings": false` to turn it off.

At the start of a session you may also see one line, when a repeated mistake came back 3 or more times, a guarded mistake stayed away for 10 finished tasks, or your score stopped being an early estimate. Nothing new means no line. `agy` cannot show it.

**How the rules work ›** also lists planned live checks (guards). The ones that work today are in [Guards](#guards-rules-tried-on-past-sessions), from the terminal.

### Files

What this tells you: which files show up in trouble most often per touch.

Switch between **All history** and **Last 30 days**. Files are ranked by trouble events per touch, built from six signals: loops, reworked edits, failed tests, tool errors, your corrections naming the file, and reverts.

Each signal counts equally for now. A file with fewer than 3 sessions or 5 touches is marked **Low confidence** and shown without a rank. Pick a file to see its problems per touch against the project average, what went wrong, and a link to its steps. Files reads paths from tool events; it never reads your source code.

## Compare

What this tells you: how two stretches of work differ, and which setup did better by type of work.

### Before and after

What this tells you: what changed between two stretches of work, **A** and **B**.

Compare by **Session**, **Week**, **Branch** or **Model**. It opens on your two latest sessions with at least 5 tasks each, or the two latest when there are none. Each row shows A, B and the change from A, sorted into better, worse and no clear change. A change resting on too few events is drawn pale and gives no verdict. Averages divide by the tasks that were measured; hover one to see how many.

On the right, **Per task** shows every task as a dot, so you can see when one task pulls the average. **Read with care** says how many tasks each side has and whether a change was recorded between them.

Command line:

```
npx tracemill@beta view <case> --compare <case2>
```

### Compare setups

What this tells you: how two models, harnesses, branches, saved groups or runs compare on the same kinds of work.

Choose what to compare and optionally narrow it with **Only**. Each kind of work (bugfix, feature, refactor, test, docs, ops, design, research, general) gets a row per side: tasks, finished count, finish rate, loops, rework and detours per task, and steps to finish.

A detour is a loop or a return to a stage, counted once when a task has both. A side with fewer than 5 tasks in a type shows "too few". Click a side to see its tasks and why each got its type.

- A task counts as finished when it ended with a commit or a passing test run after its last failure, and you did not correct it.
- The type comes from fixed word and file rules, not a model, so read the reasons before trusting a row.
- Imported logs carry no git branch.

Command line:

```
npx tracemill@beta compare <case> --by model [--sides a,b] [--only branch=main] [--format md|csv|json]
```

## Gaps: repeated mistakes and repeated work

`gaps <case>` reads the logs you already have and lists three things: mistakes that came back in several tasks, sequences of steps you repeat, and steps that show up more with failed tasks than with finished ones. It uses no model. The last list shows what happens together, not what causes it. The contrast needs at least 10 failed and 10 finished tasks. `--json` prints everything.

A failed step is named by its one-word reason where the logs have it (for example "the file was not read first"), and the likely gap is named to match.

Each mistake also shows how often that kind of step fails, out of all the times it ran, with a range.

`--order rate` puts the steps that fail most often first, smoothed so that one failure in one try does not come out on top; `--order expected` weighs that by how often the step is used. The default is `--order seen`: the mistakes that came back in the most tasks first.

`--check order` tries the three orders on your own log: it ranks on the earlier tasks and looks at which order foretold more of the later failures.

## What became of the work

`outcomes <case> --repo <folder>` looks up the commits in your log in the project's git history: how many were taken back, how many are still in the branch, and how many of their lines are still there. Add what CI said with a file you make yourself:

```
gh run list --limit 200 --json headSha,conclusion,status > ci.json
npx tracemill@beta outcomes <case> --repo . --ci ci.json
```

It only reads, and nothing leaves your machine. Lines that are gone may have been improved, so this does not say the work was wrong. The score does not use it. After a rebase or a squash a commit has a new id, and its lines are left out of the count.

`checks <case>` lists the tasks that changed files after their last test run. Only edits made with the edit tools count as changes; a file changed by a shell command is not seen. It says when tests ran, not whether the work is right.

## The locked list

For work with many parts, you can write down the parts, each with a command that checks it. You approve the list and it locks. From then on, only a check that ran can mark an item as proven; nobody can just say so.

```json
{ "items": [
  { "id": "parser", "title": "Reads dates", "check": "bun test src/parser", "files": ["src/parser.ts"], "checkFiles": ["src/parser.spec.ts"], "needs": [] },
  { "id": "import", "title": "Imports a file", "check": "bun test src/import", "files": ["src/import.ts"], "checkFiles": [], "needs": ["parser"] }
] }
```

```
npx tracemill@beta list <project> --folder . --draft items.json
npx tracemill@beta list <project> --folder . --approve
npx tracemill@beta list <project> --folder . --next
npx tracemill@beta list <project> --folder . --submit parser
npx tracemill@beta list <project> --folder . --finish
```

- **Approve** shows every command that will be run, the files behind it, and whether those changed since you last approved. It asks you to type the project name. It needs a terminal, so a name sent through a pipe is refused.
- **Next** gives an item to whoever asks and holds it for 30 minutes. **Submit** runs its check, for at most 10 minutes. Set `reservationMinutes` and `checkMinutes` in the file to change that.
- An item goes **stale** when a file it names changes, or when an item it needs is no longer proven.
- **Finish** runs every check again on one version of the project. The list is complete only when all of them pass there. One more change and it is not complete any more.
- **Assume** lets you sign an item off without a check. **Block** says why an item cannot go on.
- An agent may add an item or change a check, but neither is run until you approve it.
- `--mcp` offers the same calls to an agent as an MCP server. Approving and signing off are not among them.

This keeps an honest agent honest; it is not a lock against a dishonest one. An agent that can run any command as you can also fake a terminal or edit the record. Files that git ignores are not looked at, unless an item names them. If a check starts a program that goes on after it, that program is not always stopped.

The folder must be a git project. A check should not write files that git does not ignore, or the final run does not count. A check that both passed and failed on one version proves nothing there. The checks are only as good as you write them: a list can be complete and the work still wrong. The record is in `~/.claude/pipeline/lists/`.

## Guards: rules tried on past sessions

`guards <case>` proposes a few guard rules from the mistakes in your logs, such as reading a file before editing it. Each one is tried on your past sessions first: how often it would have stepped in on a step that then failed, and how often on a step that worked. For a habit, such as running tests before a commit, it says how often it would have asked, and leaves the choice to you.

Every rule is off until you switch it on, and a change counts from the next session. Rules act in Claude Code and in `agy` (with the plugin installed).


- `guards <case> --watch <id>` counts what the rule would have done in real sessions and changes nothing.
- `guards <case> --on <id>` lets it act: a refusal with the reason, a question to you, or a hint after the step. A rule that refuses steps can only be switched on when its past or watched numbers earned it.
- `guards <case> --off <id>` stops it. Its record is kept.

A question needs someone to answer it: with nobody at the screen, the step does not run. If a rule breaks, the step goes through.

After a resume or a reload the rules start with an empty memory, so a file may have to be read once more. A command inside `bash -c "..."` is not seen. Past sessions are read from logs that hold only the first command of a chain, while a live rule sees every part, so the two counts can differ.

`undo` lists every rule line and guard you installed, and `undo <id>` takes the latest one of that name back. If nothing else changed since, the file is byte for byte what it was; if you edited it, only that change goes and the rest stays. The list is in `~/.claude/pipeline/installs.jsonl`.

When it is not certain what is yours and what is ours (the same line was there before, a file or the list was edited by hand or damaged), it changes nothing and says why. Rules installed before this list existed are taken out by hand.

Rules are kept in `~/.claude/pipeline/guards/<case>.json`, which the agent could also edit: they help it work, they are not a security barrier. `--json` prints the rules and their numbers.

## Compare two harnesses

`lab` runs the same tasks with one harness and with another, several times, and keeps every result. It reports each harness's finished share with its range, and the lift of each harness over the first one. Both harnesses must use the same model. The plan is one JSON file; paths in it are relative to the plan's folder.

```json
{
  "v": 1, "name": "bugfix-lab", "seed": 7, "repeats": 3, "timeoutMs": 600000, "checkTimeoutMs": 60000,
  "tasks": [
    { "id": "fix-parse", "set": "check", "dir": "tasks/fix-parse", "prompt": "Make the tests pass.", "check": ["bun", "test"], "protect": ["test/parse.test.ts"] }
  ],
  "harnesses": [
    { "id": "bare", "model": "my-model", "command": ["my-agent", "--model", "my-model", "{prompt}"], "env": {} },
    { "id": "with-rules", "model": "my-model", "command": ["my-agent", "--model", "my-model", "--rules", "rules.md", "{prompt}"], "env": {} }
  ]
}
```

- Each run copies `dir` to a new folder, runs the agent there, puts the `protect` files back, then runs `check`. Exit 0 is passed.
- `lab run plan.json --minutes 60` runs until the time is up or all runs are done. Start it again to continue: finished runs are not repeated.
- `lab report plan.json` prints the result. Runs are kept in `bugfix-lab.runs.jsonl` next to the plan. Under 20 tasks it gives numbers but no verdict.
- Changing a task or a harness in the plan starts its runs again. Older runs stay in the file and are left out of the report.
- Tasks with `"set": "sealed"` are for one final check. They run only with `lab run --sealed`, and their result shows only with `lab report --open-sealed`. Look once, at the end: results you tune against stop being a fair test.

A run that changes its task folder or the list of runs does not count, and the lab stops.

That catches changes, not reading: the agent's command runs with your own rights, so it could look up a protected test or a sealed task by its full path, and it can change anything you can. For results you publish, run the lab in a container that holds nothing else. Use a throwaway machine or a container for a plan you did not write.

### An agy plan

Both setups call `agy` in print mode with the same `model`. Here the second one also reads a rules file the task folder does not have by default:

```json
{
  "v": 1, "name": "agy-lab", "seed": 7, "repeats": 3, "timeoutMs": 600000, "checkTimeoutMs": 60000,
  "tasks": [
    { "id": "fix-parse", "set": "check", "dir": "tasks/fix-parse", "prompt": "Make the tests pass.", "check": ["bun", "test"], "protect": ["test/parse.test.ts"] }
  ],
  "harnesses": [
    { "id": "bare", "model": "agy-default", "command": ["agy", "-p", "{prompt}", "--output-format", "stream-json", "--dangerously-skip-permissions"] },
    { "id": "with-rules", "model": "agy-default", "command": ["sh", "-c", "mkdir -p .agents/rules && cp \"$HOME/my-rules.md\" .agents/rules/ && exec agy -p \"$0\" --output-format stream-json --dangerously-skip-permissions", "{prompt}"] }
  ]
}
```

- `--output-format stream-json` gives the tokens and the failed tool calls. With `json` you get the tokens only; with plain text, neither.
- `model` is a label. To fix the model, add `"--model", "<name from agy models>"` to each command.
- `--dangerously-skip-permissions` lets `agy` run commands with nobody there to answer. It runs with your own rights, so use a container or a throwaway machine for tasks you did not write. Leave it out if your `agy` settings already allow what the tasks need.
- Every run uses your signed-in `agy` and counts against its quota. Your rules in `~/.gemini/config/` apply to every setup.

## Prove a guard

`prove <case> <guard> --plan <plan.json>` tests whether a guard helps, with the same tasks run with it and without it.

1. Write a lab plan with one harness: the command that starts Claude Code with Tracemill in it, or `agy` (see [An agy plan](#an-agy-plan); the word `agy` must be in the command, or the guard is not put in). Give it tasks with `"set": "check"` that you did not use to find the guard. The first test of a project needs at least 8.
2. `prove demo read-before-edit --plan plan.json` writes a second plan next to it: your setup, and your setup with the guard. Run that one with `lab run`.
3. Run `prove` again with the new plan. It counts the tasks only one side passed and says "Proven" or "Not proven".

- Every test of a project makes the next one stricter, so trying many guards does not let a useless one through by luck. A verdict is final for that exact rule; a rule that changed has to be tested again.
- `prove` gives no result before every run is finished.
- Do not change the plan `prove` wrote. A changed plan gives no result, and once a plan has results, a second one for the same guard is refused. Tasks picked after a look at the results prove nothing.
- Two tasks with the same files and the same request or check are one task, and are refused.
- A run that breaks three times with the guard counts against the guard. A task that keeps breaking without the guard is left out. If too few tasks are left, no test is spent and you can make a new plan.
- `prove` cannot see everything: near copies of one task, or a record that was deleted (the runs, the plans or the verdicts), may not be found.
- A guard that was tested and not proven cannot be switched on, only watched. You can still switch on an untested one; `guards` then says there is no proof yet.
- A guard that asks you (such as running tests before a commit) cannot be tested: nobody is there to answer.
- In these runs Tracemill loads only the guard under test and adds nothing to your own logs.
- With `agy`, the lab puts the guard into each run's copy as a workspace hook (`.agents/hooks.json`), in both setups alike, and takes it out before the check.
- "Proven" means it helped on those tasks with that model. It says nothing about other work.

The record is `~/.claude/pipeline/proofs/<case>.jsonl`.

## Settings

What this tells you: which judge is active, your thresholds, what is recorded and sent, and where your trajectory database lives.

Every Settings page is read-only. To change a value, copy the shown command (`tracemill config <key> <value>` in a terminal, or `/tracemill <key> <value>` inside Claude Code). See [configuration.md](configuration.md) for every key.

### Judge

The judge is an AI that reads recorded steps and says whether they helped. It is off until you say yes. Its page is **Score → Judge**; Settings links to it.

The page shows who settled each task, whether the judge can be trusted, and the judges you can pick:

| Judge | Where it runs |
|---|---|
| Claude Haiku (the default for Claude Code) | Your Claude plan, through `claude -p` |
| Gemini Hydrogen (the default for `agy`) | Your `agy` account, through `agy -p` |
| Local open model | Your machine, with Ollama or LM Studio. Offered when found, never switched to silently |
| Jev | TypeSafe's decision service, with your key. It picks an answer and says how sure it is; under 0.7 counts as unsure |
| Gemini Flash or DeepSeek | Their API, with your key |
| Your own address | Any OpenAI-compatible server |

**Test it before you trust it.** The judge answers two kinds of question, and each has its own test:

| Question | You mark | Then run | It counts from |
|---|---|---|---|
| Did this step help? (Quality) | `judge mark` | `judge test` | 29 of 30 right |
| Was this task done? (Success) | `judge mark --tasks` | `judge test --tasks` | 27 of 30 right, with at least one in five of your marks done and one in five not done |

Until it passes, its answers are shown and do not change the score. With 30 marks the result is still rough: 27 of 30 right means somewhere between 74% and 97%. More marks narrow it.

The judge sees the first 80 characters of your request and the last steps, not your code. For a task it must point to the step that shows its answer, or the answer counts as unsure.

Judges that leave your machine through an API run only after a terminal command with `--confirm-send-data`. API keys come from an environment variable you name and are never stored.

### Thresholds

Shows each threshold used to raise findings, its current value, its default, and the command to change or reset it.

### Privacy and data

Summarises what is recorded, what is not recorded, where logs live, and what can leave your machine. Shows the commands to export data or delete one project with `tracemill forget <case> --yes`. See [privacy.md](privacy.md) for the full list.

### Agent access and trajectories

Shows where the local trajectory database lives (`~/.claude/pipeline/trajectories.db`), its size, what it holds, and whether 0.8.0 logs were imported with a backup taken first.

Read-only queries you can run from a terminal or script:

```
npx tracemill@beta query score --scope project --limit 5
npx tracemill@beta query failures --project demo-shop --limit 10
npx tracemill@beta query hotspots --project demo-shop --window 30d
npx tracemill@beta query steps --session demo-1 --limit 10 --json
```

Example text output from `query hotspots`:

```
hotspots: 2 shown of 2
  1. src/cart/total.ts  score 0.50  6 touches  3 trouble
  2. src/server/api.ts  score 0.25  4 touches  1 trouble
```

An MCP server giving coding agents the same four read-only queries (`claude mcp add tracemill -- tracemill mcp`) is planned for wave 2.

## Filters, Sessions and saved groups

What this tells you: how to narrow any report tab (except Compare) to the exact work you care about.

On the section line, **Filters** opens a pop-over to narrow by stage, by kind of problem (tasks with a correction, a failure, a tool error or a blocked step) and by period. **Clear all** shows everything again. The score is always for the whole project.

**Sessions** lists a project's sessions by git branch or day. Tick the ones that made up a piece of work and choose **Show as one process**. **Save as group** stores the selection in your browser only, so Compare can set a group or branch against another. Press **Escape** to close any pop-over or menu.

## Stages

On first use Tracemill asks once whether it may read your instruction files to learn how you name your stages. Stages then come from, in order:

1. `stages` in your config: your own stage file, or commands that start a stage.
2. A SoftDev `PROJECT_MANIFEST.md`.
3. Otherwise they are inferred from what happened: **Explore**, **Plan**, **Build**, **Test**, **Fix** and **Ship**.

Inferred stages are a guess. They work on logs you already have, and they never raise rework or stage deviation flags.

## First run

When a project has no recorded events yet, the page explains what to do next: start a Claude Code session in the project folder, work as usual, and refresh after your first session.

To look around right away, the page lists three commands:

```
npx tracemill@beta demo                          # made-up data
npx tracemill@beta backfill .                    # past sessions on this machine
npx tracemill@beta import <file> --case <name>   # log from another tool
```

## A review routine

1. After updating from 0.8.0, run `npx tracemill@beta migrate` once so logs are backed up and the trajectory database is built.
2. Work normally for a few days.
3. Open the report. Read the **Overview** headline and **Must fix**.
4. Open **Troubleshoot → Mistakes**. Check the steps behind each mistake and accept, edit or reject its fix.
5. A week later, check **Score** and **Compare** to see if the change helped.

To bring in history from before you installed:

```
npx tracemill@beta backfill --recent 30          # projects used in the last 30 days, at most 10
npx tracemill@beta backfill <projectFolder>      # one project
```

Logs from another harness come in through one format, described in [import-format.md](import-format.md):

```
npx tracemill@beta import <file> --case <name>
```

## Reading the page in detail

This section explains the statistical and graph terms used under the hood and in **How this is worked out ›** on Score:

- **Reference curve**: maps each raw measurement to 0–100 on a fixed scale of shipped anchor points (p10, p50, p90 percentiles). The grade always uses this scale. Your own history only feeds "vs your usual", which needs 20 finished tasks.
- **Percentile**: the value below which a given share of your past tasks fall (for example, p50 is your median).
- **Wilson 95% lower bound**: a conservative lower bound on a rule's pass rate. A rule scoring 29/30 right has a Wilson 95% lower bound of 83%.
- **Precision**: among items a rule or judge flagged, the share that were actually right on your 30 hand-checked samples.
- **Full state graph**: the third choice on Work → Flow. It shows every observed state and move, including work handed to helper agents.
