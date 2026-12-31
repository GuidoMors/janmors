// Small parts of the site, without a server or a browser. Each TypeScript file is bundled with esbuild and loaded here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const load = async (file) => {
  const r = await build({
    entryPoints: [fileURLToPath(new URL(`../${file}`, import.meta.url))],
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
    jsx: "automatic",
    loader: { ".css": "empty", ".webp": "empty", ".woff2": "empty" },
    logLevel: "silent",
  });
  return import("data:text/javascript;base64," + Buffer.from(r.outputFiles[0].text).toString("base64"));
};
const sha = (s) => createHash("sha256").update(s).digest("hex");

test("signatures: the same in the browser and on the server, and different for each photo", async () => {
  const { makeKey, sign } = await load("shared/sign.ts");
  const key = await makeKey("secret");
  assert.equal(key, sha("janmors-img:secret"));
  assert.equal(await sign(key, "abc"), sha(`${key}:abc`).slice(0, 20));
  assert.match(await sign(key, "abc"), /^[0-9a-f]{20}$/);
  assert.notEqual(await sign(key, "abc"), await sign(key, "abd"));
  assert.notEqual(await sign(await makeKey("other"), "abc"), await sign(key, "abc"), "another secret, other signatures");
});

test("a gallery becomes what a look draws", async () => {
  const { buildShow, ownBg, bgOf, photoSrc } = await load("shared/show.ts");
  assert.equal(photoSrc({ id: "a", rev: "r1", k: "kk" }, "m"), "/img/a/r1/m.jpg?k=kk");
  assert.deepEqual(ownBg(bgOf({ id: "a-b_c", rev: "0f1" })), { id: "a-b_c", rev: "0f1" });
  assert.equal(ownBg("photo-a"), null, "a background photo needs its version");
  assert.equal(ownBg("garden"), null);
  const work = (photo, rest = {}) => ({ photo, rev: "r" + photo, ar: 1.5, name: "file " + photo, title: "", spots: [], ...rest });
  const behind = { name: "Behind", works: [work("gone1", { gone: true }), work("b2")] };
  const g = {
    id: "g",
    name: "G",
    look: "line",
    bg: bgOf({ id: "bgp", rev: "rb" }),
    version: 1,
    works: [
      work("a", {
        title: "Own title",
        text: "Own text",
        spots: [
          { b: [0, 0, 0.5, 0.5], to: "behind" },
          { b: [0, 0, 1, 1], to: "nowhere" },
        ],
      }),
      work("b"),
      work("c", { gone: true }),
      work("d", { rev: "" }),
      work("unsigned"),
    ],
  };
  const key = (id) => (id === "unsigned" ? undefined : "k" + id);
  const s = buildShow(g, new Map([["behind", behind]]), key);
  assert.equal(s.bg, "own");
  assert.equal(s.bgSrc, "/img/bgp/rb/l.jpg?k=kbgp");
  assert.deepEqual(
    s.works.map((w) => [w.k, w.t, w.ar]),
    [
      ["a", "Own title", 1.5],
      ["b", "file b", 1.5],
    ],
    "gone, without a version, or unsigned: left out; no title: the file name",
  );
  assert.deepEqual(
    s.works.map((w) => w.text),
    ["Own text", ""],
    "galleries saved before there were texts have none",
  );
  assert.equal(s.works[0].src, "/img/a/ra/l.jpg?k=ka");
  assert.deepEqual(
    s.works[0].spots.map((x) => [x.to, x.t, x.cover.k]),
    [["behind", "Behind", "b2"]],
    "the cover is the first work that can be shown; a spot to a gallery that is gone goes",
  );
  // the editor does not know the background photo: then the background is the drawn one
  assert.equal(buildShow({ ...g, bg: bgOf({ id: "unsigned", rev: "x" }) }, new Map(), key).bg, "drawn");
  assert.equal(buildShow({ ...g, bg: "evening" }, new Map(), key).bg, "evening");
  assert.equal(buildShow({ ...g, bg: "nonsense" }, new Map(), key).bg, "drawn");
});

