// Keeps the list of photos and folders equal to what is in Dropbox.
import * as dropbox from "./dropbox";
import { Problem, type Env } from "./env";
import type { Photo } from "../shared/show";

type Entry = dropbox.FileEntry & { ".tag": "file" | "folder" | "deleted" };
const IMAGE = /\.(jpe?g|png|webp|gif|tiff?|bmp)$/i;

const row = (e: dropbox.FileEntry) => ({
  id: e.id.replace(/^id:/, ""),
  path: e.path_display,
  lower: e.path_lower,
  folder: e.path_lower.slice(0, e.path_lower.lastIndexOf("/")),
  name: e.name,
  rev: e.rev,
  at: e.server_modified,
});
const save = (env: Env, files: dropbox.FileEntry[]) =>
  env.DB.prepare(
    `INSERT INTO photos (id, path, path_lower, folder, name, rev, modified)
  SELECT value ->> 'id', value ->> 'path', value ->> 'lower', value ->> 'folder', value ->> 'name', value ->> 'rev', value ->> 'at' FROM json_each(?1) WHERE true
  ON CONFLICT (id) DO UPDATE SET path = excluded.path, path_lower = excluded.path_lower, folder = excluded.folder, name = excluded.name, modified = excluded.modified,
    width = CASE WHEN rev = excluded.rev THEN width END, height = CASE WHEN rev = excluded.rev THEN height END, rev = excluded.rev`,
  ).bind(JSON.stringify(files.map(row)));

/**
 * Reads the changes since last time and measures new photos. Call again while `more` is true.
 * D1 counts every row it looks at (5 million a day are free), so nothing here may go through the whole list each time.
 */
export async function sync(env: Env): Promise<{ more: boolean; changed: boolean }> {
  const state = await env.DB.prepare("SELECT cursor FROM dropbox WHERE id = 1").first<{ cursor: string | null }>();
  if (!state) throw new Problem(503, "Dropbox is not connected yet.");
  type Page = { entries: Entry[]; cursor: string; has_more: boolean };
  let page: Page;
  if (state.cursor) {
    try {
      page = await dropbox.call<Page>(env, "files/list_folder/continue", { cursor: state.cursor });
    } catch (e) {
      if (!(e instanceof Problem) || e.message !== "reset") throw e;
      await env.DB.prepare("UPDATE dropbox SET cursor = NULL").run();
      return { more: true, changed: false };
    }
  } else page = await dropbox.call<Page>(env, "files/list_folder", { path: "", recursive: true, include_deleted: false, limit: 1000 });

  // a path or a file can change more than once in one page (a folder moved twice): only its last state counts
  const last = new Map<string, Entry>();
  for (const e of page.entries) {
    last.delete(e.path_lower);
    last.set(e.path_lower, e);
  }
  const newest = new Map<string, Entry>();
  for (const e of last.values())
    if (e[".tag"] !== "deleted") {
      newest.delete(e.id);
      newest.set(e.id, e);
    }
  const entries = [...last.values()].filter((e) => e[".tag"] === "deleted" || newest.get(e.id) === e);
  const here = new Set(entries.filter((e) => e[".tag"] !== "deleted").map((e) => e.path_lower));
  const gone = entries.filter((e) => e[".tag"] === "deleted" && !here.has(e.path_lower)).map((e) => e.path_lower);
  const files = entries.filter((e) => e[".tag"] === "file" && IMAGE.test(e.name)),
    folders = entries.filter((e) => e[".tag"] === "folder");
  const work: D1PreparedStatement[] = [];
  if (!state.cursor) work.push(env.DB.prepare("DELETE FROM folders"), env.DB.prepare("UPDATE photos SET path_lower = '?' || id")); // a fresh start: whatever does not come back is gone
  work.push(
    save(env, files),
    env.DB.prepare("INSERT OR REPLACE INTO folders SELECT value ->> 'l', value ->> 'p' FROM json_each(?1)").bind(
      JSON.stringify(folders.map((f) => ({ l: f.path_lower, p: f.path_display }))),
    ),
  );
  // after saving, so a moved photo keeps its title: by then its row has the new path
  if (gone.length) work.push(forget(env, "photos", gone), forget(env, "folders", gone));
  if (!page.has_more) work.push(env.DB.prepare("DELETE FROM photos WHERE path_lower >= '?' AND path_lower < '@'"));
  work.push(env.DB.prepare("UPDATE dropbox SET cursor = ?1").bind(page.cursor));
  await env.DB.batch(work);
  const measured = await measure(env);
  return { more: page.has_more || measured.more, changed: page.entries.length > 0 || measured.any };
}
const forget = (env: Env, table: "photos" | "folders", paths: string[]) =>
  env.DB.prepare(
    `DELETE FROM ${table} WHERE EXISTS (SELECT 1 FROM json_each(?1) j WHERE ${table}.path_lower = j.value OR substr(${table}.path_lower, 1, length(j.value) + 1) = j.value || '/')`,
  ).bind(JSON.stringify(paths));

