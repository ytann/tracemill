import { ActivityMapper } from '../../hooks/process/activity-map'
import { FilmPage } from '../film/film-page'
import { FilmProgress } from '../film/film-progress'
import { FilmVideo } from '../film/film-video'
import { FileTaskMarkStore } from '../judge/file-task-mark-store'
import { taskIdOf } from '../judge/task-mark'
import { TokenEfficiencyMeter } from '../tokens/token-efficiency-meter'
import { TokenGoalStore } from '../tokens/token-goal-store'
import type { FilmDeps } from './film-command'

/** what `film` runs on outside a test */
export const FILM_DEPS: FilmDeps = {
  page: (story, options) => FilmPage.html(story, options),
  cuts: (story, options) => FilmPage.cuts(story, options),
  video: (htmlPath, out, { gif, say }) => FilmVideo.write(htmlPath, out, {
    gif,
    progress: new FilmProgress(say ?? (() => {}), process.stderr.isTTY ? (text) => { process.stderr.write(text) } : null),
  }),
  tokens: async (events, config, env, caseName) => {
    const marks = await new FileTaskMarkStore(env.files, FileTaskMarkStore.pathFor(env.pipelineDir)).load()
    const branches = await env.sessionBranches?.([...new Set(events.map((e) => e.session_id))])
    return TokenEfficiencyMeter.measure({
      events,
      saved: await new TokenGoalStore(env.files, TokenGoalStore.pathFor(env.pipelineDir, caseName)).load(),
      mapper: ActivityMapper.shared(config.mapping),
      marks: Object.fromEntries(marks.map((m) => [taskIdOf(m.input), m.mark])),
      ...(branches === undefined ? {} : { sessionBranches: branches }),
    })
  },
}