test("the list of photos on the device follows the changes in Dropbox", async () => {
  const { Library } = await load("src/admin/library.ts");
  const { makeKey, sign } = await load("shared/sign.ts");
  const key = await makeKey("secret");
  // a stand-in for the site: each call takes the next answer
  let answers = [];
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(decodeURIComponent(String(url)));
    const a = answers.shift();
    if (!a) throw new Error("not expected: " + url);
    return new Response(JSON.stringify(a.body ?? a), { status: a.status ?? 200, headers: { "Content-Type": "application/json" } });
  };
  const file = (id, p, m, r = "r" + id) => ({ t: "f", id, p, r, m });
  const lib = new Library();
  await lib.start("Test Box", key);
  answers = [
    {
      entries: [
        { t: "d", p: "/Paintings" },
        { t: "d", p: "/paintings/Binnen" },
        file("a", "/Paintings/sea.jpg", "2026-01-01"),
        file("b", "/Paintings/Binnen/face.png", "2026-03-01"),
      ],
      cursor: "c1",
      more: true,
    },
    { entries: [file("c", "/top.v2.jpg", "2026-02-01")], cursor: "c2", more: false },
  ];
  let pages = 0;
  const first = await lib.sync(() => pages++);
  assert.equal(pages, 1, "a long first list shows what it has while the rest comes");
  assert.deepEqual(asked, ["/api/photos/changes?cursor=", "/api/photos/changes?cursor=c1"]);
  assert.equal(first.gone.size + first.renewed.size, 0, "a list read for the first time has nothing to compare with");
  let { photos, folders } = lib.list();
  assert.deepEqual(
    photos.map((p) => [p.id, p.title, p.folder, p.name]),
    [
      ["b", "face", "/paintings/binnen", "face.png"],
      ["c", "top.v2", "", "top.v2.jpg"],
      ["a", "sea", "/paintings", "sea.jpg"],
    ],
    "newest first; the title is the file name without its extension",
  );
  assert.equal(photos[0].k, await sign(key, "b"));
  assert.deepEqual(folders, [
    { id: "/paintings", path: "/Paintings" },
    { id: "/paintings/binnen", path: "/Paintings/Binnen" },
  ]);

  // moved, renamed, changed, deleted
  answers = [
    {
      entries: [
        { t: "x", p: "/paintings/sea.jpg" },
        file("a", "/Other/sea.jpg", "2026-01-01"),
        { t: "x", p: "/top.v2.jpg" },
        file("b", "/Paintings/Binnen/face.png", "2026-04-01", "rb2"),
        { t: "x", p: "/paintings" },
      ],
      cursor: "c3",
      more: false,
    },
  ];
  const second = await lib.sync();
  assert.ok(second.any);
  assert.deepEqual([...second.gone].sort(), ["b", "c"], "a folder that went takes the photos inside along, even one that just changed");
  assert.deepEqual([...second.renewed.keys()], []);
  ({ photos, folders } = lib.list());
  assert.deepEqual(
    photos.map((p) => [p.id, p.folder]),
    [["a", "/other"]],
  );
  assert.deepEqual(folders, []);

  answers = [{ entries: [{ t: "x", p: "/other/sea.jpg" }, file("a", "/Other/Sea at night.jpg", "2026-05-01")], cursor: "c4", more: false }];
  const third = await lib.sync();
  assert.equal(third.renewed.get("a").title, "Sea at night", "a new name counts as a change, for galleries that show it");
  assert.equal(third.gone.size, 0);

  answers = [{ entries: [], cursor: "c4", more: false }];
  assert.equal((await lib.sync()).any, false, "nothing new");

  // Dropbox wants to start over: the list is read again from the start
  answers = [
    { status: 409, body: { error: "reset" } },
    { entries: [file("z", "/z.jpg", "2026-06-01")], cursor: "n1", more: false },
  ];
  asked.length = 0;
  await lib.sync();
  assert.deepEqual(asked, ["/api/photos/changes?cursor=c4", "/api/photos/changes?cursor="]);
  assert.deepEqual(
    lib.list().photos.map((p) => p.id),
    ["z"],
  );

  // two rounds at once wait for each other
  answers = [
    { entries: [file("y", "/y.jpg", "2026-07-01")], cursor: "n2", more: false },
    { entries: [], cursor: "n2", more: false },
  ];
  const [x, y] = await Promise.all([lib.sync(), lib.sync()]);
  assert.ok(x.any && !y.any);

  // other errors come through
  answers = [{ status: 503, body: { error: "Dropbox is not connected yet." } }];
  await assert.rejects(lib.sync(), /Dropbox is not connected yet/);
});

