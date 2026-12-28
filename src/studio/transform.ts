// Moving, resizing and turning one layer. While that goes on the layer keeps its own pixels and is drawn
// through a placement: where the middle of its contents goes, how much bigger, how far turned.
// The pixels change only once, when the person is done, so shrinking and growing again loses nothing.

/** where the contents go: middle at x, y; scaled sx, sy; turned r radians */
export interface Place {
  x: number;
  y: number;
  sx: number;
  sy: number;
  r: number;
}
/** the part of the layer that has paint on it, in the layer's own pixels */
export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
}
/** what is being dragged: the whole layer, the turn handle, or a corner or edge (ix, iy say which) */
export interface Grip {
  kind: "move" | "turn" | "corner" | "side";
  ix: number;
  iy: number;
}
type Pt = number[];

const turnBy = (r: number, v: Pt): Pt => [Math.cos(r) * v[0] - Math.sin(r) * v[1], Math.sin(r) * v[0] + Math.cos(r) * v[1]];

/** the matrix for setTransform that draws the layer where it now goes */
export function matrix(p: Place, b: Box): [number, number, number, number, number, number] {
  const a = Math.cos(p.r) * p.sx,
    bb = Math.sin(p.r) * p.sx,
    c = -Math.sin(p.r) * p.sy,
    d = Math.cos(p.r) * p.sy;
  return [a, bb, c, d, p.x - (a * b.cx + c * b.cy), p.y - (bb * b.cx + d * b.cy)];
}
/** a point given relative to the middle of the box (in layer pixels), on the canvas */
export function at(p: Place, lx: number, ly: number): Pt {
  const v = turnBy(p.r, [lx * p.sx, ly * p.sy]);
  return [p.x + v[0], p.y + v[1]];
}
export const corners = (p: Place, b: Box): Pt[] =>
  [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => at(p, (i * b.w) / 2, (j * b.h) / 2));
/** the turn handle sits a little above the top edge; gap is in canvas pixels */
export function turnHandle(p: Place, b: Box, gap: number): { from: Pt; to: Pt } {
  const from = at(p, 0, (-b.h / 2) * Math.sign(p.sy || 1)),
    up = turnBy(p.r, [0, -gap]);
  return { from, to: [from[0] + up[0], from[1] + up[1]] };
}
const near = (q: Pt, c: Pt) => Math.hypot(q[0] - c[0], q[1] - c[1]);
function toSegment(q: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return near(q, [a[0] + t * dx, a[1] + t * dy]);
}
/** what lies under the pointer; reach and gap are in canvas pixels. Anywhere else moves the layer. */
export function gripAt(p: Place, b: Box, q: Pt, reach: number, gap: number): Grip {
  const c = corners(p, b),
    signs = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
  for (let i = 0; i < 4; i++) if (near(q, c[i]) <= reach) return { kind: "corner", ix: signs[i][0], iy: signs[i][1] };
  if (near(q, turnHandle(p, b, gap).to) <= reach) return { kind: "turn", ix: 0, iy: 0 };
  const sides = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  for (let i = 0; i < 4; i++) if (toSegment(q, c[i], c[(i + 1) % 4]) <= reach * 0.6) return { kind: "side", ix: sides[i][0], iy: sides[i][1] };
  return { kind: "move", ix: 0, iy: 0 };
}

/** the placement after dragging a grip from q0 to q. free: keep no proportions, turn without steps */
export function drag(p0: Place, b: Box, g: Grip, q0: Pt, q: Pt, free: boolean): Place {
  if (g.kind === "move") return { ...p0, x: p0.x + q[0] - q0[0], y: p0.y + q[1] - q0[1] };
  if (g.kind === "turn") {
    let r = p0.r + Math.atan2(q[1] - p0.y, q[0] - p0.x) - Math.atan2(q0[1] - p0.y, q0[0] - p0.x);
    if (free) r = Math.round(r / (Math.PI / 12)) * (Math.PI / 12);
    return { ...p0, r };
  }
  // the opposite corner or edge stays where it is
  const anchor = at(p0, (-g.ix * b.w) / 2, (-g.iy * b.h) / 2),
    d = turnBy(-p0.r, [q[0] - anchor[0], q[1] - anchor[1]]),
    least = 8 / Math.max(1, Math.min(b.w, b.h));
  let { sx, sy } = p0;
  if (g.kind === "corner" && !free) {
    const v: Pt = [g.ix * b.w * p0.sx, g.iy * b.h * p0.sy],
      f = Math.max(least / Math.min(p0.sx, p0.sy), (d[0] * v[0] + d[1] * v[1]) / (v[0] * v[0] + v[1] * v[1]));
    sx = p0.sx * f;
    sy = p0.sy * f;
  } else {
    if (g.ix) sx = Math.max(least, d[0] / (g.ix * b.w));
    if (g.iy) sy = Math.max(least, d[1] / (g.iy * b.h));
  }
  const m = turnBy(p0.r, [(g.ix * b.w * sx) / 2, (g.iy * b.h * sy) / 2]);
  return { ...p0, sx, sy, x: anchor[0] + m[0], y: anchor[1] + m[1] };
}

/** two fingers: they resize, turn and move the layer together, as on any tablet */
export function pinch(p0: Place, a0: Pt, b0: Pt, a: Pt, b: Pt): Place {
  const f = near(a, b) / (near(a0, b0) || 1),
    r = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(b0[1] - a0[1], b0[0] - a0[0]),
    m0: Pt = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2],
    m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    v = turnBy(r, [(p0.x - m0[0]) * f, (p0.y - m0[1]) * f]);
  return { x: m[0] + v[0], y: m[1] + v[1], sx: p0.sx * f, sy: p0.sy * f, r: p0.r + r };
}

/** the part of a canvas that has paint on it, or null when it is empty */
export function bounds(c: HTMLCanvasElement): Box | null {
  const { width: w, height: h } = c,
    d = c.getContext("2d")!.getImageData(0, 0, w, h).data;
  let x0 = w,
    y0 = h,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  if (x1 < 0) return null;
  return { cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
export const same = (a: Place, b: Place) => a.x === b.x && a.y === b.y && a.sx === b.sx && a.sy === b.sy && a.r === b.r;
/** whether a point on the canvas lies within the frame */
export function inside(p: Place, b: Box, q: Pt): boolean {
  const v = turnBy(-p.r, [q[0] - p.x, q[1] - p.y]);
  return Math.abs(v[0]) <= (b.w * Math.abs(p.sx)) / 2 && Math.abs(v[1]) <= (b.h * Math.abs(p.sy)) / 2;
}
/** the smallest upright box around a box (or nothing) and some points */
export function around(b: Box | null, pts: Pt[]): Box {
  const xs = pts.map((q) => q[0]),
    ys = pts.map((q) => q[1]);
  if (b) {
    xs.push(b.cx - b.w / 2, b.cx + b.w / 2);
    ys.push(b.cy - b.h / 2, b.cy + b.h / 2);
  }
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}
