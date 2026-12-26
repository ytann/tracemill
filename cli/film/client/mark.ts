/** One dot in a scene's finished picture. */
export interface Mark {
  x: number
  y: number
  r: number
  c: string
  /** index of the dot in the same picture that this one grows out of when the scene before had fewer dots */
  from?: number
  /** 0 to 1: appears in place with the wave that spreads through the field, instead of travelling */
  wave?: number
}
