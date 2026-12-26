import type { AxisId } from './axis-id'
import type { TaskMode } from './task-mode'

export interface ReferenceCurve {
  /** 'default-2' or 'own-1:<mode|all>:<n>:<8 hex>' */
  readonly version: string
  readonly kind: 'default' | 'own'
  /** null for default */
  readonly mode: TaskMode | 'all' | null
  /** 0-100, unrounded */
  map(axis: AxisId, raw: number): number
}
