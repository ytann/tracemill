# Process report: demo-shop

Period: all history · Generated: 2026-12-15 · 1515 events · 20 sessions · 111 tasks · Demo data
Database: 1515 steps, 111 tasks, 20 sessions

## Project summary

- Score: **90**
- Grade: A
- The score says how the work was done, not whether the result is right.
- Mode: build
- Judge: The sample judge
- Steps judged: 550 (498 yes, 33 no, 19 unsure). Sample answers for a made-up project. No model was called.
- Who decided whether a task was done: your marks 30, the logs 79, the judge 1, not settled 0 (of 110 tasks). Tasks not settled are left out of Success
- The judge on whole tasks: 110 tasks answered; 28 of 30 right on tasks you marked, 79% to 98% right at 95% confidence: passed, so it decides where neither you nor the logs do
- Confidence: normal (20 or more finished tasks)
- Tasks scored: 110 of 111 in this project. A task counts when it ended in a commit or passing tests, or took at least 3 steps
- Usual score (the middle one of your sessions here): 87 (+3)
- Curve: default-2

## Six axes

| Axis | Raw | Score | Weight | Trust | Evidence |
| --- | ---: | ---: | ---: | --- | --- |
| Success | 0.93 | 96 | 23.5% | your marks + logs + judge | 9 refs |
| Reliability | 0.90 | 76 | 11.8% | counted | 20 refs |
| Focus | 0.81 | 62 | 17.6% | counted | 20 refs |
| Efficiency | 1.09 | 73 | 0% | counted | 20 refs |
| Autonomy | 100.00 | 100 | 11.8% | counted | 20 refs |
| Quality | 0.98 | 100 | 35.3% | ai-judged | 20 refs |

## Where the judge disagrees

On 4 tasks the judge says otherwise than your mark or the logs. This never changes the score.

| Task | Request | Decided by | It was | The judge says | Step it points to |
| --- | --- | --- | --- | --- | --- |
| `demo-e/t5` | fix the count not updated after a refund | the logs | done | not done | `demo-e:73` |
| `demo-1/t2` | add a cart page and a checkout button | your mark | done | not done | `demo-1:35` |
| `demo-m/t3` | fix a card used twice at once | the logs | done | not done | `demo-m:37` |
| `demo-5/t2` | add coupon input field to cart page | your mark | done | not done | `demo-5:27` |

## Top failure modes

### Repeated failing step (retries)

The same step ran 3 times or more in one task and failed at least twice. Each failed run counts once, here or under a pattern higher in this list. The test loop on Work counts every test run after a failure instead.

- Count: 47 in 12 sessions (in 16 of 111 tasks)
- Lost time: 8m 37s · Tokens: 3,680
- Why chain (rule template):
  1. 47 failed runs came from a step that kept failing in its task.
  2. A step that keeps failing usually fails the same way until the approach changes.
  3. Each failed run cost its time again, and the agent's replies around it cost tokens.
  4. The repeats end only when the model changes its approach or someone stops it.
  5. A rule that stops after two failures forces that change earlier.
- Fix options:
  - **Guard**: A guard that warns at the second failed run is in this version (tracemill guards); one that stops the step and asks is not yet.
  - **Add a line to ~/.claude/CLAUDE.md** (~/.claude/CLAUDE.md): A rule that helps with this pattern in any project.
    Wording: "After two failed runs of the same step, stop and report the failure before a third attempt."
- Sample events:
  - `demo-n:70` 14 Dec 09:45 Bash pytest (fail)
  - `demo-n:65` 14 Dec 09:44 Bash pytest (fail)
  - `demo-n:60` 14 Dec 09:44 Bash pytest (fail)

### Redone work (rework)

The work went back to a stage it had already been in before the next commit. A new piece of work after a commit starting the stages again is not rework.

- Count: 125 in 19 sessions (in 48 of 111 tasks)
- Lost time: 2m 5s · Tokens: not measured
- Why chain (rule template):
  1. The run went back to an earlier stage 125 times.
  2. A stage is finished when its output is accepted; going back means the output was not accepted or was wrong.
  3. Each return repeats steps that were already paid for.
  4. The cause is usually a gap in the earlier stage's output that only showed up later.
  5. Checking the output before leaving a stage moves the discovery earlier, when it is cheaper.
