import { Link, useLocation, type LinkProps } from 'react-router-dom'
import { REQUEST_API_KEY_PATH, type RequestApiKeyState } from '../../data/request-api-key'

type Props = Omit<LinkProps, 'to' | 'state'>

/**
 * Opens the API key request dialog by navigating to /request-api-key inside the app.
 * The landing page stays mounted underneath, so there is no reload and no scroll jump.
 * When the link is followed from the landing page, the dialog closes with history back.
 */
export function RequestApiKeyLink(props: Props) {
  const { pathname } = useLocation()
  const state: RequestApiKeyState = { fromLanding: pathname === '/' }
  return <Link to={REQUEST_API_KEY_PATH} state={state} {...props} />
}
