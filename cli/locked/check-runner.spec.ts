import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CheckRunner } from './check-runner'

let root = ''
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'tm-run-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

test('pass and fail, with the exit code and the last 40 lines', async () => {
  expect(await CheckRunner.run('echo hi', root, 5000)).toMatchObject({ passed: true, exit: 0, timedOut: false, output: ['hi'] })
  const bad = await CheckRunner.run('i=0; while [ $i -lt 100 ]; do echo $i; i=$((i+1)); done; exit 3', root, 5000)
  expect(bad).toMatchObject({ passed: false, exit: 3 })
  expect(bad.output.length).toBe(40)
  expect(bad.output.at(-1)).toBe('99')
})

test('at the time limit a child of the child is killed too', async () => {
  const r = await CheckRunner.run(`sh -c 'sleep 1; touch late' & wait`, root, 200)
  expect(r).toMatchObject({ passed: false, timedOut: true, exit: null })
  await Bun.sleep(1400)
  expect(existsSync(join(root, 'late'))).toBe(false)
})

test('a process left behind does not hold the answer back', async () => {
  const r = await CheckRunner.run('sleep 20 & exit 0', root, 5000)
  expect(r.passed).toBe(true)
  expect(r.ms).toBeLessThan(3000)
})
