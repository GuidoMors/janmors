// Photos and folders live in Dropbox only. The database keeps no list of them: the browser asks for what changed
// (see src/admin/library.ts) and keeps the list on the device. Folder ids are their lower-case paths, as Dropbox gives them;
// Dropbox takes those as paths too, and "id:..." for a file.
import * as dropbox from "./dropbox";
import { Problem, type Env } from "./env";
import type { Photo } from "../shared/show";

type Entry = dropbox.FileEntry & { ".tag": "file" | "folder" | "deleted" };
const IMAGE = /\.(jpe?g|png|webp|gif|tiff?|bmp)$/i;
const plain = (name: string) => name.replace(/\.\w+$/, "") || name;
const parent = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** What the browser needs to know of a photo; it signs it itself */
const photo = (e: dropbox.FileEntry): Photo => ({ id: e.id.replace(/^id:/, ""), folder: parent(e.path_lower), title: plain(e.name), rev: e.rev });

/**
 * One page of changes since `cursor`, or the first page of everything when there is none. Call again with the new cursor while
 * `more` is true. Files that are no photo are left out; "x" says a path (and all inside it) is gone.
 * When Dropbox wants to start over, this answers 409 "reset" and the browser starts without a cursor.
 */
export async function changes(env: Env, cursor: string) {
  type Page = { entries: Entry[]; cursor: string; has_more: boolean };
  const page = cursor
    ? await dropbox.call<Page>(env, "files/list_folder/continue", { cursor })
    : await dropbox.call<Page>(env, "files/list_folder", { path: "", recursive: true, include_deleted: false, limit: 2000 });
  return {
    cursor: page.cursor,
    more: page.has_more,
    entries: page.entries.flatMap((e) =>
      e[".tag"] === "deleted"
        ? [{ t: "x", p: e.path_lower }]
        : e[".tag"] === "folder"
          ? [{ t: "d", p: e.path_display }]
          : IMAGE.test(e.name)
            ? [{ t: "f", id: e.id.replace(/^id:/, ""), p: e.path_display, r: e.rev, m: e.server_modified }]
            : [],
    ),
  };
}

async function file(env: Env, id: string) {
  if (!id || id.length > 90) throw new Problem(404, "That photo is no longer there.");
  const f = await dropbox.call<Entry>(env, "files/get_metadata", { path: `id:${id}` });
  if (f[".tag"] !== "file") throw new Problem(404, "That photo is no longer there.");
  return f;
}
/** The version of a photo now, for a painted room */
export const current = async (env: Env, id: string) => (await file(env, id)).rev;

/** The title of a photo is its file name in Dropbox; a new title renames the file there. */
export async function retitle(env: Env, id: string, title: unknown) {
  const f = await file(env, id),
    ext = /\.\w+$/.exec(f.name)?.[0] ?? "",
    name = safeName(title) + ext;
  if (name === f.name) return { title: plain(f.name) };
  const { metadata: m } = await dropbox.call<{ metadata: dropbox.FileEntry }>(env, "files/move_v2", {
    from_path: `id:${id}`,
    to_path: `${parent(f.path_display)}/${name}`,
    autorename: true,
  });
  return { title: plain(m.name) };
}

/** The photo on the Dropbox website. Paths start at the top of the owner's Dropbox (the app has full access). */
export async function dropboxPage(env: Env, id: string) {
  const parts = (await file(env, id)).path_display.split("/").slice(1),
    name = parts.pop()!;
  return `https://www.dropbox.com/home${parts.map((x) => "/" + encodeURIComponent(x)).join("")}?preview=${encodeURIComponent(name)}`;
}
/** The files in one folder, straight from Dropbox, so the photos page can show what is not a photo as well. */
export async function filesIn(env: Env, folder: unknown) {
  type Page = { entries: Entry[]; cursor: string; has_more: boolean };
  let page = await dropbox.call<Page>(env, "files/list_folder", { path: folderId(folder), recursive: false, limit: 2000 });
  const all = [...page.entries];
  for (let i = 0; page.has_more && i < 4; i++) {
    page = await dropbox.call<Page>(env, "files/list_folder/continue", { cursor: page.cursor });
    all.push(...page.entries);
  }
  return all.filter((e) => e[".tag"] === "file").map((e) => ({ id: e.id.replace(/^id:/, ""), name: e.name }));
}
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
const folderId = (v: unknown) => {
  if (typeof v !== "string" || (v && !v.startsWith("/")) || v.length > 1000) throw new Problem(400, "That request was not complete.");
  return v;
};
/** Makes a folder inside `parent` (a folder id). Only Dropbox itself makes folders at the top. */
export async function makeFolder(env: Env, name: unknown, inside: unknown) {
  if (typeof inside !== "string" || !inside) throw new Problem(400, "New folders go inside another folder.");
  const { metadata: m } = await dropbox.call<{ metadata: { path_lower: string } }>(env, "files/create_folder_v2", {
    path: folderId(inside) + "/" + safeName(name),
    autorename: false,
  });
  return { id: m.path_lower };
}
/** The folder at the top of Dropbox, made by the owner, where every gallery can have a folder of its own */
const GALLERIES = "/janmors.art galerijen";
/** The folder with the name of a gallery; made when it is not there yet. */
export async function galleryFolder(env: Env, name: unknown) {
  const path = `${GALLERIES}/${safeName(name)}`;
  // Dropbox would make a missing top folder too, so look first
  const at = (p: string) =>
    dropbox.call<Entry>(env, "files/get_metadata", { path: p }).catch((e) => {
      if (e instanceof Problem && e.status === 404) return null;
      throw e;
    });
  if ((await at(GALLERIES))?.[".tag"] !== "folder")
    throw new Problem(404, "The folder “janmors.art galerijen” is not at the top of Dropbox. Make it there first.");
  const there = await at(path);
  if (!there) return makeFolder(env, name, GALLERIES);
  if (there[".tag"] !== "folder") throw new Problem(409, "Something with that name already exists in Dropbox.");
  return { id: there.path_lower };
}
/**
 * Moves files to another folder (an id; '' is the top). They keep their id, so galleries and rooms keep them.
 * The browser sends the names, so this needs one call to Dropbox for each file and no more.
 */
