// Makes an admin account straight in the database, or gives an existing account a new password and admin rights.
//   npm run admin              the database of the real website (log in first with: npx wrangler login)
//   npm run admin -- --local   the database on this computer
//   npm run admin -- --print   only shows the SQL, to paste in the Cloudflare dashboard (D1 > janmors > Console)
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)),
  flags = process.argv.slice(2);

async function ask() {
  // for tests: ADMIN='{"email":"","name":"","password":""}'
  if (process.env.ADMIN) return JSON.parse(process.env.ADMIN);
  let quiet = false;
  const out = new Writable({
    write(chunk, _, done) {
      if (!quiet) process.stdout.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output: out, terminal: true });
  const email = (await rl.question("Email: ")).trim(),
    name = (await rl.question("Name: ")).trim();
  process.stdout.write("Password (at least 10 characters, not shown while typing): ");
  quiet = true;
  const password = await rl.question("");
  rl.close();
  process.stdout.write("\n");
  return { email, name, password };
}

const { email, name, password } = await ask();
if (!/^\S+@\S+\.\S+$/.test(email) || !name || password.length < 10) {
  console.error("Fill in an email address, a name and a password of at least 10 characters.");
  process.exit(1);
}

// the same as hashPassword in server/auth.ts
const salt = crypto.getRandomValues(new Uint8Array(16)),
  key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 }, key, 256),
  b64 = (b) => Buffer.from(b).toString("base64");
const hash = `pbkdf2$100000$${b64(salt)}$${b64(bits)}`,
  q = (s) => `'${s.replaceAll("'", "''")}'`;

const table = readFileSync(join(root, "migrations/0001_init.sql"), "utf8").match(/CREATE TABLE IF NOT EXISTS users \([\s\S]*?\n\);/)[0];
const sql = `${table}
INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (${q(crypto.randomUUID())}, ${q(email)}, ${q(name)}, 'admin', ${q(hash)}, ${Date.now()})
ON CONFLICT (email) DO UPDATE SET role = 'admin', password_hash = excluded.password_hash;
`;

if (flags.includes("--print")) console.log("\n" + sql);
else {
  const dir = mkdtempSync(join(tmpdir(), "janmors-")),
    file = join(dir, "admin.sql");
  writeFileSync(file, sql);
  const where = flags.includes("--local") ? ["--local", ...flags.filter((f) => f !== "--local")] : ["--remote", ...flags];
  const r = spawnSync(
    process.execPath,
    [join(root, "node_modules/wrangler/bin/wrangler.js"), "d1", "execute", "janmors", "--yes", "-c", join(root, "wrangler.jsonc"), "--file", file, ...where],
    { stdio: "inherit", cwd: root },
  );
  rmSync(dir, { recursive: true });
  if (r.status) process.exit(r.status);
  console.log(`\nDone. ${name} can log in at /login with ${email}.`);
}
