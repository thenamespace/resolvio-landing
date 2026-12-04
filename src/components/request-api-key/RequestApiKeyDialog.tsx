import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CheckCircle2, KeyRound, X } from 'lucide-react'
import { Button } from '../ui/Button'
import { RESOLVIO_DOCS } from '../../constants/api'
import { useModalDialog } from '../../hooks/useModalDialog'
import {
  USE_CASE_MAX_LENGTH,
  validateApiKeyRequest,
  type ApiKeyRequestErrors,
} from '../../utils/api-key-request'
import { cx } from '../../utils/cx'
import { RECAPTCHA_SITE_KEY, getRecaptchaToken, loadRecaptcha } from '../../utils/recaptcha'
import type { RequestApiKeyState } from '../../data/request-api-key'
import styles from './RequestApiKeyDialog.module.scss'

type Status = 'idle' | 'submitting' | 'success' | 'error'

const GENERIC_ERROR = 'We could not send your request. Please try again in a moment.'
const RECAPTCHA_LOAD_ERROR =
  'The reCAPTCHA spam check could not load. Check your connection or allow www.google.com in your content blocker, then try again.'

/**
 * The API key request form as a modal dialog. Rendered by the /request-api-key route
 * on top of the landing page; closing it navigates back to `/`.
 */
