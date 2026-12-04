# Resolvio landing page

The public website and API playground for [Resolvio](https://resolvio.xyz), built with React, TypeScript, and Vite. The playground calls `https://api.resolvio.xyz`; it requires no local secrets.

## Development

Use Node.js 24 and the checked-in npm lockfile.

```bash
npm ci
npm run dev
```

## Checks and production build

```bash
npm test
npm run lint
npm run build
```

The build type-checks the app, checks that agent references are synchronized, and prerenders landing, blog, legal, and API key request routes into `dist/client`. Use `npm run preview` to inspect the result.

## Playground interactions

Choose Forward Resolution for ENS profiles or Reverse Resolution for Ethereum addresses. Forward resolution supports a single name or a batch of up to 20 names. Turn off Use Default to choose chain and text filters in the record-picker dialogs. Empty filters use API defaults. Each direction keeps its input while you switch. Enter submits a single name; Ctrl/Cmd+Enter submits reverse lookups.

The original landing and blog layouts are retained. During browser checks, verify both directions, record pickers, input preservation, copy feedback, API errors, mobile layouts, and both themes. For prerendered article checks with Vite preview, use a trailing slash so the server returns the article HTML.

## API key requests

Visitors ask for a Resolvio API key in a dialog over the landing page. They leave an email address, a Telegram handle, or both, plus an optional note on what they will build. No key is issued automatically; the team follows up by hand. The dialog is opened from the docs quick start, the closing call to action, and the footer.

The dialog has its own URL, `/request-api-key`, which the API gateway links to from its 429 responses. It is a child route of `/` (`src/App.tsx`), so the landing page stays mounted while the dialog opens and closes:

- Visiting `/request-api-key` directly renders the landing page with the dialog open. It is prerendered with its own title, description, and canonical URL, and stays in the sitemap.
- Links push `/request-api-key` without a reload. Closing the dialog (close button, Escape, backdrop) goes back one history entry when it was opened from `/`, and otherwise replaces the entry with `/`. Back and forward open and close it.
- From blog and legal pages the footer link opens the landing page at the top with the dialog open.

The form posts JSON to the Vercel function `api/request-api-key.ts`, which forwards each request to a private Discord channel:

- Validation matches the form (`src/utils/api-key-request.ts`): at least one contact method, a valid email, a Telegram handle of 5–32 letters, digits, or underscores (stored as `@name`), and a use case of up to 500 characters.
- Only `POST` with `Content-Type: application/json` is accepted (405 and 415 otherwise). Bodies over 4 KB get 413.
- A filled honeypot field returns success without sending anything.
- The Discord message disables all mentions (`allowed_mentions: { parse: [] }`), escapes markdown in user values, and includes the UTC time and the `x-vercel-ip-country` country code. The IP address is never sent.
- Upstream errors and the webhook URL are never returned to the browser. The Discord call times out after 5 seconds.

### Configuration

Set `DISCORD_WEBHOOK_URL` in the Vercel project settings (Settings → Environment Variables) for **Production** and **Preview**. It is a secret used only by the function; never prefix it with `VITE_` or reference it from `src/`. Without it, the function responds with 503 and logs the problem.

The function throttles each IP to 5 requests per 10 minutes, but the counter lives in memory per function instance, so it is best effort only. Add a Vercel Firewall rate-limit rule for `/api/request-api-key` in the dashboard (Firewall → Configure → New Rule → request path equals `/api/request-api-key`, action Rate Limit) as the real limit.

`vercel.json` excludes `/api/` from the SPA fallback rewrite so the function is always reached. `npm run dev` does not serve `/api`; use `vercel dev` to try the form end to end locally.

## Documentation

Human documentation links point to [Namespace docs](https://docs.namespace.ninja/user-guide/resolvio). The OpenAPI JSON remains a machine-readable resource, not the primary human documentation link.

Edit `public/references/api.md` for the detailed local API contract, then run `npm run docs:sync` to update `public/llms-full.txt`. Update the concise `public/llms.txt`, skill, examples, and relevant blog posts when the contract changes. `npm run docs:check` catches a stale full reference during builds.

Keep response shapes and query parameters aligned with the API. Do not add uptime, latency, rate-limit, API-key-tier, or freshness guarantees without verifying the deployed service.
