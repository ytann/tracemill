import { homedir } from 'node:os'

import { NodeFileStore } from '../node-file-store'
import { AgyLiveGuard } from './agy-live-guard'
import { AgyOwnRun } from './agy-own-run'

/** run by the agy plugin around every call. Its own small entry: main.ts loads the whole program, which each call would wait for */
let stdin = ''
for await (const chunk of process.stdin) stdin += chunk
const home = homedir()
console.log(JSON.stringify(await new AgyLiveGuard({ home, pipelineDir: `${home}/.claude/pipeline`, files: new NodeFileStore(), now: () => Date.now(), lab: AgyOwnRun.is() }).answer(stdin)))
