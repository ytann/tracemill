import { AgyCase } from './agy-case'

/** sessions Tracemill itself starts are not the user's own work: a lab run (`lab run` sets TRACEMILL_LAB, as in hooks/register.tsx) or a judge call */
export class AgyOwnRun {
  /** the workspace is checked too, in case agy does not pass the judge's variable on to its hooks */
  static is(workspace?: unknown, env: Record<string, string | undefined> = process.env): boolean {
    const lab = env.TRACEMILL_LAB
    if (lab === 'none' || /\/rules-[\w-]+\.json$/.test(lab ?? '') || env.TRACEMILL_JUDGE === '1') return true
    return workspace !== undefined && AgyCase.name(workspace).startsWith('tracemill-judge')
  }
}
