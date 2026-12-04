import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import handler, {
  validateApiKeyRequest as validateOnServer,
  escapeDiscordMarkdown,
  buildDiscordPayload,
  resetThrottle,
} from '../api/request-api-key.ts'
import { validateApiKeyRequest as validateInBrowser } from '../src/utils/api-key-request.ts'

const WEBHOOK = 'https://discord.com/api/webhooks/123/secret-token'
const ENDPOINT = 'https://resolvio.xyz/api/request-api-key'
const SITEVERIFY = 'https://www.google.com/recaptcha/api/siteverify'
const SECRET = 'test-recaptcha-secret-value'
const TOKEN = '03AFcWeA-test_token-' + 'x'.repeat(400)
let ipCounter = 0

// Every request carries a well-formed token unless the test says otherwise.
const withToken = (body) =>
  typeof body === 'object' && body !== null && !Array.isArray(body) && !('recaptchaToken' in body)
    ? { ...body, recaptchaToken: TOKEN }
    : body

const post = (input, { headers = {}, method = 'POST' } = {}) => {
  const body = withToken(input)
  return handler.fetch(
    new Request(ENDPOINT, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': `203.0.113.${++ipCounter % 250}, 10.0.0.1`,
        ...headers,
      },
      body: method === 'GET' || method === 'HEAD' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

const googleOk = (overrides = {}) => ({
  success: true,
  score: 0.9,
  action: 'request_api_key',
  hostname: 'resolvio.xyz',
  challenge_ts: new Date(Date.now() - 5000).toISOString(),
  ...overrides,
})

let discordCalls
let discordResponse
let googleCalls
let googleResponse
const ENV_KEYS = ['DISCORD_WEBHOOK_URL', 'RECAPTCHA_SECRET_KEY', 'RECAPTCHA_MIN_SCORE', 'RECAPTCHA_ALLOWED_HOSTNAMES']
let savedEnv

beforeEach((t) => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]))
  for (const key of ENV_KEYS) delete process.env[key]
  process.env.DISCORD_WEBHOOK_URL = WEBHOOK
  process.env.RECAPTCHA_SECRET_KEY = SECRET
  resetThrottle()
  discordCalls = []
  discordResponse = () => new Response(null, { status: 204 })
  googleCalls = []
  googleResponse = () => Response.json(googleOk())
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === SITEVERIFY) {
      googleCalls.push({ url: String(url), init, params: new URLSearchParams(String(init.body)) })
      return googleResponse()
    }
    discordCalls.push({ url: String(url), init, body: JSON.parse(init.body) })
    return discordResponse()
  })
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
})

const logged = () =>
  [...console.error.mock.calls, ...console.warn.mock.calls].map((call) => call.arguments.join(' ')).join('\n')

// ─── Validation (shared rules) ───────────────────────────────────────────────

const validationCases = [
  [{ email: 'dev@example.com' }, { ok: true, value: { email: 'dev@example.com', telegram: '', useCase: '' } }],
  [{ telegram: 'resolvio_dev' }, { ok: true, value: { email: '', telegram: '@resolvio_dev', useCase: '' } }],
  [{ telegram: '  @Resolvio_Dev  ' }, { ok: true, value: { email: '', telegram: '@Resolvio_Dev', useCase: '' } }],
  [{ email: ' dev@example.com ', telegram: '@abcde', useCase: '  ENS avatars  ' },
    { ok: true, value: { email: 'dev@example.com', telegram: '@abcde', useCase: 'ENS avatars' } }],
  [{}, { ok: false, fields: ['contact'] }],
  [{ email: '   ', telegram: '' }, { ok: false, fields: ['contact'] }],
  [{ email: 'not-an-email' }, { ok: false, fields: ['email'] }],
  [{ email: 'a@b' }, { ok: false, fields: ['email'] }],
  [{ email: `${'a'.repeat(250)}@example.com` }, { ok: false, fields: ['email'] }],
  [{ telegram: 'abcd' }, { ok: false, fields: ['telegram'] }],
  [{ telegram: 'a'.repeat(33) }, { ok: false, fields: ['telegram'] }],
  [{ telegram: '@a'.padEnd(34, 'b') }, { ok: false, fields: ['telegram'] }],
  [{ telegram: 'bad-handle' }, { ok: false, fields: ['telegram'] }],
  [{ telegram: '@@double' }, { ok: false, fields: ['telegram'] }],
  [{ email: 'dev@example.com', useCase: 'x'.repeat(501) }, { ok: false, fields: ['useCase'] }],
  [{ email: 'dev@example.com', useCase: 'x'.repeat(500) }, { ok: true, value: { email: 'dev@example.com', telegram: '', useCase: 'x'.repeat(500) } }],
  [{ email: 42 }, { ok: false, fields: ['email'] }],
  // The reCAPTCHA token is checked by the function, not by field validation.
  [{ email: 'dev@example.com', recaptchaToken: 'abc' }, { ok: true, value: { email: 'dev@example.com', telegram: '', useCase: '' } }],
  [{ email: 'dev@example.com', recaptchaToken: 42 }, { ok: true, value: { email: 'dev@example.com', telegram: '', useCase: '' } }],
]

