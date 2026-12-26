/** changed by almost any work, so sharing one of them says nothing */
const SHARED = /(?:^|\/)(?:readme|changelog|changes|history|contributing|license|claude|agents|todo|handoff|memory)(?:\.\w+)?$|(?:^|\/)(?:package|composer|tsconfig[\w.]*|plugin|settings)\.json$|(?:^|\/)[\w-]*manifest\.\w+$|lock(?:file|\.json|\.yaml|b)?$|\.lock$|(?:^|\/)(?:cargo|pyproject|gemfile|go)\.(?:toml|mod|sum)$|(?:^|\/)(?:requirements\.txt|gemfile|makefile|\.gitignore)$/i

/**
 * Gives every way the log writes one file the same name. A shell command names files from the folder it ran in,
 * the edit tools name them in full: "src/a.ts" and "/work/shop/src/a.ts" are one file when no other file could be meant.
 */
export class FileNames {
  private readonly names = new Map<string, string | null>()

  constructor(paths: Iterable<string>) {
    const own = new Set<string>()
    for (const p of paths) own.add(FileNames.clean(p))
    const longer = { short: new Map<string, string | null>(), full: new Map<string, string | null>() }
    for (const p of own) {
      const into = p.startsWith('/') ? longer.full : longer.short
      for (const end of FileNames.ends(p)) into.set(end, FileNames.either(into.get(end), p))
    }
    for (const p of own) this.names.set(p, FileNames.pick(p, own, longer))
  }

  /** null when the path names no file that can be told apart, or one that almost any work touches */
  of(path: string): string | null {
    const clean = FileNames.clean(path)
    return SHARED.test(clean) ? null : this.names.get(clean) ?? null
  }

  /** outside any project: a commit never holds it */
  static isScratch(name: string): boolean {
    return /^\/(?:private\/)?(?:tmp|var\/folders)\/|(?:^|\/)scratchpad\//.test(name)
  }

  private static pick(p: string, own: Set<string>, longer: { short: Map<string, string | null>; full: Map<string, string | null> }): string | null {
    if (p.startsWith('/')) {
      // the longest short form the log also uses, of two parts or more
      const short = FileNames.ends(p).find((end) => end.includes('/') && own.has(end))
      return short === undefined ? p : FileNames.pick(short, own, longer) ?? p
    }
    const known = longer.short.get(p)
    if (known === null) return p.includes('/') ? p : null
    if (known !== undefined) return FileNames.pick(known, own, longer) ?? known
    if (p.includes('/')) return p
    const full = longer.full.get(p)
    return full === undefined ? p : full
  }

  /** one of two paths when the shorter is the end of the longer, else null: they are two files */
  private static either(a: string | null | undefined, b: string): string | null {
    if (a === undefined) return b
    if (a === null) return null
    const [long, short] = a.length >= b.length ? [a, b] : [b, a]
    return long === short || long.endsWith(`/${short}`) ? long : null
  }

  private static clean(path: string): string {
    return path.replace(/^(?:\.{1,2}\/|~\/)+/, '')
  }

  /** what a path is called from the folders inside it, longest first */
  private static ends(p: string): string[] {
    const parts = p.split('/')
    return parts.slice(1).map((_, k) => parts.slice(k + 1).join('/')).filter((end) => end !== '')
  }
}
