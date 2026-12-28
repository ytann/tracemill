import { expect, test } from 'bun:test'

import { FrictionClassifier } from './friction-classifier'

test('a command that ran and was told no by the system is a failed step, not a refused one', () => {
  for (const text of ['Exit code 1\npermission denied while trying to connect to the Docker daemon socket', 'Error: Exit code 126\n/bin/sh: ./run.sh: Permission denied', "EACCES: permission denied, open '/etc/x'"]) {
    expect([text, FrictionClassifier.classify(true, text)]).toEqual([text, 'tool_error'])
  }
})

test('a person, a rule or a hook saying no stays a refusal', () => {
  expect(FrictionClassifier.classify(true, "The user doesn't want to proceed with this tool use.")).toBe('permission_denial')
  expect(FrictionClassifier.classify(true, 'Permission to use Bash with command rm has been denied.')).toBe('permission_denial')
  expect(FrictionClassifier.classify(true, 'PreToolUse hook failed: no')).toBe('hook_block')
  expect(FrictionClassifier.classify(false, 'permission denied')).toBeNull()
})
