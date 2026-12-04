// POST /api/request-api-key
//
// Receives an API key request from the /request-api-key page and forwards it
// to a private Discord channel. No key is issued here; the team follows up by
// hand. DISCORD_WEBHOOK_URL is a server-side secret set in the Vercel project.
//
// This file is self-contained (no relative imports) so the Vercel Node.js
// runtime can compile it on its own. The validation rules mirror
// src/utils/api-key-request.ts; tests/request-api-key.test.mjs keeps them equal.

const MAX_BODY_BYTES = 4096
const EMAIL_MAX_LENGTH = 254
const USE_CASE_MAX_LENGTH = 500
const DISCORD_TIMEOUT_MS = 5000
const THROTTLE_WINDOW_MS = 10 * 60 * 1000
const THROTTLE_MAX_REQUESTS = 5
const THROTTLE_MAX_TRACKED_IPS = 5000
const HONEYPOT_FIELD = 'website'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TELEGRAM_PATTERN = /^@?([A-Za-z0-9_]{5,32})$/

// ─── Validation ──────────────────────────────────────────────────────────────

export interface ApiKeyRequest {
  email: string
  telegram: string
  useCase: string
}

type Field = 'contact' | 'email' | 'telegram' | 'useCase'
type Errors = Partial<Record<Field, string>>

export type Validation = { ok: true; value: ApiKeyRequest } | { ok: false; errors: Errors }

const text = (value: unknown): string | null => {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' ? value.trim() : null
}

export function validateApiKeyRequest(input: Record<string, unknown>): Validation {
  const errors: Errors = {}
  const email = text(input.email)
  const telegram = text(input.telegram)
  const useCase = text(input.useCase)
  let normalizedTelegram = ''

  if (email === null || (email && (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)))) {
    errors.email = 'Enter a valid email address.'
  }

  if (telegram === null) {
    errors.telegram = 'Enter a valid Telegram handle.'
  } else if (telegram) {
    const match = TELEGRAM_PATTERN.exec(telegram)
    if (match) normalizedTelegram = `@${match[1]}`
    else errors.telegram = 'Telegram handles are 5–32 letters, digits or underscores.'
  }

  if (useCase === null || useCase.length > USE_CASE_MAX_LENGTH) {
    errors.useCase = `Keep this under ${USE_CASE_MAX_LENGTH} characters.`
  }

  if (!errors.email && !errors.telegram && !email && !normalizedTelegram) {
    errors.contact = 'Add an email address or a Telegram handle so we can reach you.'
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, value: { email: email ?? '', telegram: normalizedTelegram, useCase: useCase ?? '' } }
}

// ─── Discord message ─────────────────────────────────────────────────────────

