import { useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, KeyRound } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { useSEO } from '../hooks/useSEO'
import { RESOLVIO_DOCS } from '../constants/api'
import {
  USE_CASE_MAX_LENGTH,
  validateApiKeyRequest,
  type ApiKeyRequestErrors,
} from '../utils/api-key-request'
import { cx } from '../utils/cx'
import { REQUEST_API_KEY_META } from '../data/request-api-key'
import blogStyles from './BlogPost.module.scss'
import styles from './RequestApiKey.module.scss'

type Status = 'idle' | 'submitting' | 'success' | 'error'

const GENERIC_ERROR = 'We could not send your request. Please try again in a moment.'

export function RequestApiKey() {
  useSEO(REQUEST_API_KEY_META)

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
    try {
      const response = await fetch('/api/request-api-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...result.value, website }),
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
    <main className={blogStyles.main}>
      <div className={blogStyles.breadcrumbOuter}>
        <nav className={blogStyles.breadcrumb} aria-label="Breadcrumb">
          <a href="/" className={blogStyles.breadcrumbLink}>Home</a>
          <span className={blogStyles.breadcrumbSep}>›</span>
          <span className={blogStyles.breadcrumbCurrent}>Request an API key</span>
        </nav>
      </div>

      <header className={blogStyles.articleHeader}>
        <div className={blogStyles.articleHeaderInner}>
          <div className={blogStyles.tags}>
            <span className={blogStyles.tag}>API access</span>
          </div>
          <h1 className={blogStyles.title}>Request an API key</h1>
          <p className={blogStyles.description}>
            The public Resolvio API works without a key. If your project needs one, tell us how to
            reach you and we will get in touch. Keys are not issued automatically.
          </p>
        </div>
      </header>

      <div className={styles.body}>
        <div className={styles.bodyInner}>
          {status === 'success' ? (
            <div
              ref={successRef}
              className={styles.success}
              role="status"
              tabIndex={-1}
            >
              <CheckCircle2 size={28} className={styles.successIcon} aria-hidden="true" />
              <h2 className={styles.successTitle}>Request received</h2>
              <p className={styles.successText}>
                Thanks! We will reach out by email or Telegram soon. In the meantime, you can keep
                using the public API.
              </p>
              <div className={styles.actions}>
                <a href="/#playground"><Button size="sm">Try the Playground</Button></a>
                <a href={RESOLVIO_DOCS} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="secondary">Read the Docs</Button>
                </a>
              </div>
            </div>
          ) : (
            <form className={styles.form} onSubmit={onSubmit} noValidate aria-describedby="request-key-intro">
              <div className={styles.formHead}>
                <div className={styles.iconCircle} aria-hidden="true"><KeyRound size={15} /></div>
                <p id="request-key-intro" className={styles.intro}>
                  Leave an email address, a Telegram handle, or both. At least one is required.
                </p>
              </div>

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
            </form>
          )}
        </div>
      </div>
    </main>
  )
}
