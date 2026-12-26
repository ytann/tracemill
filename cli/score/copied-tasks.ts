import type { Database } from 'bun:sqlite'

const SEP = '\u001f'

interface Row { sid: string; task_id: string; project: string; own: string }

/**
 * A session that was resumed under a new id starts with a copy of the old one, so the same tasks are stored twice.
 * Names the tasks to leave out when several sessions are counted together: those whose steps mostly belong to a
 * session of the same project that went on longer. SessionCopies is the same rule over events.
 */
export class CopiedTasks {
  static key(session: string, task: string): string {
    return `${session}${SEP}${task}`
  }

  static of(db: Database): Set<string> {
    const size = new Map((db.query('SELECT session_id AS sid, COUNT(*) AS n FROM step GROUP BY session_id').all() as { sid: string; n: number }[]).map((r) => [r.sid, r.n]))
    // a step keeps its id after the session's, and its time, in every copy; only times seen in two sessions need a look
    const rows = db.query(
      `SELECT session_id AS sid, task_id, case_name AS project,
        (CASE WHEN substr(id, 1, length(session_id) + 1) = session_id || ':' THEN substr(id, length(session_id) + 2) ELSE id END) || char(10) || ts || char(10) || event_type AS own
       FROM step WHERE ts IN (SELECT ts FROM step GROUP BY ts HAVING COUNT(DISTINCT session_id) > 1)`,
    ).all() as Row[]
    const owner = new Map<string, string>()
    const step = (r: Row): string => `${r.project}${SEP}${r.own}`
    const before = (a: string, b: string): boolean => size.get(a)! > size.get(b)! || (size.get(a) === size.get(b) && a < b)
    for (const r of rows) {
      const have = owner.get(step(r))
      if (have === undefined || before(r.sid, have)) owner.set(step(r), r.sid)
    }
    const copied = new Map<string, number>()
    for (const r of rows) {
      if (owner.get(step(r)) === r.sid) continue
      const k = CopiedTasks.key(r.sid, r.task_id)
      copied.set(k, (copied.get(k) ?? 0) + 1)
    }
    if (copied.size === 0) return new Set()
    const total = db.query('SELECT COUNT(*) AS n FROM step WHERE session_id = ? AND task_id = ?')
    return new Set([...copied].filter(([k, n]) => n * 2 > (total.get(...(k.split(SEP) as [string, string])) as { n: number }).n).map(([k]) => k))
  }
}
