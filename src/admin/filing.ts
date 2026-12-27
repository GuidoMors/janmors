// Moving the photos of a gallery to its own folder. It lives outside the pages, so it goes on while you look at another page,
// and the galleries page shows how far it is when you come back. Only one gallery at a time.
import { useSyncExternalStore } from "react";
import type { Gallery } from "../../shared/show";
import { api } from "../api";
import { library } from "./library";

/** `all` is 0 until it is known how many photos have to move */
interface Filing {
  gallery: string;
  n: number;
  all: number;
}
export interface Filed {
  moved: number;
  error?: unknown;
}
let now: Filing | null = null;
const watchers = new Set<() => void>(),
  enders = new Set<(r: Filed) => void>();
const set = (f: Filing | null) => {
  now = f;
  watchers.forEach((w) => w());
};
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
export const filing = () => now;
export const useFiling = () => useSyncExternalStore(watch, filing);
/** Calls `end` when a move is done or has stopped; returns how to stop listening */
export const onFiled = (end: (r: Filed) => void) => {
  enders.add(end);
  return () => void enders.delete(end);
};

const stay = (e: BeforeUnloadEvent) => e.preventDefault();

/** `refresh` reads what changed in Dropbox and brings the saved galleries up to date */
export async function fileGallery(g: Gallery, refresh: () => Promise<void>) {
  if (now) return;
  set({ gallery: g.id, n: 0, all: 0 });
  addEventListener("beforeunload", stay);
  const result: Filed = { moved: 0 };
  try {
    const { id: folder } = await api.galleryFolder(g.name);
    // where the photos are now, not when the page was opened; what is in the folder already stays
    await refresh();
    const photos = new Map(library.list().photos.map((p) => [p.id, p])),
      todo = [...new Set(g.works.map((w) => w.photo))].flatMap((id) => {
        const p = photos.get(id);
        return p?.name && p.folder !== folder ? [{ id, name: p.name }] : [];
      });
    for (const p of todo) {
      set({ gallery: g.id, n: result.moved + 1, all: todo.length });
      await api.movePhotos([p], folder);
      result.moved++;
    }
  } catch (e) {
    result.error = e;
  }
  try {
    // moving can give photos a new version or name, and then the saved galleries change too
    await refresh();
  } finally {
    removeEventListener("beforeunload", stay);
    set(null);
    enders.forEach((end) => end(result));
  }
}