for (const [name, validate] of [['server', validateOnServer], ['browser', validateInBrowser]]) {
  test(`${name} validation enforces contact, email, Telegram and use-case rules`, () => {
    for (const [input, expected] of validationCases) {
      const result = validate(input)
      assert.equal(result.ok, expected.ok, JSON.stringify(input))
      if (expected.ok) assert.deepEqual(result.value, expected.value)
      else assert.deepEqual(Object.keys(result.errors).sort(), expected.fields, JSON.stringify(input))
    }
  })
}

test('browser and server validators produce identical results', () => {
  for (const [input] of validationCases) {
    assert.deepEqual(validateInBrowser(input), validateOnServer(input))
  }
})

// ─── Discord payload ─────────────────────────────────────────────────────────

test('Discord markdown and mention syntax in user values is escaped', () => {
  const escaped = escapeDiscordMarkdown('**bold** _i_ ~~s~~ `c` ||spoiler|| > q # h [l](http://x) <@123> \\')
  for (const token of ['**', '~~', '`c`', '||', '](', '<@']) {
    assert.ok(!escaped.includes(token) || escaped.includes(`\\${token[0]}`), token)
  }
  assert.equal(escapeDiscordMarkdown('*'), '\\*')
  assert.equal(escapeDiscordMarkdown('a_b'), 'a\\_b')
  assert.equal(escapeDiscordMarkdown('\\'), '\\\\')
  assert.ok(!/@everyone/.test(escapeDiscordMarkdown('@everyone')))
  assert.ok(!/@here/.test(escapeDiscordMarkdown('@here')))
})

test('Discord payload disables all mentions and contains the request details', () => {
  const payload = buildDiscordPayload(
    { email: 'dev@example.com', telegram: '@resolvio_dev', useCase: '**ping** @everyone' },
    { country: 'DE', time: new Date('2026-12-04T10:20:30Z') },
  )
  assert.deepEqual(payload.allowed_mentions, { parse: [] })
  assert.match(payload.content, /New Resolvio API key request/)
  assert.match(payload.content, /dev@example\.com/)
  assert.match(payload.content, /@resolvio\\_dev/)
  assert.match(payload.content, /\\\*\\\*ping\\\*\\\*/)
  assert.match(payload.content, /2026-12-04 10:20:30 UTC/)
  assert.match(payload.content, /DE/)
  assert.ok(payload.content.length <= 2000)
})

test('Discord payload shows the reCAPTCHA score with two decimals', () => {
  const payload = buildDiscordPayload(
    { email: 'dev@example.com', telegram: '', useCase: '' },
    { time: new Date('2026-12-04T10:20:30Z'), score: 0.7 },
  )
  assert.match(payload.content, /\*\*reCAPTCHA score:\*\* 0\.70/)
})

// ─── Handler ─────────────────────────────────────────────────────────────────

