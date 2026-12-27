import type { Box, Gallery, Photo, Show } from "../shared/show";
import type { LoodsMap } from "./admin/loodsMap";
import type { Lang } from "./i18n";

export interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "user";
  lang: Lang;
}
export interface Opening {
  id: string;
  room: string;
  b: Box;
  gallery: string;
  name: string;
}
export interface Painted {
  src: string;
  small: string;
  photo: string;
  rev: string;
  show: boolean;
}
/** One page of what changed in Dropbox: a photo, a folder, or a path that is gone */
export type Change = { t: "f"; id: string; p: string; r: string; m: string } | { t: "d"; p: string } | { t: "x"; p: string };
export interface Folder {
  id: string;
  path: string;
}

/** `message` is an English text from the server that t() can translate. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  const raw = body instanceof Blob;
  try {
    r = await fetch("/api" + path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": raw ? "application/octet-stream" : "application/json" },
      body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "No connection. Check the internet and try again.");
  }
  if (r.headers.get("X-Database") === "used-up") dispatchEvent(new Event("database-used-up"));
  const data = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !data) throw new ApiError(r.status, data?.error ?? "Something went wrong. Try again.");
  return data;
}
const q = encodeURIComponent;

export const api = {
  site: () => send<{ painted: Record<string, string>; openings: Opening[] }>("GET", "/site"),
  show: (id: string) => send<Show>("GET", `/show/${q(id)}`),

  /** `key` signs the photos in the list, so their pictures may be shown */
  me: () => send<{ user: User | null; key?: string }>("GET", "/me"),
  login: (email: string, password: string) => send<{ user: User; key: string }>("POST", "/login", { email, password }),
  logout: () => send("POST", "/logout"),
  saveMe: (me: { name?: string; lang?: Lang }) => send<{ user: User }>("PATCH", "/me", me),
  myPassword: (current: string, next: string) => send("POST", "/me/password", { current, next }),

  changes: (cursor: string) => send<{ entries: Change[]; cursor: string; more: boolean }>("GET", `/photos/changes?cursor=${q(cursor)}`),
  upload: (folder: string, name: string, file: Blob) => send<{ photo: Photo }>("POST", `/photos?folder=${q(folder)}&name=${q(name)}`, file),
  savePainting: (title: string, picture: Blob) => send<{ photo: Photo }>("POST", `/paintings?title=${q(title)}`, picture),
  renamePhoto: (id: string, title: string) => send<{ title: string }>("PATCH", `/photos/${q(id)}`, { title }),
  deletePhoto: (id: string) => send("DELETE", `/photos/${q(id)}`),
  makeFolder: (name: string, parent: string) => send<{ id: string }>("POST", "/folders", { name, parent }),
  /** the folder of a gallery, made when it is not there yet */
  galleryFolder: (name: string) => send<{ id: string }>("POST", "/folders/gallery", { name }),
  movePhotos: (files: { id: string; name: string }[], folder: string) => send<{ moved: number }>("POST", "/photos/move", { files, folder }),
  moveFolder: (id: string, to: string) => send<{ id: string }>("POST", "/folders/move", { id, to }),
  renameFolder: (id: string, name: string) => send<{ id: string }>("POST", "/folders/rename", { id, name }),
  deleteFolder: (id: string) => send("DELETE", `/folders?id=${q(id)}`),
  filesIn: (id: string) => send<{ files: { id: string; name: string }[] }>("GET", `/folders/files?id=${q(id)}`),

  galleries: () => send<{ galleries: Gallery[] }>("GET", "/galleries"),
  saveGallery: (g: Gallery) => send<{ version: number }>("PUT", `/galleries/${q(g.id)}`, g),
  deleteGallery: (id: string) => send("DELETE", `/galleries/${q(id)}`),

  rooms: () => send<{ painted: Record<string, Painted>; openings: Opening[] }>("GET", "/rooms"),
  paintRoom: (key: string, photo: string) => send("PUT", `/rooms/${key}`, { photo }),
  showRoom: (key: string, show: boolean) => send("PUT", `/rooms/${key}`, { show }),
  saveOpenings: (key: string, openings: { b: Box; gallery: string }[]) => send("PUT", `/rooms/${key}/openings`, { openings }),
  map: () => send<{ map: Partial<LoodsMap> | null; version: number }>("GET", "/map"),
  saveMap: (map: LoodsMap, version: number) => send<{ version: number }>("PUT", "/map", { map, version }),

  users: () => send<{ users: Omit<User, "lang">[] }>("GET", "/users"),
  makeUser: (u: { name: string; email: string; password: string; role: User["role"] }) => send<{ id: string }>("POST", "/users", u),
  setRole: (id: string, role: User["role"]) => send("PATCH", `/users/${id}`, { role }),
  setPassword: (id: string, password: string) => send("POST", `/users/${id}/password`, { password }),
  deleteUser: (id: string) => send("DELETE", `/users/${id}`),

  dropbox: () => send<{ ready: boolean; connected: boolean; account: string | null; callback: string }>("GET", "/dropbox"),
  disconnect: () => send("DELETE", "/dropbox"),
};
