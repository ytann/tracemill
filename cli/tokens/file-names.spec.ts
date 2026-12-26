import { expect, test } from 'bun:test'

import { FileNames } from './file-names'

test('one file has one name, however the log writes it', () => {
  const names = new FileNames(['/work/shop/web/src/screens/Group.tsx', 'web/src/screens/Group.tsx', 'src/screens/Group.tsx', './src/screens/Group.tsx', 'Group.tsx'])
  const all = ['/work/shop/web/src/screens/Group.tsx', 'web/src/screens/Group.tsx', 'src/screens/Group.tsx', './src/screens/Group.tsx', 'Group.tsx'].map((p) => names.of(p))
  expect(new Set(all)).toEqual(new Set(['web/src/screens/Group.tsx']))
})

test('a bare name that could be two files is none of them', () => {
  const names = new FileNames(['web/index.ts', 'server/index.ts', 'index.ts', '/x/only.ts', 'only.ts'])
  expect([names.of('index.ts'), names.of('web/index.ts'), names.of('server/index.ts')]).toEqual([null, 'web/index.ts', 'server/index.ts'])
  expect(names.of('only.ts')).toBe(names.of('/x/only.ts'))
})

test('files that any work touches have no name, and scratch files are known', () => {
  const shared = ['README.md', 'web/package-lock.json', 'bun.lock', 'package.json', 'CHANGELOG.md', 'PROJECT_MANIFEST.md', 'tsconfig.check.json']
  const names = new FileNames([...shared, 'src/lock.ts', 'docs/plan.md'])
  expect(shared.map((p) => names.of(p))).toEqual(shared.map(() => null))
  expect([names.of('src/lock.ts'), names.of('docs/plan.md')]).toEqual(['src/lock.ts', 'docs/plan.md'])
  expect([FileNames.isScratch('/tmp/a.ts'), FileNames.isScratch('src/a.ts')]).toEqual([true, false])
})
