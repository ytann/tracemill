import type { AxisId } from './axis-id'
import { CurveShape } from './curve-shape'
import type { ReferenceCurve } from './reference-curve'
import type { TaskMode } from './task-mode'

/** shipped anchors (p10, p50, p90), higher is better; draft until X3 */
const ANCHORS: Record<AxisId, [number, number, number]> = {
  success: [0.3, 0.6, 0.85],
  reliability: [0.75, 0.88, 0.96],
  focus: [0.7, 0.85, 0.95],
  efficiency: [0.5, 1.0, 1.6],
  autonomy: [8, 20, 50],
  quality: [0.5, 0.75, 0.9],
}

export class DefaultCurve implements ReferenceCurve {
  /** 2: same anchors, but a test run without a count, a call with other arguments and a copied session no longer count as they did */
  readonly version = 'default-2'
  readonly kind = 'default' as const
  readonly mode: TaskMode | 'all' | null = null

  static anchors(axis: AxisId): [number, number, number] {
    const [a, b, c] = ANCHORS[axis]
    return [a, b, c]
  }

  map(axis: AxisId, raw: number): number {
    const [p10, p50, p90] = ANCHORS[axis]
    return CurveShape.at(p10, p50, p90, raw)
  }
}

