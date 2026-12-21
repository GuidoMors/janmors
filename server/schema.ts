// Creates or updates the tables on the first request after a deploy, so deploying needs no database step.
const files = import.meta.glob("../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
let ready: Promise<void> | null = null;

const statements = (sql: string) =>
  sql
    .replace(/--.*$/gm, "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

async function migrate(db: D1Database) {
  await db.prepare("CREATE TABLE IF NOT EXISTS schema_files (name TEXT PRIMARY KEY)").run();
  const { results } = await db.prepare("SELECT name FROM schema_files").all<{ name: string }>();
  const done = new Set(results.map((r) => r.name));
  for (const name of Object.keys(files).sort()) {
    if (done.has(name)) continue;
    await db.batch([...statements(files[name]).map((s) => db.prepare(s)), db.prepare("INSERT OR IGNORE INTO schema_files VALUES (?1)").bind(name)]);
  }
}

export function ensureSchema(db: D1Database) {
  ready ??= migrate(db).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}