/** Dropbox does not say how large a photo is, so we look at a small version of it. */
async function measure(env: Env) {
  const { results } = await env.DB.prepare("SELECT id, rev FROM photos WHERE width IS NULL AND path_lower NOT LIKE '?%' LIMIT 51").all<{
    id: string;
    rev: string;
  }>();
  if (!results.length) return { any: false, more: false };
  const todo = results.slice(0, 50),
    found: { id: string; rev: string; w: number; h: number }[] = [];
  await Promise.all(
    [todo.slice(0, 25), todo.slice(25)]
      .filter((c) => c.length)
      .map(async (chunk) => {
        const r = await dropbox.call<{ entries: { ".tag": string; thumbnail?: string }[] }>(
          env,
          "files/get_thumbnail_batch",
          { entries: chunk.map((p) => ({ path: `rev:${p.rev}`, format: "jpeg", size: "w480h320", mode: "bestfit" })) },
          "content",
        );
        chunk.forEach((p, i) => {
          const t = r.entries[i]?.thumbnail,
            s = t ? jpegSize(t) : null;
          found.push({ ...p, w: s?.[0] ?? -1, h: s?.[1] ?? -1 });
        });
      }),
  );
  await env.DB.prepare(
    "UPDATE photos SET width = j.value ->> 'w', height = j.value ->> 'h' FROM json_each(?1) j WHERE photos.id = j.value ->> 'id' AND photos.rev = j.value ->> 'rev'",
  )
    .bind(JSON.stringify(found))
    .run();
  return { any: true, more: results.length > 50 };
}
export function jpegSize(base64: string): [number, number] | null {
  const s = atob(base64),
    n = (i: number) => (s.charCodeAt(i) << 8) | s.charCodeAt(i + 1);
  for (let i = 2; i < s.length - 9;) {
    if (s.charCodeAt(i) !== 0xff) return null;
    const m = s.charCodeAt(i + 1);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [n(i + 7), n(i + 5)];
    i += 2 + n(i + 2);
  }
  return null;
}

const SHOWN = "SELECT id, folder, COALESCE(title, name) AS title, title IS NULL AS plain, rev, width, height, modified FROM photos WHERE width > 0";
const clean = (p: Photo & { plain: number }): Photo => ({
  id: p.id,
  folder: p.folder,
  title: p.plain ? p.title.replace(/\.\w+$/, "") : p.title,
  rev: p.rev,
  width: p.width,
  height: p.height,
});
export async function list(env: Env) {
  const [photos, folders] = await env.DB.batch<any>([env.DB.prepare(SHOWN), env.DB.prepare("SELECT path_lower AS id, path FROM folders ORDER BY path_lower")]);
  return {
    photos: (photos.results as (Photo & { plain: number; modified: string })[])
      .sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0))
      .map(clean),
    folders: folders.results as { id: string; path: string }[],
  };
}
export async function byId(env: Env, ids: string[]) {
  const { results } = await env.DB.prepare(`${SHOWN} AND id IN (SELECT value FROM json_each(?1))`)
    .bind(JSON.stringify([...new Set(ids)]))
    .all<Photo & { plain: number }>();
  return new Map(results.map((p) => [p.id, clean(p)]));
}

const pathOf = async (env: Env, id: string) => {
  const p = await env.DB.prepare("SELECT path_lower FROM photos WHERE id = ?1").bind(id).first<{ path_lower: string }>();
  if (!p) throw new Problem(404, "That photo is no longer there.");
  return p.path_lower;
};
/** The photo on the Dropbox website. Paths start at the top of the owner's Dropbox (the app has full access). */
export async function dropboxPage(env: Env, id: string) {
  const p = await env.DB.prepare("SELECT path FROM photos WHERE id = ?1").bind(id).first<{ path: string }>();
  if (!p) throw new Problem(404, "That photo is no longer there.");
  const parts = p.path.split("/").slice(1),
    name = parts.pop()!;
  return `https://www.dropbox.com/home${parts.map((x) => "/" + encodeURIComponent(x)).join("")}?preview=${encodeURIComponent(name)}`;
}
/**
 * The files in one folder, straight from Dropbox, so the photos page can show what is not a photo as well.
 * They are not stored: the Dropbox may hold far more of them than the database can take in a day.
 */
