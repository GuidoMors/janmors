import { seal, unseal } from "./auth";
import { Problem, type Env } from "./env";

const host = (env: Env, name: "api" | "content" | "www") =>
  env.DROPBOX_FAKE ?? (name === "www" ? "https://www.dropbox.com" : name === "api" ? "https://api.dropboxapi.com" : "https://content.dropboxapi.com");
function keys(env: Env) {
  if (!env.DROPBOX_KEY || !env.DROPBOX_SECRET) throw new Problem(503, "The Dropbox key and secret are not set in Cloudflare yet.");
  return { key: env.DROPBOX_KEY, secret: env.DROPBOX_SECRET };
}
/** Dropbox wants plain ASCII in this header. */
const headerJson = (v: unknown) => JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

export function connectUrl(env: Env, redirect: string, state: string) {
  const q = new URLSearchParams({ client_id: keys(env).key, response_type: "code", token_access_type: "offline", redirect_uri: redirect, state });
  return `${host(env, "www")}/oauth2/authorize?${q}`;
}
interface Token {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}
async function token(env: Env, params: Record<string, string>): Promise<Token> {
  const { key, secret } = keys(env);
  const r = await fetch(`${host(env, "api")}/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({ ...params, client_id: key, client_secret: secret }),
  });
  if (!r.ok) {
    console.error("dropbox token", r.status, await r.text());
    throw new Problem(502, "Dropbox refused the connection. Connect it again in Settings.");
  }
  return r.json();
}
export async function connect(env: Env, code: string, redirect: string) {
  const { secret } = keys(env),
    t = await token(env, { grant_type: "authorization_code", code, redirect_uri: redirect });
  if (!t.refresh_token) throw new Problem(502, "Dropbox gave no lasting access. Try connecting again.");
  held = null;
  const who = await fetch(`${host(env, "api")}/2/users/get_current_account`, { method: "POST", headers: { Authorization: `Bearer ${t.access_token}` } });
  const name = who.ok ? ((await who.json()) as { name: { display_name: string } }).name.display_name : "Dropbox";
  await env.DB.prepare("INSERT OR REPLACE INTO dropbox (id, account_name, refresh_token, access_token, expires_at, cursor) VALUES (1, ?1, ?2, ?3, ?4, NULL)")
    .bind(name, await seal(secret, t.refresh_token), await seal(secret, t.access_token), Date.now() + t.expires_in * 1000)
    .run();
}
export async function status(env: Env) {
  const row = await env.DB.prepare("SELECT account_name FROM dropbox WHERE id = 1").first<{ account_name: string }>();
  return { ready: !!(env.DROPBOX_KEY && env.DROPBOX_SECRET), connected: !!row, account: row?.account_name ?? null };
}
export async function disconnect(env: Env) {
  held = null;
  await call(env, "auth/token/revoke", null).catch(() => {}); // already revoked is fine too
  await env.DB.prepare("DELETE FROM dropbox").run();
}

// the access token stays in this worker while it lasts, so most calls to Dropbox read nothing from the database
let held: { token: string; until: number } | null = null;
async function access(env: Env) {
  if (held && held.until > Date.now() + 120_000) return held.token;
  const { secret } = keys(env);
  const row = await env.DB.prepare("SELECT refresh_token, access_token, expires_at FROM dropbox WHERE id = 1").first<{
    refresh_token: string;
    access_token: string;
    expires_at: number;
  }>();
  if (!row) throw new Problem(503, "Dropbox is not connected yet.");
  if (row.expires_at > Date.now() + 120_000) {
    held = { token: await unseal(secret, row.access_token), until: row.expires_at };
    return held.token;
  }
  const t = await token(env, { grant_type: "refresh_token", refresh_token: await unseal(secret, row.refresh_token) });
  await env.DB.prepare("UPDATE dropbox SET access_token = ?1, expires_at = ?2 WHERE id = 1")
    .bind(await seal(secret, t.access_token), Date.now() + t.expires_in * 1000)
    .run();
  held = { token: t.access_token, until: Date.now() + t.expires_in * 1000 };
  return t.access_token;
}
async function checked(r: Response, what: string) {
  if (r.ok) return r;
  const text = await r.text();
  console.error("dropbox", what, r.status, text.slice(0, 400));
  if (r.status === 409 && text.includes("not_found")) throw new Problem(404, "Dropbox cannot find that any more. Reload the page.");
  if (r.status === 409 && text.includes("conflict")) throw new Problem(409, "Something with that name already exists in Dropbox.");
  if (r.status === 409 && text.includes("insufficient_space")) throw new Problem(502, "Dropbox is full.");
  if (r.status === 409 && text.includes("reset")) throw new Problem(409, "reset");
  if (r.status === 401) held = null;
  if (r.status === 401) throw new Problem(502, "Dropbox refused the connection. Connect it again in Settings.");
  if (r.status === 429) throw new Problem(502, "Dropbox is busy. Try again in a minute.");
  throw new Problem(502, "Dropbox did not answer as expected. Try again.");
}
export async function call<T>(env: Env, path: string, body: unknown, at: "api" | "content" = "api"): Promise<T> {
  const r = await fetch(`${host(env, at)}/2/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await access(env)}`, ...(body === null ? {} : { "Content-Type": "application/json" }) },
    body: body === null ? null : JSON.stringify(body),
  });
  const text = await (await checked(r, path)).text();
  return (text && text !== "null" ? JSON.parse(text) : null) as T;
}
export async function upload(env: Env, path: string, data: ReadableStream | ArrayBuffer): Promise<FileEntry> {
  const r = await fetch(`${host(env, "content")}/2/files/upload`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await access(env)}`,
      "Content-Type": "application/octet-stream",
      "Dropbox-API-Arg": headerJson({ path, mode: "add", autorename: true }),
    },
    body: data,
  });
  return (await checked(r, "upload")).json();
}
/** A photo as it is now (by its id), scaled by Dropbox. */
export async function picture(env: Env, id: string, size: string) {
  const arg = { resource: { ".tag": "path", path: `id:${id}` }, format: "jpeg", size, mode: "bestfit" };
  for (let n = 1; ; n++) {
    const r = await fetch(`${host(env, "content")}/2/files/get_thumbnail_v2`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await access(env)}`, "Dropbox-API-Arg": headerJson(arg) },
    });
    // many pictures at once can be too much for Dropbox: wait as long as it asks, unless that is too long for a visitor
    const wait = Number(r.headers.get("Retry-After")) || n;
    if ((r.status !== 429 && r.status !== 503) || n === 3 || wait > 5) return checked(r, "thumbnail");
    await r.body?.cancel();
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
}
/** the file itself, for painting on it at full size; with its name and size from Dropbox */
export async function original(env: Env, id: string) {
  const r = await checked(
    await fetch(`${host(env, "content")}/2/files/download`, {
      method: "POST",
      headers: { Authorization: `Bearer ${await access(env)}`, "Dropbox-API-Arg": headerJson({ path: `id:${id}` }) },
    }),
    "download",
  );
  const meta = JSON.parse(r.headers.get("Dropbox-API-Result") ?? "{}") as { name?: string; size?: number };
  return { r, name: meta.name ?? "", size: meta.size ?? 0 };
}
export interface FileEntry {
  ".tag"?: string;
  id: string;
  name: string;
  path_display: string;
  path_lower: string;
  rev: string;
  server_modified: string;
  size: number;
}
