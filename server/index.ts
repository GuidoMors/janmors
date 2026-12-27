import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { checkPassword, hashPassword, login, newId, sha256, userFor, verifyPassword } from "./auth";
import * as dropbox from "./dropbox";
import { Problem, type Env, type User } from "./env";
import * as galleries from "./galleries";
import * as map from "./map";
import * as photos from "./photos";
import { ensureSchema } from "./schema";
import { sign } from "../shared/sign";

type App = { Bindings: Env; Variables: { user: User | null; down: boolean } };
type C = Context<App>;
const app = new Hono<App>();
const COOKIE = "loods",
  secure = (c: C) => new URL(c.req.url).protocol === "https:";

// the database refuses (Cloudflare's free daily limit used up, or it is away): say so, rather than "something went wrong"
const DOWN = "The database cannot be reached right now. The walk through the loods still works. Try again later.";
const isDown = (e: unknown) => /D1|SQLITE|database/i.test(String((e as Error)?.message ?? e));
/** Cloudflare's free limit for today is used up, for reading or for writing: the pages behind the door show a red box (UsedUp.tsx) */
const tellUsedUp = (c: C, e: unknown) => {
  if (/daily row (read|write) limit/i.test(String((e as Error)?.message ?? e))) c.header("X-Database", "used-up");
};
app.onError((e, c) => {
  if (e instanceof Problem) return c.json({ error: e.message }, e.status);
  console.error(e);
  tellUsedUp(c, e);
  if (isDown(e)) return c.json({ error: DOWN }, 503);
  return c.json({ error: "Something went wrong. Try again." }, 500);
});
app.use("/api/*", async (c, next) => {
  // changes must come from our own pages
  if (c.req.method !== "GET" && new URL(c.req.header("Origin") ?? "null:").host !== new URL(c.req.url).host)
    throw new Problem(403, "This request came from another website.");
  // without the database visitors still get the last good version of what they ask for (see lastGood)
  try {
    await ensureSchema(c.env.DB);
    c.set("user", await userFor(c.env, getCookie(c, COOKIE)));
    c.set("down", false);
  } catch (e) {
    console.error(e);
    tellUsedUp(c, e);
    c.set("user", null);
    c.set("down", true);
  }
  await next();
  c.header("Cache-Control", "no-store");
});
const someone = (c: C) => {
  if (c.get("down")) throw new Problem(503, DOWN);
  const u = c.get("user");
  if (!u) throw new Problem(401, "Log in first.");
  return u;
};
const admin = (c: C) => {
  const u = someone(c);
  if (u.role !== "admin") throw new Problem(403, "Only admins can do this.");
  return u;
};
const body = async (c: C): Promise<Record<string, any>> => {
  const b = await c.req.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new Problem(400, "That request was not complete.");
  return b;
};
const text = (v: unknown, max: number, problem: string) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s || s.length > max) throw new Problem(400, problem);
  return s;
};
const email = (v: unknown) => {
  const s = text(v, 200, "Fill in an email address.");
  if (!/^\S+@\S+\.\S+$/.test(s)) throw new Problem(400, "Fill in an email address.");
  return s;
};

// ---------------------------------------------------------------- visitors
/**
 * What visitors see is also kept in Cloudflare's cache, and given from there when the database cannot answer,
 * so the walk keeps its painted rooms and galleries. Kept again when it changed, and otherwise every ten minutes.
 */
