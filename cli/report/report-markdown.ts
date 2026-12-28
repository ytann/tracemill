import { TaskTags } from '../../hooks/process/analysis/task-tags'
import { Redactor } from '../../hooks/process/redactor'
import { AXIS_IDS, AXIS_LABELS } from '../score/axis-id'
import { UNSEEN_REPEATS } from '../score/repeated-steps'
import { WeekKey } from '../score/week-key'
import { Format } from '../viewer/client/format'
import type { ReportData } from './report-data'
import { SettlingMarkdown } from './settling-markdown'

const CELL = (s: string): string => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()

/** Renders a ReportData snapshot as redacted Markdown with session, project, and weekly sections. */
export class ReportMarkdown {
  private static whyNoGrade(notes: string[]): string {
    const why = notes.find((n) => n.startsWith('No grade: '))
    return why === undefined ? '' : `. ${why.slice('No grade: '.length).replace(/^./, (c) => c.toUpperCase())}`
  }

  static build(data: ReportData): string {
    const out: string[] = []
    const sessions = new Set(data.events.map((e) => e.session_id))
    const tasks = new Set(data.events.map((e) => TaskTags.key(e)))
    const date = new Date(data.generatedAt).toISOString().slice(0, 10)

    out.push(`# Process report: ${data.caseName}`)
    out.push('')
    const meta = [
      `Period: ${data.periodLabel}`,
      `Generated: ${date}`,
      `${data.events.length} events`,
      `${sessions.size} sessions`,
      `${tasks.size} tasks`,
      ...(data.demo ? ['Demo data'] : []),
    ]
    out.push(meta.join(' · '))
    if (data.dbStats) {
      out.push(`Database: ${data.dbStats.steps} steps, ${data.dbStats.tasks} tasks, ${data.dbStats.sessions} sessions`)
    }
    out.push('')

    out.push('## Project summary')
    out.push('')
    if (data.score && data.score.composite !== null) {
      const s = data.score
      const rounded = Math.round(data.score.composite)
      const flags = [
        s.earlyEstimate ? 'early estimate' : '20 or more finished tasks',
        ...(s.smallSample ? ['small sample'] : []),
      ].join(', ')
      out.push(`- Score: **${rounded}**`)
      out.push(`- Grade: ${s.grade ?? 'no grade'}${s.grade === null ? ReportMarkdown.whyNoGrade(s.notes) : ''}`)
      out.push('- The score says how the work was done, not whether the result is right.')
      const unseen = data.demo ? undefined : s.notes.find((n) => n.startsWith(UNSEEN_REPEATS))
      if (unseen !== undefined) out.push(`- ${unseen}`)
      out.push(`- Mode: ${s.mode}`)
      out.push(`- Judge: ${data.judge.activeLabel || data.judge.active}${data.judge.answers && data.judge.answers.yes + data.judge.answers.no + data.judge.answers.unsure > 0 ? '' : ', has not checked any steps yet'}`)
      if (data.judge.answers) { const x = data.judge.answers; out.push(`- Steps judged: ${x.yes + x.no + x.unsure} (${x.yes} yes, ${x.no} no, ${x.unsure} unsure)${data.judge.notice ? '. ' + data.judge.notice : ''}`) }
      out.push(...SettlingMarkdown.summary(data.judge.tasks))
      out.push(`- Confidence: ${s.confidence} (${flags})`)
      out.push(`- Tasks scored: ${s.counts.inScope}${data.scopeTasks === undefined ? '' : ` of ${data.scopeTasks}`} in this project. A task counts when it ended in a commit or passing tests, or took at least 3 steps`)
      if (data.usualScore !== null) {
        const delta = rounded - Math.round(data.usualScore)
        const sign = delta > 0 ? '+' : ''
        out.push(`- Usual score (the middle one of your sessions here): ${Math.round(data.usualScore)} (${sign}${delta})`)
      }
      if (s.curveVersion) out.push(`- Curve: ${s.curveVersion}`)
    } else {
      out.push('Not enough data yet.')
      out.push(`- Judge: ${data.judge.activeLabel || data.judge.active}${data.judge.answers && data.judge.answers.yes + data.judge.answers.no + data.judge.answers.unsure > 0 ? '' : ', has not checked any steps yet'}`)
      if (data.judge.answers) { const x = data.judge.answers; out.push(`- Steps judged: ${x.yes + x.no + x.unsure} (${x.yes} yes, ${x.no} no, ${x.unsure} unsure)${data.judge.notice ? '. ' + data.judge.notice : ''}`) }
      out.push(...SettlingMarkdown.summary(data.judge.tasks))
    }
    out.push('')

    out.push('## Six axes')
    out.push('')
    if (data.score) {
      out.push('| Axis | Raw | Score | Weight | Trust | Evidence |')
      out.push('| --- | ---: | ---: | ---: | --- | --- |')
      for (const axisId of AXIS_IDS) {
        const a = data.score.axes.find((x) => x.axis === axisId)
        if (!a) continue
        const raw = a.raw === null ? '—' : a.raw.toFixed(2)
        const score = a.score === null ? `dropped (${a.dropped ?? 'no-data'})` : String(Math.round(a.score))
        const weight = `${Math.round(a.weight * 10) / 10}%`
        const refs = a.evidenceRefs.length > 0 ? `${a.evidenceRefs.length} refs` : '—'
        out.push(`| ${AXIS_LABELS[axisId]} | ${raw} | ${score} | ${weight} | ${SettlingMarkdown.trust(a.settled) ?? a.trust} | ${refs} |`)
      }
    } else {
      out.push('Not enough data yet.')
    }
    out.push('')

    out.push(...SettlingMarkdown.disagreements(data.judge.tasks, CELL))
    out.push('## Top failure modes')
    out.push('')
    if (data.failureModes.length === 0) {
      out.push(data.health?.dbUnreadable === undefined ? 'No failure modes recorded.' : `Not read: ${data.health.dbUnreadable}.`)
      out.push('')
    } else {
      const ranked = [...data.failureModes].sort((a, b) => b.lostMs - a.lostMs || b.count - a.count)
      for (const m of ranked) {
        const conf = m.lowConfidence ? ' (low confidence)' : ''
        out.push(`### ${m.name}${conf}`)
        out.push('')
        out.push(`${m.summary}`)
        out.push('')
        out.push(`- Count: ${m.count} in ${m.sessions} ${m.sessions === 1 ? 'session' : 'sessions'} (${m.rateLabel})`)
        out.push(`- Lost time: ${m.lostMs > 0 ? Format.duration(m.lostMs) : 'not measured'} · Tokens: ${m.tokens > 0 ? Format.count(m.tokens) : 'not measured'}`)
        if (m.why.length > 0) {
          const source = m.whyTokens > 0 ? `${m.whySource} (${Format.count(m.whyTokens)} tokens)` : m.whySource
          out.push(`- Why chain (${source}):`)
          m.why.forEach((line, i) => out.push(`  ${i + 1}. ${line}`))
        }
        if (m.fixOptions.length > 0) {
          out.push('- Fix options:')
          for (const opt of [...m.fixOptions].sort((a, b) => a.rank - b.rank)) {
            const tag = opt.planned ? ' [planned]' : ''
            const target = opt.target ? ` (${opt.target})` : ''
            out.push(`  - **${opt.title}**${tag}${target}: ${opt.summary}`)
            if (opt.copy_text) out.push(`    Wording: "${opt.copy_text}"`)
          }
        }
        if (m.sampleEvents.length > 0) {
          out.push('- Sample events:')
          for (const ev of m.sampleEvents.slice(0, 3)) {
            out.push(`  - \`${ev.id}\` ${ev.time} ${ev.tool} ${ev.target} (${ev.outcome})`)
          }
        }
        out.push('')
      }
    }

    out.push('## Ranked hotspots')
    out.push('')
    const hotspotFiles = data.hotspots.all.files
    if (hotspotFiles.length === 0) {
      out.push('No hotspots recorded.')
    } else {
      out.push('| Rank | File | Confidence | Touches | Sessions | Trouble | Trouble/Touch | Tokens |')
      out.push('| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |')
      for (const f of hotspotFiles.slice(0, 15)) {
        const rank = f.rank === null ? '—' : String(f.rank)
        const conf = f.lowConfidence ? 'Low confidence' : 'Reliable'
        out.push(`| ${rank} | \`${CELL(f.path)}\` | ${conf} | ${f.touches} | ${f.sessions} | ${f.troubleEvents} | ${f.perTouch.toFixed(2)} | ${Format.count(f.tokens)} |`)
      }
    }
    out.push('')

    out.push('## Sessions')
    out.push('')
    if (data.events.length === 0) {
      out.push('No sessions recorded.')
    } else {
      const bySession = new Map<string, typeof data.events>()
      for (const e of data.events) {
        const list = bySession.get(e.session_id)
        if (list) list.push(e)
        else bySession.set(e.session_id, [e])
      }
      out.push('| Session | Title | Branch | Events | Tasks | Corrections | Failed calls | Score |')
      out.push('| --- | --- | --- | ---: | ---: | ---: | ---: | --- |')
      for (const [id, evs] of [...bySession.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const title = CELL(data.sessionNames?.[id] ?? '—')
        const branch = CELL(data.sessionBranches?.[id] ?? '—')
        const sTasks = new Set(evs.map((e) => TaskTags.key(e))).size
        const corrections = evs.filter((e) => e.event_type === 'user_prompt' && e.prompt_tag === 'correction').length
        const failed = evs.filter((e) => e.event_type === 'tool_call' && e.outcome?.status === 'fail').length
        const sc = data.scoresByScope.session[id]
        const scoreCell = sc && sc.composite !== null ? `${Math.round(sc.composite)} (${sc.grade ?? 'no grade'})` : '—'
        out.push(`| \`${CELL(id)}\` | ${title} | ${branch} | ${evs.length} | ${sTasks} | ${corrections} | ${failed} | ${scoreCell} |`)
      }
    }
    out.push('')

    out.push('## Weekly summary')
    out.push('')
    if (data.events.length === 0) {
      out.push('No weekly activity recorded.')
    } else {
      const byWeek = new Map<string, typeof data.events>()
      for (const e of data.events) {
        const wk = WeekKey.of(e.ts)
        const list = byWeek.get(wk)
        if (list) list.push(e)
        else byWeek.set(wk, [e])
      }
      out.push('| Week | Events | Tasks | Corrections | Score |')
      out.push('| --- | ---: | ---: | ---: | --- |')
      for (const [wk, evs] of [...byWeek.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const wTasks = new Set(evs.map((e) => TaskTags.key(e))).size
        const corrections = evs.filter((e) => e.event_type === 'user_prompt' && e.prompt_tag === 'correction').length
        const sc = data.scoresByScope.week[wk]
        const scoreCell = sc && sc.composite !== null ? `${Math.round(sc.composite)} (${sc.grade ?? 'no grade'})` : '—'
        out.push(`| ${wk} | ${evs.length} | ${wTasks} | ${corrections} | ${scoreCell} |`)
      }
    }
    out.push('')

    out.push('## Evidence references')
    out.push('')
    const refSet = new Set<string>()
    for (const r of data.evidenceRefs ?? []) if (r.includes('@')) refSet.add(r)
    for (const a of data.score?.axes ?? []) {
      for (const r of a.evidenceRefs) if (r.includes('@')) refSet.add(r)
    }
    for (const m of data.failureModes) {
      for (const r of m.evidenceRefs ?? []) if (r.includes('@')) refSet.add(r)
    }
    const allRefs = [...refSet]
    const refs = allRefs.slice(0, 10)
    out.push(`Audit: ${data.evidenceAudit.shown} of ${data.evidenceAudit.total} blocks backed by evidence.`)
    if (refs.length === 0) {
      out.push('No file offset evidence references recorded.')
    } else {
      out.push('')
      for (const ref of refs.slice(0, 40)) out.push(`- \`${ref}\``)
    }
    out.push('')

    return Redactor.text(out.join('\n'))
  }
}
