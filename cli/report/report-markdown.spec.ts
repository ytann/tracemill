import { describe, expect, test } from 'bun:test'

import { DEFAULT_CONFIG } from '../../hooks/process/config'
import type { ProcessEvent } from '../../hooks/process/event'
import type { ReportData } from './report-data'
import { ReportMarkdown } from './report-markdown'

function makeEvent(overrides: Partial<ProcessEvent> = {}): ProcessEvent {
  return {
    v: 1,
    id: 's1:1',
    ts: Date.UTC(2026, 11, 8, 10, 0, 0),
    run_id: 'shop:run-1',
    session_id: 's1',
    task_id: 't1',
    case: 'shop',
    stage: 'Build',
    event_type: 'tool_call',
    raw_tool: 'Edit',
    command_head: '',
    command_sub: '',
    file_paths: ['src/pay.ts'],
    actor: { kind: 'main', model: 'claude-sonnet-5-5' },
    intent: 'edit pay handler',
    outcome: { status: 'ok' },
    tokens: { input: 100, output: 500, cache_read: 0, cache_write: 0 },
    duration_ms: 2_000,
    commit_sha: '',
    source: 'live',
    approximate: false,
    ...overrides,
  }
}

function makeReportData(overrides: Partial<ReportData> = {}): ReportData {
  return {
    caseName: 'shop',
    periodLabel: 'last 30 days',
    generatedAt: Date.UTC(2026, 11, 20, 12, 0, 0),
    cliPath: '/tmp/cli/main.ts',
    eventsRoot: '/tmp/events',
    pipelineDir: '/tmp/pipe',
    events: [makeEvent()],
    config: DEFAULT_CONFIG,
    dismissed: [],
    sessionNames: { s1: 'Payments session' },
    sessionBranches: { s1: 'feature/pay' },
    truncated: null,
    score: {
      scope: { kind: 'project', id: 'shop' },
      mode: 'build',
      composite: 78.4,
      grade: 'B',
      axes: [
        { axis: 'success', raw: 0.85, score: 85, weight: 0.25, trust: 'trusted', n: 24, floorApplied: false, dropped: null, evidenceRefs: ['/tmp/events/shop/s1.jsonl@0'], judgeId: null },
        { axis: 'reliability', raw: 0.8, score: 80, weight: 0.2, trust: 'trusted', n: 24, floorApplied: false, dropped: null, evidenceRefs: ['/tmp/events/shop/s1.jsonl@120'], judgeId: null },
        { axis: 'focus', raw: 0.72, score: 72, weight: 0.15, trust: 'partial', n: 24, floorApplied: false, dropped: null, evidenceRefs: [], judgeId: null },
        { axis: 'efficiency', raw: 0.75, score: 75, weight: 0.15, trust: 'trusted', n: 24, floorApplied: false, dropped: null, evidenceRefs: [], judgeId: null },
        { axis: 'autonomy', raw: 0.78, score: 78, weight: 0.15, trust: 'trusted', n: 24, floorApplied: false, dropped: null, evidenceRefs: [], judgeId: null },
        { axis: 'quality', raw: null, score: null, weight: 0, trust: 'untrusted', n: 0, floorApplied: false, dropped: 'no-data', evidenceRefs: [], judgeId: null },
      ],
      weakest: 'focus',
      earlyEstimate: false,
      smallSample: false,
      counts: { finishedTotal: 24, neededTotal: 20, inScope: 24, neededScope: 5 },
      notes: [],
      curveVersion: 'own-history-v1',
      judgeId: '',
      confidence: 'normal',
      computedAt: Date.UTC(2026, 11, 20, 12, 0, 0),
    },
    scoresByMode: { build: null, fix: null, research: null, ops: null },
    scoresByScope: { session: {}, week: {} },
    usualScore: 74,
    hotspots: {
      all: {
        case_name: 'shop',
        window: 'all',
        generatedAt: Date.UTC(2026, 11, 20, 12, 0, 0),
        totalFiles: 1,
        rankedFiles: 1,
        signalsMissing: [],
        files: [
          {
            path: 'src/pay.ts',
            touches: 9,
            sessions: 4,
            tasks: 4,
            troubleEvents: 5,
            perTouch: 0.5556,
            lowConfidence: false,
            rank: 1,
            agentTimeMs: 12_000,
            tokens: 4_500,
            breakdown: {
              loops: { count: 2, evidence: ['step:s1:1'] },
              rework: { count: 1, evidence: [] },
              failedTests: { count: 2, evidence: [] },
              toolErrors: { count: 0, evidence: [] },
              corrections: { count: 0, evidence: [] },
              reverts: { count: 0, evidence: [] },
              edits: { total: 4, churn: 2, evidence: [] },
              testOutcome: { last: 'pass', evidence: [] },
            },
          },
        ],
      },
      d30: { case_name: 'shop', window: '30d', generatedAt: 0, totalFiles: 0, rankedFiles: 0, files: [], signalsMissing: [] },
    },
    failures: { kind: 'failures', columns: ['mode'], rows: [], total: 2, cut: false, note: '', content: 'off', notices: [] },
    failureModes: [
      {
        id: 'loop',
        name: 'Going in circles (loops)',
        summary: 'Same failing step repeated.',
        count: 3,
        sessions: 2,
        rateLabel: '3 in 24 tasks',
        lostMs: 45_000,
        tokens: 8_200,
        why: ['Step repeated.', 'No change between runs.', 'Wasted tokens.', 'Needed stop rule.', 'Add two-fail rule.'],
        whySource: 'template',
        whyTokens: 0,
        lowConfidence: false,
        sampleEvents: [{ id: 's1:1', time: '10:00', tool: 'Bash', target: 'pytest', outcome: 'fail' }],
        fixOptions: [
          {
            id: 'loop:claude_md:1',
            mode_id: 'loop',
            rank: 1,
            kind: 'claude_md',
            title: 'Add a line to ~/.claude/CLAUDE.md',
            summary: 'Stop after two failed attempts.',
            planned: false,
            cost: '15 tokens per session.',
            evidence: 'Seen in 3 steps over 2 sessions',
            evidence_step_ids: ['s1:1'],
            copy_text: 'Stop after two failed runs.',
            config_text: '',
            target: '~/.claude/CLAUDE.md',
          },
        ],
        evidenceRefs: ['/tmp/events/shop/s1.jsonl@256'],
      },
    ],
    benchmarks: null,
    judge: { active: 'claude', activeLabel: 'Your Claude (Haiku)', localFound: null, rows: [], tokensUsed: 0 },
    dbStats: null,
    demo: true,
    evidenceAudit: { shown: 3, total: 3, missing: [] },
    contentOn: false,
    ...overrides,
  }
}