- Fix options:
  - **Guard** [planned]: Ask before going back to an earlier stage.
  - **Add a line to ~/.claude/CLAUDE.md** (~/.claude/CLAUDE.md): A rule that helps with this pattern in any project.
    Wording: "Do not go back to an earlier stage without saying why and what changed."
- Sample events:
  - `demo-n:74` 14 Dec 09:45 stage_move Test (unknown)
  - `demo-n:71` 14 Dec 09:45 stage_move Fix (unknown)
  - `demo-n:69` 14 Dec 09:45 stage_move Test (unknown)

### Trouble after a reset

After the conversation was compacted or a helper agent reported back, a failed call, a correction or files read again came within 5 calls.

- Count: 4 in 1 session (in 3 of 111 tasks)
- Lost time: 25s · Tokens: 200
- Why chain (rule template):
  1. Within a few steps after a reset, the work hit trouble, 4 times.
  2. A reset drops detail the model had: which files were changed, which branch it was on, what the last test said.
  3. The model then acts on a memory that is partly gone, so it edits or reads the wrong file, or repeats work.
  4. The trouble shows as a failed step, a correction from you, or files read again.
  5. Checking the changed files, the branch and the last test result right after a reset rebuilds what was lost.
- Fix options:
  - **Guard** [planned]: After work is passed to a helper agent or a new conversation, list the changed files and the branch before the first edit.
  - **Add a line to ~/.claude/CLAUDE.md** (~/.claude/CLAUDE.md): A rule that helps with this pattern in any project.
    Wording: "After a handoff or compaction, check the changed files, the branch and the last test result before changing anything."
- Sample events:
  - `demo-2:56` 6 Dec 09:32 Read src/server/api.ts (ok)
  - `demo-2:46` 6 Dec 09:21 Read src/server/api.ts (ok)
  - `demo-2:28` 6 Dec 09:04 Bash pytest (fail)

### Syntax errors in edits

An edit to a file is followed within 3 steps by a failed check, and then by another edit of the same file within 3 steps.

- Count: 3 in 3 sessions (in 3 of 111 tasks)
- Lost time: 9s · Tokens: 1,800
- Why chain (rule template):
  1. An edit to page.tsx left the file in a state the language could not read.
  2. The next check failed, so 3 steps were spent on one slip.
  3. Everything after a failed check sits on a file that does not work, so the fix has to come first.
  4. The model edited the same file again, which means the first edit was not checked when it was made.
  5. A check that runs right after every edit would have caught it at the cost of one step instead of three.
