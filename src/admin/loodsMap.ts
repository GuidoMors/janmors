// The map of the loods on the Loodsloper page: floors with rooms and stairs, a node for every place, and lines between them.
// This is the first version; what someone changes on the page is saved and used instead.
import type { T } from "../i18n";
import { VIEWS } from "../loodsloper/Loodsloper";
import { roomName } from "./roomNames";

/** "stairs" are the vertical ones: maps saved before there were others say just that */
export type Kind = "room" | "stairs" | "stairs-h" | "stairs-d" | "void" | "out" | "label";
export interface Rect {
  /** x, y, width, height, in the units of the floor */
  r: number[];
  label: string;
  kind: Kind;
  /** where the label sits: top left, or bottom right */
  at?: "br";
  /** diagonal stairs that go down to the left instead of to the right */
  flip?: boolean;
}
export interface Floor {
  id: string;
  name: string;
  /** the part of the drawing this floor shows: x, y, width, height */
  vb: number[];
  rooms: Rect[];
}
export interface Spot {
  f: string;
  x: number;
  y: number;
}
export interface LoodsMap {
  floors: Floor[];
  nodes: Record<string, Spot>;
  edges: [string, string][];
  names: Record<string, string>;
}

export const KINDS: Kind[] = ["room", "stairs", "stairs-h", "stairs-d", "void", "out", "label"];

/** every place in the Loodsloper, without -main or -reverse */
export const PLACES = [...new Set(Object.keys(VIEWS).map((k) => k.replace(/-(main|reverse)$/, "")))];

/** the lines of the first version: where you can walk from one place to the next */
function walkEdges() {
  const seen = new Set<string>(),
    out: [string, string][] = [];
  for (const [view, zones] of Object.entries(VIEWS)) {
    const a = view.replace(/-(main|reverse)$/, "");
    for (const z of zones as unknown as { to: string }[]) {
      const b = z.to.replace(/-(main|reverse)$/, "");
      const k = [a, b].sort().join(" ");
      if (a === b || seen.has(k)) continue;
      seen.add(k);
      out.push([a, b]);
    }
  }
  return out;
}