test('valid request is forwarded to the Discord webhook with mentions disabled', async () => {
  const res = await post(
    { email: 'dev@example.com', telegram: 'resolvio_dev', useCase: 'Wallet profiles', website: '' },
    { headers: { 'x-vercel-ip-country': 'NL' } },
  )
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { ok: true })
  assert.equal(discordCalls.length, 1)
  const [call] = discordCalls
  assert.equal(call.url.startsWith(WEBHOOK), true)
  assert.equal(call.init.method, 'POST')
  assert.ok(call.init.signal instanceof AbortSignal, 'Discord call has a timeout signal')
  assert.deepEqual(call.body.allowed_mentions, { parse: [] })
  assert.match(call.body.content, /New Resolvio API key request/)
  assert.match(call.body.content, /NL/)
  assert.match(call.body.content, /@resolvio\\_dev/)
  assert.doesNotMatch(call.body.content, /203\.0\.113/)
})

test('country header is omitted when absent or malformed and the IP is never sent', async () => {
  await post({ email: 'dev@example.com' }, { headers: { 'x-vercel-ip-country': '<script>' } })
  assert.equal(discordCalls.length, 1)
  assert.doesNotMatch(discordCalls[0].body.content, /script/)
  assert.doesNotMatch(discordCalls[0].body.content, /203\.0\.113|10\.0\.0\.1/)
})

test('filled honeypot returns success without contacting Google or Discord', async () => {
  for (const body of [
    { email: 'bot@example.com', website: 'https://spam.example' },
    { email: 'bot@example.com', website: 'x', recaptchaToken: undefined },
  ]) {
    const res = await post(body)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true })
  }
  assert.equal(googleCalls.length, 0)
  assert.equal(discordCalls.length, 0)
})

test('invalid input returns 400 with field errors and sends nothing', async () => {
  const res = await post({ email: 'nope', telegram: 'x' })
  assert.equal(res.status, 400)
  const body = await res.json()
  assert.equal(body.ok, false)
  assert.ok(body.fields.email)
  assert.ok(body.fields.telegram)
  assert.equal(discordCalls.length, 0)
})

test('malformed or non-object JSON returns 400', async () => {
  for (const body of ['{"email":', '[]', '"text"', 'null']) {
    const res = await post(body)
    assert.equal(res.status, 400, body)
  }
  assert.equal(discordCalls.length, 0)
})

test('missing webhook env var returns a generic 503 and logs server-side', async () => {
  delete process.env.DISCORD_WEBHOOK_URL
  const res = await post({ email: 'dev@example.com' })
  assert.equal(res.status, 503)
  const body = await res.json()
  assert.equal(body.ok, false)
  assert.doesNotMatch(JSON.stringify(body), /DISCORD|webhook/i)
  assert.equal(googleCalls.length, 0, 'no assessment is spent when the request cannot be delivered')
  assert.equal(discordCalls.length, 0)
  assert.ok(console.error.mock.callCount() >= 1)
})

test('non-POST methods return 405 with an Allow header', async () => {
  for (const method of ['GET', 'PUT', 'DELETE', 'PATCH']) {
    const res = await post({ email: 'dev@example.com' }, { method })
    assert.equal(res.status, 405, method)
    assert.equal(res.headers.get('allow'), 'POST')
  }
  assert.equal(discordCalls.length, 0)
})

test('non-JSON content types return 415', async () => {
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', '']) {
    const res = await post('email=dev@example.com', { headers: { 'content-type': type } })
    assert.equal(res.status, 415, type)
  }
  const ok = await post({ email: 'dev@example.com' }, { headers: { 'content-type': 'application/json; charset=utf-8' } })
  assert.equal(ok.status, 200)
})

test('bodies over 8 KB are rejected with 413', async () => {
  const res = await post({ email: 'dev@example.com', useCase: 'x'.repeat(9000) })
  assert.equal(res.status, 413)
  assert.equal(discordCalls.length, 0)
})

