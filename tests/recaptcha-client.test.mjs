import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

// The reCAPTCHA secret and the siteverify call belong to api/ only. Client code
// (src/) and the built client bundle (dist/client) must never contain either.

const root = new URL('..', import.meta.url).pathname
const FORBIDDEN = [/RECAPTCHA_SECRET_KEY/, /siteverify/, /DISCORD_WEBHOOK_URL/]

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* files(path)
    else yield path
  }
}

async function scan(dir) {
  const hits = []
  for await (const path of files(dir)) {
    if (!/\.(m?js|tsx?|html|css|scss|json|map|txt|xml)$/.test(path)) continue
    const text = await readFile(path, 'utf8')
    for (const pattern of FORBIDDEN) if (pattern.test(text)) hits.push(`${path}: ${pattern}`)
  }
  return hits
}

test('client source never references the reCAPTCHA secret or siteverify', async () => {
  assert.deepEqual(await scan(join(root, 'src')), [])
})

test('the built client bundle never contains the reCAPTCHA secret name or siteverify', async (t) => {
  const dist = join(root, 'dist/client')
  const built = await stat(dist).then((s) => s.isDirectory(), () => false)
  if (!built) {
    t.skip('dist/client not built; run npm run build first')
    return
  }
  assert.deepEqual(await scan(dist), [])
})
