import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'

// Renders the app the same way scripts/prerender.mjs does, through the SSR entry,
// with Vite compiling TSX and SCSS modules on the fly. No build is needed.

const root = new URL('..', import.meta.url).pathname
let server
let entry

before(async () => {
  server = await createServer({
    root,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false },
  })
  entry = await server.ssrLoadModule('/src/entry-server.tsx')
})

after(() => server?.close())

const dialogs = (html) => html.match(/role="dialog"/g) ?? []
const landingSections = ['id="playground"', 'id="docs"', 'Ready to get started?']

test('/request-api-key renders the landing page with the request dialog open', () => {
  const html = entry.render('/request-api-key')
  for (const marker of landingSections) assert.ok(html.includes(marker), marker)
  assert.equal(dialogs(html).length, 1)
  assert.match(html, /<div[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="request-key-title"/)
  assert.match(html, /<h2 id="request-key-title"[^>]*>Request an API key<\/h2>/)
  assert.match(html, /aria-label="Close"/)
  for (const field of ['email', 'telegram', 'useCase', 'website']) {
    assert.match(html, new RegExp(`name="${field}"`), field)
  }
  assert.doesNotMatch(html, /aria-label="Breadcrumb"/, 'standalone page layout is gone')
})

test('/ renders the landing page without the dialog', () => {
  const html = entry.render('/')
  for (const marker of landingSections) assert.ok(html.includes(marker), marker)
  assert.equal(dialogs(html).length, 0)
  assert.doesNotMatch(html, /request-key-title/)
})

test('/request-api-key keeps its own title, description and canonical URL', () => {
  const meta = entry.getPageMeta('/request-api-key')
  assert.equal(meta.title, 'Request an API key | Resolvio')
  assert.equal(meta.canonical, 'https://resolvio.xyz/request-api-key')
  assert.match(meta.description, /API key/)
  assert.equal(entry.getPageMeta('/').canonical, 'https://resolvio.xyz/')
  assert.ok(entry.getAllRoutes().includes('/request-api-key'))
})

test('request links on home, blog and legal pages point to /request-api-key', () => {
  const link = /<a[^>]*href="\/request-api-key"[^>]*>/g
  // Docs quick start line and footer footnote only; none in the call to action or header.
  const home = entry.render('/')
  assert.equal(home.match(link)?.length, 2)
  assert.match(home, /Hitting rate limits\?(<!-- -->)? <a[^>]*href="\/request-api-key"[^>]*>Request an API key<\/a>\./)
  assert.match(home, /Need higher limits\? <a[^>]*href="\/request-api-key"[^>]*>Request an API key<\/a>\./)
  for (const url of ['/blog', '/privacy', '/terms']) {
    assert.equal(entry.render(url).match(link)?.length, 1, `${url} footer link`)
  }
})

test('the deep link stays in the sitemap', async () => {
  const sitemap = await readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8')
  assert.match(sitemap, /<loc>https:\/\/resolvio\.xyz\/request-api-key<\/loc>/)
})

test('prerendered pages never include the reCAPTCHA script (it loads when the dialog opens)', () => {
  for (const url of ['/', '/request-api-key', '/blog', '/privacy']) {
    assert.doesNotMatch(entry.render(url), /recaptcha\/api\.js|grecaptcha/, url)
  }
})