const kept = new Map<string, { text: string; at: number }>();
async function lastGood(c: C, name: string, make: () => Promise<unknown>) {
  const cache = (caches as unknown as { default: Cache }).default,
    key = new Request(new URL(`/last-good/${encodeURIComponent(name)}`, c.req.url));
  try {
    if (c.get("down")) throw new Error("database down");
    const data = await make(),
      text = JSON.stringify(data),
      last = kept.get(name);
    if (!last || last.text !== text || last.at < Date.now() - 600_000) {
      kept.set(name, { text, at: Date.now() });
      c.executionCtx.waitUntil(
        cache.put(key, new Response(text, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=2592000" } })),
      );
    }
    return c.json(data);
  } catch (e) {
    if (e instanceof Problem) throw e;
    const hit = await cache.match(key);
    if (!hit) throw e;
    console.error("served the last good version of", name, e);
    return c.json(await hit.json());
  }
}
app.get("/api/site", (c) => lastGood(c, "site", () => galleries.site(c.env)));
app.get("/api/show/:id", (c) => lastGood(c, "show/" + c.req.param("id"), () => galleries.show(c.env, c.req.param("id"))));

// A picture of a photo, made by Dropbox. Only with the photo's signature (shared/sign.ts), and without the database:
// the picture is always of the photo as it is now, and the version in the address only keeps old pictures out of caches.
const SIZES: Record<string, string> = { s: "w480h320", m: "w1024h768", l: "w2048h1536" };
app.get("/img/:id/:rev/:size", async (c) => {
  const { id, size } = c.req.param(),
    dims = SIZES[size.replace(/\.jpg$/, "")];
  if (!dims || id.length > 90 || c.req.query("k") !== (await sign(await galleries.imgKey(c.env), id))) return c.notFound();
  const cache = (caches as unknown as { default: Cache }).default,
    key = new Request(new URL(c.req.path, c.req.url));
  const hit = await cache.match(key);
  if (hit) return hit;
  let r: Response;
  try {
    r = await dropbox.picture(c.env, id, dims);
  } catch (e) {
    if (e instanceof Problem && e.status === 404) return c.notFound();
    throw e;
  }
  const out = new Response(r.body, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" } }); // a changed photo gets a new address
  c.executionCtx.waitUntil(cache.put(key, out.clone()));
  return out;
});

// ---------------------------------------------------------------- logging in
app.post("/api/login", async (c) => {
  const b = await body(c),
    t = await login(
      c.env,
      String(b.email ?? "")
        .trim()
        .slice(0, 200),
      String(b.password ?? "").slice(0, 200),
      c.req.header("CF-Connecting-IP") ?? "local",
    );
  setCookie(c, COOKIE, t.token, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/", maxAge: t.maxAge });
  return c.json({ user: await userFor(c.env, t.token), key: await galleries.imgKey(c.env) });
});
app.post("/api/logout", async (c) => {
  const t = getCookie(c, COOKIE);
  if (t)
    await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1")
      .bind(await sha256(t))
      .run();
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({});
});
// who is logged in, and the key their browser signs the photos in its list with
app.get("/api/me", async (c) => c.json({ user: c.get("user"), ...(c.get("user") ? { key: await galleries.imgKey(c.env) } : {}) }));
app.patch("/api/me", async (c) => {
  const u = someone(c),
    b = await body(c);
  await c.env.DB.prepare("UPDATE users SET name = ?2, lang = ?3 WHERE id = ?1")
    .bind(u.id, text(b.name ?? u.name, 80, "Fill in a name."), b.lang === "en" || b.lang === "nl" ? b.lang : u.lang)
    .run();
  return c.json({ user: await userFor(c.env, getCookie(c, COOKIE)) });
});
app.post("/api/me/password", async (c) => {
  const u = admin(c),
    b = await body(c),
    next = checkPassword(b.next);
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?1").bind(u.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(String(b.current ?? "").slice(0, 200), row.password_hash))) throw new Problem(400, "The current password is not right.");
  await setPassword(c.env, u.id, next, getCookie(c, COOKIE));
  return c.json({});
});
/** A new password logs the account out everywhere, except in the browser that changed it. */
async function setPassword(env: Env, id: string, password: string, keep?: string) {
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?2 WHERE id = ?1").bind(id, await hashPassword(password)),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1 AND token_hash <> ?2").bind(id, keep ? await sha256(keep) : ""),
  ]);
}

// ---------------------------------------------------------------- accounts (admins)
app.get("/api/users", async (c) => {
  admin(c);
  return c.json({ users: (await c.env.DB.prepare("SELECT id, email, name, role FROM users ORDER BY created_at").all()).results });
});
app.post("/api/users", async (c) => {
  admin(c);
  const b = await body(c),
    id = newId();
  const r = await c.env.DB.prepare("INSERT OR IGNORE INTO users (id, email, name, role, password_hash, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
    .bind(
      id,
      email(b.email),
      text(b.name, 80, "Fill in a name."),
      b.role === "admin" ? "admin" : "user",
      await hashPassword(checkPassword(b.password)),
      Date.now(),
    )
    .run();
  if (!r.meta.changes) throw new Problem(409, "There is already an account with that email.");
  return c.json({ id });
});
app.patch("/api/users/:id", async (c) => {
  const u = admin(c),
    id = c.req.param("id"),
    b = await body(c);
  if (id === u.id) throw new Problem(400, "You cannot take away your own admin rights. Ask another admin."); // so there is always an admin left
  if (b.role !== "admin" && b.role !== "user") throw new Problem(400, "That request was not complete.");
  await c.env.DB.prepare("UPDATE users SET role = ?2 WHERE id = ?1").bind(id, b.role).run();
  return c.json({});
});
app.post("/api/users/:id/password", async (c) => {
  const u = admin(c),
    id = c.req.param("id");
  await setPassword(c.env, id, checkPassword((await body(c)).password), id === u.id ? getCookie(c, COOKIE) : undefined);
  return c.json({});
});
app.delete("/api/users/:id", async (c) => {
  if (admin(c).id === c.req.param("id")) throw new Problem(400, "You cannot remove your own account.");
  await c.env.DB.prepare("DELETE FROM users WHERE id = ?1").bind(c.req.param("id")).run();
  return c.json({});
});

// ---------------------------------------------------------------- Dropbox (admins), looking at photos (everyone who is logged in)
const STATE = "dropbox_state",
  callback = (c: C) => new URL("/api/dropbox/callback", c.req.url).href;
app.get("/api/dropbox", async (c) => {
  someone(c);
  return c.json({ ...(await dropbox.status(c.env)), callback: callback(c) });
});
app.get("/api/dropbox/connect", (c) => {
  admin(c);
  const state = newId(24);
  setCookie(c, STATE, state, { httpOnly: true, secure: secure(c), sameSite: "Lax", path: "/api/dropbox", maxAge: 600 });
  return c.redirect(dropbox.connectUrl(c.env, callback(c), state));
});
app.get("/api/dropbox/callback", async (c) => {
  admin(c);
  const state = getCookie(c, STATE),
    code = c.req.query("code");
  deleteCookie(c, STATE, { path: "/api/dropbox" });
  if (!state || state !== c.req.query("state") || !code) return c.redirect("/admin/settings?dropbox=no");
  try {
    await dropbox.connect(c.env, code, callback(c));
  } catch (e) {
    console.error(e);
    return c.redirect("/admin/settings?dropbox=no");
  }
  return c.redirect("/admin/photos");
});
app.delete("/api/dropbox", async (c) => {
  admin(c);
  await dropbox.disconnect(c.env);
  return c.json({});
});

// what changed in Dropbox since the cursor; the browser keeps the list of photos itself
app.get("/api/photos/changes", async (c) => {
  someone(c);
  return c.json(await photos.changes(c.env, c.req.query("cursor") ?? ""));
});
app.get("/api/folders/files", async (c) => {
  someone(c);
  return c.json({ files: await photos.filesIn(c.env, c.req.query("id") ?? "") });
});
const MAX = 20 * 1024 * 1024; // larger photos cannot be shown by Dropbox
const sized = (c: C) => {
  const n = Number(c.req.header("Content-Length") ?? 0);
  if (n > MAX) throw new Problem(413, "That photo is larger than 20 MB.");
};
const bytes = async (c: C) => {
  sized(c);
  const b = await c.req.arrayBuffer();
  if (b.byteLength > MAX) throw new Problem(413, "That photo is larger than 20 MB.");
  if (!b.byteLength) throw new Problem(400, "That photo is empty.");
  return b;
};
app.post("/api/photos", async (c) => {
  admin(c);
  return c.json({ photo: await photos.add(c.env, c.req.query("folder") ?? "", c.req.query("name") ?? "", await bytes(c)) });
});
/** Everyone may paint: the result becomes a new photo, in its own folder. */
app.post("/api/paintings", async (c) => {
  someone(c);
  const title = photos.safeName(c.req.query("title"));
  const b = await bytes(c),
    h = new Uint8Array(b, 0, Math.min(3, b.byteLength));
  if (h[0] !== 0xff || h[1] !== 0xd8) throw new Problem(400, "Only photos can be uploaded.");
  return c.json({ photo: await photos.add(c.env, "/Schilderstudio", `${title}.jpg`, b) });
});
/** A new title renames the file in Dropbox */
app.patch("/api/photos/:id", async (c) => {
  admin(c);
  return c.json(await photos.retitle(c.env, c.req.param("id"), (await body(c)).title));
});
/** The photo itself, larger than the pictures above, for the paint studio. Too large or a kind browsers cannot show: 404, and the studio uses the large picture. */
const ORIGINAL: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};
app.get("/api/photos/:id/original", async (c) => {
  someone(c);
  const id = c.req.param("id"),
    rev = c.req.query("rev") ?? "";
  const cache = (caches as unknown as { default: Cache }).default,
    key = new Request(new URL(`/original/${encodeURIComponent(id)}/${encodeURIComponent(rev)}`, c.req.url));
  let hit = await cache.match(key);
  if (!hit) {
    const o = await dropbox.original(c.env, id),
      type = ORIGINAL[o.name.split(".").pop()!.toLowerCase()];
    if (!type || o.size > 30_000_000) {
      await o.r.body?.cancel();
      return c.json({ error: "This photo cannot be painted at full size." }, 404);
    }
    // the cache keeps it for everyone who is logged in; a changed photo gets a new rev
    hit = new Response(o.r.body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable" } });
    c.executionCtx.waitUntil(cache.put(key, hit.clone()));
  }
  return new Response(hit.body, { headers: { "Content-Type": hit.headers.get("Content-Type") ?? "image/jpeg" } });
});
app.get("/api/photos/:id/dropbox", async (c) => {
  someone(c);
  return c.redirect(await photos.dropboxPage(c.env, c.req.param("id")));
});
app.delete("/api/photos/:id", async (c) => {
  admin(c);
  await galleries.notUsed(c.env, c.req.param("id"));
  await photos.removePhoto(c.env, c.req.param("id"));
  return c.json({});
});
// everyone who is logged in may make folders and move photos; deleting is for admins
app.post("/api/folders", async (c) => {
  someone(c);
  const b = await body(c);
  return c.json(await photos.makeFolder(c.env, b.name, b.parent));
});
app.post("/api/folders/gallery", async (c) => {
  someone(c);
  return c.json(await photos.galleryFolder(c.env, (await body(c)).name));
});
app.post("/api/folders/move", async (c) => {
  someone(c);
  const b = await body(c);
  return c.json(await photos.moveFolder(c.env, b.id, b.to));
});
app.post("/api/folders/rename", async (c) => {
  someone(c);
  const b = await body(c);
  return c.json(await photos.renameFolder(c.env, b.id, b.name));
});
app.post("/api/photos/move", async (c) => {
  someone(c);
  const b = await body(c);
  return c.json(await photos.move(c.env, b.files, b.folder));
});
app.delete("/api/folders", async (c) => {
  admin(c);
  await photos.removeFolder(c.env, c.req.query("id") ?? "");
  return c.json({});
});

// ---------------------------------------------------------------- galleries (everyone who is logged in)
app.get("/api/galleries", async (c) => {
  someone(c);
  return c.json({ galleries: await galleries.list(c.env) });
});
app.put("/api/galleries/:id", async (c) => {
  someone(c);
  return c.json(await galleries.save(c.env, c.req.param("id"), await body(c)));
});
app.delete("/api/galleries/:id", async (c) => {
  someone(c);
  await galleries.remove(c.env, c.req.param("id"));
  return c.json({});
});

// ---------------------------------------------------------------- Loodsloper rooms: everyone who is logged in may change them; the original photo always stays
app.get("/api/rooms", async (c) => {
  someone(c);
  return c.json(await galleries.rooms(c.env));
});
app.put("/api/rooms/:key", async (c) => {
  someone(c);
  await galleries.paint(c.env, c.req.param("key"), await body(c));
  return c.json({});
});
app.put("/api/rooms/:key/openings", async (c) => {
  someone(c);
  await galleries.setOpenings(c.env, c.req.param("key"), (await body(c)).openings);
  return c.json({});
});

// the map of the loods on the Loodsloper page: everyone who is logged in sees it, only admins change it
app.get("/api/map", async (c) => {
  someone(c);
  return c.json(await map.get(c.env));
});
app.put("/api/map", async (c) => {
  admin(c);
  const b = await body(c);
  return c.json(await map.save(c.env, b.map, b.version));
});

app.all("/api/*", (c) => c.json({ error: "This does not exist." }, 404));

export default {
  fetch: app.fetch,
  /** Every half hour, until it is done: titles given on the site before become file names in Dropbox. */
  async scheduled(_: ScheduledController, env: Env) {
    await ensureSchema(env.DB);
    await photos.moveTitles(env);
  },
} satisfies ExportedHandler<Env>;
