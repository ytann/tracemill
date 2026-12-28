import type { FrictionKind } from './event'

const PERMISSION = /doesn't want to proceed|permission|denied|not allowed|was blocked/i
/** the command ran and gave an exit code, or the system refused the file: nobody said no to the step */
const RAN = /^\s*(?:error: )?exit code \d+|\bEACCES\b/i
const HOOK = /hook/i
const HOOK_OUTCOME = /blocked|denied|failed/i

export class FrictionClassifier {
  static classify(isError: boolean, output: string): FrictionKind | null {
    if (!isError) return null
    if (RAN.test(output)) return 'tool_error'
    if (PERMISSION.test(output)) return 'permission_denial'
    if (HOOK.test(output) && HOOK_OUTCOME.test(output)) return 'hook_block'
    return 'tool_error'
  }
}
