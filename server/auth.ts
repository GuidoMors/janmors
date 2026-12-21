import { Problem, type Env, type User } from "./env";

const ITERATIONS = 100_000; // the most Workers allow
const SESSION_DAYS = 60;
const encoder = new TextEncoder();
const toBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromBase64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export const newId = (bytes = 12) =>
  toBase64(crypto.getRandomValues(new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export async function sha256(text: string) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}
/** Same format as scripts/make-admin.mjs */
export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${toBase64(salt)}$${toBase64(await derive(password, salt, ITERATIONS))}`;
}
export async function verifyPassword(password: string, stored: string) {
  const [, iterations, salt, hash] = stored.split("$");
  const a = await derive(password, fromBase64(salt), Number(iterations)),
    b = fromBase64(hash);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
export function checkPassword(password: unknown): string {
  if (typeof password !== "string" || password.length < 10) throw new Problem(400, "Use a password of at least 10 characters.");
  if (password.length > 200) throw new Problem(400, "That password is too long.");
  return password;
}

const DUMMY = `pbkdf2$${ITERATIONS}$${toBase64(new Uint8Array(16))}$${toBase64(new Uint8Array(32))}`;
export async function login(env: Env, email: string, password: string, ip: string) {
  const now = Date.now(),
    who = [await sha256("mail:" + email.toLowerCase()), await sha256("ip:" + ip)];
  const { results } = await env.DB.prepare("SELECT who, COUNT(*) AS n FROM login_failures WHERE who IN (?1, ?2) AND at > ?3 GROUP BY who")
    .bind(...who, now - 15 * 60_000)
    .all<{ who: string; n: number }>();
  if (results.some((r) => r.n >= (r.who === who[0] ? 10 : 30))) throw new Problem(429, "Too many attempts. Try again in 15 minutes.");
  const user = await env.DB.prepare("SELECT * FROM users WHERE email = ?1").bind(email).first<User & { password_hash: string }>();
  if (!(await verifyPassword(password, user?.password_hash ?? DUMMY)) || !user) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM login_failures WHERE at < ?1").bind(now - 60 * 60_000),
      env.DB.prepare("INSERT INTO login_failures VALUES (?1, ?3), (?2, ?3)").bind(...who, now),
    ]);
    throw new Problem(401, "That email and password do not match.");
  }
  const token = newId(32);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?1").bind(now),
    env.DB.prepare("DELETE FROM login_failures WHERE who = ?1").bind(who[0]),
    env.DB.prepare("INSERT INTO sessions VALUES (?1, ?2, ?3)").bind(await sha256(token), user.id, now + SESSION_DAYS * 86_400_000),
  ]);
  return { token, maxAge: SESSION_DAYS * 86_400 };
}
export async function userFor(env: Env, token: string | undefined): Promise<User | null> {
  if (!token) return null;
  return env.DB.prepare(
    "SELECT u.id, u.email, u.name, u.role, u.lang FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2",
  )
    .bind(await sha256(token), Date.now())
    .first<User>();
}

// ---- the Dropbox tokens are stored encrypted, with a key made from the app secret
const vaultKey = async (secret: string) =>
  crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", encoder.encode("janmors-vault:" + secret)), "AES-GCM", false, ["encrypt", "decrypt"]);
export async function seal(secret: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return toBase64(iv) + "." + toBase64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await vaultKey(secret), encoder.encode(text))));
}
export async function unseal(secret: string, text: string) {
  const [iv, data] = text.split(".").map(fromBase64);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await vaultKey(secret), data));
}