const FIRST: Omit<LoodsMap, "edges" | "names"> = {
  floors: [
    {
      id: "g",
      name: "Ground floor",
      vb: [40, 55, 720, 375],
      rooms: [
        { r: [150, 352, 230, 72], label: "Tuin", kind: "out" },
        { r: [65, 65, 545, 280], label: "De loods", kind: "room", at: "br" },
        { r: [65, 65, 150, 175], label: "Zwarte deuren", kind: "room" },
        { r: [510, 68, 228, 167], label: "Huis Jan", kind: "room" },
        { r: [233, 150, 24, 95], label: "", kind: "stairs" },
        { r: [300, 150, 24, 95], label: "", kind: "stairs" },
      ],
    },
    {
      id: "f",
      name: "First floor",
      vb: [40, 565, 570, 425],
      rooms: [
        { r: [60, 578, 95, 397], label: "", kind: "room" },
        { r: [60, 578, 180, 94], label: "Boven links", kind: "room" },
        { r: [60, 862, 250, 113], label: "Het plein", kind: "room" },
        { r: [275, 702, 180, 146], label: "Rondom de vide", kind: "room", at: "br" },
        { r: [318, 722, 112, 86], label: "Vide", kind: "void" },
        { r: [400, 590, 177, 125], label: "Keuken Jan · Flonder", kind: "room" },
        { r: [200, 795, 35, 70], label: "", kind: "stairs" },
        { r: [320, 760, 22, 46], label: "", kind: "stairs" },
        { r: [396, 848, 26, 46], label: "", kind: "stairs" },
      ],
    },
    {
      id: "a",
      name: "The crow",
      vb: [-140, 1060, 500, 215],
      rooms: [
        { r: [60, 1078, 95, 94], label: "De kraai", kind: "room" },
        { r: [108, 1165, 37, 85], label: "", kind: "stairs" },
      ],
    },
  ],
  nodes: {
    begin: { f: "g", x: 266, y: 400 },
    "door-loods": { f: "g", x: 266, y: 345 },
    entrance: { f: "g", x: 262, y: 306 },
    "door-gilles": { f: "g", x: 195, y: 292 },
    recycle: { f: "g", x: 112, y: 292 },
    "entrance-further": { f: "g", x: 287, y: 270 },
    "stairs-house-bottom": { f: "g", x: 245, y: 232 },
    "stairs-house-middle": { f: "g", x: 245, y: 180 },
    "stairs-entrance-bottom": { f: "g", x: 312, y: 232 },
    "stairs-entrance-middle": { f: "g", x: 312, y: 180 },
    "black-doors": { f: "g", x: 222, y: 122 },
    "black-doors-inside": { f: "g", x: 150, y: 140 },
    "door-vamir": { f: "g", x: 278, y: 92 },
    tools: { f: "g", x: 392, y: 92 },
    "middle-start": { f: "g", x: 370, y: 160 },
    "middle-middle": { f: "g", x: 432, y: 215 },
    "middle-further": { f: "g", x: 470, y: 272 },
    "hallway-jan": { f: "g", x: 500, y: 205 },
    "door-jan": { f: "g", x: 562, y: 168 },
    "door-magazine": { f: "g", x: 652, y: 118 },
    "stove-start": { f: "g", x: 522, y: 296 },
    "stove-left": { f: "g", x: 480, y: 325 },
    "stove-middle": { f: "g", x: 548, y: 326 },
    "stove-right": { f: "g", x: 588, y: 296 },
    "stairs-house-top": { f: "f", x: 217, y: 832 },
    "house-further": { f: "f", x: 228, y: 905 },
    "square-left-1": { f: "f", x: 86, y: 905 },
    "square-right-1": { f: "f", x: 130, y: 905 },
    "square-left-2": { f: "f", x: 86, y: 805 },
    "square-right-2": { f: "f", x: 130, y: 805 },
    "square-left-3": { f: "f", x: 86, y: 705 },
    "square-right-3": { f: "f", x: 130, y: 705 },
    "square-to-up": { f: "f", x: 180, y: 622 },
    "up-left-further": { f: "f", x: 222, y: 640 },
    "up-left": { f: "f", x: 296, y: 722 },
    "stairs-entrance-top": { f: "f", x: 298, y: 782 },
    "up-right": { f: "f", x: 302, y: 832 },
    "up-split-left": { f: "f", x: 382, y: 835 },
    "up-split-right": { f: "f", x: 440, y: 795 },
    "jan-kitchen-start": { f: "f", x: 462, y: 702 },
    "jan-kitchen-further": { f: "f", x: 508, y: 662 },
    altar: { f: "f", x: 552, y: 690 },
    "flonder-left": { f: "f", x: 455, y: 626 },
    "flonder-left-further": { f: "f", x: 418, y: 612 },
    "flonder-right": { f: "f", x: 528, y: 618 },
    "flonder-right-further": { f: "f", x: 560, y: 604 },
    "stairs-kraai-middle": { f: "a", x: 126, y: 1226 },
    "stairs-kraai-top": { f: "a", x: 126, y: 1180 },
    "kraai-entrance": { f: "a", x: 92, y: 1140 },
    "kraai-corner": { f: "a", x: 136, y: 1098 },
    "kraai-left": { f: "a", x: 84, y: 1100 },
  },
};

/** Diagonal stairs in a box of w by h: the outline from corner to corner, and the lines of the steps across it */
export function diagonal(w: number, h: number, flip = false) {
  const L = Math.hypot(w, h),
    half = Math.min(w, h) * 0.2, // half the width of the stairs
    inset = half * Math.max(w / h, h / w), // so the ends stay inside the box
    n = Math.max(2, Math.round((L - 2 * inset) / 7));
  const at = (along: number, side: number) => {
    const x = (along * w - side * h) / L,
      y = (along * h + side * w) / L;
    return `${(flip ? w - x : x).toFixed(1)} ${y.toFixed(1)}`;
  };
  const line = (along: number) => `M${at(along, -half)}L${at(along, half)}`;
  return {
    outline: `M${at(inset, -half)}L${at(L - inset, -half)}L${at(L - inset, half)}L${at(inset, half)}Z`,
    steps: Array.from({ length: n - 1 }, (_, i) => line(inset + ((L - 2 * inset) * (i + 1)) / n)).join(""),
  };
}

/** the saved map, filled in with the first version where it says nothing */
export function mapFrom(saved: Partial<LoodsMap> | null): LoodsMap {
  const floors = saved?.floors?.length ? saved.floors : FIRST.floors;
  const nodes: Record<string, Spot> = { ...FIRST.nodes, ...saved?.nodes };
  // a place that is new, or whose floor is gone, starts in the middle of the first floor
  for (const p of PLACES) {
    if (floors.some((f) => f.id === nodes[p]?.f)) continue;
    const vb = floors[0].vb;
    nodes[p] = { f: floors[0].id, x: Math.round(vb[0] + vb[2] / 2), y: Math.round(vb[1] + vb[3] / 2) };
  }
  return { floors, nodes, edges: saved?.edges ?? walkEdges(), names: saved?.names ?? {} };
}

export const placeName = (map: LoodsMap, id: string, t: T) => map.names[id] || roomName(id + "-main", t);
