import { JudgeSettingsReader, type JudgeSettings } from '../../hooks/process/settings/judge-settings'
import { UrlPolicy } from '../../hooks/process/settings/url-policy'
import { AgyCaller } from './agy-caller'
import { AgyJudge } from './agy-judge'
import { ClaudeCaller, type SpawnFn } from './claude-caller'
import { ClaudeJudge } from './claude-judge'
import { EndpointJudge } from './endpoint-judge'
import { HostedJudge } from './hosted-judge'
import { JevJudge } from './jev-judge'
import type { JudgeAdapter } from './judge-adapter'
import { JudgeText } from './judge-text'
import { LocalModelFinder, type FoundModel } from './local-model-finder'
import { LocalOpenAiJudge } from './local-openai-judge'
import type { FetchFn } from './openai-caller'

export interface JudgeChoice { judge: JudgeAdapter | null; reason: string; offer: FoundModel | null }

const NO_CLAUDE = 'Claude is not available on this machine (the claude command was not found), so the judge is off (agy users can allow it with: config judge agy --confirm-send-data)'
const NOT_ASKED = 'nobody has turned it on. It sends steps and finished tasks to the model you choose; to allow it run: config judge claude (your own Claude) or config judge agy --confirm-send-data (your own agy)'
const TURNED_OFF = 'you turned it off. To turn it on run: config judge claude'
const JEV_NOT_ALLOWED = 'jev sends your steps and tasks to TypeSafe; to allow it run: config judge jev --confirm-send-data'
const NO_AGY = 'agy is not available on this machine (the agy command was not found), so the judge is off'

/** Picks the judge from the settings. Checks only that one can be built; the first real call may still be unavailable. No silent fall-back to another judge. */
export class JudgeChooser {
  private readonly env: Record<string, string | undefined>
  private readonly fetchFn: FetchFn | undefined
  private readonly spawn: SpawnFn | undefined
  private readonly claudeAvailable: () => Promise<boolean>
  private readonly agyAvailable: () => Promise<boolean>
  private readonly finder: LocalModelFinder

  constructor(deps: {
    env?: Record<string, string | undefined>; fetch?: FetchFn; spawn?: SpawnFn
    claudeAvailable?: () => Promise<boolean>; agyAvailable?: () => Promise<boolean>; finder?: LocalModelFinder
  } = {}) {
    this.env = deps.env ?? process.env
    this.fetchFn = deps.fetch
    this.spawn = deps.spawn
    this.claudeAvailable = deps.claudeAvailable ?? (() => ClaudeCaller.available(this.spawn))
    this.agyAvailable = deps.agyAvailable ?? (() => AgyCaller.available(this.spawn))
    this.finder = deps.finder ?? new LocalModelFinder(deps.fetch)
  }

  async choose(settings: JudgeSettings, options: { offer?: boolean } = {}): Promise<JudgeChoice> {
    const picked = await this.pick(settings)
    const offer = options.offer === true && picked.judge?.kind !== 'local' && settings.kind !== 'local' ? await this.finder.find() : null
    return { ...picked, offer }
  }

  private async pick(s: JudgeSettings): Promise<{ judge: JudgeAdapter | null; reason: string }> {
    if (s.kind === null) return { judge: null, reason: NOT_ASKED }
    if (s.kind === 'off') return { judge: null, reason: TURNED_OFF }
    if (s.kind === 'claude') {
      if (!(await this.claudeAvailable())) return { judge: null, reason: NO_CLAUDE }
      return { judge: new ClaudeJudge({ spawn: this.spawn }), reason: 'configured: your Claude (Haiku)' }
    }
    if (s.kind === 'agy') {
      if (s.agyConsent !== true) return { judge: null, reason: 'agy sends your steps and tasks to Google; to allow it run: config judge agy --confirm-send-data' }
      if (!(await this.agyAvailable())) return { judge: null, reason: NO_AGY }
      const judge = new AgyJudge({ model: s.model ?? undefined, spawn: this.spawn })
      return { judge, reason: `configured: ${judge.name}` }
    }
    try {
      if (s.kind === 'local') return await this.local(s)
      if (s.kind === 'jev') {
        if (s.sendConsent !== 'jev') return { judge: null, reason: JEV_NOT_ALLOWED }
        const judge = new JevJudge({ model: s.model, keyEnv: s.keyEnv, env: this.env, fetch: this.fetchFn })
        return { judge, reason: `configured: ${judge.name}` }
      }
      if (s.url === null) return { judge: null, reason: `no address is set for the ${s.kind} judge; set it with: config judge.url <address>` }
      if (s.model === null) return { judge: null, reason: `no model is set for the ${s.kind} judge; set it with: config judge.model <name>` }
      if (s.kind === 'hosted') {
        const judge = new HostedJudge({ url: s.url, model: s.model, keyEnv: s.keyEnv ?? '', env: this.env, fetch: this.fetchFn })
        return { judge, reason: `configured: ${judge.name}` }
      }
      const judge = new EndpointJudge({ url: s.url, model: s.model, keyEnv: s.keyEnv, env: this.env, fetch: this.fetchFn })
      return { judge, reason: `configured: ${judge.name}` }
    } catch (e) {
      return { judge: null, reason: JudgeText.clean(e instanceof Error ? e.message : String(e)) }
    }
  }

  private async local(s: JudgeSettings): Promise<{ judge: JudgeAdapter | null; reason: string }> {
    let model = s.model
    // an address off this machine was set for another judge; the local judge never uses it
    const own = s.url !== null && UrlPolicy.isLoopback(UrlPolicy.parse(s.url)) ? s.url : null
    let url = own ?? JudgeSettingsReader.DEFAULT_LOCAL_URL
    if (model === null) {
      const found = await this.finder.find()
      if (found === null) return { judge: null, reason: 'no Apache-2.0 judge model found on a local server (Ollama or LM Studio)' }
      model = found.model
      url = own ?? found.url
    }
    const judge = new LocalOpenAiJudge({ url, model, fetch: this.fetchFn })
    return { judge, reason: `configured: ${judge.name}` }
  }
}
