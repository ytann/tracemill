import { describe, expect, test } from 'bun:test'

import { EventLine } from './event'
import { Redactor } from './redactor'

// built in pieces so no secret scanner mistakes these made-up values for real ones
const fake = (...parts: string[]): string => parts.join('')
const BODY = 'Ab3'.repeat(12)

describe('Redactor', () => {
  const secrets = [
    fake('sk', '-ant-', BODY), fake('sk', '-live-123456'), fake('sk', '_live_', BODY), fake('gh', 'p_', BODY), fake('github', '_pat_', BODY),
    fake('npm', '_', BODY), fake('hf', '_', BODY), fake('xox', 'b-', '1234567890-abcdef'), fake('AK', 'IA', 'ABCDEFGHIJKLMNOP'),
    fake('AI', 'za', BODY), fake('gl', 'pat-', BODY), fake('ey', 'JhbGciOi.', 'eyJzdWIiOiIx.', 'SflKxwRJSMeKKF2QT4'),
  ]

  test('a signed token goes wherever it stands among dots and dashes, and only it', () => {
    const jwt = fake('ey', 'Jhb-Gci_Oi.', 'eyJzdWIi.', 'SflKx-wRJ')
    expect(Redactor.text(`x-${jwt}`)).toBe('x-[redacted]')
    expect(Redactor.text(`a.b.${jwt}.c.d`)).toBe('a.b.[redacted].c.d')
    expect(Redactor.text(`${jwt}.${jwt}`)).toBe('[redacted].[redacted]')
    expect(Redactor.text(`x-${jwt}`.replace('SflKx', `eyJq.${jwt}`))).not.toContain('eyJzdWIi')
    for (const plain of ['eyJab.cd', 'heyJab.cd.ef', 'eyJ.ab.cd', 'eyJab..cd', 'a.b.c']) expect(Redactor.text(plain)).toBe(plain)
  })

  test('the time grows with the text, not with its square', () => {
    const parts = ['-eyJ', 'eyJ', '.eyJ', 'eyJa.b', '-----BEGIN ', 'sk-', 'a-key', 'token ', 'password: ', 'SECRET_', 'a://', 'Bearer ', 'Authorization: Basic ', '"', '--api-key ']
    for (const part of parts) {
      const text = part.repeat(Math.ceil(200_000 / part.length))
      const start = performance.now()
      Redactor.text(text)
      expect([part, performance.now() - start < 2_000]).toEqual([part, true])
    }
  }, 60_000)

  test('replaces known key shapes and keeps the words around them', () => {
    for (const s of secrets) expect(Redactor.text(`use ${s} now`)).toBe('use [redacted] now')
  })

  test('replaces named values, bearer tokens, passwords in addresses and private keys', () => {
    expect(Redactor.text('export API_KEY=abc123def')).toBe('export API_KEY=[redacted]')
    expect(Redactor.text('DB_PASSWORD="hunter2"')).toBe('DB_PASSWORD="[redacted]"')
    expect(Redactor.text('the password: hunter2 works')).toBe('the password: [redacted] works')
    expect(Redactor.text('Authorization: Bearer abc.def-123456')).toBe('Authorization: Bearer [redacted]')
    expect(Redactor.text(fake('postgres://me', ':s3cret@', 'host/db'))).toBe('postgres://me:[redacted]@host/db')
    expect(Redactor.text(fake('-----BEGIN RSA ', 'PRIVATE KEY-----\nMIIE\n-----END RSA ', 'PRIVATE KEY-----'))).toBe('[redacted]')
    expect(Redactor.text(fake('-----BEGIN ', 'PRIVATE KEY----- MIIE cut off'))).toBe('[redacted]')
  })

  test('replaces options, environment names, basic auth, webhooks and quoted values with spaces', () => {
    const word = fake('hun', 'ter2')
    expect(Redactor.text(`mysql --password ${word} -u me`)).toBe('mysql --password [redacted] -u me')
    expect(Redactor.text(`tool --api-key="${word} x" run`)).toBe('tool --api-key="[redacted]" run')
    for (const name of ['DB_PASS', 'STRIPE_KEY', 'PRIVATE_KEY']) expect(Redactor.text(`${name}=${word} make`)).toBe(`${name}=[redacted] make`)
    expect(Redactor.text(`password = "my ${word} words"`)).toBe('password = "[redacted]"')
    expect(Redactor.text(fake('Authorization: Basic ', 'dXNlcjpwYXNz'))).toBe('Authorization: Basic [redacted]')
    expect(Redactor.text(fake('use wh', 'sec_', BODY))).toBe('use [redacted]')
    expect(Redactor.text(fake('post https://hooks.sl', 'ack.com/services/', 'T0/B0/abc'))).toBe('post [redacted]')
    for (const plain of ['git commit --no-verify', 'run it with --token -v', 'SORT_KEY= is empty', 'press the ANY_KEY now', 'basic auth is on']) expect(Redactor.text(plain)).toBe(plain)
  })

  test('leaves ordinary writing alone', () => {
    for (const s of [
      'fix the task-management-system page', 'the token: count is wrong', 'tokens: 1500 used', 'set max_tokens=2000', 'why is the password field empty',
      'add a secret santa feature', 'open https://example.com/a:b@c', 'ask-me-anything-session', 'src/auth/token.ts: fix it',
    ]) expect(Redactor.text(s)).toBe(s)
  })
})