describe('ReportMarkdown', () => {
  test('includes project, score, grade, mode, judge, confidence, axes, failure modes, hotspots, session, weekly, and evidence refs', () => {
    const md = ReportMarkdown.build(makeReportData())
    expect(md).toStartWith('# Process report: shop')
    expect(md).toContain('78')
    expect(md).toContain('Grade: B')
    expect(md).toContain('The score says how the work was done, not whether the result is right.')
    expect(md).toContain('build')
    expect(md).toContain('Your Claude (Haiku)')
    expect(md).toContain('Confidence: normal')
    expect(md).toContain('## Six axes')
    expect(md).toContain('Success')
    expect(md).toContain('Reliability')
    expect(md).toContain('## Top failure modes')
    expect(md).toContain('Going in circles (loops)')
    expect(md).toContain('Add a line to ~/.claude/CLAUDE.md')
    expect(md).toContain('Step repeated.')
    expect(md).toContain('## Ranked hotspots')
    expect(md).toContain('src/pay.ts')
    expect(md).toContain('Reliable')
    expect(md).toContain('## Sessions')
    expect(md).toContain('Payments session')
    expect(md).toContain('feature/pay')
    expect(md).toContain('## Weekly summary')
    expect(md).toContain('2026-12-07')
    expect(md).toContain('## Evidence references')
    expect(md).toContain('/tmp/events/shop/s1.jsonl@0')
    expect(md).toContain('/tmp/events/shop/s1.jsonl@256')
  })

  test('handles empty events and missing score cleanly', () => {
    const md = ReportMarkdown.build(makeReportData({
      events: [],
      score: null,
      failureModes: [],
      hotspots: {
        all: { case_name: 'shop', window: 'all', generatedAt: 0, totalFiles: 0, rankedFiles: 0, files: [], signalsMissing: [] },
        d30: { case_name: 'shop', window: '30d', generatedAt: 0, totalFiles: 0, rankedFiles: 0, files: [], signalsMissing: [] },
      },
    }))
    expect(md).toStartWith('# Process report: shop')
    expect(md).toContain('No weekly activity recorded.')
    expect(md).toContain('No failure modes recorded.')
    expect(md).toContain('No hotspots recorded.')
    expect(md).toContain('Not enough data yet.')
  })

  test('redacts known secret shapes across exported text (E-05)', () => {
    const secret = 'sk-ant-api03-1234567890abcdefghijklmnop1234567890'
    const token = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz1234'
    const md = ReportMarkdown.build(makeReportData({
      sessionNames: { s1: `leaked ${secret}` },
      failureModes: [{
        id: 'tool_error',
        name: 'Tool error',
        summary: `token=${token}`,
        count: 1,
        sessions: 1,
        rateLabel: '1 in 1',
        lostMs: 1000,
        tokens: 100,
        why: [`saw ${secret}`, 'b', 'c', 'd', 'e'],
        whySource: 'template',
        whyTokens: 0,
        lowConfidence: false,
        sampleEvents: [{ id: 's1:1', time: '10:00', tool: 'Bash', target: secret, outcome: 'fail' }],
        fixOptions: [],
      }],
    }))
    expect(md).not.toContain(secret)
    expect(md).not.toContain(token)
    expect(md).toContain('[redacted]')
  })
})
