import type { ProcessEvent } from '../../hooks/process/event'
import { MadeUpHistory } from './history.fixture'

const h = (write: (x: MadeUpHistory) => void): MadeUpHistory => {
  const x = new MadeUpHistory()
  write(x)
  return x
}

/** Labelled by hand from docs/token-efficiency.md, before the rules were written. All of it is made up. */
export const HISTORIES: Record<string, () => MadeUpHistory> = {
  'a clean feature': () => h((x) => x
    .ask('add an export button to the invoice page').read('src/invoice.ts', 20, 'reached').edit('src/invoice.ts', 200, 'reached')
    .tests(5, 0, 15, 'reached').bash('git commit', 30, 'reached').commit().say(40, 'reached')),

  'brainstorm, then build': () => h((x) => x
    .ask('how should the invoice export look').say(300, 'reached')
    .ask('csv or pdf for the invoice export').say(250, 'reached')
    .ask('build the csv invoice export').write('src/export.ts', 400, 'reached').tests(3, 0, 20, 'reached')),

  'failed calls and a retry': () => h((x) => x
    .ask('fix the invoice total').read('src/total.ts', 10, 'reached').fail('Edit', 'src/total.ts', 80).edit('src/total.ts', 90, 'reached')
    .tests(4, 1, 12, 'reached').edit('src/total.ts', 60, 'reached').tests(5, 0, 13, 'reached')),

  'a loop': () => h((x) => x
    .ask('fix the invoice rounding').edit('src/round.ts', 70, 'reached').tests(1, 1, 11, 'reached').tests(1, 1, 12, 'repeated').tests(1, 1, 13, 'repeated')
    .edit('src/round.ts', 50, 'reached').tests(2, 0, 14, 'reached').commit()),

  'a correction, then a redo': () => h((x) => x
    .ask('put the invoice filter in the header').read('src/header.ts', 25, 'reached').read('src/old.ts', 26, 'corrected').edit('src/side.ts', 300, 'corrected').say(35, 'corrected')
    .correct("no, that's wrong, the header is in header.ts").edit('src/header.ts', 210, 'reached').tests(6, 0, 16, 'reached').commit()),

  'a commit that was corrected does not stand': () => h((x) => x
    .ask('add a dark theme to the invoice page').edit('src/theme.ts', 220, 'corrected').bash('git commit', 20, 'corrected').commit()
    .correct('no, this is not what i asked for').say(45, 'unproven')),

  'a file wholly rewritten': () => h((x) => x
    .ask('write the invoice parser').write('src/parser.ts', 500, 'redone').edit('src/parser.ts', 60, 'redone').edit('src/lines.ts', 70, 'reached')
    .write('src/parser.ts', 450, 'reached').tests(9, 0, 18, 'reached').commit()),

  'off-topic chat': () => h((x) => x
    .ask('add tax to the invoice total').edit('src/tax.ts', 120, 'reached').tests(2, 0, 10, 'reached').commit()
    .ask('what should I cook tonight with leftover rice').say(600, 'aside')
    .ask('add a discount to the invoice total').edit('src/discount.ts', 130, 'reached').tests(3, 0, 11, 'reached').commit()),

  'an on-topic question with no files': () => h((x) => x
    .ask('add tax to the invoice total').edit('src/tax.ts', 120, 'reached').commit()
    .ask('does the invoice total round up or down').say(90, 'reached')
    .ask('why did you do it that way').say(80, 'reached')
    .ask('show the rounding on the invoice').edit('src/view.ts', 140, 'reached').commit()),

  'the user changes the scope': () => h((x) => x
    .ask('export the invoice as csv').write('src/export.ts', 330, 'reached').say(20, 'reached')
    .correct("changed my mind, let's do pdf instead").write('src/export.ts', 360, 'reached').tests(4, 0, 12, 'reached').commit()),

  'no proof': () => h((x) => x
    .ask('tidy the invoice module').read('src/invoice.ts', 30, 'unproven').edit('src/invoice.ts', 170, 'unproven').say(25, 'unproven')),

  'work after the last proof': () => h((x) => x
    .ask('add an invoice footer').edit('src/footer.ts', 100, 'reached').commit().say(15, 'reached').edit('src/footer.ts', 90, 'unproven').say(12, 'unproven')),

  'work after a proof that leads to the next one': () => h((x) => x
    .ask('add an invoice footer').edit('src/footer.ts', 100, 'reached').commit().edit('src/notes.ts', 90, 'reached')
    .ask('add an invoice note').edit('src/notes.ts', 80, 'reached').commit().ask('add an invoice stamp').edit('src/stamp.ts', 70, 'unproven')),

  'tokens logged on the message, not on its calls': () => h((x) => x
    .ask('write the invoice parser').say(20, 'reached').read('src/parser.ts', 0, '')
    .say(400, 'redone').write('src/parser.ts', 0, '').say(90, 'failed').fail('Edit', 'src/parser.ts', 0, '')
    .say(300, 'reached').write('src/parser.ts', 0, '').tests(3, 0, 0, '').commit().say(15, 'reached')),

  'no tokens recorded': () => h((x) => x
    .ask('add an invoice logo').edit('src/logo.ts', 0, '').tests(1, 0, 0, '').commit()),

  subagents: () => h((x) => {
    x.ask('add search to the invoice list').step({ event_type: 'agent_spawn', raw_tool: 'Agent', agent_id: 'a1', agent_task: 'build search' }, 60, 'reached')
    const spawn = x.last
    const inside = { actor: { kind: 'agent' as const, agent_id: 'a1' }, parent_event_id: spawn }
    x.read('src/list.ts', 21, 'reached', inside).step({ ...inside, raw_tool: 'Edit', file_paths: ['src/list.ts'], outcome: { status: 'fail' } }, 41, 'failed')
      .edit('src/list.ts', 240, 'reached', inside).tests(7, 0, 17, 'reached', inside)
      .step({ ...inside, event_type: 'agent_return', agent_id: 'a1' }, 0, '').say(22, 'reached').commit()
  }),

  'two features on two branches': () => {
    const x = h((y) => y
      .in('s1').ask('add invoice search').edit('src/search.ts', 180, 'reached').commit()
      .in('s2').ask('add invoice themes').edit('src/theme.ts', 190, 'unproven')
      .in('s3').ask('sort the invoice search').edit('src/search.ts', 70, 'reached').tests(2, 0, 9, 'reached'))
    x.extra = { sessionBranches: { s1: 'feat/search', s2: 'feat/theme', s3: 'feat/search' } }
    return x
  },

  'work spread over sessions': () => {
    const x = h((y) => y
      .in('s1').ask('plan the invoice archive').say(160, 'reached')
      .in('s2').ask('build the invoice archive').edit('src/archive.ts', 260, 'reached')
      .in('s3').ask('finish the invoice archive').edit('src/archive.ts', 75, 'reached').commit())
    x.extra = { sessionBranches: { s1: 'feat/archive', s2: 'feat/archive', s3: 'feat/archive' } }
    return x
  },

  'compaction in the middle': () => h((x) => x
    .ask('add invoice reminders').edit('src/remind.ts', 150, 'reached').step({ event_type: 'context_loss', context_loss_kind: 'compaction' }, 0, '')
    .ask('This session is being continued from a previous conversation that ran out of context.').read('src/remind.ts', 23, 'reached')
    .edit('src/remind.ts', 85, 'reached').tests(3, 0, 8, 'reached').commit()),

  'a result the user approved': () => h((x) => x
    .ask('draw the invoice mockup').write('design/mock.html', 310, 'reached').say(18, 'reached').approve('looks good')
    .say(14, 'reached').ask('now draw the invoice settings').write('design/settings.html', 290, 'unproven').approve('go').say(13, 'unproven')),

  'a task the user marked as not done': () => {
    const x = h((y) => y
      .ask('add invoice import').edit('src/import.ts', 230, 'dropped').fail('Edit', 'src/import.ts', 31).commit()
      .ask('add invoice print').edit('src/print.ts', 110, 'reached'))
    x.extra = { marks: { 's1/T-1': 'not_done', 's1/T-2': 'done' } }
    return x
  },

  'a session copied into another': () => h((x) => {
    x.ask('add invoice notes').edit('src/notes.ts', 140, 'reached').commit()
    const first = x.events.slice()
    x.ask('add invoice tags').edit('src/tags.ts', 125, 'reached').commit()
    for (const e of first) {
      const copy = { ...e, id: e.id.replace('s1:', 's0:'), session_id: 's0' }
      x.events.push(copy)
      x.expected.set(copy.id, '')
    }
  }),

  // a proof speaks only for work with a trace to it
  'idle exploration beside a proven change': () => h((x) => x
    .ask('look around the invoice mail code').read('src/mail.ts', 300, 'unproven').read('src/smtp.ts', 200, 'unproven').say(90, 'unproven')
    .ask('add an invoice stamp').read('src/stamp.ts', 20, 'reached').edit('src/stamp.ts', 100, 'reached').say(10, 'reached').commit()),

  'exploration of a file that was changed later': () => h((x) => x
    .ask('look around the invoice stamp code').read('src/stamp.ts', 300, 'reached').say(90, 'reached')
    .ask('add an invoice stamp').edit('src/stamp.ts', 100, 'reached').commit()),

  'a subagent that found nothing used': () => h((x) => {
    x.ask('add an invoice stamp').step({ event_type: 'agent_spawn', raw_tool: 'Agent', agent_id: 'a1' }, 40, 'reached')
    const inside = { actor: { kind: 'agent' as const, agent_id: 'a1' }, parent_event_id: x.last }
    x.read('docs/fonts.md', 500, 'unproven', inside).step({ ...inside, event_type: 'model_turn' }, 700, 'unproven')
      .step({ ...inside, event_type: 'agent_return', agent_id: 'a1' }, 0, '').edit('src/stamp.ts', 100, 'reached').commit()
  }),

  'subagents without a file, one whose answer was used': () => h((x) => {
    const spawn = (id: string): Partial<ProcessEvent> => {
      x.step({ event_type: 'agent_spawn', raw_tool: 'Agent', agent_id: id }, 40, 'reached')
      return { actor: { kind: 'agent' as const, agent_id: id }, parent_event_id: x.last }
    }
    x.ask('add an invoice stamp')
    const [one, two] = [spawn('a1'), spawn('a2')]
    x.step({ ...one, raw_tool: 'WebSearch' }, 300, 'unproven').step({ ...two, raw_tool: 'WebSearch' }, 400, 'reached')
      .step({ ...one, event_type: 'agent_return', agent_id: 'a1' }, 0, '').step({ ...two, event_type: 'agent_return', agent_id: 'a2' }, 0, '')
      .edit('src/stamp.ts', 100, 'reached').commit()
  }),

  'a plan file used later': () => h((x) => x
    .ask('plan the invoice archive').write('docs/plans/archive.md', 600, 'reached').say(50, 'reached')
    .ask('show me the invoice colours').read('src/colours.ts', 70, 'unproven')
    .ask('build the invoice archive').read('/work/shop/docs/plans/archive.md', 10, 'reached').write('src/archive.ts', 300, 'reached').tests(4, 0, 12, 'reached')),

  'a late small test pass after a large unrelated stretch': () => h((x) => x
    .ask('rework the invoice engine').write('src/engine.ts', 9000, 'unproven').edit('src/gears.ts', 7000, 'unproven').say(400, 'unproven')
    .ask('fix the invoice label').edit('src/label.ts', 60, 'reached').tests(3, 0, 9, 'reached')),

  'a commit in a task of its own': () => h((x) => x
    .ask('fix the invoice label').edit('src/label.ts', 60, 'reached').say(12, 'reached').ask('save the invoice label').bash('git status', 7, 'reached').commit()),

  'a commit that names its files': () => h((x) => x
    .ask('try an invoice font').edit('src/font.ts', 80, 'unproven').ask('fix the invoice label').edit('src/label.ts', 60, 'reached')
    .ask('save the invoice label').bash('git add', 7, 'reached', { file_paths: ['src/label.ts'] }).commit()),

  'an idea that another request came after': () => h((x) => x
    .ask('how should the invoice footer look').say(300, 'unproven')
    .ask('clean the invoice test data').bash('python3 clean', 50, 'unproven')
    .ask('add an invoice stamp').edit('src/stamp.ts', 100, 'reached').commit()),

  'shell-only work in a proven task': () => h((x) => x
    .ask('build the invoice site').bash('python3 build', 900, 'reached').bash('python3 check', 300, 'reached').commit()),

  'shell-only work in another task': () => h((x) => x
    .ask('count the old invoices').bash('python3 count', 900, 'unproven').say(80, 'unproven')
    .ask('add an invoice stamp').edit('src/stamp.ts', 100, 'reached').commit()),

  'files that everything touches link nothing': () => h((x) => x
    .ask('try an invoice package').edit('package.json', 90, 'unproven').edit('README.md', 80, 'unproven')
    .ask('add an invoice stamp').read('README.md', 9, 'reached').edit('package.json', 10, 'reached').edit('src/stamp.ts', 100, 'reached').commit()),

  'a small commit before the real work': () => h((x) => x
    .ask('draw the invoice screens').edit('docs/status.md', 30, 'reached').commit().read('docs/status.md', 5, 'reached')
    .step({ raw_tool: 'mcp__penpot__execute_code' }, 900, 'unproven').bash('python3 render', 500, 'unproven').say(40, 'unproven')),

  'a small commit, then work in the shell alone': () => h((x) => x
    .ask('draw the invoice screens').edit('docs/status.md', 30, 'reached').commit().bash('git status', 6, 'reached').tests(2, 0, 7, 'reached').say(8, 'reached')
    .bash('python3 render', 500, 'unproven').say(40, 'unproven')),

  'work on a proven file after the proof': () => h((x) => x
    .ask('add an invoice stamp').edit('src/stamp.ts', 100, 'reached').commit()
    .ask('make the invoice stamp round').edit('src/stamp.ts', 110, 'unproven')),

  'shell work with little in the log': () => h((x) => x
    .ask('build the invoice site').step({ raw_tool: 'Bash', command_head: 'python3' }, 900, 'unproven').step({ raw_tool: 'Bash', command_head: 'python3' }, 800, 'unproven')
    .step({ raw_tool: 'mcp__browser__click' }, 30, 'unproven').step({ raw_tool: 'mcp__browser__click' }, 31, 'unproven')),
}