test('Discord failures and timeouts return a generic 502 without leaking details', async () => {
  discordResponse = () => new Response(`bad token for ${WEBHOOK}`, { status: 401 })
  let res = await post({ email: 'dev@example.com' })
  assert.equal(res.status, 502)
  let text = await res.text()
  assert.doesNotMatch(text, /discord|webhook|secret-token|401/i)

  discordResponse = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }
  res = await post({ email: 'dev@example.com' })
  assert.equal(res.status, 502)
  text = await res.text()
  assert.doesNotMatch(text, /discord|webhook|secret-token|timeout/i)
})

test('repeated requests from one IP are throttled', async () => {
  const headers = { 'x-forwarded-for': '198.51.100.7' }
  const statuses = []
  for (let i = 0; i < 7; i++) {
    statuses.push((await post({ email: 'dev@example.com' }, { headers })).status)
  }
  assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200])
  assert.equal(statuses[6], 429)
  assert.equal((await post({ email: 'dev@example.com' }, { headers: { 'x-forwarded-for': '198.51.100.8' } })).status, 200)
})

// ─── reCAPTCHA v3 ────────────────────────────────────────────────────────────

const GENERIC_VERIFY = /couldn.t verify the request/i

test('a passing token is verified with Google before Discord and the score is sent', async () => {
  googleResponse = () => Response.json(googleOk({ score: 0.734 }))
  const res = await post({ email: 'dev@example.com' })
  assert.equal(res.status, 200)
  assert.equal(googleCalls.length, 1)
  const [call] = googleCalls
  assert.equal(call.init.method, 'POST')
  assert.match(new Headers(call.init.headers).get('content-type'), /^application\/x-www-form-urlencoded/)
  assert.equal(call.params.get('secret'), SECRET)
  assert.equal(call.params.get('response'), TOKEN)
  assert.ok(call.init.signal instanceof AbortSignal, 'siteverify call has a timeout signal')
  assert.equal(discordCalls.length, 1)
  assert.match(discordCalls[0].body.content, /reCAPTCHA score:\*\* 0\.73/)
  assert.doesNotMatch(discordCalls[0].body.content, new RegExp(SECRET))
})

const rejections = [
  ['a low score', () => googleOk({ score: 0.3 })],
  ['a score just under the threshold', () => googleOk({ score: 0.49 })],
  ['a missing score', () => googleOk({ score: undefined })],
  ['the wrong action', () => googleOk({ action: 'login' })],
  ['the wrong hostname', () => googleOk({ hostname: 'evil.example' })],
  ['a stale challenge_ts', () => googleOk({ challenge_ts: new Date(Date.now() - 3 * 60 * 1000).toISOString() })],
  ['an unparseable challenge_ts', () => googleOk({ challenge_ts: 'yesterday' })],
  ['success:false with error codes', () => ({ success: false, 'error-codes': ['timeout-or-duplicate'] })],
]

for (const [name, response] of rejections) {
  test(`verification with ${name} returns a generic 403 and never reaches Discord`, async () => {
    googleResponse = () => Response.json(response())
    const res = await post({ email: 'dev@example.com' })
    assert.equal(res.status, 403)
    const body = await res.json()
    assert.equal(body.ok, false)
    assert.match(body.error, GENERIC_VERIFY)
    assert.doesNotMatch(JSON.stringify(body), /score|hostname|action|timeout-or-duplicate|evil|login/i)
    assert.equal(googleCalls.length, 1)
    assert.equal(discordCalls.length, 0)
  })
}

test('success:false logs only the error codes server-side', async () => {
  googleResponse = () => Response.json({ success: false, 'error-codes': ['invalid-input-response'], hostname: 'x' })
  await post({ email: 'dev@example.com' })
  assert.match(logged(), /invalid-input-response/)
  assert.doesNotMatch(logged(), new RegExp(SECRET))
  assert.doesNotMatch(logged(), new RegExp(TOKEN))
})

test('a low score is logged with the score and no secret or token', async () => {
  googleResponse = () => Response.json(googleOk({ score: 0.1 }))
  await post({ email: 'dev@example.com' })
  assert.match(logged(), /0\.10/)
  assert.doesNotMatch(logged(), new RegExp(SECRET))
  assert.doesNotMatch(logged(), new RegExp(TOKEN))
})