test("moving and resizing a layer", async () => {
  const tf = await load("src/studio/transform.ts");
  const box = { cx: 50, cy: 40, w: 100, h: 80 },
    p = { x: 50, y: 40, sx: 1, sy: 1, r: 0 };
  assert.ok(tf.same(p, { ...p }) && !tf.same(p, { ...p, r: 1 }));
  assert.ok(tf.inside(p, box, [99, 79]) && !tf.inside(p, box, [101, 40]));
  assert.ok(tf.inside({ ...p, r: Math.PI / 2 }, box, [50, 89]) && !tf.inside({ ...p, r: Math.PI / 2 }, box, [99, 40]), "a turned frame");
  assert.deepEqual(
    tf.around(box, [
      [-20, 10],
      [40, 100],
    ]),
    { cx: 40, cy: 50, w: 120, h: 100 },
  );
  assert.deepEqual(
    tf.around(null, [
      [0, 0],
      [10, 20],
    ]),
    { cx: 5, cy: 10, w: 10, h: 20 },
  );
  assert.deepEqual(tf.matrix(p, box), [1, 0, -0, 1, 0, 0]);
  assert.deepEqual(tf.corners(p, box), [
    [0, 0],
    [100, 0],
    [100, 80],
    [0, 80],
  ]);
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  // dragging the middle moves it
  const moved = tf.drag(p, box, { kind: "move", ix: 0, iy: 0 }, [10, 10], [30, 5], false);
  assert.deepEqual([moved.x, moved.y, moved.sx], [70, 35, 1]);
  // the bottom right corner: the top left stays, and the proportions stay
  const big = tf.drag(p, box, { kind: "corner", ix: 1, iy: 1 }, [100, 80], [200, 160], false);
  close(big.sx, 2);
  close(big.sy, 2);
  close(tf.corners(big, box)[0][0], 0);
  close(tf.corners(big, box)[0][1], 0);
  // free: only the side that is dragged
  const wide = tf.drag(p, box, { kind: "side", ix: 1, iy: 0 }, [100, 40], [150, 90], true);
  close(wide.sx, 1.5);
  close(wide.sy, 1);
  // turning goes in steps of 15 degrees with Shift
  const turned = tf.drag(p, box, { kind: "turn", ix: 0, iy: 0 }, [150, 40], [50 + 100 * Math.cos(0.3), 40 + 100 * Math.sin(0.3)], true);
  close(turned.r, Math.PI / 12);
  // never smaller than a few pixels
  const tiny = tf.drag(p, box, { kind: "corner", ix: 1, iy: 1 }, [100, 80], [-500, -500], false);
  assert.ok(tiny.sx > 0 && tiny.sx * box.w >= 7.9);
  // two fingers twice as far apart: twice as big, around the middle between them
  const pin = tf.pinch(p, [40, 40], [60, 40], [30, 40], [70, 40]);
  close(pin.sx, 2);
  close(pin.x, 50);
  // what is under the pointer
  assert.equal(tf.gripAt(p, box, [1, 1], 10, 30).kind, "corner");
  assert.equal(tf.gripAt(p, box, [50, 0], 10, 30).kind, "side");
  assert.equal(tf.gripAt(p, box, [50, -30], 10, 30).kind, "turn");
  assert.equal(tf.gripAt(p, box, [50, 40], 10, 30).kind, "move");
});

test("the map of the loods: the first version fills in what was not saved", async () => {
  // the walkthrough it takes its places from looks at the address when it loads
  Object.assign(globalThis, { location: { pathname: "/", search: "" }, history: { state: null }, addEventListener() {}, removeEventListener() {} });
  const { mapFrom, placeName, PLACES, KINDS } = await load("src/admin/loodsMap.ts");
  const { translator } = await load("src/i18n.ts");
  const first = mapFrom(null);
  assert.ok(first.floors.length >= 3);
  assert.ok(PLACES.length > 20);
  for (const p of PLACES)
    assert.ok(
      first.floors.some((f) => f.id === first.nodes[p]?.f),
      `${p} has a spot on a floor`,
    );
  for (const [a, b] of first.edges) assert.ok(PLACES.includes(a) && PLACES.includes(b), `${a} to ${b}`);
  for (const f of first.floors) for (const r of f.rooms) assert.ok(KINDS.includes(r.kind) && r.r.length === 4);
  // a saved map with one floor: places on floors that are gone go to the middle of the first floor
  const one = { id: "only", name: "Only", vb: [0, 0, 100, 50], rooms: [] };
  const m = mapFrom({ floors: [one], nodes: { [PLACES[0]]: { f: "only", x: 5, y: 6 } }, edges: [], names: { [PLACES[0]]: "My spot" } });
  assert.deepEqual(m.nodes[PLACES[0]], { f: "only", x: 5, y: 6 });
  assert.deepEqual(m.nodes[PLACES[1]], { f: "only", x: 50, y: 25 });
  assert.deepEqual(m.edges, []);
  assert.equal(placeName(m, PLACES[0], translator("nl")), "My spot");
  assert.ok(placeName(m, PLACES[1], translator("nl")).length > 0, "without a name: the name of the room");
});