export async function filesIn(env: Env, folder: string) {
  type Page = { entries: Entry[]; cursor: string; has_more: boolean };
  let page = await dropbox.call<Page>(env, "files/list_folder", { path: await folderPath(env, folder), recursive: false, limit: 2000 });
  const all = [...page.entries];
  for (let i = 0; page.has_more && i < 4; i++) {
    page = await dropbox.call<Page>(env, "files/list_folder/continue", { cursor: page.cursor });
    all.push(...page.entries);
  }
  return all.filter((e) => e[".tag"] === "file").map((e) => ({ id: e.id.replace(/^id:/, ""), name: e.name }));
}
const folderPath = async (env: Env, id: string) => {
  if (!id) return "";
  const f = await env.DB.prepare("SELECT path FROM folders WHERE path_lower = ?1").bind(id).first<{ path: string }>();
  if (!f) throw new Problem(404, "That folder is no longer there.");
  return f.path;
};
export const safeName = (name: unknown) => {
  const n = String(name ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 120)
    .trim();
  if (!n) throw new Problem(400, "Give it a name first.");
  return n;
};
/** Makes a folder inside `parent` (a folder id). Only Dropbox itself makes folders at the top. */
export async function makeFolder(env: Env, name: unknown, parent: unknown) {
  if (typeof parent !== "string" || !parent) throw new Problem(400, "New folders go inside another folder.");
  const { metadata: m } = await dropbox.call<{ metadata: { path_lower: string; path_display: string } }>(env, "files/create_folder_v2", {
    path: (await folderPath(env, parent)) + "/" + safeName(name),
    autorename: false,
  });
  await env.DB.prepare("INSERT OR REPLACE INTO folders VALUES (?1, ?2)").bind(m.path_lower, m.path_display).run();
  return { id: m.path_lower };
}
/**
 * Moves photos to another folder (an id; '' is the top). They keep their id, so galleries and rooms keep them.
 * Other files in a folder (not in the database) can be moved this way too; nothing else can be done with them.
 */
