import type { ErrorKind } from '../error-kind'

/** which calls: every given field must match; tools, heads and commands ('bun test', or 'pytest' whatever follows) are exact, paths are never matched by name */
export interface CallMatch { tools?: string[]; heads?: string[]; subs?: string[]; exts?: string[]; commands?: string[] }

/** 'needs': the call is let through only after an ok call that matches `before` (since: whole session, or since the last ok edit); with sameFile it must name the same file.
    'repeat': fires when the last `times` calls were the same kind of step (tool, head, sub and files) and all failed. The logs hold no arguments, so it cannot tell a corrected command from the same one: use it with 'hint'.
    'failed-before': fires when the same agent's last call with the same tool, head and sub failed with one of these errors, and none worked since.
    'needs-reread': for edits: fires when the last call on that same file was an edit that failed with text_not_found, text_not_unique or file_changed, with no ok Read after it.
    'always': fires on every matching call; only with action 'ask' or 'hint' */
export type GuardCondition =
  | { kind: 'needs'; before: CallMatch; sameFile: boolean; since: 'session' | 'last-edit' }
  | { kind: 'repeat'; times: number }
  | { kind: 'failed-before'; errors: ErrorKind[] }
  | { kind: 'needs-reread' }
  | { kind: 'always' }

export interface GuardRule { v: 1; id: string; title: string; on: CallMatch; condition: GuardCondition; action: 'ask' | 'deny' | 'hint'; message: string; fromMistakes: string[] }