// Escapes characters Discord treats as markdown or mention syntax, removes
// control characters, and breaks @everyone / @here so they render as text.
export function escapeDiscordMarkdown(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .replace(/[\\*_~`|>#\-[\]()<:]/g, '\\$&')
    .replace(/@(everyone|here)/gi, '@​$1')
}

export interface DiscordPayload {
  content: string
  allowed_mentions: { parse: [] }
  flags: number
}

const SUPPRESS_EMBEDS = 1 << 2

export function buildDiscordPayload(
  request: ApiKeyRequest,
  context: { country?: string; time: Date },
): DiscordPayload {
  const time = context.time.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC')
  const useCase = request.useCase
    ? escapeDiscordMarkdown(request.useCase).replace(/\n/g, '\n> ')
    : '_not provided_'
  const lines = [
    '**New Resolvio API key request**',
    `**Email:** ${request.email ? escapeDiscordMarkdown(request.email) : '_not provided_'}`,
    `**Telegram:** ${request.telegram ? escapeDiscordMarkdown(request.telegram) : '_not provided_'}`,
    `**Time:** ${time}`,
    `**Country:** ${context.country ?? '_unknown_'}`,
    `**Use case:**`,
    request.useCase ? `> ${useCase}` : useCase,
  ]
  return {
    content: lines.join('\n').slice(0, 2000),
    allowed_mentions: { parse: [] },
    flags: SUPPRESS_EMBEDS,
  }
}

// ─── Per-IP throttle ─────────────────────────────────────────────────────────

// Best effort only: the map lives in one function instance, so limits reset on
// cold starts and are not shared across instances or regions. The real limit is
// a Vercel Firewall rate-limit rule on /api/request-api-key (see README).
const throttle = new Map<string, { count: number; resetAt: number }>()

export function resetThrottle(): void {
  throttle.clear()
}

function isThrottled(ip: string, now: number): boolean {
  const entry = throttle.get(ip)
  if (!entry || entry.resetAt <= now) {
    if (throttle.size >= THROTTLE_MAX_TRACKED_IPS) {
      for (const [key, value] of throttle) if (value.resetAt <= now) throttle.delete(key)
      if (throttle.size >= THROTTLE_MAX_TRACKED_IPS) throttle.clear()
    }
    throttle.set(ip, { count: 1, resetAt: now + THROTTLE_WINDOW_MS })
    return false
  }
  entry.count += 1
  return entry.count > THROTTLE_MAX_REQUESTS
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || request.headers.get('x-real-ip')?.trim() || 'unknown'
}

// ─── HTTP helpers ────────────────────────────────────────────────────────────

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  })

const fail = (status: number, error: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  json(status, { ok: false, error, ...extra }, headers)

class BodyTooLargeError extends Error {}

async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new BodyTooLargeError()
  if (!request.body) return ''

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      throw new BodyTooLargeError()
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

function isJson(request: Request): boolean {
  const type = request.headers.get('content-type') ?? ''
  return type.split(';')[0].trim().toLowerCase() === 'application/json'
}

// ─── Handler ─────────────────────────────────────────────────────────────────

async function handle(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return fail(405, 'Method not allowed.', {}, { allow: 'POST' })
  }
  if (!isJson(request)) {
    return fail(415, 'Send the request as application/json.')
  }
  if (isThrottled(clientIp(request), Date.now())) {
    return fail(429, 'Too many requests. Please try again later.', {}, { 'retry-after': '600' })
  }

  let raw: string
  try {
    raw = await readBody(request)
  } catch (error) {
    if (error instanceof BodyTooLargeError) return fail(413, 'Request is too large.')
    return fail(400, 'Could not read the request.')
  }

  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return fail(400, 'Request body must be valid JSON.')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail(400, 'Request body must be a JSON object.')
  }
  const fields = body as Record<string, unknown>

  // Bots fill every field. Pretend it worked and drop the request.
  const honeypot = fields[HONEYPOT_FIELD]
  if (honeypot !== undefined && honeypot !== '') return json(200, { ok: true })

  const result = validateApiKeyRequest(fields)
  if (!result.ok) {
    return fail(400, 'Please check the highlighted fields.', { fields: result.errors })
  }

  const webhookUrl = process.env.DISCORD_WEBHOOK_URL
  if (!webhookUrl) {
    console.error('[request-api-key] DISCORD_WEBHOOK_URL is not set; request was not delivered.')
    return fail(503, 'Requests are temporarily unavailable. Please try again later.')
  }

  const countryHeader = request.headers.get('x-vercel-ip-country')?.trim().toUpperCase()
  const country = countryHeader && /^[A-Z]{2}$/.test(countryHeader) ? countryHeader : undefined
  const payload = buildDiscordPayload(result.value, { country, time: new Date() })

  try {
    const upstream = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(DISCORD_TIMEOUT_MS),
    })
    if (!upstream.ok) {
      console.error(`[request-api-key] Discord webhook responded with HTTP ${upstream.status}.`)
      return fail(502, 'We could not submit your request. Please try again later.')
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : 'UnknownError'
    console.error(`[request-api-key] Discord webhook call failed (${name}).`)
    return fail(502, 'We could not submit your request. Please try again later.')
  }

  return json(200, { ok: true })
}

export default {
  fetch(request: Request): Promise<Response> {
    return handle(request).catch((error: unknown) => {
      const name = error instanceof Error ? error.name : 'UnknownError'
      console.error(`[request-api-key] Unexpected error (${name}).`)
      return fail(500, 'Something went wrong. Please try again later.')
    })
  },
}
