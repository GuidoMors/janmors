// Turns a saved gallery into what a look draws. Used by the server for visitors and by the editor for its preview.
export type Box = [x: number, y: number, w: number, h: number]; // fractions of the picture
export interface Photo {
  id: string;
  folder: string;
  title: string;
  rev: string;
  width: number;
  height: number;
}
export interface GalleryWork {
  photo: string;
  title: string;
  spots: { b: Box; to: string }[];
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

export const LOOKS = ["plain", "line", "over", "stack", "dive", "shards", "torch"];
export const BACKGROUNDS = ["drawn", "garden", "evening", "wall", "lamps", "studio", "attic", "piano"];

export const photoSrc = (p: { id: string; rev: string }, size: "s" | "m" | "l") => `/img/${p.id}/${p.rev}/${size}.jpg`;
const picture = (p: Photo): Picture => ({ k: p.id, src: photoSrc(p, "l"), ar: p.width / p.height });

/** Works whose photo is gone, and details whose gallery is gone or empty, are left out. */
export function buildShow(g: Gallery, galleries: Map<string, Pick<Gallery, "name" | "works">>, photos: Map<string, Photo>): Show {
  const own = g.bg.startsWith("photo-") ? photos.get(g.bg.slice(6)) : undefined;
  return {
    id: g.id,
    name: g.name,
    look: g.look,
    bg: own ? "own" : BACKGROUNDS.includes(g.bg) ? g.bg : "drawn",
    bgSrc: own ? photoSrc(own, "l") : "",
    works: g.works.flatMap((w) => {
      const p = photos.get(w.photo);
      if (!p) return [];
      const spots = w.spots.flatMap((s) => {
        const behind = galleries.get(s.to);
        const cover = behind?.works.map((x) => photos.get(x.photo)).find(Boolean);
        return behind && cover ? [{ b: s.b, to: s.to, t: behind.name, cover: picture(cover) }] : [];
      });
      return [{ ...picture(p), t: w.title || p.title, spots }];
    }),
  };
}