export function RequestApiKeyDialog() {
  const navigate = useNavigate()
  const location = useLocation()
  const fromLanding = Boolean((location.state as RequestApiKeyState | null)?.fromLanding)

  const closingRef = useRef(false)
  const close = useCallback(() => {
    if (closingRef.current) return
    closingRef.current = true
    // Opened from `/` inside the app: step back so forward reopens it and history stays clean.
    // Deep link or opened from another page: replace with `/` so back does not reopen it.
    if (fromLanding) navigate(-1)
    else navigate('/', { replace: true })
  }, [fromLanding, navigate])

  const dialogRef = useRef<HTMLDivElement>(null)
  const pointerDownOnBackdrop = useRef(false)

  const [email, setEmail] = useState('')
  const [telegram, setTelegram] = useState('')
  const [useCase, setUseCase] = useState('')
  const [website, setWebsite] = useState('')
  const [errors, setErrors] = useState<ApiKeyRequestErrors>({})
  const [status, setStatus] = useState<Status>('idle')
  const [message, setMessage] = useState('')
  const successRef = useRef<HTMLDivElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const telegramRef = useRef<HTMLInputElement>(null)
  const useCaseRef = useRef<HTMLTextAreaElement>(null)

  useModalDialog(dialogRef, close, emailRef)

  // Load reCAPTCHA only once the dialog is open in the browser (effects do not run
  // during SSR/prerender). A failure here surfaces when the form is submitted.
  useEffect(() => {
    if (RECAPTCHA_SITE_KEY) {
      loadRecaptcha(RECAPTCHA_SITE_KEY).catch(() => {})
    } else if (import.meta.env.DEV) {
      console.warn('[request-api-key] VITE_RECAPTCHA_SITE_KEY is not set; the API will reject submissions.')
    }
  }, [])

  const focusFirstError = (found: ApiKeyRequestErrors) => {
    if (found.email || found.contact) emailRef.current?.focus()
    else if (found.telegram) telegramRef.current?.focus()
    else if (found.useCase) useCaseRef.current?.focus()
  }

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (status === 'submitting') return

    const result = validateApiKeyRequest({ email, telegram, useCase })
    if (!result.ok) {
      setErrors(result.errors)
      setStatus('idle')
      focusFirstError(result.errors)
      return
    }

    setErrors({})
    setMessage('')
    setStatus('submitting')

    // Without a site key no token is sent and the server's error is shown below.
    let recaptchaToken: string | undefined
    if (RECAPTCHA_SITE_KEY) {
      try {
        recaptchaToken = await getRecaptchaToken(RECAPTCHA_SITE_KEY)
      } catch {
        setStatus('error')
        setMessage(RECAPTCHA_LOAD_ERROR)
        return
      }
    }

    try {
      const response = await fetch('/api/request-api-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...result.value, website, recaptchaToken }),
      })
      const body = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string; fields?: ApiKeyRequestErrors }
        | null

      if (response.ok && body?.ok) {
        setStatus('success')
        requestAnimationFrame(() => successRef.current?.focus())
        return
      }
      if (response.status === 400 && body?.fields) {
        setErrors(body.fields)
        setStatus('idle')
        focusFirstError(body.fields)
        return
      }
      setStatus('error')
      setMessage(
        response.status === 429
          ? 'Too many requests from your network. Please try again later.'
          : [400, 403, 503].includes(response.status) && typeof body?.error === 'string' && body.error
            ? body.error
            : GENERIC_ERROR,
      )
    } catch {
      setStatus('error')
      setMessage(GENERIC_ERROR)
    }
  }

  const contactError = errors.contact
  const describedBy = (...ids: (string | false | undefined)[]) =>
    ids.filter(Boolean).join(' ') || undefined

  return (
    <div
      className={styles.backdrop}
      onPointerDown={e => { pointerDownOnBackdrop.current = e.target === e.currentTarget }}
      onClick={e => {
        // Only a press that starts and ends on the backdrop closes, so selecting text in a
        // field and releasing outside the dialog does not throw the form away.
        if (pointerDownOnBackdrop.current && e.target === e.currentTarget) close()
        pointerDownOnBackdrop.current = false
      }}
    >
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="request-key-title"
        aria-describedby="request-key-description"
        tabIndex={-1}
      >
        <div className={styles.header}>
          <div className={styles.iconCircle} aria-hidden="true"><KeyRound size={15} /></div>
          <h2 id="request-key-title" className={styles.title}>Request an API key</h2>
          <button type="button" className={styles.closeBtn} aria-label="Close" onClick={close}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.content}>
          <p id="request-key-description" className={styles.description}>
            The public Resolvio API works without a key. If your project needs one, tell us how to
            reach you and we will get in touch. Keys are not issued automatically.
          </p>

          {status === 'success' ? (
            <div
              ref={successRef}
              className={styles.success}
              role="status"
              tabIndex={-1}
            >
              <CheckCircle2 size={28} className={styles.successIcon} aria-hidden="true" />
              <h3 className={styles.successTitle}>Request received</h3>
              <p className={styles.successText}>
                Thanks! We will reach out by email or Telegram soon. In the meantime, you can keep
                using the public API.
              </p>
              <div className={styles.actions}>
                <Button type="button" size="sm" onClick={close}>Close</Button>
                <a href={RESOLVIO_DOCS} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="secondary" tabIndex={-1}>Read the Docs</Button>
                </a>
              </div>
            </div>
          ) : (
            <form className={styles.form} onSubmit={onSubmit} noValidate aria-describedby="request-key-intro">
              <p id="request-key-intro" className={styles.intro}>
                Leave an email address, a Telegram handle, or both. At least one is required.
              </p>

              {status === 'error' && message && (
                <p className={styles.alert} role="alert">{message}</p>
              )}

              <div className={styles.row}>
                <div className={styles.field}>
                  <label htmlFor="request-key-email" className={styles.label}>
                    Email <span className={styles.optional}>(optional)</span>
                  </label>
                  <input
                    ref={emailRef}
                    id="request-key-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    maxLength={254}
                    placeholder="you@example.com"
                    className={cx(styles.input, (errors.email || contactError) && styles.inputInvalid)}
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    aria-invalid={Boolean(errors.email || contactError)}
                    aria-describedby={describedBy(errors.email && 'request-key-email-error', contactError && 'request-key-contact-error')}
                  />
                  {errors.email && (
                    <p id="request-key-email-error" className={styles.fieldError}>{errors.email}</p>
                  )}
                </div>

                <div className={styles.field}>
                  <label htmlFor="request-key-telegram" className={styles.label}>
                    Telegram handle <span className={styles.optional}>(optional)</span>
                  </label>
                  <input
                    ref={telegramRef}
                    id="request-key-telegram"
                    name="telegram"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    maxLength={33}
                    placeholder="@username"
                    className={cx(styles.input, (errors.telegram || contactError) && styles.inputInvalid)}
                    value={telegram}
                    onChange={e => setTelegram(e.target.value)}
                    aria-invalid={Boolean(errors.telegram || contactError)}
                    aria-describedby={describedBy('request-key-telegram-hint', errors.telegram && 'request-key-telegram-error', contactError && 'request-key-contact-error')}
                  />
                  <p id="request-key-telegram-hint" className={styles.hint}>5–32 letters, digits or underscores.</p>
                  {errors.telegram && (
                    <p id="request-key-telegram-error" className={styles.fieldError}>{errors.telegram}</p>
                  )}
                </div>
              </div>

              {contactError && (
                <p id="request-key-contact-error" className={styles.fieldError} role="alert">{contactError}</p>
              )}

              <div className={styles.field}>
                <label htmlFor="request-key-use-case" className={styles.label}>
                  What will you use it for? <span className={styles.optional}>(optional)</span>
                </label>
                <textarea
                  ref={useCaseRef}
                  id="request-key-use-case"
                  name="useCase"
                  rows={4}
                  maxLength={USE_CASE_MAX_LENGTH}
                  placeholder="A wallet showing ENS profiles, an indexer, an agent…"
                  className={cx(styles.input, styles.textarea, errors.useCase && styles.inputInvalid)}
                  value={useCase}
                  onChange={e => setUseCase(e.target.value)}
                  aria-invalid={Boolean(errors.useCase)}
                  aria-describedby={describedBy('request-key-use-case-count', errors.useCase && 'request-key-use-case-error')}
                />
                <p id="request-key-use-case-count" className={styles.hint}>
                  {useCase.length}/{USE_CASE_MAX_LENGTH} characters
                </p>
                {errors.useCase && (
                  <p id="request-key-use-case-error" className={styles.fieldError}>{errors.useCase}</p>
                )}
              </div>

              {/* Honeypot: hidden from people and assistive tech; bots tend to fill it. */}
              <div className={styles.honeypot} aria-hidden="true">
                <label htmlFor="request-key-website">Website</label>
                <input
                  id="request-key-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={e => setWebsite(e.target.value)}
                />
              </div>

              <div className={styles.submitRow}>
                <Button type="submit" size="sm" disabled={status === 'submitting'} aria-busy={status === 'submitting'}>
                  {status === 'submitting' ? 'Sending…' : 'Request API key'}
                </Button>
                <p className={styles.privacy}>
                  We only use these details to contact you about your request. See our{' '}
                  <a href="/privacy">Privacy Policy</a>.
                </p>
              </div>

              {/* Required when the reCAPTCHA badge is hidden (see .recaptchaNotice in the SCSS). */}
              {RECAPTCHA_SITE_KEY && (
                <p className={styles.recaptchaNotice}>
                  This site is protected by reCAPTCHA and the Google{' '}
                  <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a> and{' '}
                  <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">Terms of Service</a> apply.
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
