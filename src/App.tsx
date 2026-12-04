import { Routes, Route } from 'react-router-dom'
import { ThemeProvider } from './contexts/ThemeContext'
import { TopNavigation } from './sections/TopNavigation'
import { Footer } from './sections/Footer'
import { LandingPage } from './pages/LandingPage'
import { BlogIndex } from './pages/BlogIndex'
import { BlogPost } from './pages/BlogPost'
import { LegalPage } from './pages/LegalPage'
import { RequestApiKeyDialog } from './components/request-api-key/RequestApiKeyDialog'
import { REQUEST_API_KEY_PATH } from './data/request-api-key'

export default function App() {
  return (
    <ThemeProvider>
      <div>
        <TopNavigation />
        <Routes>
          {/* The API key request is a dialog over the landing page. Nesting it keeps the
              landing page mounted (state and scroll intact) while the URL changes. */}
          <Route path="/" element={<LandingPage />}>
            <Route path={REQUEST_API_KEY_PATH.slice(1)} element={<RequestApiKeyDialog />} />
          </Route>
          <Route path="/blog" element={<BlogIndex />} />
          <Route path="/blog/:slug" element={<BlogPost />} />
          <Route path="/terms" element={<LegalPage slug="terms" />} />
          <Route path="/privacy" element={<LegalPage slug="privacy" />} />
        </Routes>
        <Footer />
      </div>
    </ThemeProvider>
  )
}
