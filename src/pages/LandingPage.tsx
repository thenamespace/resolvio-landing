import { useEffect } from 'react'
import { Outlet, useLocation, useMatch } from 'react-router-dom'
import { HeroImage } from '../sections/HeroImage'
import { StatsBar } from '../sections/StatsBar'
import { TryItNow } from '../sections/TryItNow'
import { DevDocs } from '../sections/DevDocs'
import { WhyResolvio } from '../sections/WhyResolvio'
import { Capabilities } from '../sections/Capabilities'
import { FAQ } from '../sections/FAQ'
import { CallToAction } from '../sections/CallToAction'
import { useSEO } from '../hooks/useSEO'
import { LANDING_META } from '../data/landing'
import { REQUEST_API_KEY_META, REQUEST_API_KEY_PATH } from '../data/request-api-key'

export function LandingPage() {
  const location = useLocation()
  const requestOpen = useMatch(REQUEST_API_KEY_PATH) !== null

  // Meta follows the URL, so closing the request dialog restores the landing title.
  useSEO(requestOpen ? REQUEST_API_KEY_META : LANDING_META)

  useEffect(() => {
    const hash = window.location.hash.slice(1)
    if (hash) {
      document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    // Arriving from another page inside the app (for example the footer link on a blog
    // post that opens the request dialog): start at the top like a fresh page load.
    if (location.key !== 'default') window.scrollTo({ top: 0, behavior: 'instant' })
    // Only on mount; the landing page stays mounted while the dialog opens and closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <HeroImage />
      <StatsBar />
      <TryItNow />
      <DevDocs />
      <WhyResolvio />
      <Capabilities />
      <FAQ />
      <CallToAction />
      <Outlet />
    </>
  )
}