- Fix options:
  - **Check each edited file with a hook** (.claude/settings.json): A hook runs a syntax check on every file Claude edits and shows the error straight away.
    Wording: "mkdir -p .claude && { [ -f .claude/settings.json ] || echo "{}" > .claude/settings.json; } && jq --argjson h '{"matcher":"Edit|Write|MultiEdit","hooks":[{"type":"command","command":"f=$(jq -r \".tool_input.file_path // empty\"); case \"$f\" in *.ts|*.tsx|*.js|*.jsx|*.mjs) bun build --no-bundle \"$f\" >/dev/null || exit 2;; *.json) jq empty \"$f\" || exit 2;; *.py) python3 -m py_compile \"$f\" || exit 2;; esac"}]}' '.hooks.PostToolUse = (.hooks.PostToolUse // []) | if any(.hooks.PostToolUse[]; .hooks[0].command == $h.hooks[0].command) then . else .hooks.PostToolUse += [$h] end' .claude/settings.json > .claude/settings.json.new && mv .claude/settings.json.new .claude/settings.json"
  - **Guard** [planned]: Hold the next step until the edited file parses.
  - **Add a line to ~/.claude/CLAUDE.md** (~/.claude/CLAUDE.md): A rule that helps with this pattern in any project.
    Wording: "After editing a file, check that it parses before you move on."
- Sample events:
  - `demo-5:22` 13 Dec 09:11 Edit src/cart/page.tsx (ok)
  - `demo-3:22` 8 Dec 09:11 Edit src/server/pay.ts (ok)
  - `demo-1:40` 4 Dec 09:48 Edit src/cart/page.tsx (ok)

### Tool error

A tool call failed and returned an error, so its friction record has the kind tool_error.

- Count: 2 in 2 sessions (in 2 of 111 tasks)
- Lost time: 6s · Tokens: not measured
- Why chain (rule template):
  1. The call to Bash (psql) failed.
  2. A failed call returns an error instead of a result, so the step produced nothing.
  3. The errors here: no connection (1), it took too long (1).
  4. Calling again without reading the error repeats the failure.
  5. Reading the error first, or checking that the file or command exists, turns a retry into a fix.
- Fix options:
  - **Guard**: A guard that warns when a call that just failed is repeated unchanged is in this version (tracemill guards); one that blocks the repeat is not yet.
  - **Add a line to ./CLAUDE.md** (./CLAUDE.md): For this project only: the errors its sessions hit most often. Put in the command that works here.
    Wording: "Run slow commands in the background or with a longer time limit."
- Sample events:
  - `demo-3:28` 8 Dec 09:12 Bash psql: no connection (fail)
  - `demo-2:50` 6 Dec 09:21 Bash curl: it took too long (fail)

### Permission denial

A tool call was denied, so its friction record has the kind permission_denial.

- Count: 1 in 1 session (in 1 of 111 tasks)
- Lost time: 4s · Tokens: not measured
- Why chain (rule template):
  1. The call to Bash (curl) was denied.
  2. A denial means the permission rules did not cover this action, or you declined it.
  3. Repeating the call, or going round the denial, cannot work without a change to the rules or a new approach.
  4. Each denied call still cost a step and interrupted the work.
  5. Allowing the safe, repeated actions in settings, or telling the model to ask instead of retry, removes the interruption.
- Fix options:
  - **Guard** [planned]: Ask once and remember the answer instead of retrying a denied call.
  - **Add a line to ~/.claude/CLAUDE.md** (~/.claude/CLAUDE.md): A rule that helps with this pattern in any project.
    Wording: "When a tool call is denied, do not retry it; ask which permission to grant or choose another way."
- Sample events:
  - `demo-2:21` 6 Dec 09:03 Bash curl (fail)

### Hook block

A hook blocked the call, so its friction record has the kind hook_block.

- Count: 1 in 1 session (in 1 of 111 tasks)
- Lost time: 3s · Tokens: not measured
- Why chain (rule template):
  1. A hook blocked the call to Bash (git).
  2. A hook is a rule you or a plugin set; a block means the action broke that rule.
  3. The block message names the rule, so the model can change the step instead of repeating it.
  4. Repeating the same step gets the same block.
  5. Telling the model the rule up front, in CLAUDE.md, avoids the blocked attempt.
- Fix options:
  - **Add a line to ~/.claude/CLAUDE.md** (~/.claude/CLAUDE.md): A rule that helps with this pattern in any project.
    Wording: "When a hook blocks a step, read the block message and change the step; do not repeat it."
- Sample events:
  - `demo-4:9` 11 Dec 09:00 Bash git (fail)

## Ranked hotspots

| Rank | File | Confidence | Touches | Sessions | Trouble | Trouble/Touch | Tokens |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | `src/cart/total.ts` | Reliable | 23 | 6 | 15 | 0.65 | 8,370 |
| 2 | `src/search/query.ts` | Reliable | 12 | 1 | 6 | 0.50 | 5,580 |
| 3 | `src/orders/detail.tsx` | Reliable | 10 | 2 | 5 | 0.50 | 4,380 |
| 4 | `src/server/session.ts` | Reliable | 10 | 2 | 5 | 0.50 | 3,300 |
| 5 | `src/server/cache.ts` | Reliable | 10 | 1 | 4 | 0.40 | 4,380 |
| 6 | `src/shipping/rates.ts` | Reliable | 13 | 1 | 5 | 0.38 | 5,640 |
| 7 | `src/search/list.tsx` | Reliable | 17 | 4 | 6 | 0.35 | 5,880 |
| 8 | `src/email/queue.ts` | Reliable | 7 | 2 | 2 | 0.29 | 2,580 |
| 9 | `src/notify/send.ts` | Reliable | 8 | 1 | 2 | 0.25 | 3,180 |
| 10 | `src/orders/list.tsx` | Reliable | 8 | 1 | 2 | 0.25 | 3,180 |
| 11 | `src/routes.ts` | Reliable | 19 | 8 | 4 | 0.21 | 5,400 |
| 12 | `src/server/api.ts` | Reliable | 25 | 9 | 5 | 0.20 | 7,950 |
| 13 | `src/cart/page.tsx` | Reliable | 15 | 4 | 3 | 0.20 | 5,430 |
| 14 | `src/server/pay.ts` | Reliable | 26 | 8 | 5 | 0.19 | 9,180 |
| 15 | `src/gifts/card.ts` | Reliable | 7 | 1 | 1 | 0.14 | 2,580 |

## Sessions

| Session | Title | Branch | Events | Tasks | Corrections | Failed calls | Score |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| `demo-1` | Cart and checkout screens | feature/checkout | 62 | 5 | 1 | 2 | 81 (B) |
| `demo-2` | Card payments | feature/checkout | 78 | 5 | 1 | 3 | 82 (B) |
| `demo-3` | Fix rounding in totals | fix/rounding | 45 | 4 | 0 | 2 | 91 (A) |
| `demo-4` | Webhook retries and API | fix/webhooks | 49 | 4 | 1 | 2 | 74 (B) |
| `demo-5` | Discount coupons and tax | feature/coupons | 52 | 4 | 0 | 2 | 93 (A) |
| `demo-6` | Release 1.0 and deploy | main | 34 | 4 | 0 | 0 | 98 (B) |
| `demo-a` | Product list and search | feature/search | 108 | 7 | 0 | 8 | 81 (C) |
| `demo-b` | Sign-in and accounts | feature/accounts | 76 | 6 | 0 | 3 | 91 (A) |
| `demo-c` | Order history | feature/orders | 102 | 6 | 0 | 9 | 73 (C) |
| `demo-d` | Email receipts | feature/email | 65 | 6 | 0 | 2 | 92 (A) |
| `demo-e` | Stock levels | feature/stock | 83 | 6 | 0 | 4 | 89 (A) |
| `demo-f` | Reviews and ratings | feature/reviews | 85 | 6 | 0 | 5 | 86 (B) |
| `demo-g` | Shipping costs | feature/shipping | 88 | 6 | 0 | 5 | 88 (A) |
| `demo-h` | Wish list | feature/wishlist | 86 | 6 | 0 | 5 | 86 (B) |
| `demo-i` | Returns and refunds | feature/refunds | 112 | 6 | 0 | 11 | 71 (C) |
| `demo-j` | Admin tools | feature/admin | 75 | 6 | 0 | 3 | 90 (A) |
| `demo-k` | Languages | feature/languages | 70 | 6 | 0 | 3 | 91 (A) |
| `demo-l` | Faster pages | feature/speed | 85 | 6 | 0 | 5 | 85 (B) |
| `demo-m` | Gift cards | feature/gift-cards | 75 | 6 | 0 | 3 | 90 (A) |
| `demo-n` | Notifications | feature/notify | 85 | 6 | 0 | 5 | 86 (B) |

## Weekly summary

| Week | Events | Tasks | Corrections | Score |
| --- | ---: | ---: | ---: | --- |
| 2026-11-16 | 351 | 25 | 0 | 83 (B) |
| 2026-11-23 | 342 | 24 | 0 | 90 (B) |
| 2026-11-30 | 397 | 28 | 2 | 86 (A) |
| 2026-12-07 | 306 | 24 | 1 | 88 (A) |
| 2026-12-14 | 119 | 10 | 0 | 90 (A) |

## Evidence references

Audit: 27 of 27 blocks backed by evidence.

- `/demo/events/demo-shop/demo-n.jsonl@33766`
- `/demo/events/demo-shop/demo-n.jsonl@31332`
- `/demo/events/demo-shop/demo-n.jsonl@28898`
- `/demo/events/demo-shop/demo-4.jsonl@7329`
- `/demo/events/demo-shop/demo-4.jsonl@4914`
- `/demo/events/demo-shop/demo-l.jsonl@20049`
- `/demo/events/demo-shop/demo-l.jsonl@17627`
- `/demo/events/demo-shop/demo-l.jsonl@15205`
- `/demo/events/demo-shop/demo-2.jsonl@16309`
- `/demo/events/demo-shop/demo-k.jsonl@9700`
