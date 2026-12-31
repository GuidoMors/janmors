import { newId } from "./auth";
import { Problem, type Env } from "./env";
import { current } from "./photos";
import { BACKGROUNDS, buildShow, LOOKS, ownBg, photosOf, photoSrc, TEXT_MAX, type Box, type Gallery, type GalleryWork } from "../shared/show";
import { makeKey, sign } from "../shared/sign";

/** Signs photos for pictures that visitors may see */
let key: Promise<string> | null = null;
export async function signer(env: Env, ids: string[]) {
  key ??= makeKey(env.DROPBOX_SECRET ?? "");
  const k = await key,
    all = [...new Set(ids)];
  const signed = new Map(await Promise.all(all.map(async (id) => [id, await sign(k, id)] as const)));
  return (id: string) => signed.get(id);
}
export const imgKey = (env: Env) => (key ??= makeKey(env.DROPBOX_SECRET ?? ""));

interface Row {
  id: string;
  name: string;
  look: string;
  bg: string;
  works: string;
  updated_at: number;
}

const box = (v: unknown): Box => {
  if (!Array.isArray(v) || v.length !== 4 || v.some((n) => typeof n !== "number" || !(n >= 0 && n <= 1)))
    throw new Problem(400, "That request was not complete.");
  const [x, y, w, h] = v as Box;
  return [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)];
};

const gallery = (r: Row): Gallery => ({ id: r.id, name: r.name, look: r.look, bg: r.bg, works: JSON.parse(r.works), version: r.updated_at });
export async function list(env: Env) {
  const { results } = await env.DB.prepare("SELECT * FROM galleries ORDER BY created_at").all<Row>();
  return results.map(gallery);
}
/** Refuses when a gallery uses this photo; then it cannot be deleted */
export async function notUsed(env: Env, photo: string) {
  if ((await list(env)).some((g) => photosOf(g).includes(photo)))
    throw new Problem(409, "This photo is in a gallery, so it cannot be deleted. Take it out of the gallery first.");
}
/** Saves one gallery. `version` is what the editor started from; 0 makes a new one. */
export async function save(env: Env, id: string, b: Record<string, any>) {
  const name = String(b.name ?? "")
      .trim()
      .slice(0, 120),
    bg = String(b.bg ?? "drawn");
  if (!name) throw new Problem(400, "Give the gallery a name first.");
  if (
    !/^[\w-]{6,40}$/.test(id) ||
    !LOOKS.includes(b.look) ||
    !(BACKGROUNDS.includes(bg) || (bg.length < 160 && ownBg(bg))) ||
    !Array.isArray(b.works) ||
    b.works.length > 200
  )
    throw new Problem(400, "That request was not complete.");
  const works: GalleryWork[] = b.works.map((w: any) => {
    if (
      typeof w?.photo !== "string" ||
      w.photo.length > 90 ||
      typeof w.rev !== "string" ||
      !/^\w{0,64}$/.test(w.rev) ||
      typeof w.ar !== "number" ||
      !(w.ar > 0.01 && w.ar < 100) ||
      !Array.isArray(w.spots) ||
      w.spots.length > 12
    )
      throw new Problem(400, "That request was not complete.");
    return {
      photo: w.photo,
      rev: w.rev,
      ar: w.ar,
      name: String(w.name ?? "").slice(0, 160),
      title: String(w.title ?? "")
        .trim()
        .slice(0, 160),
      text: String(w.text ?? "")
        .trim()
        .slice(0, TEXT_MAX),
      spots: w.spots.map((s: any) => ({ b: box(s?.b), to: String(s?.to ?? "").slice(0, 40) })),
      ...(w.gone || !w.rev ? { gone: true } : {}),
    };
  });
  const old = Number(b.version) || 0,
    now = Math.max(Date.now(), old + 1);
  const r = old
    ? await env.DB.prepare("UPDATE galleries SET name = ?2, look = ?3, bg = ?4, works = ?5, updated_at = ?6 WHERE id = ?1 AND updated_at = ?7")
        .bind(id, name, b.look, bg, JSON.stringify(works), now, old)
        .run()
    : await env.DB.prepare("INSERT OR IGNORE INTO galleries VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)").bind(id, name, b.look, bg, JSON.stringify(works), now).run();
  if (!r.meta.changes) throw new Problem(409, "Someone else changed this gallery. Reload the page to see their version.");
  return { version: now };
}
export async function remove(env: Env, id: string) {
  await env.DB.prepare("DELETE FROM galleries WHERE id = ?1").bind(id).run();
}

