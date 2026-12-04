export const REQUEST_API_KEY_PATH = '/request-api-key'

export const REQUEST_API_KEY_META = {
  title: 'Request an API key | Resolvio',
  description: 'Request a Resolvio API key. Leave an email address or Telegram handle and the Resolvio team will get in touch.',
  canonical: `https://resolvio.xyz${REQUEST_API_KEY_PATH}`,
}

/** History state set by links that open the request dialog from inside the app. */
export interface RequestApiKeyState {
  /** True when the dialog was opened from `/`, so closing it can go back one entry. */
  fromLanding?: boolean
}
