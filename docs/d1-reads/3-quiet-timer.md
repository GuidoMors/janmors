# Plan 3: the timer stops reading when its work is done

## Why

`wrangler.jsonc` runs the Worker every 30 minutes (`"crons": ["*/30 * * * *"]`). The only job is
`photos.moveTitles`, which renames files in Dropbox for titles that were given on the site before titles
became file names. Migration 0004 put those titles in `titles_todo`, and the timer works through them
15 at a time.

`moveTitles` remembers in a module variable (`titlesDone`) that the list is empty. But cron runs usually
start a fresh isolate, so each run still does:

- `ensureSchema` (about 2 rows, or 1 after plan 2);
- `SELECT id, title FROM titles_todo LIMIT 15` (0 rows once the table is empty).

That is 48 runs a day, about 100–150 rows, forever, for a job that finishes within days.

## What changes

### Step 1 (now): the timer costs nothing once the list is empty

In `server/index.ts`, `scheduled` skips `ensureSchema`. The timer only needs `titles_todo`, and a missing
table simply means there is nothing to do:

```ts
async scheduled(_: ScheduledController, env: Env) {
  await photos.moveTitles(env);
},
```

In `server/photos.ts`:

```ts
export async function moveTitles(env: Env) {
  if (titlesDone) return;
  const { results } = await env.DB.prepare("SELECT id, title FROM titles_todo LIMIT 15")
    .all<{ id: string; title: string }>()
    .catch(() => ({ results: [] as { id: string; title: string }[] })); // no table yet, or none any more
  …
}
```

An empty table costs 0 rows read, so a run then costs nothing in D1. The Dropbox token is only fetched
when there is a title to rename, so there are no Dropbox calls either.

If the database has never been migrated (a brand-new setup), the timer does nothing until the first
web request runs the migrations. That is fine: `titles_todo` is created and filled by that same
migration.

### Step 2 (later, by hand): remove the timer and the table

Once the live list is empty, check with:

```
npx wrangler d1 execute janmors --remote --command "SELECT COUNT(*) FROM titles_todo"
```

When it says 0:

1. Remove `"triggers": { "crons": [...] }` from `wrangler.jsonc`, `scheduled` from `server/index.ts`
   and `moveTitles` and `titlesDone` from `server/photos.ts`.
2. Add `migrations/0005_titles_done.sql` with `DROP TABLE IF EXISTS titles_todo;`.
3. Remove the timer test from `test/server.test.mjs`. In `test/migrations.test.mjs`, keep the check that 0004
   fills `titles_todo` (0004 still runs on old copies), and add 0005 to the list of files that may run twice.

Workers Builds deploys the new cron setting: an empty `triggers` removes the schedule from the Worker.

## What it costs afterwards

Step 1: 0 rows per run once the list is empty. Step 2: no runs at all.

## Tests

- The existing timer test ("the timer renames from titles_todo") still passes.
- Add a case to the timer test: rename `titles_todo` away with `sql(...)`, call
  `/cdn-cgi/handler/scheduled?cron=*/30+*+*+*+*` (as the existing timer test does), check it answers
  without an error, then rename the table back.