test("texts: Dutch by default, English as written, names filled in", async () => {
  const { translator } = await load("src/i18n.ts");
  const nl = translator("nl"),
    en = translator("en");
  assert.equal(nl("Cancel"), "Annuleren");
  assert.equal(en("Cancel"), "Cancel");
  assert.equal(nl("No such text here"), "No such text here", "a text without Dutch stays English");
  assert.equal(en("Hello {name}, {n} times", { name: "Jan", n: 3 }), "Hello Jan, 3 times");
  assert.equal(en("{gone}", {}), "");
});

test("dragging near the edge of the folders scrolls them", async () => {
  const { edgeScroller } = await load("src/admin/edgeScroll.ts");
  const frames = [];
  globalThis.requestAnimationFrame = (f) => frames.push(f);
  globalThis.cancelAnimationFrame = () => (frames.length = 0);
  globalThis.innerHeight = 800;
  let page = 0;
  globalThis.window = { setTimeout, scrollBy: (_, y) => (page += y) };
  const list = { scrollTop: 300, scrollHeight: 2000, clientHeight: 600, getBoundingClientRect: () => ({ top: 100, bottom: 700 }) };
  const over = edgeScroller();
  const run = (n) => {
    for (let i = 0; i < n && frames.length; i++) frames.shift()();
  };
  over({ clientY: 110, currentTarget: list });
  run(3);
  assert.ok(list.scrollTop < 300, "near the top: up");
  const top = list.scrollTop;
  over({ clientY: 690, currentTarget: list });
  run(3);
  assert.ok(list.scrollTop > top, "near the bottom: down");
  const mid = list.scrollTop;
  over({ clientY: 400, currentTarget: list });
  run(3);
  assert.equal(list.scrollTop, mid, "in the middle: still");
  // a list that does not scroll itself (a phone): the page scrolls
  const flat = { scrollTop: 0, scrollHeight: 600, clientHeight: 600, getBoundingClientRect: () => ({ top: -200, bottom: 1400 }) };
  const over2 = edgeScroller();
  over2({ clientY: 790, currentTarget: flat });
  run(2);
  assert.ok(page > 0);
});

test("a picture that fails is tried again with its signature, and the galleries hear when it is back", async () => {
  const { retryPictures } = await load("src/retry.ts");
  const on = {},
    waits = [],
    heard = [];
  globalThis.HTMLImageElement = class {
    isConnected = true;
    #src = "";
    get src() {
      return new URL(this.#src, location.href).href;
    }
    set src(v) {
      this.#src = v;
    }
  };
  globalThis.location = { href: "https://site.example/beheer" };
  globalThis.document = { addEventListener: (k, f) => (on[k] = f) };
  globalThis.window = { addEventListener() {}, setTimeout: (f) => waits.push(f), dispatchEvent: (e) => heard.push(e.detail) };
  retryPictures();
  const m = new HTMLImageElement();
  m.src = "/img/a/r1/s.jpg?k=abc";
  for (let i = 0; i < 2; i++) {
    on.error({ target: m });
    waits.shift()();
    assert.match(m.src, /^https:\/\/site\.example\/img\/a\/r1\/s\.jpg\?k=abc&try=\d+$/);
  }
  on.load({ target: m });
  assert.equal(heard.length, 1);
  assert.equal(heard[0].from, "/img/a/r1/s.jpg?k=abc", "the address the gallery knows");
  assert.match(heard[0].to, /^\/img\/a\/r1\/s\.jpg\?k=abc&try=\d+$/);
});

test("diagonal stairs stay inside their box, whatever its shape", async () => {
  Object.assign(globalThis, { location: { pathname: "/", search: "" }, history: { state: null }, addEventListener() {}, removeEventListener() {} });
  const { diagonal } = await load("src/admin/loodsMap.ts");
  const points = (d) => [...d.matchAll(/[ML](\S+) ([^MLZ]+)/g)].map((m) => [+m[1], +m[2]]);
  for (const [w, h] of [
    [80, 80],
    [200, 30],
    [6, 90],
    [6, 6],
  ])
    for (const flip of [false, true]) {
      const d = diagonal(w, h, flip),
        all = points(d.outline + d.steps);
      assert.ok(all.length >= 6);
      for (const [x, y] of all) assert.ok(x >= -0.1 && x <= w + 0.1 && y >= -0.1 && y <= h + 0.1, `${w} by ${h}: ${x}, ${y}`);
    }
  const right = points(diagonal(80, 40).outline),
    left = points(diagonal(80, 40, true).outline);
  right.forEach(([x, y], i) => assert.ok(Math.abs(80 - x - left[i][0]) < 0.11 && y === left[i][1], "mirrored"));
});