/** Everything a visitor needs to see one gallery. */
export async function show(env: Env, id: string) {
  const r = await env.DB.prepare("SELECT * FROM galleries WHERE id = ?1").bind(id).first<Row>();
  if (!r) throw new Problem(404, "This gallery is no longer there.");
  const g = gallery(r),
    to = [...new Set(g.works.flatMap((w) => w.spots.map((s) => s.to)))];
  const { results } = await env.DB.prepare("SELECT * FROM galleries WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(to)).all<Row>(),
    behind = results.map(gallery);
  const k = await signer(env, [ownBg(g.bg)?.id ?? "", ...[g, ...behind].flatMap((x) => x.works.map((w) => w.photo))]);
  return buildShow(g, new Map(behind.map((b) => [b.id, b])), k);
}

// ---------------------------------------------------------------- Loodsloper
export const roomKey = (k: string) => {
  if (!/^[a-z0-9-]{3,40}-(main|reverse)$/.test(k)) throw new Problem(404, "This does not exist.");
  return k;
};
export async function rooms(env: Env) {
  const [r, o] = await env.DB.batch<any>([
    env.DB.prepare("SELECT * FROM painted"),
    env.DB.prepare("SELECT o.id, o.room, o.x, o.y, o.w, o.h, o.gallery, g.name FROM openings o JOIN galleries g ON g.id = o.gallery"),
  ]);
  const k = await signer(
    env,
    r.results.map((q: any) => q.photo),
  );
  return {
    painted: Object.fromEntries(
      r.results.map((q: any) => {
        const p = { id: q.photo, rev: q.rev, k: k(q.photo) };
        return [q.key, { src: photoSrc(p, "l"), small: photoSrc(p, "s"), photo: p.id, rev: p.rev, show: !!q.show }];
      }),
    ) as Record<string, { src: string; small: string; photo: string; rev: string; show: boolean }>,
    openings: o.results.map((q: any) => ({ id: q.id, room: q.room, b: [q.x, q.y, q.w, q.h] as Box, gallery: q.gallery, name: q.name })),
  };
}
export async function site(env: Env) {
  const r = await rooms(env);
  return {
    painted: Object.fromEntries(
      Object.entries(r.painted)
        .filter(([, p]) => p.show)
        .map(([k, p]) => [k, p.src]),
    ),
    openings: r.openings,
  };
}
export async function setOpenings(env: Env, key: string, value: unknown) {
  roomKey(key);
  if (!Array.isArray(value) || value.length > 30) throw new Problem(400, "That request was not complete.");
  const rows = value.map((o: any) => {
    const [x, y, w, h] = box(o?.b);
    return { id: newId(), x, y, w, h, g: String(o?.gallery ?? "") };
  });
  await env.DB.batch([
    env.DB.prepare("DELETE FROM openings WHERE room = ?1").bind(key),
    env.DB.prepare(
      "INSERT INTO openings SELECT value ->> 'id', ?1, value ->> 'x', value ->> 'y', value ->> 'w', value ->> 'h', value ->> 'g' FROM json_each(?2) WHERE value ->> 'g' IN (SELECT id FROM galleries)",
    ).bind(key, JSON.stringify(rows)),
  ]);
}

/** A room painted with a photo; its version comes from Dropbox, which also says whether the photo is there */
export async function paint(env: Env, key: string, b: Record<string, unknown>) {
  roomKey(key);
  if (typeof b.photo === "string") {
    const rev = await current(env, b.photo);
    await env.DB.prepare("INSERT OR REPLACE INTO painted VALUES (?1, ?2, ?3, 1)").bind(key, b.photo, rev).run();
  } else
    await env.DB.prepare("UPDATE painted SET show = ?2 WHERE key = ?1")
      .bind(key, b.show ? 1 : 0)
      .run();
}
