import { NamedSecrets } from './named-secrets'

const MARK = '[redacted]'

/** key shapes that name themselves by their prefix */
const SHAPES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\b(?:npm|hf)_[A-Za-z0-9]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\bwhsec_[A-Za-z0-9+/=]{16,}/g,
  /\bhttps:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g,
]
/** words joined by dots, as a signed token (JWT) is; found from their start only, so a long text without dots is read once */
const DOTTED = /(?<![\w-])[\w-]+(?:\.[\w-]+)+/g
const TOKEN_START = /\beyJ[\w-]/
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g
const BASIC = /\b(Authorization:\s*Basic\s+)[A-Za-z0-9+/=]{6,}/gi
/** a word that every pattern for a named value needs */
const NAMES = /key|secret|token|pass|pwd|credentials|basic/i
const IN_ADDRESS = /((?<![a-z0-9+.-])[a-z0-9+.-]+:\/\/[^\s/:@]*:)[^\s/@]+(?=@)/gi

/** Takes key and token shapes out of text before it is kept. It knows common shapes only: not every secret. */
export class Redactor {
  static text(text: string): string {
    let out = text
    for (const shape of SHAPES) out = out.replace(shape, MARK)
    out = out.replace(DOTTED, Redactor.signed)
    out = out.replace(BEARER, `$1${MARK}`).replace(IN_ADDRESS, `$1${MARK}`)
    // most texts name no secret, and this runs on every event
    return NAMES.test(out) ? NamedSecrets.hide(out.replace(BASIC, `$1${MARK}`)) : out
  }

  /** a token is three parts, and the first begins with `eyJ`; what stands before and after it stays */
  private static signed(dotted: string): string {
    const parts = dotted.split('.')
    const out: string[] = []
    for (let i = 0; i < parts.length; i++) {
      const at = i + 2 < parts.length ? parts[i]!.search(TOKEN_START) : -1
      if (at === -1) out.push(parts[i]!)
      else {
        out.push(parts[i]!.slice(0, at) + MARK)
        i += 2
      }
    }
    return out.join('.')
  }
}
