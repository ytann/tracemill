# Changelog

All notable changes to Tracemill are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 1.0.1-beta.2

**Your score can change with this version, in either direction.** Three things were counted wrongly. The curve is now `default-2`, so do not compare a score with one from `default-1`.

- **A test run counts as passed only when the log holds a count of passed tests.** Before, `bun test | tail` counted as a pass whatever the tests did, because the shell line itself ended well. Such a run now leaves the task open: Success leaves it out instead of guessing. Where more tasks are left open this way than could be decided, Success is "not measured": failures would show and successes would not.
- **A repeated step is now the same call with the same arguments.** Before, two different scripts run one after the other looked the same and lowered Reliability. The recorder now keeps a short hash of each call's arguments, never their text, with secrets of a known shape taken out first. Older logs have no hash, so no step counts as a repeat there and Reliability can look better than it was. The score now says in how many tasks. `npx tracemill@beta backfill <project folder>` reads the transcripts again and adds the hash; your recorded logs stay as they are. (`backfill --recent` skips sessions that are already there.) Clicks and other calls to MCP servers are never counted as repeats.
- **A resumed session counts once.** Claude Code copies the old session into the new one, and both were counted. The score of a project or a week now keeps the copy that went on longer. The score of a single session is not affected.
- Token efficiency uses the hash too, where the log has it.
- The database moves to version 12 by itself. Logs are not changed.
- **No letter when nothing shows that the work was right.** The score keeps its number, but has no grade when Success could not be measured, or when most tasks counted as done ended in a commit that no test, mark or check confirmed. The Score page says why. No number changes because of this.
- **The score is now described as how the work was done.** The guide, Overview, Score and the text report say that it does not show whether the result is right. On 507 benchmark runs with hidden tests it put the better of two runs of the same task first 52% of the time (range 46% to 59%), no better than a coin toss.
- **`outcomes <project> --repo <folder>`** shows what became of the commits in your log: taken back, still in the branch, how many lines are still there, and what CI said if you give it a file. It only reads, and the score does not use it.
- **`checks <project>`** lists tasks that changed files after their last test run. It is a fact, not a verdict: in our own runs it did not go with wrong results.
- **`list`: a list of items that only checks can mark as done.** You approve the items and their check commands; agents take and submit them, from the terminal or over MCP. The list is complete only when every check passed on one version of the project. It is not a lock against an agent that sets out to cheat. See [The locked list](docs/guide.md#the-locked-list).
- `ingest` now also fills in sessions and tasks. Before, `query score` and others found nothing after an import by hand. A database that has the gap is repaired at the next import.
- **`tokens` shows all tokens**, also what was read again from the cache, for the project and each agent type. With `--weights` from your price list it shows where the cost is.
- `gaps` shows how often each kind of step fails, with a range. `--order` changes the order, and `--check order` tries the orders on your own log.
- `ingest` finishes an import that goes on in the background. Before, that second part stopped at once and the import stayed at "running".
- Two writes to the same file at the same moment no longer make one of them fail.
- A page made with `report` or `view` holds no hash of a call's arguments, only a running number, so it can be sent on.
- Taking secrets out of a text no longer takes very long on some unusual long texts.
- `guards` never writes over a rules file that it cannot fully read.
- A test run in the background, or turned round with `!`, no longer counts as a passed test for the commit guard.
- A command that ran and was told "permission denied" by the system is a failed step, no longer a refused one. This holds for new logs and new imports.
- A project name made of dots no longer reads outside the logs folder.
- Three more kinds of guard: a command that was not found earlier in the session, an edit that did not match its text and was not followed by a look at the file, and a command that is refused more often than it is let through. Each is offered only when it was right more often than wrong on your past sessions.

## 1.0.1-beta.1

- **`film` turns your logs into an animated story.** `film <project>` shows where work went off and came back, how long that took and what it cost in tokens. `--about mistakes` and `--about tokens` tell other stories. `--init` writes the story to a file you can edit, and `--story` plays any story file, so it can be about something other than logs. The page has a Save video button; `--video` saves it from the terminal and needs Chrome and ffmpeg. See [docs/film.md](docs/film.md).
- A film can show quotes from your prompts. The command says how many there are, and `--captions off` takes them out, in a saved story too.
- Detours are found from corrections you typed, in English and in common words only. Others are missed, so the real number can be higher.
- **Token efficiency: how much of what the model wrote reached a result that stood.** It has its own part under Score in the report, and `tokens <project>` prints it for the project and each goal. Off-topic talk is left out, and you can put a task back or leave one out. It is a range when the log cannot settle everything, and "not measured" when the log has no token counts. No model is asked. See [docs/token-efficiency.md](docs/token-efficiency.md).
- Token efficiency does not change your score.
- Projects recorded by older versions can show a wide range, because their logs hold few commits and test counts. The page and the command name the `backfill` command that reads them again.

## 1.0.0-beta.5

- README: getting started is now a sketch of the four steps and a short film of one run.

## 1.0.0-beta.4

- Antigravity (`agy`): guards switched on with `guards <project> --watch|--on <id>` now run in `agy` too, and commands that would change Tracemill's event log are refused, as in Claude Code. A rule that asks has no effect when `agy` is set to always proceed. If you installed for `agy` earlier, run `install agy` again.
- Claude Code: at most one line at session start when something is worth a look: a repeated mistake that came back 3 or more times, a guarded mistake absent for 10 finished tasks, or your score leaving its early estimate. `"warnings": false` turns it off.
- Fixed for `agy`: command names, MCP tool names, and the test and loop figures were wrong. To correct a project imported earlier, `forget` it and import again.
- `forget` also removes a project's pending session-start line and `agy` guard notes.

- **Tracemill now installs into Antigravity (`agy`):** `npx tracemill@beta install agy`. It needs `agy`, Node 18+ and bun, not Claude Code. Every `agy` session is then recorded, and the page is rebuilt after each turn at `~/.claude/pipeline/viewer/<project folder name>.html`. `update agy` and `uninstall agy` update or remove the plugin; logs stay.
- The judge stays off unless you turn it on. The status line and on-screen warnings are Claude Code only for now.
- **`apply` reaches `agy`:** for an `agy` project the rule goes to `~/.gemini/config/rules/tracemill.md`, with the same typed confirmation and `undo`.
- **`lab` and `prove` work with `agy`:** the guard under test acts inside the run, and tokens and failed tool calls are read from `--output-format stream-json`.
- `import-agy --recent` says how many older sessions `--max` left out, and `--build` builds a report for every project.
- Text that named Claude where it could be your `agy` data now says "the agent".
- `/process-view` no longer says it opened your browser when it could not, for example over SSH. It gives you the path to open yourself.

## 1.0.0-beta.3

- **The report no longer seems to reload** when you open Search, Export, Settings, Sessions, Filters or Demo. Each of those redrew the whole page, so its animations played again. Thanks to @aditya12398.
- **A relative project folder now works** when reading past sessions, for example `backfill .` or `./my-project`. Thanks to @aditya12398.
- `view` and `demo` work out the report once, not twice, so they finish sooner.

## 1.0.0-beta.2

- **You can see who decided each task.** Score has a new Judge page. Your own mark comes first, then tests, commits and corrections, then the judge, and only for tasks the logs cannot settle. Tasks nobody can settle are left out. Where the judge disagrees, the page lists it and the score does not move.
- **A judge has to earn its say.** Mark 30 tasks with `judge mark --tasks` and run `judge test --tasks`: its answers on tasks count from 27 of 30 right, with at least one in five of your marks done and one in five not done (or a judge that always says "done" could pass). Its answers on steps still need 29 of 30. The result shows its range, because 30 is a small number.
- **Score fix for projects with no commits recorded:** a task that ended on passing tests counted as failed there, against the rule on the page. It now counts as done, so Success and the score go up in those projects. Projects that record commits keep their numbers, unless you mark tasks or a judge passes its test.
- If a task goes on after the judge answered, that answer stops counting and the judge is asked again.
- **Jev is a new judge you can pick**, next to Claude Haiku, Gemini Hydrogen, local models, Gemini Flash, DeepSeek and your own address: `config judge jev --confirm-send-data`, with your key in `TYPESAFE_API_KEY`. It has been tested against made-up replies and not yet against the live service.
- **The judge now also reads finished tasks as a whole.** If it was already on, this starts with your next report, inside the same token budget. It sends the first 80 characters of your request, the last steps, the last test result and whether there was a commit. Turn it off with `config judge off`.
- **Privacy fix:** `judge test` could send marked steps recorded by another company's agent without the separate yes that a normal run asks for. It now holds them back too.
- **Key fix:** choosing `endpoint` without `--key-env`, or setting a new `judge.url`, no longer keeps the key variable of the judge you had before. In beta.1 that key was sent to the new address. If you did this with a key you care about, replace that key.
- `judge local` and `judge agy` no longer keep the model of the judge you had before, and `judge local` ignores an address that is not on this machine.
- What was called the AI check is now called the judge everywhere.
- **Work, Flow** shows its main findings as big numbers beside the diagram. Every note that stood under it is in **How to read this ›**, and each step's detail in **More about this step ›**.
- **Work, Tasks** groups tasks by session, with the picked task and its events on the right. A task's failed count no longer counts one failure twice, so it agrees with the Failures tab.
- **Growth and How it works now** say "Coming soon", with a link to see them with sample data. The sample fits on one screen.
- **Benchmarks shows results we checked at the source** (SWE-bench Verified and METR time horizons) in place of made-up ones, with published ranges. tau-bench and Terminal-Bench say there is no current result we could check. "The model" names the models that did your work, not the judge.
- Forgetting a project removes only its own task answers. README pictures follow your light or dark theme.

## 1.0.0-beta.1

- **A cleaner report.** Every page opens with one question, one answer and up to four numbers. Methods, caveats and full lists moved to a side panel you open when you want it. Pages use more of the window and the text is larger.
- **Diagnostics and Harness are one tab, Troubleshoot.** Mistakes tells one story per repeated mistake: seen, why, fix, tested, kept. All findings and Rules are now Evidence. Old links open the page that took over.
- **Cost moved to Work** and shows where output tokens and active time went, and whether those tasks were finished. Click a name to follow it. Output tokens by agent and by model, and the costliest steps, are in the side panel. The chart by day, the lists by activity and by stage, the thinking and waiting shares and the comparison with the period before are gone.
- **Compare opens on Before and after:** the change from A on every row, and a dot for each task. It starts with your two latest sessions that have at least 5 tasks. Setups is linked from there. Two sides with no recorded change between them now also get better or worse, with a note to read it with care.
- Averages on Compare and the middle task on Cost leave out what was not measured. Before, an unmeasured task could count as 0.
- Score shows how many points each area takes off. The letter grade is on Overview only.
- Overview no longer has the area radar, "Time by stage", "Task paths", or an example step and possible saving on each thing to fix.
- **The Sessions list works when you tick a box.** Before, only a click on the session's name counted, and with nothing ticked the button showed every session.
- A session that moved between projects or worktrees keeps the tasks of all of them, each scored with the project it was done in. Before, only the last folder read was kept, and a project could end up with no score.
- When you pick sessions, the pages that still show the whole project say so. A session with no name reads "Session" and the start of its id. "Copied" shows only when the text reached the clipboard.
- The costliest steps on Cost come from the output tokens in your logs. Tokens lost to a mistake read "not measured", because tokens are logged per reply and not per step.
- Long sessions are scored faster: a project with 10,000 steps took 1.2 s and takes 0.3 s.
- The tests run in 76 seconds instead of 214: `bun run test` runs the files side by side. Unused code left the package: the database score store and the evidence audit tools.
- **Active time no longer counts the wait before your next request.** It runs from one request to the next, long pauses left out, and is the same on Compare, on Overview, in the session picker and in `compare`. Compare could show "71% faster" for two sides whose tasks took equally long.
- **The demo shows a month of work:** 20 sessions on two made-up models, so Setups reaches a verdict, and an AI check that is on, with sample answers. `npx tracemill@beta demo` works before anything is installed, refuses options it does not know, and names every file it writes.
- **Settings no longer claims an import that did not happen.** "Imported from 0.8.0: Yes, with a backup taken first" showed for everyone. It now says yes only when the backup is on disk.
- On Overview, the fix for "Stop after two failures" opens the page with the line to copy. In a narrow window the fixes sit under the score instead of squeezing their text, and Cost shows its labels whole.
- Settings, AI check shows the tokens it used and how many of your marks it got right. It used to say 0 and "not tested" whatever happened.
- Reports with the AI check on are built faster: its answers are read once, not once per task. Scoring also reads what holds for a whole project once, not once per task. The demo with 110 tasks took 13 seconds and now takes about 2.
- "Why it happens" counts every failed run. It used to stop at 20.
- The weekly trend on Score names fewer weeks when they sit too close to read. The table under it has them all.
- The report is called **Tracemill Report**. Growth and How it works now are not built yet. They say so and show sample data, labelled as made up: at once in the demo, behind a link in your own report.
- A new README with moving pictures recorded from the report as it is now, in light and dark. Install details moved to `docs/install.md`.
- **Steps go only to the company whose agent recorded them.** A Claude Code session is checked only by Claude, an agy session only by agy. Anything else waits for your yes (`config judge.allow claude --confirm-send-data`), is counted as not checked, and is checked when you run `judge run` after allowing it.
- **Every figure comes from one place.** The report works out each number once, with its base and sample size, and writes them to `facts.json` beside the page; `npx tracemill@beta facts <project>` prints them and `facts --diff` says what changed between two reports. The same thing now has the same number on every page.
- **One meaning per word.** Task time, logged time and the agent's step time are named and defined where they appear. "Finished" means a commit or a passing test after the last failure, and a corrected task is never finished. "Loop" means only the test, fix, test loop; the other pattern is "Repeated failing step".
- **Redone work counts only returns** to a stage within a task, not every new task entering Build or Test (rules version 2). On the first, small demo the count fell from 70 to 14.
- **Autonomy divides all steps by all step-ins.** It used to average each task's own ratio, which pulled the score down for short tasks you never stepped into.
- **An area says Checked only when its rule passed a hand-check on file.** Before, every area claimed it.
- **`npx tracemill@beta <command>` runs the installed program**, so every command the report shows can be pasted as it is.
- The privacy page lists what is really recorded and sent: prompts and replies always (cut to 200 characters), what content capture adds, and how to turn each thing off.
- Fixes say what they could save, and only what the fix could save. A headline names the biggest difference by the same rule as its chart. Small samples give no verdict.
- `report` and `view` bring the database up to date before they read it. After an upgrade the report used to say "not scored yet" and "no failure modes" until `migrate` was run by hand.
- When the database cannot be read, the terminal and the report say "not read" and what to run, in place of an empty list.
- Mistakes also shows the repeated mistakes that `gaps` prints, marked as seen in your logs and not proven.
- **The AI check is off until you say yes.** Beta.2 ran it by default, while some pages said otherwise. Tracemill now asks once and says what is sent, where it goes and what it costs. Closing the question means no. If you never chose a judge, you are asked too. A judge you set by command keeps working. `config judge off` turns it off.
- The privacy page and README now say what the check really reads: up to 8 recent steps of each task, flagged or not, including the start of your request.
- An import or background AI check that fails leaves a notice: `doctor` shows it, and the details are in `errors.log`. The next good run clears it.
- An import that finished, or moved to the background, could be noted as still running, so a second one could start beside it. Fixed.
- **More tasks have a type.** Two new kinds: design (work in a design tool) and research (mostly looking, nothing changed). A word inside a folder or file name no longer decides the type.
- **Quiet commits count.** `git commit -q` prints nothing, and Tracemill only looked for git's printed line, so it missed nearly every commit made that way. It now records them. It leaves out commits that git refused or that may never have run.
- `recover commits` finds the commits older versions missed, from the transcripts on your disk. It shows them first, leaves out commits from work that was never logged, and backs up your logs before it adds any with `--apply`. It tells you to close open sessions first, because an open one would drop the added commits.
- `guards` says when the commit guard is missing only because the logs hold too few commits, and how to look for them.
- Stored tasks are written again once when the rules that sort them change, and when a session grew in an import that did not write tasks (`ingest`, `hotspots`).
- `apply` and `judge` marking now take the answer you type. Before, every answer was read as none and nothing was written.
- `prove` tests a guard on tasks with and without it, and calls it proven only when the result is very unlikely to be luck. A guard that failed its test cannot be switched on. `guards` says whether one that is on was proven.
- `undo` lists the rule lines and guards you installed, and `undo <id>` takes one back. If nothing else changed since, the file is byte for byte what it was.
- `prove` is harder to fool: one task under several names counts once, a plan changed after it was made gives no verdict, a second plan for the same guard is refused once the first has results, and two commands at once spend two tests. A task that always breaks no longer blocks a verdict. `guards` says when a guard that is on failed its test, and refuses `--on` when the record of tests is damaged.
- Installed copies run: the installer left out `bin/` and `package.json`.
- The page shows only guards that are really on. A test loop counts only when a test failed and tests ran again.
- `compare` covers whole projects and names a project it does not know. `forget` removes the page made by `report` and names what it keeps. `backfill` no longer puts commits made while no session was open on the agent. `config judge agy` says what is sent and where.
- The report names why steps fail (a module could not be found, the file was not read first) in Troubleshoot, `gaps` and Overview. To see it for sessions recorded before this version, run `backfill <project folder>`.
- Counts agree between pages. A failed call was counted twice on some pages, task totals included other projects, and "your usual" for the total and for the areas came from different sessions.
- Search finds commands and files, and the filters for stage, kind of problem and period work. They did nothing before. The page says "all history", which is what it shows; it used to say "last 30 days".
- In the flow, your next request is no longer drawn as Claude going back.
- Steps a new import leaves out also leave the database. They stayed before, and `doctor` then reported a mismatch that `migrate` could not mend.
- Damaged lines in Claude's logs or in Tracemill's own are said when they are skipped.
- `report`, `flags` and `compare` stop at a project they do not know and list the ones they do.
- `undo` does not switch a guard back on that failed its test. A guard whose test has results but no verdict stays off until `prove` gives one. Two commands that switch guards at the same time no longer lose one.
- The installer says where the program is.
- The flow counts only what each step says. `git add`, builds and unknown tools were counted as edits, and Claude's closing words and retry marks as fixes. The page now says how many other commands are not drawn. "Fixes" are edits made after a failed test run.
- The fix for tool errors names the errors your sessions hit most, and belongs in the project's own `CLAUDE.md`.
- Causes says in how many tasks a problem occurred. A high score with a low grade says which area holds it back, and a score from few tasks says so.
- `help` shows the commands most people need; `help all` shows every one.
- `undo` without an id lists each thing once, with how many older changes of it can be undone after it.
- Recording no longer stops without a word when Claude writes a line longer than 1 MiB, such as a pasted picture.
- **`backfill` keeps what it cannot read again.** It used to delete the whole earlier import first, so sessions whose transcripts Claude had removed since were lost, and a folder of the same name elsewhere wiped the first. The same goes for a transcript that was cut and for a subagent's file that is gone.
- `restore --logs` refuses the event folder itself, a folder that is not a backup, and a backup that was cut short.
- One damaged value, a stray file such as `.DS_Store`, or a line cut short by a crash no longer stops an import or spoils the next line. A file that cannot be read is named.
- `migrate` works while a session is writing, and still reports steps that are really missing.
- Files are swapped in whole, so a crash half way leaves the old one. A `restore` that was stopped half way is put right by the next one, and `doctor` says so.
- Secrets are found in more forms (`"STRIPE_KEY": "…"`, `DB_PASS: …`). After a colon, a value of letters only is still taken for ordinary text and kept. And `CACHE_KEY=user-list` or `MAX_TOKEN=4096` stays.
- What a session writes while `restore --logs` runs is kept in a backup.
- `uninstall` says "removed" only when Claude Code says the plugin is gone.
- More secrets are blanked before they are written: basic sign-in headers, passwords in options and variables, webhook addresses.
- `prove` counts only runs of its own model, harness and tasks.
- Cost says which rule "finished" follows, and "not measured" when the logs hold no token counts. Days are in UTC, as on the other pages.
- `npx tracemill@beta <command>` runs any command, and `uninstall` says so when it did not work.

## 0.9.0-beta.2

- The AI check runs in the background after every report build (`judge run <project>`, one at a time per project) and the report reads its cached answers, so builds stay fast and the next report is fuller. Judge rubric v2 reads step context and answers "unsure" far less.
- The score now covers real work (3 or more steps), not only tasks that ended in a commit or passing tests. A task with no result to check is left out of Success instead of scoring 0.
- Commits inside chained commands (`git add -A && git commit`) are now recorded, so tasks end as committed. Sessions recorded before this update need a re-sync to show their commits.
- Failure modes follow the current rules after `migrate`; loop evidence is the failing repeats and cost evidence the costliest events.
- agy is used only after `config judge agy --confirm-send-data`. Anyone who set it on beta.1 must run that again.
- VS Code users: the judge finds Claude inside the editor extension. The agy default model is `gemini-4-hydrogen-low`.

## [0.9.0-beta.1] - 2026-12-21

### Added
- **Five-tab report (`ReportBuilder`):** `Overview`, `Score`, `Work` (`Flow`, `Tasks`, `Paths`, `Helpers`), `Diagnostics` (`Causes and fixes`, `All findings`, `Files`, `Rules`), and `Compare` (`Setups`, `Runs`, `Cost`), plus read-only `Settings` pages (`AI check judge`, `Thresholds`, `Privacy and data`, `Agent access and trajectories`) and `First run` with health banners (`Log unreadable`, `Recorder off`, `Gap in the log`, `Importing`, `Demo data`).
- **Score and grade:** 0–100 composite score, grades A–E with a visual grade-band scale bar, weakest-axis drag line, inline evaluation-tier badge, six axes (`Success`, `Reliability`, `Focus`, `Efficiency`, `Autonomy`, `Quality`) with vertex labels and hover definitions, **five scoring scopes (`Project`, `Path`, `Session`, `Week`, `Task`)**, task-mode weighting that updates immediately, `Early estimate` / `Small sample` hover popovers, inline `Against public benchmarks` toggle, **plain-English Benchmarks reading guide**, and `Method` (with self-preference note and `Copy the method for an LLM`).
- **Failure modes and fixes (`Diagnostics → Causes and fixes`):** 8 failure modes with 5-step why chains, ranked fix options (`hook`/`tool`, `CLAUDE.md`, planned wave 2 `guard`), and exact filtered task drill-downs with a persistent `‹ Back` navigation stack.
- **Hotspots (`Diagnostics → Files`):** files ranked by trouble events per touch (`>= 3` sessions and `>= 5` touches), 30-day and all-history views, compact top-aligned layout with horizontal signal bars, per-file breakdown with `Why?` evidence links, and status line integration.
- **Work Flow & Tasks:** Sanzo Wada light/dark flow diagram, clickable **`SCORE`** column in `Work → Paths`, embedded interactive diagram with `Zoom − 100% +` controls, bounded scrollable `States` panel, sticky detail drawers, and exact event-ID / mode / file / path filtered drill-downs.
- **Trajectory database & CLI:** local SQLite derived index (`trajectories.db`), `migrate` (with timestamped backup), `restore`, `ingest` (budgeted 30 s rule), `query score|failures|hotspots|steps`, `hotspots`, `judge mark|test|show`, `config`, `baselines`, `handcheck`, `fix`, `forget`, and `doctor` (`--json`).
- **Live demo (`https://ytann.github.io/tracemill/demo/`):** self-contained single HTML report built from made-up data (`26` tasks, `22` finished, `6` sessions, `5` ranked hotspots, `8` failure modes, `0` network calls, personal paths scrubbed).
- **VS Code Claude & `agy` CLI support:** `npx tracemill` auto-detects the Claude Code binary bundled in VS Code, Insiders, VSCodium, Cursor, and Windsurf extension folders (or `CLAUDE_BIN`). Added `import-agy` (`--recent <days> [--build]`, read-only on `~/.gemini/antigravity-cli`) to import Antigravity CLI sessions, migrate, and build the report in one command.
- **Fast judge defaults (`agy`, `gemini`, `deepseek`):** added `AgyCaller`/`AgyJudge` (`config judge agy`, defaulting to `gemini-hydrogen-low` via `agy -p`), plus opt-in hosted presets `config judge gemini --confirm-send-data` (`gemini-2.5-flash`) and `config judge deepseek --confirm-send-data` (`deepseek-chat`, override with `--model deepseek-flash`). Default (`claude` Haiku) remains unchanged with no silent fallback.
- **Security, accessibility, and supply chain:** `SECURITY.md`, `docs/security-review.md`, `docs/THIRD_PARTY.md`, `docs/troubleshooting.md`, `docs/uninstall.md`, `docs/compatibility.md`, `CONTRIBUTING.md`, issue templates, draft `.github/workflows/release.yml`, `docs/superpowers/specs/benchmark-eval-tiers.md`, and tarball cleanup excluding tests/fixtures.

### Changed
- Renamed top tab label from `Problems` to **`Diagnostics`** (preserving `#problems/...` hash routes for compatibility).
- `ReportShell` uses a two-row header with connected sub-navigation (animating only on top-tab change), anchored `Sessions ▾` / `Filters ▾` popovers, and a contextual `‹ Back` history stack across drill-downs.
- `Score → Benchmarks` compares `%` to `%` and `min` to `min` directly from recorded events, with a plain-English 3-step reading guide.
- `Compare → Cost → By model` hides zero-usage `unknown`/`<synthetic>` rows when named models exist (noting omitted events below the table) and labels remaining unattributed rows **`Not recorded`**.
- `view` and `demo` now generate the v0.9 five-tab report by default (`view --legacy` preserves the 0.8 viewer during beta).
- `export` adds `--format md|html` alongside `csv|xes`.
- Dark muted token aligned to `#a89e8e` (matching Penpot board 27) and flat Sanzo Wada hairline styling across all report pages.
- `ReportShell` isolates `<div class="tm-page-host">` so sub-page redraws never clear health or truncation banners.

### Notes
- Benchmark figures in `cli/benchmarks/benchmarks.json` are `demo: true` example values until verified against published sources.
- Score curve anchors, floors, and mode weights are drafts until owner ranks 10 sessions (`X3`).
- Windows is untested and not supported.
- Beta release intended for feedback via `npm publish --tag beta` / `v0.9.0-beta.1` pre-release before cutting final `0.9.0`.