export async function move(env: Env, files: unknown, folder: unknown) {
  const dir = folderId(folder);
  if (
    !Array.isArray(files) ||
    !files.length ||
    files.length > 25 ||
    files.some((f) => typeof f?.id !== "string" || typeof f?.name !== "string" || !f.id || f.id.length > 90 || !f.name || f.name.length > 255)
  )
    throw new Problem(400, "That request was not complete.");
  let moved = 0;
  // one at a time, so a problem stops at the file it happened to
  for (const f of files as { id: string; name: string }[]) {
    await dropbox.call(env, "files/move_v2", { from_path: `id:${f.id}`, to_path: `${dir}/${safeName(f.name)}`, autorename: true });
    moved++;
  }
  return { moved };
}
/** Moves a folder, with everything in it, into another folder. The folders at the top stay where they are, and nothing goes to the top. */
export async function moveFolder(env: Env, id: unknown, to: unknown) {
  const from = folderId(id),
    dir = folderId(to);
  if (!from || from.lastIndexOf("/") === 0) throw new Problem(400, "The folders at the top of Dropbox stay where they are.");
  if (!dir) throw new Problem(400, "Folders can only go inside another folder.");
  if (dir === from || dir.startsWith(from + "/")) throw new Problem(400, "A folder cannot go inside itself.");
  if (parent(from) === dir) return { id: from };
  // the id is in small letters: the name keeps its capitals
  const { name } = await dropbox.call<Entry>(env, "files/get_metadata", { path: from });
  return relocate(env, from, `${dir}/${name}`);
}
/** Gives a folder another name; it stays where it is, and so do the photos in it (their ids stay too). */
export async function renameFolder(env: Env, id: unknown, name: unknown) {
  const from = folderId(id);
  if (!from) throw new Problem(400, "Pick a folder first.");
  if (from === "/schilderstudio") throw new Problem(400, "The paint studio puts its paintings in this folder, so its name stays.");
  return relocate(env, from, parent(from) + "/" + safeName(name));
}
async function relocate(env: Env, from: string, to: string) {
  const { metadata: m } = await dropbox.call<{ metadata: { path_lower: string } }>(env, "files/move_v2", { from_path: from, to_path: to, autorename: false });
  return { id: m.path_lower };
}
export async function removeFolder(env: Env, id: unknown) {
  const path = folderId(id);
  if (!path) throw new Problem(400, "Pick a folder first.");
  // only an empty folder goes; Dropbox itself says whether it is, files that are no photo and folders included
  const inside = await dropbox.call<{ entries: unknown[] }>(env, "files/list_folder", { path, recursive: false, limit: 1 });
  if (inside.entries.length) throw new Problem(409, "Only an empty folder can be deleted. Move what is in it somewhere else first.");
  await dropbox.call(env, "files/delete_v2", { path });
}
export async function removePhoto(env: Env, id: string) {
  await file(env, id);
  await dropbox.call(env, "files/delete_v2", { path: `id:${id}` });
}
/** Adds a new file; an existing photo is never overwritten. `folder` is a folder id or path, '' for the top. */
export async function add(env: Env, folder: unknown, name: string, data: ReadableStream | ArrayBuffer): Promise<Photo> {
  const dir = folderId(folder),
    n = safeName(name);
  if (!IMAGE.test(n)) throw new Problem(400, "Only photos can be uploaded.");
  return photo(await dropbox.upload(env, `${dir}/${n}`, data));
}

/**
 * Titles that were given on the site before titles became file names: the timer renames those files, a few at a time,
 * and forgets each one it has done. Once none are left it does not look again until the next deploy.
 */
let titlesDone = false;
export async function moveTitles(env: Env) {
  if (titlesDone) return;
  const { results } = await env.DB.prepare("SELECT id, title FROM titles_todo LIMIT 15").all<{ id: string; title: string }>();
  if (!results.length) {
    titlesDone = true;
    return;
  }
  const done: string[] = [];
  for (const r of results) {
    try {
      await retitle(env, r.id, r.title);
      done.push(r.id);
    } catch (e) {
      // the photo is gone, or the title cannot be a file name: nothing more to do for it
      if (e instanceof Problem && (e.status === 404 || e.status === 400 || e.status === 409)) done.push(r.id);
      else throw e;
    }
  }
  await env.DB.prepare("DELETE FROM titles_todo WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(done)).run();
}
