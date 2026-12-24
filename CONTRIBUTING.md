# Contributing to Tracemill

Thanks for helping improve Tracemill.

## Prerequisites

- Node 18+
- [Bun](https://bun.sh)
- Claude Code CLI (`npm install -g @anthropic-ai/claude-code`) for plugin tests

## Running tests

Run the same checks that CI runs (`.github/workflows/ci.yml`):

```sh
bun test cli            # CLI, trajectory store, viewer and report tests
claude plugin test .    # plugin and hook tests
```

To run Tracemill from your working copy inside Claude Code:

```sh
claude --plugin-dir .
```

To run a single test file while iterating:

```sh
bun test cli/commands/doctor-command.spec.ts
```

## Branch flow

- Do not commit directly to `main`.
- Branch off `dev` (or the active integration branch) for each task: e.g. `feature/<name>` or `fix/<name>`.
- Keep changes focused on one task per branch.
- Open a pull request against `dev` and wait for checks and review before merging.
- `main` holds released code. Only a pull request from `dev` goes into it, and each release is tagged there.

## Test-driven development (TDD)

Every behavior change and bug fix follows TDD:

1. **Red:** Write the failing test first and run it to confirm it fails for the expected reason.
2. **Green:** Implement the smallest clean change that makes the test pass.
3. **Refactor:** Clean up without changing behavior and keep the tests green.

Before opening a pull request, confirm all relevant tests pass with `0 fail`.

## Code & safety guidelines

- **Local-first privacy:** No outbound network calls outside explicit, user-confirmed judge settings. Never log or print prompt text or API key values in diagnostic output.
- **No unapproved dependencies:** Do not add runtime dependencies without maintainer approval.
- **File permissions:** Any file or directory Tracemill creates under `~/.claude/pipeline/` must use mode `0600` (files) or `0700` (directories).
- **Portable paths:** Never hardcode `/home/<user>` or `/Users/<user>`; derive paths from `homedir()`, `env.pipelineDir`, or test temp directories.
- **Append-only logs:** Never mutate or delete recorded event logs outside explicit user commands (`restore --logs`, `forget`).

## Reporting security issues

Please do not open a public issue for security vulnerabilities. Report them privately via GitHub security advisories for `ytann/tracemill`.
