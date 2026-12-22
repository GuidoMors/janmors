// The list of photos and folders in Dropbox, kept on this device. The database keeps none of it: the browser asks the site
// what changed in Dropbox since last time (one small request, usually with nothing in it) and keeps the rest itself.
import type { Photo } from "../../shared/show";
import { sign } from "../../shared/sign";
import { api, ApiError, type Folder } from "../api";

interface File {
  id: string;
  /** the path as Dropbox shows it */
  p: string;
  r: string;
  m: string;
  k: string;
}
interface Kept {
  at: "list";
  /** a list from another Dropbox, or signed with another key, starts again */
  account: string;
  key: string;
  cursor: string;
  files: File[];
  folders: [string, string][];
}
/** What a round of changes did to photos this device knew: for galleries and rooms that use them */
export interface Changed {
  /** anything new at all, so the list must be shown again */
  any: boolean;
  /** photos that are no longer in Dropbox */
  gone: Set<string>;
  /** photos with a new version or name */
  renewed: Map<string, Photo>;
}

const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("janmors-library", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kept", { keyPath: "at" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
async function read(): Promise<Kept | undefined> {
  try {
    const db = await open();
    return await new Promise((ok) => {
      const r = db.transaction("kept").objectStore("kept").get("list");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(undefined);
    });
  } catch {
    return undefined;
  }
}
async function write(k: Kept) {
  try {
    const db = await open();
    db.transaction("kept", "readwrite").objectStore("kept").put(k);
  } catch {
    // a private window may keep nothing: then the list is read again next time
  }
}

const lower = (p: string) => p.toLowerCase();
const parent = (p: string) => p.slice(0, p.lastIndexOf("/"));
const photoOf = (f: File): Photo => {
  const name = f.p.slice(f.p.lastIndexOf("/") + 1);
  return { id: f.id, folder: lower(parent(f.p)), title: name.replace(/\.\w+$/, "") || name, name, rev: f.r, k: f.k, modified: f.m };
};

export class Library {
  private files = new Map<string, File>();
  private folders = new Map<string, string>();
  private cursor = "";
  private account = "";
  private key = "";
  private loaded: Promise<void> | null = null;
  private running: Promise<Changed> | null = null;

  /** The list from this device, if there is one for this Dropbox, at once; changes come with sync() */
  start(account: string, key: string) {
    return (this.loaded ??= read().then((k) => {
      this.account = account;
      this.key = key;
      if (k && k.account === account && k.key === key) {
        this.cursor = k.cursor;
        this.files = new Map(k.files.map((f) => [lower(f.p), f]));
        this.folders = new Map(k.folders);
      }
    }));
  }
  /** One round at a time: a second call while one runs waits for it, then asks again */
  sync(onPage?: () => void): Promise<Changed> {
    const go = async () => {
      try {
        return await this.round(onPage);
      } finally {
        this.running = null;
      }
    };
    this.running = this.running ? this.running.then(go, go) : go();
    return this.running;
  }
  private async round(onPage?: () => void): Promise<Changed> {
    await this.loaded;
    const before = new Map([...this.files.values()].map((f) => [f.id, f])),
      fresh = !this.cursor;
    let any = false;
    for (;;) {
      let page;
      try {
        page = await api.changes(this.cursor);
      } catch (e) {
        // Dropbox wants to start over: read everything again
        if (e instanceof ApiError && e.status === 409 && e.message === "reset" && this.cursor) {
          this.cursor = "";
          continue;
        }
        throw e;
      }
      if (!this.cursor) {
        this.files.clear();
        this.folders.clear();
      }
      for (const e of page.entries) {
        any = true;
        if (e.t === "x") {
          for (const m of [this.files, this.folders]) for (const k of [...m.keys()]) if (k === e.p || k.startsWith(e.p + "/")) m.delete(k);
        } else if (e.t === "d") this.folders.set(lower(e.p), e.p);
        else {
          const old = before.get(e.id);
          this.files.set(lower(e.p), { id: e.id, p: e.p, r: e.r, m: e.m, k: old?.k ?? (await sign(this.key, e.id)) });
        }
      }
      this.cursor = page.cursor;
      if (!page.more) break;
      // the first time a large Dropbox comes in several pages: show what is there already
      if (fresh && onPage) onPage();
    }
    if (any || fresh)
      void write({
        at: "list",
        account: this.account,
        key: this.key,
        cursor: this.cursor,
        files: [...this.files.values()],
        folders: [...this.folders],
      });
    // compare with what this device knew before; a list read for the first time knows nothing to compare with
    const gone = new Set<string>(),
      renewed = new Map<string, Photo>();
    if (!fresh && any) {
      const now = new Map([...this.files.values()].map((f) => [f.id, f]));
      for (const [id, f] of before) {
        const n = now.get(id);
        if (!n) gone.add(id);
        else if (n.r !== f.r || photoOf(n).title !== photoOf(f).title) renewed.set(id, photoOf(n));
      }
    }
    return { any, gone, renewed };
  }
  /** newest first */
  list(): { photos: Photo[]; folders: Folder[] } {
    const seen = new Set<string>(),
      photos: Photo[] = [];
    for (const f of [...this.files.values()].sort((a, b) => (a.m < b.m ? 1 : a.m > b.m ? -1 : 0)))
      if (!seen.has(f.id)) {
        seen.add(f.id);
        photos.push(photoOf(f));
      }
    // Dropbox is only sure of the capitals of the last part of a path: the rest comes from the folders above
    const folders = [...this.folders].map(([id, path]) => ({ id, path })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      shown = new Map<string, string>();
    for (const f of folders) {
      const up = shown.get(parent(f.id));
      f.path = (up ?? parent(f.path)) + f.path.slice(f.path.lastIndexOf("/"));
      shown.set(f.id, f.path);
    }
    return { photos, folders };
  }
}
export const library = new Library();

/** The shape of a photo, from its small picture, which is usually there already */
const shapes = new Map<string, number>();
export async function shapeOf(src: string) {
  const known = shapes.get(src);
  if (known) return known;
  const m = new Image();
  m.src = src;
  await m.decode().catch(() => {});
  const ar = m.naturalWidth && m.naturalHeight ? m.naturalWidth / m.naturalHeight : 4 / 3;
  shapes.set(src, ar);
  return ar;
}
