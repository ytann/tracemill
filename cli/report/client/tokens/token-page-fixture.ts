import type { GoalTokens, TokenEfficiency, TokenTally, WasteReason } from '../../../tokens/token-efficiency'

interface TallySpec { reached?: number; unproven?: number; aside?: number; wasted?: Partial<Record<WasteReason, number>> }

const DAY = Date.UTC(2026, 11, 12)

/** Made-up token efficiency figures for the page's tests and pictures. */
export class TokenPageFixture {
  static tally(spec: TallySpec): TokenTally {
    return {
      reached: spec.reached ?? 0, unproven: spec.unproven ?? 0, aside: spec.aside ?? 0,
      wasted: { failed: 0, repeated: 0, redone: 0, corrected: 0, dropped: 0, ...spec.wasted },
    }
  }

  static goal(name: string, spec: TallySpec, over: Partial<GoalTokens> = {}): GoalTokens {
    const tally = TokenPageFixture.tally(spec)
    const counted = tally.reached + tally.unproven + Object.values(tally.wasted).reduce((a, b) => a + b, 0)
    return {
      id: name, name, from: 'branch', proof: tally.reached > 0 ? 'commit' : null, tally,
      low: counted ? tally.reached / counted : null, high: counted ? (tally.reached + tally.unproven) / counted : null,
      taskIds: [], worst: [], ...over,
    }
  }

  static data(project: GoalTokens, goals: GoalTokens[] = [], over: Partial<TokenEfficiency> = {}): TokenEfficiency {
    return { method: 1, project, goals, aside: [], tasks: { total: 40, measured: 40 }, ...over }
  }

  /** the board's own sample: 58% to 71% of 1.2M */
  static normal(steps: string[] = []): TokenEfficiency {
    const worst = steps.map((stepId, i) => ({ stepId, taskId: 's/t', reason: (['corrected', 'redone', 'repeated'] as const)[i % 3]!, tokens: 24_000 - i * 1_000 }))
    return TokenPageFixture.data(
      TokenPageFixture.goal('demo-shop', { reached: 696_000, unproven: 156_000, aside: 14_000, wasted: { corrected: 144_000, redone: 108_000, repeated: 60_000, failed: 36_000 } }, { worst }),
      [
        TokenPageFixture.goal('feat/checkout', { reached: 402_000, unproven: 30_000, wasted: { corrected: 80_000 } }),
        TokenPageFixture.goal('feat/coupons', { reached: 180_000, unproven: 40_000, wasted: { redone: 90_000, failed: 20_000 } }, { proof: 'tests' }),
        TokenPageFixture.goal('fix/cart-totals', { reached: 114_000, wasted: { repeated: 40_000 } }, { proof: 'approval' }),
        TokenPageFixture.goal('spike/search', { unproven: 86_000, wasted: { corrected: 12_000 } }, { unproven: [{ stepId: steps[0] ?? 'u1', taskId: 's/t', name: 'try a search index', tokens: 50_000 }, { stepId: 'u2', taskId: 's/t', name: 'compare two ranking ideas', tokens: 20_000 }] }),
      ].map((g, i) => ({ ...g, key: `g${i + 1}`, since: DAY + i * 864e5, until: DAY + (i + i % 3) * 864e5 })),
      { aside: [
        { taskId: 's1/12', name: 'what is a good pasta recipe', tokens: 6_000, by: 'rule' },
        { taskId: 's2/3', name: 'explain how tides work', tokens: 5_000, by: 'rule' },
        { taskId: 's4/9', name: 'write a birthday poem', tokens: 3_000, by: 'user' },
      ] },
    )
  }
}
