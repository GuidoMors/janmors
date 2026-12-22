// Starts the built site with an empty database in a temporary folder.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const freePort = () =>
  new Promise((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
export const ADMIN = { email: "admin@example.nl", name: "Ad O'Min", password: "a long password" };

export async function startSite(dropboxUrl, port) {
  port ??= await freePort();
  const store = mkdtempSync(join(tmpdir(), "janmors-test-")),
    wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
  const made = spawnSync(process.execPath, [join(root, "scripts/make-admin.mjs"), "--local", "--persist-to", store], {
    env: { ...process.env, ADMIN: JSON.stringify(ADMIN) },
    encoding: "utf8",
  });
  if (made.status) throw new Error(made.stdout + made.stderr);
  const vars = { DROPBOX_KEY: "key", DROPBOX_SECRET: "secret", DROPBOX_FAKE: dropboxUrl };
  const child = spawn(
    process.execPath,
    [
      wrangler,
      "dev",
      "-c",
      join(root, "dist/janmors/wrangler.json"),
      "--port",
      String(port),
      "--inspector-port",
      String(await freePort()),
      "--persist-to",
      store,
      "--test-scheduled",
      "--show-interactive-dev-session=false",
      ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`]),
    ],
    { cwd: root, env: { ...process.env, CI: "1" } },
  );
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const url = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    if (
      await fetch(`${url}/api/me`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 150 || child.exitCode !== null) throw new Error("The site did not start:\n" + log);
    await new Promise((ok) => setTimeout(ok, 200));
  }
  const stop = async () => {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
    else child.kill();
    await new Promise((ok) => setTimeout(ok, 500));
    try {
      rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      /* Windows may hold on to a file */
    }
  };
  /** runs SQL on the site's database, as the site sees it */
  const sql = (command) => {
    const r = spawnSync(
      process.execPath,
      [wrangler, "d1", "execute", "janmors", "--local", "--persist-to", store, "-c", join(root, "wrangler.jsonc"), "--json", "--command", command],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, CI: "1" },
      },
    );
    if (r.status) throw new Error(r.stdout + r.stderr);
    return JSON.parse(r.stdout)[0].results;
  };
  return { url, stop, sql, log: () => log };
}

/** A browser without the browser: keeps cookies and sends JSON. */
export function visitor(url) {
  const jar = new Map();
  const call = async (method, path, body, headers = {}) => {
    const raw = body instanceof Uint8Array;
    const r = await fetch(url + path, {
      method,
      redirect: "manual",
      headers: {
        Origin: url,
        Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(body && !raw ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: raw ? body : body && JSON.stringify(body),
    });
    for (const c of r.headers.getSetCookie()) {
      const [, k, v] = c.match(/^([^=]+)=([^;]*)/);
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    const text = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    return { status: r.status, data: text, location: r.headers.get("location"), headers: r.headers, res: r };
  };
  return {
    jar,
    get: (p, h) => call("GET", p, undefined, h),
    post: (p, b, h) => call("POST", p, b, h),
    put: (p, b) => call("PUT", p, b),
    patch: (p, b) => call("PATCH", p, b),
    del: (p) => call("DELETE", p),
  };
}
