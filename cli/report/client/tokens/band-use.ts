import type { WasteReason } from '../../../tokens/token-efficiency'
import type { BandUse } from '../words/token-efficiency-words'

export type { BandUse }

/** in the order they are tried: the first that fits a token counts */
export const WASTE_REASONS: readonly WasteReason[] = ['failed', 'repeated', 'corrected', 'redone', 'dropped']

export const isWaste = (use: BandUse): use is WasteReason => use !== 'reached' && use !== 'unproven'
