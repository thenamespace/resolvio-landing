// Validation for the API key request form. The serverless function in
// api/request-api-key.ts applies the same rules; tests/request-api-key.test.mjs
// checks that both stay in sync.

export const EMAIL_MAX_LENGTH = 254
export const USE_CASE_MAX_LENGTH = 500

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TELEGRAM_PATTERN = /^@?([A-Za-z0-9_]{5,32})$/

export interface ApiKeyRequest {
  email: string
  telegram: string
  useCase: string
}

export type ApiKeyRequestField = 'contact' | 'email' | 'telegram' | 'useCase'
export type ApiKeyRequestErrors = Partial<Record<ApiKeyRequestField, string>>

export type ApiKeyRequestValidation =
  | { ok: true; value: ApiKeyRequest }
  | { ok: false; errors: ApiKeyRequestErrors }

const text = (value: unknown): string | null => {
  if (value === undefined || value === null) return ''
  return typeof value === 'string' ? value.trim() : null
}

export function validateApiKeyRequest(input: Record<string, unknown>): ApiKeyRequestValidation {
  const errors: ApiKeyRequestErrors = {}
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
