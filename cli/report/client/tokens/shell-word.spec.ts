import { expect, test } from 'bun:test'
import { ShellWord } from './shell-word'

test('plain ids stay plain; anything else is one quoted word', () => {
  expect(ShellWord.of('0a1b-2c/12')).toBe('0a1b-2c/12')
  expect(ShellWord.of('my shop')).toBe("'my shop'")
  expect(ShellWord.of('$(rm -rf ~)')).toBe("'$(rm -rf ~)'")
  expect(ShellWord.of("a'; rm x\n#")).toBe("'a'\\''; rm x#'")
  expect(ShellWord.of('')).toBe("''")
})
