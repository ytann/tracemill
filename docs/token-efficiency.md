# Token efficiency

Of everything the model wrote for a goal, how much was on the way to a result that stood?

```
tokens <project>                                     the project and each goal in it
tokens <project> --weights input=1,output=5,cache-read=0.1,cache-write=1.25   also show weighted shares
tokens <project> --goal <key or name>                one goal, such as g3, with the steps that helped least
tokens <project> --aside <task>                      leave a task out as off topic
tokens <project> --keep <task>                       put a task back
tokens <project> --name "<goal>" --tasks <id,id>     make these tasks one goal
tokens <project> --unname "<goal>"                   take that name back
```

`--keep` undoes `--aside`. It also saves the task as "always counts" when the off-topic rule alone would leave it out; otherwise nothing is saved. `--unname` undoes `--name`: the tasks are sorted by the rules below again.

When `--goal` fits more than one goal, the command lists them with key, date and size, and ends with code 2.

Only output tokens count: what the model wrote. What it read again is not in the figure; see [All tokens](#all-tokens) below. No model is asked and nothing leaves your machine. The score does not use this figure.

The low end is the output the log ties to a result that stood; the high end adds output that nothing ties to one and nothing shows to be in vain. No tokens in the log means "not measured", never 0%.

## Goals

A session is never a goal. A goal is, in this order:

1. a goal you named with `--name`;
2. a git branch, over all its sessions. `main`, `master`, `dev`, `develop` and a detached head are shared, so they are not goals;
3. an outcome: the work of one session from a request to its proof.

Work goes on with the same outcome until you ask for something new after its proof. The recorder also starts a task when the stage changes, when a numbered agent starts, and when a session is picked up again; that is not a new request, and neither is "go" or "A". So a feature built in ten commits after one approved plan is one goal, not ten.

Tasks that led to nothing the log can show belong to no goal. They are one row, "in no goal", and count for the project: the goals and that row add up to it.

An outcome is called after the first request in it that says something, else after a commit (one that built something before one that only kept records), else after the files changed most ("work on invoice.ts"), with its date. Two goals with one name get the date, and the key if that is not enough. The key (`g1`, `g2`) counts goals from the first started. It can change when you name goals or leave tasks out.

## Proof that a result stood

- You marked the task as done.
- A commit you did not turn down right after, and that was not taken back with `git revert`.
- The last test run of a task passed, after something was changed, and the log holds the count of passed tests. A test command that only "ended well" is not enough: its output is often cut by another command, which ends well whatever the tests did.
- You approved the work right after it: "looks good", "approved", "commit it". A bare "yes" counts only when files were edited, because it mostly answers a question. "Go" and "continue" prove nothing.

## What ties work to a proof

A proof does not speak for all that came before it. Work is looked at in units: the main line of one task, and each run of a subagent. A unit reached the result when one of these holds, up to the time of the proof:

- **It holds the proof:** the commit, the test pass, the approved work.
- **It made the result.** For a commit: the files that `git add` or the commit names, else the files changed in the task since the last commit, else in the session. For a test pass: the last change before it, so three passing tests do not vouch for a whole day. For an approval: the files changed since your prompt before.
- **It shares a file with work that reached the result:** it used a file that such work changed later, wrote a file that such work used later (plans count), or changed a file that such work also changed.
- **It is a subagent** that such work started and that shares a file with it. A subagent with no file in the log counts only when a change by such work came right after its answer, before another subagent answered.
- **It is talk right before such work:** questions, answers and looking things up, with no other request in between.

This is repeated until nothing changes. It stays inside one goal. Shell commands that name no file go with their unit. Files that almost any work touches tie nothing: lock files, READMEs, manifests, changelogs, and any file used by more than a quarter of 20 or more units.

A long unit is not cut up: idle steps inside the main line of a task that ended in a commit count as reached.

## Where each token goes

Every token gets exactly one place, the first that fits:

| Place | When |
|---|---|
| Off topic | The task left no trace (no file, command, agent, decision or commit), is not a follow-up, an approval or a correction, and shares no meaningful word with the project. Left out of the figure altogether. When unsure, the task stays in. Your word beats the rule. |
| Failed calls | The call failed. A test run that found a failing test did its job, so it is not here. |
| Same step again | The same call straight after itself, with nothing changed in between and described the same way. |
| You corrected it | The work between your last prompt and a correction that rejects it. Files read there that the accepted work also used are kept. |
| Written, then replaced | An edit to a file that was later written anew from the start in the same goal, with no commit in between. |
| Task not done | The rest of a task you marked as not done. |
| Reached a result that stood | What is left in a unit that is tied to a proof, up to that proof, with the looks, checks and answers right after it. The next piece of work is not included, also when the log names no file for it. |
| No trace to a result | Everything else. This is not waste: the log just does not show that it helped. |

When you change your mind ("let's do a PDF instead"), the work before it is not waste. A "no" to an idea in a discussion is not either.

A message with several calls has one token count, logged on its first call or on the text before the calls. It is wasted only when all its calls were.

A session that goes on under a new id starts with a copy of the old one. Those tokens are counted once.

Shares are rounded each on its own, so a list can add up to 99% or 101%.

## All tokens

The efficiency figure counts only what the model wrote. After it, `tokens <project>` also shows all four token counts:

- **Read again from cache**: tokens read back from the prompt cache.
- **Written to cache**: tokens saved to the prompt cache.
- **New input**: input tokens not read from the cache.
- **Written by the model**: output tokens.

Each kind shows its count and its share of the total count. Copied steps from a resumed session are counted once, using the same rule as the efficiency figure.

When two or more agent types have tokens, the command shows one line for each agent type, with `main` first and the rest sorted by total count.

Different token kinds cost different amounts. Tracemill ships no prices. Pass `--weights input=..,output=..,cache-read=..,cache-write=..` from your own price list to see each kind's weighted share. All four parts must be present once, zero or more, and not all zero; a bad value ends with code 2.

If the log holds no token counts, this section says "not measured" (`null` in JSON). Older logs with output only say "The log holds no cache counts" and do not show cache shares as 0%. With `--json`, the output includes a `bill` object holding `total`, `rows`, and `weighted`.

## What it cannot see

- Commits and test counts that were not recorded. Logs recorded live by older versions hold few of them, and then the range is wide. `backfill <project folder> --out <new folder>` reads the transcripts again; `tokens <project> --root <new folder>` measures them.
- An answer that was used without a file or a change right after it, such as a test report that you acted on a task later. It stays "no trace to a result".
- Whether a shell command changed the files it names. `cat` and `sed` count as reading unless the call wrote 400 tokens or more; other commands that name files and do more than look count as changing them.
- What a shell command wrote. Work done through the shell can have "no trace to a result", and a file written again through the shell is not noticed. A shell command that ends with an error counts as failed, even when part of it worked.
- Your prompts past their first 200 characters, and the arguments of calls. Logs since 1.0.1-beta.2 hold a short hash of the arguments, so a repeated call is exact there; in older logs two reads of different parts of one file can look like a repeat.
- Work on another project in the same session, when it touched files. Leave it out with `--aside`.
- Whether the work was needed in that length. A long way to a good result counts as reached.
- Results you accepted without saying so, and commits made outside the session.

Corrections and approvals are recognised by their English wording.

What you name, leave out or put back is kept in `~/.claude/pipeline/token-goals/`, one file for each project, readable only by you. Delete the file to start over.
