# Notes for working on janmors

Read README.md first: it has the setup, local development, texts, migrations and the account table. These are the things it does not say.

## Live site and deploys

- Live at https://janmors.art. A push to `main` deploys through Cloudflare Workers Builds in about a minute. Commit and push only when the owner asks.
- `DROPBOX_KEY` and `DROPBOX_SECRET` are Worker **secrets** (type Secret). Plain-text variables added in the dashboard used to vanish on the next deploy; `keep_vars: true` in `wrangler.jsonc` now prevents that, but keep them as secrets. Check with `npx wrangler secret list`.
- The Dropbox app has **Full Dropbox** access (the owner's whole Dropbox, about 8,000 photos). Recreating it as an App folder app was advised and not done yet.

## Versions

- This computer has Node 22.14. `@cloudflare/vite-plugin` 1.65.0 and `wrangler` 4.152.0 are pinned because newer ones need Node 22.19 or later. Do not upgrade them without upgrading Node.
- Avoid browser APIs that older iPads or plain http lack, such as `crypto.randomUUID` and `Array.findLast`: the owner uses an iPad. The site redirects to https and sends HSTS.

## Cloudflare free limits

- D1 allows 5 million rows read and 100,000 written per day. The photos table has about 8,000 rows, so any query that scans it on every sync round or every page load runs out quickly (this happened once). Use indexes and range conditions, and reload lists only when something changed. `server/photos.ts` explains the current approach.

## Checking a change

- `npm test` builds and runs the server and text tests against `test/fake-dropbox.mjs`; extend the fake when a new Dropbox endpoint is used.
- For the pages, run the built site with the fake Dropbox (see `test/site.mjs`) and drive it with Playwright from a scratch folder. Playwright is not a dependency of this repo and must not become one. Check mouse and touch, a phone (390 px), an iPad (820 and 1024 px) and a computer (1280 px), and WebKit as well as Chromium.
- Loodsloper waits for the next room photo before walking. A walk must never stay locked when a photo stalls; test with a held-back request.

## Ways of working the owner prefers

- One feature at a time; ask before pushing each one.
- Never change `F:\Workspace\loods` (the original walkthrough this site came from).

## Open ideas, offered and not started

- Replace a Loodsloper room image with an existing Dropbox photo.
- Walk the owner through recreating the Dropbox app as an App folder app.
