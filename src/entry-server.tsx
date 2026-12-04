import { renderToString } from 'react-dom/server'
import { StrictMode } from 'react'
import { StaticRouter } from 'react-router'
import App from './App'
import './styles/main.scss'
import { blogPosts } from './data/posts'
import { getLegalDoc } from './data/legal'
import { REQUEST_API_KEY_META, REQUEST_API_KEY_PATH } from './data/request-api-key'

export function render(url: string) {
  return renderToString(
    <StrictMode>
      <StaticRouter location={url}>
        <App />
      </StaticRouter>
    </StrictMode>
  )
}

export function getPageMeta(url: string): { title: string; description: string; canonical: string } {
  if (url === '/') {
    return {
      title: 'Resolvio | ENS records over HTTP',
      description: 'Resolve ENS profiles, wallet addresses, and text records with a public HTTP API by Namespace.',
      canonical: 'https://resolvio.xyz/',
    }
  }
  if (url === '/blog') {
    return {
      title: 'Blog — ENS, Web3 Identity & Name Resolution | Resolvio',
      description: 'Developer guides, tutorials, and deep dives on ENS name resolution, Web3 identity, multi-chain addresses, and the Resolvio API.',
      canonical: 'https://resolvio.xyz/blog',
    }
  }
  if (url === REQUEST_API_KEY_PATH) return REQUEST_API_KEY_META
  const legal = getLegalDoc(url.slice(1))
  if (legal) {
    return {
      title: `${legal.title} | Resolvio`,
      description: legal.description,
      canonical: `https://resolvio.xyz${url}`,
    }
  }
  const slug = url.replace('/blog/', '')
  const post = blogPosts.find(p => p.slug === slug)
  if (post) {
    return {
      title: `${post.title} | Resolvio Blog`,
      description: post.description,
      canonical: `https://resolvio.xyz/blog/${post.slug}`,
    }
  }
  return {
    title: 'Resolvio',
    description: 'Universal Web3 name resolution API.',
    canonical: `https://resolvio.xyz${url}`,
  }
}

export function getAllRoutes(): string[] {
  return ['/', '/blog', '/terms', '/privacy', REQUEST_API_KEY_PATH, ...blogPosts.map(p => `/blog/${p.slug}`)]
}
