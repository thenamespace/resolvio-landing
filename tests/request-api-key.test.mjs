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
let ipCounter = 0

const post = (body, { headers = {}, method = 'POST' } = {}) =>
  handler.fetch(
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

let discordCalls
let discordResponse
let savedWebhook

beforeEach((t) => {
  savedWebhook = process.env.DISCORD_WEBHOOK_URL
  process.env.DISCORD_WEBHOOK_URL = WEBHOOK
  resetThrottle()
  discordCalls = []
  discordResponse = () => new Response(null, { status: 204 })
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    discordCalls.push({ url: String(url), init, body: JSON.parse(init.body) })
    return discordResponse()
  })
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', () => {})
})

afterEach(() => {
  if (savedWebhook === undefined) delete process.env.DISCORD_WEBHOOK_URL
  else process.env.DISCORD_WEBHOOK_URL = savedWebhook
})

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

test('filled honeypot returns success without contacting Discord', async () => {
  const res = await post({ email: 'bot@example.com', website: 'https://spam.example' })
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { ok: true })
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

test('bodies over 4 KB are rejected with 413', async () => {
  const res = await post({ email: 'dev@example.com', useCase: 'x'.repeat(5000) })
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
