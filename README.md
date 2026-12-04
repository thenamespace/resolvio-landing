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

Visitors ask for a Resolvio API key in a dialog over the landing page. They leave an email address, a Telegram handle, or both, plus an optional note on what they will build. No key is issued automatically; the team follows up by hand. The public API works without a key, so the entry points stay low-key: a line under the curl example in the docs quick start ("Hitting rate limits? Request an API key.") and a small footnote under the footer copyright ("Need higher limits? Request an API key."). There is no button in the closing call to action and nothing in the header.

The dialog has its own URL, `/request-api-key`, which the API gateway links to from its 429 responses. It is a child route of `/` (`src/App.tsx`), so the landing page stays mounted while the dialog opens and closes:

- Visiting `/request-api-key` directly renders the landing page with the dialog open. It is prerendered with its own title, description, and canonical URL, and stays in the sitemap.
- Links push `/request-api-key` without a reload. Closing the dialog (close button, Escape, backdrop) goes back one history entry when it was opened from `/`, and otherwise replaces the entry with `/`. Back and forward open and close it.
- From blog and legal pages the footer link opens the landing page at the top with the dialog open.

The form posts JSON to the Vercel function `api/request-api-key.ts`, which checks a Google reCAPTCHA v3 token and forwards each request to a private Discord channel:

- Validation matches the form (`src/utils/api-key-request.ts`): at least one contact method, a valid email, a Telegram handle of 5–32 letters, digits, or underscores (stored as `@name`), and a use case of up to 500 characters.
- Only `POST` with `Content-Type: application/json` is accepted (405 and 415 otherwise). Bodies over 8 KB get 413.
- A filled honeypot field returns success without calling Google or Discord.
- The body must carry a `recaptchaToken` (400 otherwise). It is not a form field and is not part of the shared field validation.
- The token is checked with Google's `siteverify` endpoint (5 second timeout). It passes only when `success` is true, `action` is `request_api_key`, `hostname` is in the allowlist, `score` is at least the minimum (0.5 by default), and `challenge_ts` is less than 2 minutes old. A failed check returns 403 with a generic message; Google unreachable, timing out, or answering with an error returns 503. Only error codes and the score are logged; nothing from Google reaches the browser.
- The Discord message disables all mentions (`allowed_mentions: { parse: [] }`), escapes markdown in user values, and includes the UTC time, the `x-vercel-ip-country` country code, and the reCAPTCHA score. The IP address is never sent.
- Upstream errors, the webhook URL, and the reCAPTCHA secret are never returned to the browser. The Discord call times out after 5 seconds.

The reCAPTCHA script (`https://www.google.com/recaptcha/api.js`) is loaded only when the dialog opens, never on page load or in prerendered HTML. The dialog shows Google's required notice ("This site is protected by reCAPTCHA and the Google Privacy Policy and Terms of Service apply."), which is what allows hiding the floating badge with CSS.

### Configuration

Set `DISCORD_WEBHOOK_URL` in the Vercel project settings (Settings → Environment Variables) for **Production** and **Preview**. It is a secret used only by the function; never prefix it with `VITE_` or reference it from `src/`. Without it, the function responds with 503 and logs the problem.

#### reCAPTCHA v3

1. In the Google Cloud console, open **Security → reCAPTCHA** and create a key of type **Website**, using **score-based** (v3, no challenge) verification. Add the domains `resolvio.xyz` and `www.resolvio.xyz`. Do not enable billing: the free tier covers 10,000 assessments a month.
2. Create a second, separate key for preview deploys and local testing, with the preview domains (for example your `*.vercel.app` preview host) and `localhost`.
3. Set these environment variables in Vercel (Settings → Environment Variables):

| Variable | Scope | Production | Preview |
| --- | --- | --- | --- |
| `VITE_RECAPTCHA_SITE_KEY` | Public, inlined into the client at **build time** (redeploy after changing it) | Production site key | Preview/test site key |
| `RECAPTCHA_SECRET_KEY` | Server-only secret, used by the function | Production secret | Preview/test secret |
| `RECAPTCHA_MIN_SCORE` | Optional, 0 to 1 (default `0.5`) | Unset | Unset, or lower while testing |
| `RECAPTCHA_ALLOWED_HOSTNAMES` | Optional, comma-separated (default `resolvio.xyz,www.resolvio.xyz`) | Unset | The preview hostnames, for example `resolvio-landing-git-main-team.vercel.app,localhost` |

Never prefix the secret with `VITE_` or reference it from `src/`; `tests/recaptcha-client.test.mjs` fails if `src/` or a built `dist/client` mentions it. Without `RECAPTCHA_SECRET_KEY` the function answers 503 and logs the problem. Without `VITE_RECAPTCHA_SITE_KEY` the dialog still renders, but submissions carry no token and the function rejects them with 400 (a console warning appears in development).

Free tier caveat: above the monthly free quota, Google stops scoring and `siteverify` fails open (it reports success without a meaningful assessment). The per-IP throttle, the honeypot, and the Vercel Firewall rule below stay in place for that reason; watch usage in the reCAPTCHA console.

Privacy: the `/privacy` page must mention that the request form uses Google reCAPTCHA, which sends device and browser data to Google. That legal text has not been updated as part of this change; it needs to be reviewed and edited by whoever owns the policy.

The function throttles each IP to 5 requests per 10 minutes, but the counter lives in memory per function instance, so it is best effort only. Add a Vercel Firewall rate-limit rule for `/api/request-api-key` in the dashboard (Firewall → Configure → New Rule → request path equals `/api/request-api-key`, action Rate Limit) as the real limit.

`vercel.json` excludes `/api/` from the SPA fallback rewrite so the function is always reached. `npm run dev` does not serve `/api`; use `vercel dev` to try the form end to end locally.

## Documentation

Human documentation links point to [Namespace docs](https://docs.namespace.ninja/user-guide/resolvio). The OpenAPI JSON remains a machine-readable resource, not the primary human documentation link.

Edit `public/references/api.md` for the detailed local API contract, then run `npm run docs:sync` to update `public/llms-full.txt`. Update the concise `public/llms.txt`, skill, examples, and relevant blog posts when the contract changes. `npm run docs:check` catches a stale full reference during builds.

Keep response shapes and query parameters aligned with the API. Do not add uptime, latency, rate-limit, API-key-tier, or freshness guarantees without verifying the deployed service.
