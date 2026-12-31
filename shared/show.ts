// Turns a saved gallery into what a look draws. Used by the server for visitors and by the editor for its preview.
export type Box = [x: number, y: number, w: number, h: number]; // fractions of the picture
/** A photo in Dropbox. Its title is the file name; `k` signs it, so its pictures may be served. */
export interface Photo {
  id: string;
  folder: string;
  title: string;
  rev: string;
  k?: string;
  /** the file name, with its extension */
  name?: string;
  /** when Dropbox last changed it */
  modified?: string;
}
/** A work keeps what it needs of its photo (version, shape, file name), so showing a gallery needs no list of photos. */
export interface GalleryWork {
  photo: string;
  rev: string;
  /** width / height */
  ar: number;
  name: string;
  title: string;
  /** shown with the title */
  text?: string;
  spots: { b: Box; to: string }[];
  /** the photo is no longer in Dropbox */
  gone?: boolean;
}
export interface Gallery {
  id: string;
  name: string;
  look: string;
  bg: string;
  works: GalleryWork[];
  version: number;
}

export interface Picture {
  k: string;
  src: string;
  ar: number;
}
export interface Spot {
  b: Box;
  to: string;
  t: string;
  cover: Picture;
}
export interface Work extends Picture {
  t: string;
  text: string;
  spots: Spot[];
}
export interface Show {
  id: string;
  name: string;
  look: string;
  bg: string;
  bgSrc: string;
  works: Work[];
}

export const TEXT_MAX = 2000; // characters in the text of a work
export const LOOKS = ["plain", "line", "over", "stack", "dive", "shards", "torch"];
export const BACKGROUNDS = ["drawn", "garden", "evening", "wall", "lamps", "studio", "attic", "piano"];

export const photoSrc = (p: { id: string; rev: string; k?: string }, size: "s" | "m" | "l") => `/img/${p.id}/${p.rev}/${size}.jpg?k=${p.k ?? ""}`;
/** A photo as a background: "photo-<id>~<rev>" */
export const ownBg = (bg: string) => {
  const m = /^photo-([\w-]+)~(\w+)$/.exec(bg);
  return m ? { id: m[1], rev: m[2] } : null;
};
/** The photos a gallery uses: its works and its own background. These cannot be deleted. */
export const photosOf = (g: Pick<Gallery, "bg" | "works">) => [...g.works.map((w) => w.photo), ...(ownBg(g.bg) ? [ownBg(g.bg)!.id] : [])];
export const bgOf = (p: { id: string; rev: string }) => `photo-${p.id}~${p.rev}`;

/**
 * Works whose photo is gone, and details whose gallery is gone or empty, are left out.
 * `key` signs a photo; where it gives nothing (the editor, for a photo it does not know) the photo is left out too.
 */
export function buildShow(g: Gallery, galleries: Map<string, Pick<Gallery, "name" | "works">>, key: (id: string) => string | undefined): Show {
  const usable = (w: GalleryWork) => !w.gone && !!w.rev && w.ar > 0 && !!key(w.photo);
  const picture = (w: GalleryWork): Picture => ({ k: w.photo, src: photoSrc({ id: w.photo, rev: w.rev, k: key(w.photo) }, "l"), ar: w.ar });
  const own = ownBg(g.bg),
    ownK = own && key(own.id);
  return {
    id: g.id,
    name: g.name,
    look: g.look,
    bg: ownK ? "own" : BACKGROUNDS.includes(g.bg) ? g.bg : "drawn",
    bgSrc: own && ownK ? photoSrc({ ...own, k: ownK }, "l") : "",
    works: g.works.filter(usable).map((w) => {
      const spots = w.spots.flatMap((s) => {
        const behind = galleries.get(s.to);
        const cover = behind?.works.find(usable);
        return behind && cover ? [{ b: s.b, to: s.to, t: behind.name, cover: picture(cover) }] : [];
      });
      return { ...picture(w), t: w.title || w.name, text: w.text ?? "", spots };
    }),
  };
}
