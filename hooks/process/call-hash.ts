import { Redactor } from './redactor'

/** what the model says about a call is not part of what the call does */
const SAID = new Set(['description'])

/**
 * A short hash of a call's tool and arguments, so that two calls can be compared without keeping their text.
 * Secrets of a known shape are taken out first: a short one could otherwise be guessed from the hash.
 * Written out here because a hooks module can import nothing but its own files, so no `node:crypto`.
 */
export class CallHash {
  static of(tool: string, input: Record<string, unknown>): string {
    const kept = Object.keys(input).filter((k) => !SAID.has(k)).sort().map((k) => [k, input[k]])
    return CallHash.hash(JSON.stringify([tool, kept], (_key, value: unknown) => (typeof value === 'string' ? Redactor.text(value) : value)))
  }

  /** cyrb53 (public domain) with both of its 32-bit halves kept: 16 hex digits */
  private static hash(text: string): string {
    let a = 0xdeadbeef
    let b = 0x41c6ce57
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      a = Math.imul(a ^ c, 2654435761)
      b = Math.imul(b ^ c, 1597334677)
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
    return [b, a].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('')
  }
}