test('the score threshold and hostname allowlist come from env vars', async () => {
  process.env.RECAPTCHA_MIN_SCORE = '0.8'
  googleResponse = () => Response.json(googleOk({ score: 0.7 }))
  assert.equal((await post({ email: 'dev@example.com' })).status, 403)
  googleResponse = () => Response.json(googleOk({ score: 0.8 }))
  assert.equal((await post({ email: 'dev@example.com' })).status, 200)

  delete process.env.RECAPTCHA_MIN_SCORE
  process.env.RECAPTCHA_ALLOWED_HOSTNAMES = ' preview.example.app , localhost '
  googleResponse = () => Response.json(googleOk({ hostname: 'localhost' }))
  assert.equal((await post({ email: 'dev@example.com' })).status, 200)
  googleResponse = () => Response.json(googleOk({ hostname: 'resolvio.xyz' }))
  assert.equal((await post({ email: 'dev@example.com' })).status, 403)
})

test('the default allowlist accepts resolvio.xyz and www.resolvio.xyz only', async () => {
  for (const [hostname, status] of [['resolvio.xyz', 200], ['www.resolvio.xyz', 200], ['WWW.Resolvio.xyz', 200], ['resolvio.xyz.evil.example', 403]]) {
    googleResponse = () => Response.json(googleOk({ hostname }))
    assert.equal((await post({ email: 'dev@example.com' })).status, status, hostname)
  }
})

test('an invalid RECAPTCHA_MIN_SCORE falls back to 0.5', async () => {
  process.env.RECAPTCHA_MIN_SCORE = 'banana'
  googleResponse = () => Response.json(googleOk({ score: 0.4 }))
  assert.equal((await post({ email: 'dev@example.com' })).status, 403)
  googleResponse = () => Response.json(googleOk({ score: 0.5 }))
  assert.equal((await post({ email: 'dev@example.com' })).status, 200)
})

test('Google unreachable, timing out, non-200 or returning junk gives 503', async () => {
  const failures = [
    () => new Response('oops', { status: 500 }),
    () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') },
    () => { throw new TypeError('fetch failed') },
    () => new Response('<html>not json</html>', { status: 200 }),
    () => Response.json(['not', 'an', 'object']),
  ]
  for (const failure of failures) {
    googleResponse = failure
    const res = await post({ email: 'dev@example.com' })
    assert.equal(res.status, 503)
    const text = await res.text()
    assert.doesNotMatch(text, /google|siteverify|recaptcha|timeout|500/i)
  }
  assert.equal(discordCalls.length, 0)
})

test('a missing or malformed token returns 400 without calling Google or Discord', async () => {
  for (const recaptchaToken of [undefined, '', 42, null, 'short', 'has spaces in it but is long enough to pass length', 'x'.repeat(5000)]) {
    const res = await post({ email: 'dev@example.com', recaptchaToken })
    assert.ok([400, 413].includes(res.status), String(recaptchaToken).slice(0, 20))
    if (res.status === 400) assert.match((await res.json()).error, GENERIC_VERIFY)
  }
  assert.equal(googleCalls.length, 0)
  assert.equal(discordCalls.length, 0)
})

test('field errors are reported before the token is checked', async () => {
  const res = await post({ email: 'nope', recaptchaToken: undefined })
  assert.equal(res.status, 400)
  assert.ok((await res.json()).fields.email)
  assert.equal(googleCalls.length, 0)
})

test('a missing secret returns 503, logs server-side and makes no calls', async () => {
  delete process.env.RECAPTCHA_SECRET_KEY
  const res = await post({ email: 'dev@example.com' })
  assert.equal(res.status, 503)
  assert.doesNotMatch(await res.text(), /RECAPTCHA|secret/i)
  assert.match(logged(), /RECAPTCHA_SECRET_KEY/)
  assert.equal(googleCalls.length, 0)
  assert.equal(discordCalls.length, 0)
})
