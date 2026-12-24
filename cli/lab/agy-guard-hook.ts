import { AgyLabGuard } from './agy-lab-guard'

/** run by agy for each hook of a lab run, from the .agents/hooks.json the lab puts into the copy */
let stdin = ''
for await (const chunk of process.stdin) stdin += chunk
console.log(JSON.stringify(new AgyLabGuard(process.env.TRACEMILL_LAB ?? '').answer(stdin)))