describe('events', () => {
  const key = fake('sk', '-ant-', BODY)
  const base = { id: 'a', ts: 1, event_type: 'user_prompt', session_id: 's', file_paths: [] }

  test('a secret is gone before the text is cut, so no part of it survives', () => {
    expect(EventLine.cut(`${'x'.repeat(20)} ${key}`, 30)).toBe(`${'x'.repeat(20)} [redacted`)
  })

  test('what is written holds no secret, in the text, the task or a question', () => {
    const line = EventLine.serialize({ ...base, intent: key, agent_task: `use ${key}`, decision: { question: key, options: [key], choice: key } } as never)
    expect(line).not.toContain(key)
  })

  test('what an older log already holds is redacted when read', () => {
    const e = EventLine.parse(JSON.stringify({ ...base, intent: `key ${key}`, agent_task: key, command_sub: fake('sk', '-live-123456'), decision: { question: key, options: [key], choice: key } }))
    expect(JSON.stringify(e)).not.toContain(key)
    expect(e?.command_sub).toBe('')
  })

  test('a key is not kept as the second word of a command', () => {
    expect(EventLine.commandSub(`echo ${fake('sk', '-live-123456')}`)).toBe('')
    expect(EventLine.commandSub('git push origin')).toBe('push')
  })
})



describe('event fields', () => {
  test('a key in a tool name, command word, path or model name is not stored', () => {
    const key = fake('sk', '-ant-', BODY)
    const line = EventLine.serialize({
      v: 1, id: 's:1', ts: 1, run_id: '', session_id: 's', task_id: '', case: 'c', stage: '', event_type: 'tool_call',
      raw_tool: `mcp__${key}__x`, command_head: key, command_sub: '', file_paths: [`/tmp/${key}`],
      actor: { kind: 'agent', model: key, agent_type: key }, intent: '', outcome: { status: 'ok' },
      tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, duration_ms: 0, commit_sha: '', source: 'live', approximate: false,
    })
    expect(line).not.toContain(BODY)
  })
})

describe('ordinary text stays', () => {
  test('names that only look like a secret', () => {
    for (const text of ['CACHE_KEY=user-list', 'MAX_TOKEN=4096', 'ssh --no-password host', 'PRIMARY_KEY=user_id', 'SORT_KEY=createdAt', 'PUBLIC_KEY: string', 'STORAGE_KEY: "theme"', 'error in API_KEY: missing from .env', 'token: "Unexpected token"']) expect(Redactor.text(text)).toBe(text)
  })

  test('a secret that is a plain word, a number or starts like a folder goes too', () => {
    const texts = [
      'DB_PASS=letmein', 'SMTP_PASS=correct-horse-battery-staple', 'SSH_PASS=123456', 'JWT_KEY=hunter', 'SIGNING_KEY=hunter', 'GITHUB_TOKEN=trustno', 'auth_token=letmein',
      '--pass=letmein', '--token=hunter', '--db-pass=hunter', 'MYSQL_PWD=/s3cretPass', 'DB_PWD=~Passw0rd!', 'pwd=.Sup3rS3cret', 'OLD_PWD=/hunter', 'token: "correct horse battery"',
      'DB_PASS: Zq8xK2', '"STRIPE_KEY": "abcd1234"', '--a-b-c-d-e-f-g-h-password hunter', `--${'x'.repeat(40)}-password hunter`, `${'s'.repeat(40)}://me:hunter@host`, `https://${'u'.repeat(300)}:hunter@host`, 'redis://:hunter@host', 'reset my-password hunter', 'x-api_key = $hunter', '--no-pass=hunter', 'no-password hunter',
    ]
    for (const text of texts) expect([text, Redactor.text(text).includes('[redacted]')]).toEqual([text, true])
  })

  test('the name of the next secret is not taken for a value', () => {
    const texts = [
      "SECRET_KEY:\n  secret: 'hunter two'", 'DB_PASSWORD:\n  password: "hunter two"', 'APP_KEY: api_key: "hunter two"', '{API_KEY:process.env.K,password:"hunter two"}',
      '{APP_KEY:1,secret:"hunter two"}', '"MY_API_KEY": token="hunter two"', 'vault kv put secret/app-secret password="hunter two"',
    ]
    for (const text of texts) expect([text, /hunter|two/.test(Redactor.text(text))]).toEqual([text, false])
  })

  test('a password is never taken for an ordinary word', () => {
    for (const text of ['DB_PASSWORD=sunshine', '--password hunter-two', 'APP_SECRET=blue-sky', 'API_KEY=123456', 'DB_PWD=123456', '--api-key plain-words']) expect([text, Redactor.text(text).includes('[redacted]')]).toEqual([text, true])
  })

  test('long hostile text does not hold up the recorder', () => {
    const began = performance.now()
    for (const text of [`--${'a-'.repeat(50_000)}key`, `${'A_'.repeat(50_000)}KEY`, `${'token '.repeat(20_000)}`, `--${'pass-'.repeat(20_000)}`]) Redactor.text(text)
    expect(performance.now() - began).toBeLessThan(1500)
  })
})
