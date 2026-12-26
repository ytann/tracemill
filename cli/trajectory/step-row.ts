import type { StepSignals } from './step-signals'

export interface StepRow {
  id: string            // ProcessEvent.id
  case_name: string
  session_id: string
  task_id: string
  ts: number            // epoch ms
  stage: string
  event_type: string
  tool: string          // raw_tool
  cmd_head: string
  cmd_sub: string
  outcome: 'ok' | 'fail' | 'unknown'
  tokens_in: number
  tokens_out: number
  cache_read: number
  cache_write: number
  duration_ms: number
  actor_kind: string    // 'main' | 'agent'
  agent_type: string    // '' when none
  model: string         // '' when none
  friction_kind: string // '' when none
  failure_mode_id: string // '' until task 10 sets it
  commit_sha: string
  src_file: string      // path of the log file the event was read from
  src_offset: number    // byte offset of the line start in that file (0 for gz segments)
  call_hash?: string    // CallHash of the call; absent when the log has none
  files: string[]       // file_paths, at most 10
  signals?: StepSignals // absent means every default; content is [] in bulk reads (use stepContent)
}

export interface IngestCursor { file: string; size: number; offset: number; prefix_hash: string }
