# Fewer D1 rows read

D1 on the free plan allows 5,000,000 rows read a day. Once, the old photo table used all of them and the site
went down until midnight UTC. Migration 0004 removed the photo table and the queries that scanned it. What is
left costs a few thousand rows a day. These three changes bring that close to zero and make it independent
of how many visitors (or bots) come.

| # | Plan | Saves | Size |
|---|------|-------|------|
| 1 | [Visitors are served from the cache first](1-visitor-cache.md) | everything visitors cost; traffic no longer matters | medium |
| 2 | [Only touch the database when a request needs it](2-database-on-demand.md) | schema and login checks on requests that do not need them | medium, many small edits |
| 3 | [The timer stops reading when its work is done](3-quiet-timer.md) | about 150 rows a day, and an idle job | small |

Do them in this order: plan 1 only gets to zero reads for cached visits once plan 2 is in, but plan 1 is
where nearly all the savings are.

## Measured before

`npx wrangler d1 insights janmors --timePeriod 1d --sort-by reads` on the live database, while it still ran
the old code:

| Query | Rows read | Runs |
|---|---|---|
| `DELETE FROM photos WHERE EXISTS (… json_each …)` (old) | 3,907,704 | 53 |
| `SELECT … FROM photos WHERE width > 0` (old) | 562,664 | 68 |
| other photo and folder queries (old) | about 37,000 | |
| session lookup (`userFor`) | 1,208 | 604 |
| `SELECT name FROM schema_files` (`ensureSchema`) | 901 | 449 |
| `SELECT * FROM galleries ORDER BY created_at` | 152 | 38 |

Run the same command again after each plan to check what it saved.

## Rules for every plan

- No new Cloudflare services (KV, R2, Durable Objects): the Cache API and D1 are enough, and both are free.
- Logins stay as they are: sessions stay in D1 (owner's decision). Plan 2 only stops looking them up
  when a request does not need them.
- `npm test` (about 30 seconds) must pass. Extend `test/server.test.mjs` where a plan says so.
- Commit each plan to `main` on its own. Push only when the owner says so.
