# Plan 1: visitors are served from the cache first

## Why

Every time someone opens the Loodsloper page, `GET /api/site` reads all of `painted` and all of
`openings` joined with `galleries`: roughly 50–200 rows. Every gallery opened costs `GET /api/show/:id`:
the gallery itself plus the galleries its doorways lead to. Reads grow with traffic, so a crawler or a
burst of visitors can use up the daily limit. Nothing else on the site grows with traffic.

Today `lastGood()` in `server/index.ts` already stores these answers in `caches.default`, but only reads
them back when D1 fails. This plan turns that around: **read the cache first, ask D1 only when the cached
copy is too old or was dropped.**

## What changes

### `server/index.ts`: `lastGood()` becomes `cached()`

One function serves `/api/site` and `/api/show/:id`:

```ts
const FRESH = 5 * 60_000; // how long a copy is used without asking D1
const memory = new Map<string, { text: string; at: number }>(); // this isolate's copies, no I/O at all

async function cached(c: C, name: string, make: () => Promise<unknown>) {
  const cache = caches.default,
    key = new Request(new URL(`/cached/${encodeURIComponent(name)}`, c.req.url));

  // 1. this isolate already has a fresh copy
  const m = memory.get(name);
  if (m && m.at > Date.now() - FRESH) return json(c, m.text);

  // 2. this data centre has a fresh copy
  const hit = await cache.match(key);
  const at = Number(hit?.headers.get("X-Stored-At") ?? 0);
  if (hit && at > Date.now() - FRESH) {
    const text = await hit.text();
    memory.set(name, { text, at });
    return json(c, text);
  }

  // 3. ask D1; if it fails, any copy is better than an error
  try {
    const text = JSON.stringify(await make());
    memory.set(name, { text, at: Date.now() });
    c.executionCtx.waitUntil(cache.put(key, new Response(text, {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=2592000", "X-Stored-At": String(Date.now()) },
    })));
    return json(c, text);
  } catch (e) {
    if (e instanceof Problem) throw e; // 404 for a removed gallery stays a 404
    const text = m?.text ?? (hit ? await hit.text() : null);
    if (text == null) throw e;
    console.error("served an old copy of", name, e);
    return json(c, text);
  }
}
```

Notes:

- The `max-age` of 30 days keeps old copies around for the D1-down fallback. Freshness is decided by
  `X-Stored-At`, not by `max-age`.
- `json(c, text)` returns the stored text as is, with `Content-Type: application/json`, so it is not
  parsed and serialised again.
- The browser still gets `Cache-Control: no-store` from the middleware. Only the Worker caches.
- A 404 from `galleries.show` (gallery removed) is a `Problem` and is not cached.

### Dropping copies when something changes

`caches.default` is per data centre, and `cache.delete` only clears the data centre the request runs in.
That is the one the editor is using, so **whoever makes a change sees it right away**. Visitors served
from other data centres see it within `FRESH` (5 minutes).

Add a helper and call it after each write that changes what visitors see:

```ts
async function forget(c: C, ...names: string[]) {
  for (const n of names) {
    memory.delete(n);
    await caches.default.delete(new Request(new URL(`/cached/${encodeURIComponent(n)}`, c.req.url)));
  }
}
```

| Route | Drop |
|---|---|
| `PUT /api/galleries/:id` | `show/<id>`, `site` (the doorway names in `openings` come from gallery names) |
| `DELETE /api/galleries/:id` | `show/<id>`, `site` |
| `PUT /api/rooms/:key` (paint, show or hide) | `site` |
| `PUT /api/rooms/:key/openings` | `site` |

`memory` is per isolate: the isolate that handled the write clears its own copy. Other isolates in the
same data centre may keep theirs for up to 5 minutes. To shorten that, give `memory` a lower freshness
(for example 30 seconds) than the shared cache.

Known small gaps, fine for this site:

- A gallery shows the names of the galleries its doorways lead to. When gallery B is renamed, the cached
  show of gallery A keeps the old name for up to 5 minutes. Only `show/B` is dropped.
- A read that started just before a write can put the old version back in the cache. It is then
  corrected within 5 minutes at most.

### `/api/rooms` and `/api/galleries` (admin pages)

These are not cached. Editors must always see the database as it is, and these routes cost only a few
rows per editor visit.

## What it costs afterwards

At most one D1 read per name per data centre every 5 minutes: 288 a day for `site`, at roughly 150 rows
each, which is about 43,000 rows a day in the worst case. A gallery is refreshed only while people keep
opening it. Visitors in between, however many, cost nothing.

## Caveats

- The Cache API works on the custom domain (`janmors.art`). On `*.workers.dev`, `cache.put` does nothing,
  so every request would go to D1 there. The live site uses the custom domain.
- Until plan 2 is in, the middleware still runs `ensureSchema` and the session lookup before `cached()`.
  Cached visits then cost 0 rows for visitors without a cookie, plus about 2 rows per new isolate
  for `ensureSchema`.

## Tests (`test/server.test.mjs`)

Extend the test "without the database, visitors get the last good version…":

1. Load `/api/site` and a show, change a painted room through the database directly (`sql(...)`), and
   load `/api/site` again: **still the old answer** (proves the cache is read first).
2. Change it through `PUT /api/rooms/:key`: `/api/site` now shows the change right away (proves `forget`).
3. Same for a gallery: rename it with `PUT /api/galleries/:id`, and `/api/show/:id` has the new name.
4. Keep the existing part: tables renamed away → old copies are served, admins get 503 with the
   "database cannot be reached" message.

Freshness: export `FRESH` through an env var or a test-only header so a test can make copies stale
without waiting 5 minutes, for example `env.CACHE_FRESH_MS` set in `test/site.mjs`.