export async function move(env: Env, ids: unknown, folder: unknown) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 25 || ids.some((i) => typeof i !== "string") || typeof folder !== "string")
    throw new Problem(400, "That request was not complete.");
  const dir = await folderPath(env, folder);
  const { results } = await env.DB.prepare("SELECT id, path_lower, name, folder FROM photos WHERE id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(ids))
    .all<{ id: string; path_lower: string; name: string; folder: string }>();
  const moved: (ReturnType<typeof row> & { title: string | null })[] = [];
  let others = 0;
  try {
    for (const id of ids.filter((i) => !results.some((r) => r.id === i))) {
      const f = await dropbox.call<Entry>(env, "files/get_metadata", { path: `id:${id}` });
      if (f[".tag"] !== "file") throw new Problem(400, "Only files can be moved this way.");
      if (f.path_lower.slice(0, f.path_lower.lastIndexOf("/")) === dir.toLowerCase()) continue;
      await dropbox.call(env, "files/move_v2", { from_path: `id:${id}`, to_path: `${dir}/${f.name}`, autorename: true });
      others++;
    }
    // one at a time, so a problem stops at the photo it happened to
    for (const p of results) {
      if (p.folder === dir.toLowerCase()) continue;
      const to = `${dir}/${p.name}`;
      const { metadata: m } = await dropbox.call<{ metadata: dropbox.FileEntry }>(env, "files/move_v2", {
        from_path: p.path_lower,
        to_path: to,
        autorename: true,
      });
      // when the name was taken, Dropbox adds " (1)": the photo keeps the title it had
      moved.push({ ...row(m), title: m.name === p.name ? null : p.name.replace(/\.\w+$/, "") });
    }
  } finally {
    if (moved.length)
      await env.DB.prepare(
        "UPDATE photos SET path = j.value ->> 'path', path_lower = j.value ->> 'lower', folder = j.value ->> 'folder', name = j.value ->> 'name', rev = j.value ->> 'rev', title = COALESCE(photos.title, j.value ->> 'title') FROM json_each(?1) j WHERE photos.id = j.value ->> 'id'",
      )
        .bind(JSON.stringify(moved))
        .run();
  }
  return { moved: moved.length + others };
}
/** Moves a folder, with everything in it, into another folder. The folders at the top stay where they are, and nothing goes to the top. */
export async function moveFolder(env: Env, id: unknown, to: unknown) {
  if (typeof id !== "string" || typeof to !== "string") throw new Problem(400, "That request was not complete.");
  if (!id || id.lastIndexOf("/") === 0) throw new Problem(400, "The folders at the top of Dropbox stay where they are.");
  if (!to) throw new Problem(400, "Folders can only go inside another folder.");
  if (to === id || to.startsWith(id + "/")) throw new Problem(400, "A folder cannot go inside itself.");
  const from = await folderPath(env, id),
    dir = await folderPath(env, to);
  if (id.slice(0, id.lastIndexOf("/")) === to) return { id };
  return relocate(env, id, from, `${dir}/${from.slice(from.lastIndexOf("/") + 1)}`);
}
/** Gives a folder another name; it stays where it is, and so do the photos in it (their ids stay too). */
export async function renameFolder(env: Env, id: unknown, name: unknown) {
  if (typeof id !== "string" || !id) throw new Problem(400, "Pick a folder first.");
  if (id === "/schilderstudio") throw new Problem(400, "The paint studio puts its paintings in this folder, so its name stays.");
  const from = await folderPath(env, id),
    to = from.slice(0, from.lastIndexOf("/") + 1) + safeName(name);
  if (to === from) return { id };
  if (to.toLowerCase() !== id && (await env.DB.prepare("SELECT 1 FROM folders WHERE path_lower = ?1").bind(to.toLowerCase()).first()))
    throw new Problem(409, "There already is a folder with that name here.");
  return relocate(env, id, from, to);
}
/** Moves a folder in Dropbox to `to` (a full path), and everything in it along with it in the database. */
async function relocate(env: Env, id: string, from: string, to: string) {
  const { metadata: m } = await dropbox.call<{ metadata: { path_lower: string; path_display: string } }>(env, "files/move_v2", {
    from_path: from,
    to_path: to,
    autorename: false,
  });
  // the same rows under a new path; the range keeps D1 from reading the whole table
  const inside = "path_lower >= ?1 || '/' AND path_lower < ?1 || '0'";
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE photos SET path = ?3 || substr(path, length(?1) + 1), path_lower = ?2 || substr(path_lower, length(?1) + 1), folder = ?2 || substr(folder, length(?1) + 1) WHERE ${inside}`,
    ).bind(id, m.path_lower, m.path_display),
    env.DB.prepare(
      `UPDATE folders SET path = ?3 || substr(path, length(?1) + 1), path_lower = ?2 || substr(path_lower, length(?1) + 1) WHERE path_lower = ?1 OR (${inside})`,
    ).bind(id, m.path_lower, m.path_display),
  ]);
  return { id: m.path_lower };
}
export async function removeFolder(env: Env, id: string) {
  if (!id) throw new Problem(400, "Pick a folder first.");
  // only an empty folder goes; Dropbox itself says whether it is, files that are no photo and folders included
  const path = await folderPath(env, id),
    inside = await dropbox.call<{ entries: unknown[] }>(env, "files/list_folder", { path, recursive: false, limit: 1 });
  if (inside.entries.length) throw new Problem(409, "Only an empty folder can be deleted. Move what is in it somewhere else first.");
  await dropbox.call(env, "files/delete_v2", { path });
  await env.DB.batch([forget(env, "photos", [id]), forget(env, "folders", [id])]);
}
export async function removePhoto(env: Env, id: string) {
  await dropbox.call(env, "files/delete_v2", { path: await pathOf(env, id) });
  await env.DB.prepare("DELETE FROM photos WHERE id = ?1").bind(id).run();
}
/** Adds a new file; an existing photo is never overwritten. `folder` is a folder id, or a path that starts a new folder. */
export async function add(
  env: Env,
  folder: { id: string } | { path: string },
  file: string,
  title: string | null,
  data: ReadableStream | ArrayBuffer,
): Promise<Photo> {
  const dir = "path" in folder ? folder.path : await folderPath(env, folder.id),
    name = safeName(file);
  if (!IMAGE.test(name)) throw new Problem(400, "Only photos can be uploaded.");
  const f = await dropbox.upload(env, `${dir}/${name}`, data);
  await env.DB.batch([
    save(env, [f]),
    env.DB.prepare("UPDATE photos SET title = ?2 WHERE id = ?1").bind(f.id.replace(/^id:/, ""), title),
    ...(dir ? [env.DB.prepare("INSERT OR IGNORE INTO folders VALUES (?1, ?2)").bind(dir.toLowerCase(), dir)] : []),
  ]);
  await measure(env);
  const id = f.id.replace(/^id:/, ""),
    p = (await byId(env, [id])).get(id);
  if (!p) throw new Problem(400, "Dropbox cannot make a picture of that file. Try a JPEG under 20 MB.");
  return p;
}
