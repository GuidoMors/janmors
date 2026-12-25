// The map of the loods: floors, rooms, a spot for every place and the lines between them. Saved whole, as one row.
import { Problem, type Env } from "./env";

const bad = () => new Problem(400, "That request was not complete.");
const text = (v: unknown, max: number) => {
  if (typeof v !== "string") throw bad();
  return v.trim().slice(0, max);
};
const num = (v: unknown) => {
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 100000) throw bad();
  return Math.round(v * 10) / 10;
};
const nums = (v: unknown, n: number) => {
  if (!Array.isArray(v) || v.length !== n) throw bad();
  return v.map(num);
};
const KEY = /^[a-z0-9-]{1,60}$/;
const KINDS = ["room", "stairs", "stairs-h", "stairs-d", "void", "out", "label"];

/** keeps only what the page draws, so nothing else can be stored */
function clean(m: any) {
  if (!m || typeof m !== "object" || !Array.isArray(m.floors) || !m.floors.length || m.floors.length > 8) throw bad();
  const floors = m.floors.map((f: any) => {
    if (!f || !Array.isArray(f.rooms) || f.rooms.length > 120) throw bad();
    const vb = nums(f.vb, 4);
    if (vb[2] <= 0 || vb[3] <= 0) throw bad();
    return {
      id: text(f.id, 20),
      name: text(f.name, 60),
      vb,
      rooms: f.rooms.map((r: any) => {
        if (!KINDS.includes(r?.kind)) throw bad();
        return {
          r: nums(r.r, 4),
          label: text(r.label ?? "", 60),
          kind: r.kind,
          ...(r.at === "br" ? { at: "br" } : {}),
          ...(r.flip === true ? { flip: true } : {}),
        };
      }),
    };
  });
  const ids = new Set(floors.map((f: any) => f.id));
  if (ids.size !== floors.length || ids.has("")) throw bad();
  const entries = (o: unknown) => {
    if (!o || typeof o !== "object" || Array.isArray(o)) throw bad();
    const e = Object.entries(o);
    if (e.length > 400 || e.some(([k]) => !KEY.test(k))) throw bad();
    return e;
  };
  const nodes = Object.fromEntries(
    entries(m.nodes).map(([k, s]: [string, any]) => {
      if (!ids.has(s?.f)) throw bad();
      return [k, { f: s.f, x: num(s.x), y: num(s.y) }];
    }),
  );
  if (!Array.isArray(m.edges) || m.edges.length > 1500) throw bad();
  const edges = m.edges.map((e: any) => {
    if (!Array.isArray(e) || e.length !== 2 || !e.every((k) => typeof k === "string" && KEY.test(k))) throw bad();
    return [e[0], e[1]];
  });
  const names = Object.fromEntries(entries(m.names).flatMap(([k, v]) => (text(v, 80) ? [[k, text(v, 80)]] : [])));
  return { floors, nodes, edges, names };
}

export async function get(env: Env) {
  const row = await env.DB.prepare("SELECT data, version FROM loods_map WHERE one = 1").first<{ data: string; version: number }>();
  return row ? { map: JSON.parse(row.data), version: row.version } : { map: null, version: 0 };
}

/** `version` is the one the page started from: when someone else saved in between, nothing is overwritten */
export async function save(env: Env, m: unknown, version: unknown) {
  const data = JSON.stringify(clean(m));
  if (data.length > 200_000) throw bad();
  const next = Date.now();
  const r = await env.DB.prepare(
    "INSERT INTO loods_map VALUES (1, ?1, ?2) ON CONFLICT (one) DO UPDATE SET data = ?1, version = ?2 WHERE loods_map.version = ?3",
  )
    .bind(data, next, typeof version === "number" ? version : -1)
    .run();
  if (!r.meta.changes) throw new Problem(409, "Someone else changed the map in the meantime. Reload the page to see it.");
  return { version: next };
}
