# Plan 2: only touch the database when a request needs it

## Why

The middleware for `/api/*` in `server/index.ts` runs two things before every request:

1. `ensureSchema(c.env.DB)`: once per isolate. Cloudflare starts new isolates often (449 times on one
   day), and each one runs `CREATE TABLE IF NOT EXISTS schema_files` plus `SELECT name FROM schema_files`.
2. `userFor(...)`: the session lookup, whenever the request carries a login cookie (2 rows).

After plan 1, a cached visit needs neither, but still pays for both. Editors who are logged in and simply
walk through the loods also pay the session lookup on every `/api/site` and `/api/show` call.

## What changes

### `server/index.ts`: the middleware no longer touches D1

The middleware keeps only the Origin check and the `Cache-Control: no-store` header. The database work
moves into two helpers, which each run at most once per request:

```ts
type App = { Bindings: Env; Variables: { db?: Promise<D1Database>; user?: Promise<User | null> } };

/** The database, with its tables up to date. Throws a 503 with DOWN when it cannot be reached. */
function db(c: C): Promise<D1Database> {
  let p = c.get("db");
  if (!p) {
    p = ensureSchema(c.env.DB).then(
      () => c.env.DB,
      (e) => { console.error(e); throw new Problem(503, DOWN); },
    );
    c.set("db", p);
  }
  return p;
}

/** Who is logged in, looked up only on the first call. */
function user(c: C): Promise<User | null> {
  let p = c.get("user");
  if (!p) {
    const token = getCookie(c, COOKIE);
    p = token ? db(c).then(() => userFor(c.env, token)) : Promise.resolve(null);
    c.set("user", p);
  }
  return p;
}

const someone = async (c: C) => {
  const u = await user(c);
  if (!u) throw new Problem(401, "Log in first.");
  return u;
};
const admin = async (c: C) => { /* same, on await someone(c) */ };
```

The `down` variable goes away. A D1 failure turns into `Problem(503, DOWN)` where it is first
needed, which is what `someone()` does now.

### Call sites

- Every `someone(c);` and `admin(c);` becomes `await someone(c);` and `await admin(c);` (about 25 places).
  **Missing an `await` would silently skip the login check**, so:
  - make the helpers `async` so TypeScript flags unused promises with `@typescript-eslint/no-floating-promises`
    if lint is set up; otherwise grep `someone(c)` and `admin(c)` after the change and check each one;
  - the server test that calls every admin route without a cookie must still get 401 everywhere. Add it if
    it does not exist yet: a list of all routes and methods, each expected to answer 401.
- `GET /api/me`: `const u = await user(c)`.
- `POST /api/login` and `POST /api/logout`: call `await db(c)` first.
- `cached()` from plan 1 calls `make()`, and `make` calls `db(c)` itself, so a cache hit never reaches D1.
- Functions in `server/galleries.ts`, `server/map.ts`, `server/photos.ts`, `server/dropbox.ts` and
  `server/auth.ts` keep taking `env` and use `env.DB`. Their routes call `await someone(c)` (which runs
  `db(c)`) first. Visitor routes call `await db(c)` inside `make`. That way no function needs a new
  parameter.

### `server/schema.ts`: a cheaper check per isolate

`SELECT name FROM schema_files` reads one row per migration file (5 now, growing). Change it to look up
only the newest file, through the primary key:

```ts
const names = Object.keys(files).sort(), newest = names[names.length - 1];
const up = await db.prepare("SELECT 1 FROM schema_files WHERE name = ?1").bind(newest).first().catch(() => null);
if (up) return; // 1 row: everything is in place
// otherwise: CREATE TABLE IF NOT EXISTS schema_files, read all names, run what is missing (as now)
```

`.catch(() => null)` covers a brand-new database, where `schema_files` does not exist yet.

This depends on migration files always being added with a later name, which is already the rule
(`0001_…`, `0002_…`).

### `/img/:id/:rev/:size`

This route is outside `/api/*`, and since migration 0004 it does not use D1. Nothing changes.

## What it costs afterwards

- Cached visitor requests: 0 rows.
- A new isolate: 1 row, and only on its first request that needs the database.
- Editors: 2 rows for the session, once per request that needs a login, as now.

## Tests

- All of `npm test` passes unchanged: behaviour is the same, only the timing of the D1 calls changes.
- The route list test above (no cookie → 401 on every protected route).
- Database down (tables renamed away, as in the existing test): admin routes still answer 503 with
  DOWN, `/api/me` answers 503 for someone with a cookie and `{ user: null }` without one.
- Migrations: `test/migrations.test.mjs` still passes. Add a case to the server test that starts with
  an empty database and checks the first request creates all tables (the "newest file" shortcut must
  not skip a fresh database).
