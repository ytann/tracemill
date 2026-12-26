/** what the user said about the goals of one project; a task id is `<session>/<task>` */
export interface TokenGoals {
  /** goals the user named, each with its tasks; a task is in one goal at most */
  goals: { name: string; taskIds: string[] }[]
  /** tasks the user left out as off topic */
  aside: string[]
  /** tasks the user put back */
  keep: string[]
}

export const NO_TOKEN_GOALS: TokenGoals = { goals: [], aside: [], keep: [] }
