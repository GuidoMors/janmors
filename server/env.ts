export interface Env {
  DB: D1Database;
  /** From your Dropbox app. Set with `wrangler secret put` or in the Cloudflare dashboard. */
  DROPBOX_KEY?: string;
  DROPBOX_SECRET?: string;
  /** Only for tests: a stand-in for the Dropbox servers. */
  DROPBOX_FAKE?: string;
}
export interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
  lang: "nl" | "en";
}
/** An error whose message is meant for the person using the site. The browser translates it. */
export class Problem extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 502 | 503,
    message: string,
  ) {
    super(message);
  }
}
