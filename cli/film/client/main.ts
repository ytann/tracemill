import type { FilmStory } from '../film-story'
import { Film } from './film'
import { Pen } from './pen'
import { Player } from './player'

const get = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T
const story = JSON.parse(get('story').textContent ?? '{}') as FilmStory
const canvas = get<HTMLCanvasElement>('film')
const film = new Film(canvas.getContext('2d')!, story)
const capture = location.hash === '#capture'
const still = capture || matchMedia('(prefers-reduced-motion: reduce)').matches
const name = story.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'film'
const player = new Player(film, canvas, get('play'), get('time'), get('save'), get('note'), name, still)

// asks for an installed IBM Plex Sans before the first frame; without it the next font in the list is used
void Promise.allSettled([400, 500, 600].map((w) => document.fonts.load(Pen.font(40, w)))).then(() => {
  player.start()
  // film --video and the checks drive the film frame by frame through this
  if (capture) Object.assign(window, { film })
})
