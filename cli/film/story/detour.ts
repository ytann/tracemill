import type { Tokens } from '../../../hooks/process/event'

/** one part of a detour */
export interface DetourPart {
  /** ms of work inside it; 0 when the log has too little to time it */
  activeMs: number
  /** of every call inside it, helpers included */
  tokens: Tokens
}

/** work that went off, the correction the user typed, and the work that put it right */
export interface Detour {
  sessionId: string
  start: number
  /** when the first correction was typed */
  correctedAt: number
  end: number
  /** ids of the request that was being worked on, of the first correction, and of the last event before work was back on plan */
  startId: string
  correctionId: string
  endId: string
  /** from the request to the first correction */
  wrong: DetourPart
  /** from the first correction to the user's next prompt that is no correction, or to the end of that task */
  repair: DetourPart
  /** the first correction, as logged */
  words: string
  /** context size at each call of the main line, with some calls before and after; empty when not recorded */
  context: number[]
  /** shares 0 to 1 of the line */
  from: number
  to: number
  /** index in `context` just after the largest recorded context loss inside the detour; null when there was none */
  drop: number | null
}
