// Google reCAPTCHA v3 (invisible, score-based) for the API key request form.
// The script is injected on demand from the dialog, never on page load or during
// SSR/prerender. The token is checked by api/request-api-key.ts.

export const RECAPTCHA_ACTION = 'request_api_key'
export const RECAPTCHA_SITE_KEY: string = import.meta.env.VITE_RECAPTCHA_SITE_KEY ?? ''

const SCRIPT_ID = 'recaptcha-v3-script'
const TOKEN_TIMEOUT_MS = 15_000

interface Grecaptcha {
  ready(callback: () => void): void
  execute(siteKey: string, options: { action: string }): Promise<string>
}

declare global {
  interface Window {
    grecaptcha?: Grecaptcha
  }
}

export class RecaptchaUnavailableError extends Error {
  constructor() {
    super('reCAPTCHA could not be loaded.')
    this.name = 'RecaptchaUnavailableError'
  }
}

let loading: Promise<Grecaptcha> | null = null

/** Injects api.js once. A failed load is forgotten so the next attempt retries. */
export function loadRecaptcha(siteKey: string): Promise<Grecaptcha> {
  if (typeof document === 'undefined') return Promise.reject(new RecaptchaUnavailableError())
  if (loading) return loading

  loading = new Promise<Grecaptcha>((resolve, reject) => {
    if (window.grecaptcha) {
      resolve(window.grecaptcha)
      return
    }
    document.getElementById(SCRIPT_ID)?.remove()
    const script = document.createElement('script')
    script.id = SCRIPT_ID
    script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`
    script.async = true
    script.defer = true
    script.onload = () => (window.grecaptcha ? resolve(window.grecaptcha) : reject(new RecaptchaUnavailableError()))
    script.onerror = () => reject(new RecaptchaUnavailableError())
    document.head.appendChild(script)
  }).catch((error: unknown) => {
    loading = null
    document.getElementById(SCRIPT_ID)?.remove()
    throw error
  })
  return loading
}

/** Loads the script if needed and returns a fresh single-use token for the request action. */
export function getRecaptchaToken(siteKey: string): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RecaptchaUnavailableError()), TOKEN_TIMEOUT_MS)
  })
  const token = loadRecaptcha(siteKey).then(
    (grecaptcha) =>
      new Promise<string>((resolve, reject) => {
        grecaptcha.ready(() => {
          try {
            grecaptcha.execute(siteKey, { action: RECAPTCHA_ACTION }).then(resolve, () => reject(new RecaptchaUnavailableError()))
          } catch {
            reject(new RecaptchaUnavailableError())
          }
        })
      }),
  )
  return Promise.race([token, timeout]).finally(() => clearTimeout(timer))
}
