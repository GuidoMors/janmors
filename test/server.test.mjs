import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import { fakeDropbox, tinyJpeg } from "./fake-dropbox.mjs";
import { ADMIN, startSite, visitor } from "./site.mjs";

let box, site, admin, user, guest;
// what a browser does (src/admin/library.ts): keep the list, and ask only for what changed since the cursor
const lists = new Map();
const listAll = async (who = admin) => {
  const s = lists.get(who) ?? { cursor: "", files: new Map(), folders: new Map() };
  lists.set(who, s);
  for (;;) {
    const r = await who.get(`/api/photos/changes?cursor=${encodeURIComponent(s.cursor)}`);
    if (r.status === 409 && r.data.error === "reset") {
      s.cursor = "";
      continue;
    }
    assert.equal(r.status, 200, JSON.stringify(r.data));
    if (!s.cursor) [s.files, s.folders].forEach((m) => m.clear());
    for (const e of r.data.entries) {
      if (e.t === "x") for (const m of [s.files, s.folders]) for (const k of [...m.keys()]) if (k === e.p || k.startsWith(e.p + "/")) m.delete(k);
      if (e.t === "d") s.folders.set(e.p.toLowerCase(), e.p);
      if (e.t === "f") s.files.set(e.p.toLowerCase(), e);
    }
    s.cursor = r.data.cursor;
    s.last = r.data.entries;
    if (!r.data.more) break;
  }
  return {
    photos: [...s.files.values()].map((f) => {
      const low = f.p.toLowerCase(),
        name = f.p.split("/").pop();
      return { id: f.id, rev: f.r, name, title: name.replace(/\.\w+$/, ""), folder: low.slice(0, low.lastIndexOf("/")) };
    }),
    folders: [...s.folders].map(([id, path]) => ({ id, path })).sort((a, b) => (a.id < b.id ? -1 : 1)),
    last: s.last,
  };
};
const byTitle = async (t) => (await listAll()).photos.find((p) => p.title === t);
const file = async (id) => (await listAll()).photos.find((p) => p.id === id);
const signed = async (p, size = "s") => {
  const key = (await admin.get("/api/me")).data.key,
    k = createHash("sha256").update(`${key}:${p.id}`).digest("hex").slice(0, 20);
  return `/img/${p.id}/${p.rev}/${size}.jpg?k=${k}`;
};

before(async () => {
  box = await fakeDropbox({ picture: async (f) => (f.name.includes("broken") ? null : tinyJpeg(f.name.includes("wide") ? 480 : 240, 320)) });
  box.put("/Paintings/wide sea.jpg");
  box.put("/Paintings/face.png");
  box.put("/top.jpg");
  box.put("/notes.txt");
  box.put("/broken.jpg");
  box.folder("/Empty");
  for (let i = 0; i < 60; i++) box.put(`/Many/${i}.jpg`);
  site = await startSite(box.url);
  [admin, user, guest] = [visitor(site.url), visitor(site.url), visitor(site.url)];
});
after(async () => {
  await site?.stop();
  box?.close();
});

test("logging in", async () => {
  assert.equal((await admin.get("/api/me")).data.user, null);
  assert.equal((await admin.post("/api/login", { email: ADMIN.email, password: "wrong password" })).status, 401);
  assert.equal((await admin.post("/api/login", { email: "nobody@example.nl", password: "wrong password" })).status, 401);
  assert.equal((await admin.post("/api/login", { email: ADMIN.email, password: ADMIN.password }, { Origin: "https://evil.example" })).status, 403);
  const r = await admin.post("/api/login", { email: ADMIN.email.toUpperCase(), password: ADMIN.password });
  assert.equal(r.data.user.role, "admin");
  assert.equal(r.data.user.name, ADMIN.name);
  assert.equal(r.data.user.lang, "nl");
  assert.match(r.headers.getSetCookie()[0], /HttpOnly.*SameSite=Lax/i);
  assert.equal((await admin.patch("/api/me", { lang: "en", name: "Ad" })).data.user.lang, "en");
});

test("an admin makes a user account", async () => {
  const u = { name: "Sam", email: "sam@example.nl", password: "another password", role: "user" };
  assert.equal((await admin.post("/api/users", { ...u, password: "short" })).status, 400);
  assert.equal((await admin.post("/api/users", u)).status, 200);
  assert.equal((await admin.post("/api/users", { ...u, email: "SAM@example.nl" })).status, 409);
  assert.equal((await user.post("/api/login", { email: u.email, password: u.password })).data.user.role, "user");
});

test("connecting Dropbox and reading the photos", async () => {
  assert.equal((await admin.get("/api/photos/changes")).status, 503);
  const start = await admin.get("/api/dropbox/connect"),
    back = (await fetch(start.location, { redirect: "manual" })).headers.get("location").replace(site.url, "");
  assert.match(back, /^\/api\/dropbox\/callback\?code=good&state=/);
  assert.equal((await visitor(site.url).get(back)).status, 401);
  assert.equal((await admin.get("/api/dropbox/callback?code=good&state=other")).location, "/admin/settings?dropbox=no");
  const again = await admin.get("/api/dropbox/connect"),
    q = new URL(again.location).searchParams;
  assert.equal(q.get("token_access_type"), "offline");
  assert.equal(q.get("redirect_uri"), `${site.url}/api/dropbox/callback`);
  assert.equal((await admin.get(`/api/dropbox/callback?code=good&state=${q.get("state")}`)).location, "/admin/photos");
  assert.deepEqual((({ connected, account }) => ({ connected, account }))((await admin.get("/api/dropbox")).data), { connected: true, account: "Test Box" });
  const { photos, folders } = await listAll(user);
  assert.equal(photos.length, 64, "every photo, and no other files");
  assert.deepEqual(
    folders.map((f) => f.path),
    ["/Empty", "/Many", "/Paintings"],
  );
  assert.deepEqual((await listAll(user)).last, [], "nothing new, so nothing comes");
  const sea = photos.find((p) => p.title === "wide sea");
  assert.equal(sea.folder, "/paintings");
  assert.equal((await user.get(`/api/photos/${sea.id}/dropbox`)).location, "https://www.dropbox.com/home/Paintings?preview=wide%20sea.jpg");
  assert.equal((await guest.get(`/api/photos/${sea.id}/dropbox`)).status, 401);
  assert.equal((await guest.get("/api/photos/changes")).status, 401);
  // every file in a folder, photo or not
  assert.deepEqual((await user.get("/api/folders/files?id=%2Fpaintings")).data.files.map((f) => f.name).sort(), ["face.png", "wide sea.jpg"]);
  assert.ok((await user.get("/api/folders/files?id=")).data.files.some((f) => f.name === "notes.txt"));
});

test("pictures of photos are served only with their signature", async () => {
  const sea = await byTitle("wide sea"),
    src = await signed(sea),
    r = await guest.get(src);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.match(r.headers.get("cache-control"), /immutable/);
  assert.equal((await guest.get(src.replace(/\?k=.*/, ""))).status, 404);
  assert.equal((await guest.get(src.replace(/k=\w/, "k=x"))).status, 404);
  assert.equal((await guest.get(src.replace("/s.jpg", "/huge.jpg"))).status, 404);
  assert.equal((await guest.get(await signed(await byTitle("broken")))).status, 404, "Dropbox cannot make a picture of it");
  // Dropbox is busy for a moment: the server waits and asks again
  box.state.busy = 1;
  assert.equal((await guest.get(await signed(sea, "m"))).status, 200);
  assert.equal(box.state.busy, 0);
  assert.equal((await guest.get("/api/me")).data.key, undefined, "only who is logged in gets the key");
  // the photo itself, for painting at full size: only for who is logged in, and only kinds a browser can show
  const o = `/api/photos/${encodeURIComponent(sea.id)}/original?rev=${sea.rev}`;
  assert.equal((await guest.get(o)).status, 401);
  const full = await user.get(o);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("content-type"), "image/jpeg");
  assert.equal((await user.get("/api/photos/nothing/original?rev=x")).status, 404);
});

test("changes in Dropbox come along, and titles are the file names", async () => {
  const face = await byTitle("face");
  const named = await admin.patch(`/api/photos/${face.id}`, { title: "Yellow/face" });
  assert.equal(named.data.title, "Yellow face");
  assert.ok(box.files.has("/paintings/yellow face.png"));
  box.move("/Paintings/Yellow face.png", "/Empty/Yellow face.png");
  box.remove("/top.jpg");
  box.put("/new.jpg");
  const moved = await byTitle("Yellow face");
  assert.equal(moved.id, face.id);
  assert.equal(moved.folder, "/empty");
  assert.equal(await byTitle("top"), undefined);
  assert.ok(await byTitle("new"));
  // a folder with a similar name survives when the other is deleted
  box.put("/Many more/x1.jpg");
  box.remove("/Many");
  assert.ok(await byTitle("x1"));
  assert.equal(await byTitle("7"), undefined);
  // Dropbox asks to start over: the browser reads everything again
  box.state.reset = true;
  box.remove("/new.jpg");
  assert.ok(await byTitle("Yellow face"));
  assert.equal(await byTitle("new"), undefined);
  assert.ok(await byTitle("wide sea"));
});

test("uploading, folders and deleting", async () => {
  // only Dropbox itself makes folders at the top
  assert.equal((await admin.post("/api/folders", { name: "Top" })).status, 400);
  assert.equal((await admin.post("/api/folders", { name: "Top", parent: "" })).status, 400);
  box.folder("/Été 2026");
  // users make folders inside another one, and move photos around
  const inner = await user.post("/api/folders", { name: "Binnen", parent: "/été 2026" });
  assert.equal(inner.data.id, "/été 2026/binnen");
  assert.equal((await user.post("/api/folders", { name: "binnen", parent: "/été 2026" })).status, 409);
  assert.equal((await user.post("/api/folders", { name: "x", parent: "no slash" })).status, 400);
  assert.equal((await guest.post("/api/folders", { name: "x" })).status, 401);
  const sea = await byTitle("wide sea"),
    yellow = await byTitle("Yellow face");
  box.put("/Été 2026/Binnen/wide sea.jpg");
  let mv = await user.post("/api/photos/move", { files: [sea, yellow], folder: inner.data.id });
  assert.equal(mv.data.moved, 2, JSON.stringify(mv));
  const there = await file(sea.id);
  assert.equal(there.folder, "/été 2026/binnen", "the same photo, so galleries keep it");
  assert.equal(there.title, "wide sea (1)", "a photo with the same name is not overwritten");
  assert.equal((await file(yellow.id)).folder, "/été 2026/binnen");
  mv = await user.post("/api/photos/move", { files: [await file(sea.id)], folder: "" });
  assert.equal(mv.data.moved, 1);
  assert.equal((await file(sea.id)).folder, "");
  await user.post("/api/photos/move", { files: [await file(sea.id)], folder: "/paintings" });
  await admin.patch(`/api/photos/${sea.id}`, { title: "wide sea" });
  await user.post("/api/photos/move", { files: [await file(yellow.id)], folder: "/empty" });
  assert.equal((await file(sea.id)).folder, "/paintings");
  assert.equal((await file(sea.id)).title, "wide sea");
  // a file that is no photo is moved the same way
  box.put("/Paintings/notes.txt");
  const notes = (await user.get("/api/folders/files?id=%2Fpaintings")).data.files.find((f) => f.name === "notes.txt");
  assert.equal((await user.post("/api/photos/move", { files: [notes], folder: "/empty" })).data.moved, 1);
  assert.ok((await user.get("/api/folders/files?id=%2Fempty")).data.files.some((f) => f.name === "notes.txt"));
  for (const bad of [{ files: [], folder: "" }, { files: "x", folder: "" }, { files: [sea] }, { files: [{ id: sea.id }], folder: "" }])
    assert.equal((await user.post("/api/photos/move", bad)).status, 400, JSON.stringify(bad));
  assert.equal((await user.post("/api/photos/move", { files: [{ id: "nothing", name: "x.jpg" }], folder: "/empty" })).status, 404);
  assert.equal((await guest.post("/api/photos/move", { files: [sea], folder: "" })).status, 401);
  // folders move into other folders, with what is in them; the top folders stay
  box.put("/Été 2026/Binnen/inside.jpg");
  const inside = await byTitle("inside");
  const fm = await user.post("/api/folders/move", { id: "/été 2026/binnen", to: "/paintings" });
  assert.equal(fm.data.id, "/paintings/binnen", JSON.stringify(fm.data));
  const after = await listAll();
  assert.equal(after.photos.find((p) => p.id === inside.id).folder, "/paintings/binnen", "the same photo, so galleries keep it");
  assert.ok(after.folders.some((f) => f.path.endsWith("/Binnen")));
  assert.ok(!after.folders.some((f) => f.id === "/été 2026/binnen"));
  // two moves before the browser asks again leave no folder behind
  await user.post("/api/folders/move", { id: "/paintings/binnen", to: "/empty" });
  await user.post("/api/folders/move", { id: "/empty/binnen", to: "/paintings" });
  assert.deepEqual(
    (await listAll()).folders.filter((f) => f.id.endsWith("/binnen")).map((f) => f.id),
    ["/paintings/binnen"],
  );
  assert.equal((await file(inside.id)).folder, "/paintings/binnen");
  for (const [id, to] of [
    ["/paintings", "/empty"],
    ["/paintings/binnen", ""],
    ["/paintings/binnen", "/paintings/binnen"],
    ["", "/empty"],
  ])
    assert.equal((await user.post("/api/folders/move", { id, to })).status, 400, `${id} to ${to}`);
  assert.equal((await user.post("/api/folders/move", { id: "/paintings/binnen", to: "/nothing" })).status, 404);
  assert.equal((await guest.post("/api/folders/move", { id: "/paintings/binnen", to: "/empty" })).status, 401);
  // a folder gets another name; its photos keep their id
  const rn = await user.post("/api/folders/rename", { id: "/paintings/binnen", name: "Binnen/kant" });
  assert.equal(rn.data.id, "/paintings/binnen kant", JSON.stringify(rn.data));
  assert.equal((await file(inside.id)).folder, "/paintings/binnen kant");
  assert.equal((await user.post("/api/folders/rename", { id: "/paintings/binnen kant", name: "  " })).status, 400);
  assert.equal((await user.post("/api/folders/rename", { id: "/nothing", name: "x" })).status, 404);
  assert.equal((await user.post("/api/folders/rename", { id: "/schilderstudio", name: "x" })).status, 400);
  assert.equal((await guest.post("/api/folders/rename", { id: "/paintings/binnen kant", name: "x" })).status, 401);
  await user.post("/api/folders/rename", { id: "/paintings/binnen kant", name: "Binnen" });
  const up = await admin.post(`/api/photos?folder=${encodeURIComponent("/été 2026")}&name=${encodeURIComponent("wide één.jpg")}`, tinyJpeg(480, 320));
  assert.equal(up.status, 200, JSON.stringify(up.data));
  assert.equal(up.data.photo.title, "wide één");
  assert.equal(up.data.photo.folder, "/été 2026");
  assert.equal((await admin.post("/api/photos?folder=&name=page.html", tinyJpeg(1, 1))).status, 400);
  assert.equal((await admin.del(`/api/photos/${up.data.photo.id}`)).status, 200);
  assert.equal(await byTitle("wide één"), undefined);
  // only an empty folder can be deleted, also when what is in it is no photo
  assert.equal((await admin.del(`/api/folders?id=${encodeURIComponent("/paintings")}`)).status, 409);
  box.put("/Été 2026/readme.txt");
  assert.equal((await admin.del(`/api/folders?id=${encodeURIComponent("/été 2026")}`)).status, 409);
  assert.ok(box.files.has("/été 2026/readme.txt"));
  box.remove("/Été 2026/readme.txt");
  assert.equal((await admin.del(`/api/folders?id=${encodeURIComponent("/été 2026")}`)).status, 200);
  assert.equal((await admin.del("/api/folders?id=")).status, 400);
  assert.ok(!box.files.has("/été 2026"));
});

test("a gallery gets a folder of its own", async () => {
  const make = (name, who = user) => who.post("/api/folders/gallery", { name });
  assert.equal((await make("Sea")).status, 404, "the top folder is made by the owner");
  assert.ok(!box.files.has("/janmors.art galerijen"));
  box.folder("/janmors.art galerijen");
  const first = await make("Sea/Air");
  assert.equal(first.data.id, "/janmors.art galerijen/sea air", JSON.stringify(first.data));
  assert.equal((await make("sea air")).data.id, first.data.id, "a folder that is there is used again");
  box.put("/janmors.art galerijen/file");
  assert.equal((await make("file")).status, 409);
  assert.equal((await make(" ")).status, 400);
  assert.equal((await make("x", guest)).status, 401);
  box.remove("/janmors.art galerijen");
});

test("a user paints and makes galleries, and nothing more", async () => {
  const p = await user.post(`/api/paintings?title=${encodeURIComponent("Sea (painted)")}`, tinyJpeg(480, 320));
  assert.equal(p.data.photo.title, "Sea (painted)");
  assert.equal(p.data.photo.folder, "/schilderstudio");
  const second = await user.post(`/api/paintings?title=${encodeURIComponent("Sea (painted)")}`, tinyJpeg(480, 320));
  assert.notEqual(second.data.photo.id, p.data.photo.id);
  assert.equal((await user.post("/api/paintings?title=x", new Uint8Array([1, 2, 3]))).status, 400);
  const id = p.data.photo.id;
  const refused = [
    ["del", "/api/folders?id=/empty"],
    ["post", "/api/photos?name=x.jpg", tinyJpeg(9, 9)],
    ["patch", `/api/photos/${id}`, { title: "x" }],
    ["del", `/api/photos/${id}`],
    ["get", "/api/users"],
    ["post", "/api/users", {}],
    ["patch", "/api/users/x", {}],
    ["del", "/api/users/x"],
    ["post", "/api/users/x/password", {}],
    ["post", "/api/me/password", {}],
    ["get", "/api/dropbox/connect"],
    ["del", "/api/dropbox"],
  ];
  for (const [m, path, b] of refused) {
    assert.equal((await user[m](path, b)).status, 403, `${m} ${path}`);
    assert.equal((await guest[m](path, b)).status, 401, `guest ${m} ${path}`);
  }
  for (const [m, path, b] of [
    ["get", "/api/photos/changes"],
    ["post", "/api/paintings?title=x", tinyJpeg(9, 9)],
    ["get", "/api/galleries"],
    ["put", "/api/galleries/abcdef", {}],
    ["del", "/api/galleries/abcdef"],
  ])
    assert.equal((await guest[m](path, b)).status, 401, `guest ${m} ${path}`);
});

test("galleries", async () => {
  const sea = await byTitle("wide sea"),
    face = await byTitle("Yellow face");
  const work = (p, ar, rest) => ({ photo: p.id, rev: p.rev, ar, name: p.title, title: "", spots: [], ...rest });
  const deep = { id: "gallery-deep", name: "Deep", look: "dive", bg: "drawn", works: [work(face, 0.75)], version: 0 };
  const main = {
    id: "gallery-main",
    name: "Main",
    look: "line",
    bg: `photo-${sea.id}~${sea.rev}`,
    works: [
      work(sea, 1.5, {
        title: "My sea",
        text: " First line\n\nSecond line ",
        spots: [
          { b: [0.1, 0.1, 0.3, 0.3], to: "gallery-deep" },
          { b: [0, 0, 1, 1], to: "gone" },
        ],
      }),
      { photo: "gone", rev: "", ar: 1, name: "", title: "", spots: [] },
      work(face, 0.75, { gone: true }),
    ],
    version: 0,
  };
  assert.equal((await user.put("/api/galleries/gallery-deep", deep)).status, 200);
  const { version } = (await user.put("/api/galleries/gallery-main", main)).data;
  const show = (await guest.get("/api/show/gallery-main")).data;
  assert.equal(show.works.length, 1);
  assert.equal(show.works[0].t, "My sea");
  assert.equal(show.works[0].text, "First line\n\nSecond line");
  assert.equal(show.works[0].ar, 1.5);
  assert.equal(show.bg, "own");
  assert.match(show.bgSrc, /\?k=\w{20}$/);
  assert.equal((await guest.get(show.works[0].src)).status, 200, "visitors may see the pictures of a gallery");
  assert.deepEqual(
    show.works[0].spots.map((s) => [s.to, s.t, s.cover.k]),
    [["gallery-deep", "Deep", face.id]],
  );
  // a photo in a gallery cannot be deleted, and neither can the background of one
  for (const p of [sea, face]) assert.equal((await admin.del(`/api/photos/${p.id}`)).status, 409);
  box.put("/ground.jpg");
  const ground = await byTitle("ground"),
    only = { ...deep, bg: `photo-${ground.id}~${ground.rev}`, works: [] };
  assert.equal((await user.put("/api/galleries/gallery-ground", { ...only, name: "Ground" })).status, 200);
  assert.equal((await admin.del(`/api/photos/${ground.id}`)).status, 409);
  assert.ok(await file(ground.id), "still in Dropbox");
  await user.del("/api/galleries/gallery-ground");
  assert.equal((await admin.del(`/api/photos/${ground.id}`)).status, 200, "out of the gallery, so it can go");
  // two people at once: the second one hears about it
  assert.equal((await admin.put("/api/galleries/gallery-main", { ...main, name: "Newer", version })).status, 200);
  assert.equal((await user.put("/api/galleries/gallery-main", { ...main, name: "Older", version })).status, 409);
  assert.equal((await user.put("/api/galleries/gallery-main", { ...main, version: 0 })).status, 409);
  for (const bad of [
    { look: "x" },
    { bg: "url(x)" },
    { bg: `photo-${sea.id}` },
    { works: [{ photo: 1, rev: "r", ar: 1, spots: [] }] },
    { works: [{ photo: "a", rev: "r", spots: [] }] },
    { works: [{ photo: "a", rev: "r", ar: 1, spots: [{ b: [0, 0, 2, 1], to: "x" }] }] },
  ])
    assert.equal((await user.put("/api/galleries/other-one", { ...deep, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await user.put("/api/galleries/other-one", { ...deep, name: " " })).status, 400);
});

test("the map of the loods is saved whole, and nobody overwrites someone else", async () => {
  const map = {
    floors: [
      {
        id: "g",
        name: "Begane grond",
        vb: [0, 0, 700, 400],
        rooms: [
          { r: [10, 10, 200, 100], label: "De loods", kind: "room", extra: "no" },
          { r: [10, 10, 20, 80], label: "", kind: "stairs" },
          { r: [10, 10, 80, 20], label: "", kind: "stairs-h" },
          { r: [10, 10, 80, 80], label: "", kind: "stairs-d", flip: true },
        ],
      },
    ],
    nodes: { begin: { f: "g", x: 20.04, y: 30 } },
    edges: [["begin", "entrance"]],
    names: { begin: "  Voordeur  ", entrance: " " },
  };
  assert.equal((await guest.get("/api/map")).status, 401);
  assert.deepEqual((await user.get("/api/map")).data, { map: null, version: 0 });
  // users see the map, but only admins change it
  assert.equal((await user.put("/api/map", { map, version: 0 })).status, 403);
  const first = await admin.put("/api/map", { map, version: 0 });
  assert.equal(first.status, 200);
  const got = (await admin.get("/api/map")).data;
  assert.equal(got.version, first.data.version);
  assert.deepEqual(got.map.floors[0].rooms[0], { r: [10, 10, 200, 100], label: "De loods", kind: "room" });
  assert.deepEqual(got.map.floors[0].rooms.slice(1), map.floors[0].rooms.slice(1), "the three kinds of stairs");
  assert.deepEqual(got.map.nodes.begin, { f: "g", x: 20, y: 30 });
  assert.deepEqual(got.map.names, { begin: "Voordeur" });
  // a page that started from the older map is told so
  assert.equal((await admin.put("/api/map", { map, version: 0 })).status, 409);
  assert.equal((await admin.put("/api/map", { map, version: got.version })).status, 200);
  for (const bad of [
    { floors: [] },
    { nodes: { begin: { f: "nowhere", x: 1, y: 1 } } },
    { edges: [["a"]] },
    { floors: [{ ...map.floors[0], rooms: [{ r: [1, 2, 3], label: "", kind: "room" }] }] },
  ])
    assert.equal((await admin.put("/api/map", { map: { ...map, ...bad }, version: 0 })).status, 400, JSON.stringify(bad));
  assert.equal((await guest.put("/api/map", { map, version: 0 })).status, 401);
});

test("Loodsloper: painted rooms and places that open a gallery", async () => {
  const sea = await byTitle("wide sea");
  assert.deepEqual((await guest.get("/api/site")).data, { painted: {}, openings: [] });
  assert.equal((await admin.put("/api/rooms/begin-main", { photo: sea.id })).status, 200);
  assert.equal(
    (
      await admin.put("/api/rooms/begin-main/openings", {
        openings: [
          { b: [0.1, 0.2, 0.3, 0.4], gallery: "gallery-main" },
          { b: [0, 0, 0.5, 0.5], gallery: "gone" },
        ],
      })
    ).status,
    200,
  );
  let s = (await guest.get("/api/site")).data;
  assert.match(s.painted["begin-main"], /^\/img\/.+\?k=\w{20}$/);
  assert.equal((await guest.get(s.painted["begin-main"])).status, 200);
  assert.deepEqual(
    s.openings.map((o) => [o.room, o.b, o.gallery, o.name]),
    [["begin-main", [0.1, 0.2, 0.3, 0.4], "gallery-main", "Newer"]],
  );
  // users change the picture too, but only to a photo that exists; visitors cannot
  assert.equal((await guest.put("/api/rooms/begin-main", { photo: sea.id })).status, 401);
  assert.equal((await user.put("/api/rooms/begin-main", { photo: "gone" })).status, 404);
  assert.equal((await user.put("/api/rooms/begin-main", { photo: sea.id })).status, 200);
  // and they place galleries
  for (const [m, path, b] of [
    ["get", "/api/rooms"],
    ["put", "/api/rooms/entrance-main/openings", { openings: [] }],
  ])
    assert.equal((await guest[m](path, b)).status, 401, path);
  assert.equal((await user.put("/api/rooms/entrance-main/openings", { openings: [{ b: [0.5, 0.5, 0.2, 0.2], gallery: "gallery-deep" }] })).status, 200);
  assert.deepEqual((await user.get("/api/rooms")).data.openings.map((o) => [o.room, o.gallery]).sort(), [
    ["begin-main", "gallery-main"],
    ["entrance-main", "gallery-deep"],
  ]);
  assert.equal((await user.put("/api/rooms/entrance-main/openings", { openings: [] })).status, 200);
  await admin.put("/api/rooms/begin-main", { show: false });
  assert.deepEqual((await guest.get("/api/site")).data.painted, {});
  assert.equal((await admin.get("/api/rooms")).data.painted["begin-main"].show, false);
  assert.equal((await user.del("/api/galleries/gallery-main")).status, 200);
  s = (await guest.get("/api/site")).data;
  assert.deepEqual(s.openings, []);
  assert.equal((await guest.get("/api/show/gallery-main")).status, 404);
});

test("photos as Dropbox has them: changes, names, versions", async () => {
  // the database keeps no list of photos
  const tables = site.sql("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name);
  assert.ok(!tables.includes("photos") && !tables.includes("folders"), tables.join());
  // only what changed comes, and only photos
  await listAll(user);
  box.put("/Paintings/later.jpg");
  box.put("/Paintings/later.txt");
  box.remove("/Many more/x1.jpg");
  const { last } = await listAll(user);
  assert.deepEqual(
    last.map((e) => [e.t, e.p]),
    [
      ["f", "/Paintings/later.jpg"],
      ["x", "/many more/x1.jpg"],
    ],
  );
  // a photo changed in Dropbox: its pictures show the new version, also at the address a gallery saved before
  const sea = await byTitle("wide sea"),
    old = await signed(sea, "m");
  box.put("/Paintings/wide sea.jpg");
  const sea2 = await byTitle("wide sea");
  assert.equal(sea2.id, sea.id);
  assert.notEqual(sea2.rev, sea.rev);
  assert.equal((await guest.get(await signed(sea2, "m"))).status, 200);
  assert.equal((await guest.get(old)).status, 200);
  // a painted room picks up the version Dropbox has now
  assert.equal((await user.put("/api/rooms/begin-main", { photo: sea.id })).status, 200);
  assert.equal((await user.get("/api/rooms")).data.painted["begin-main"].rev, sea2.rev);
  // the same title again changes nothing; a photo that is gone cannot get one
  const before = [...box.files.keys()].sort().join();
  assert.equal((await admin.patch(`/api/photos/${sea.id}`, { title: "wide sea" })).data.title, "wide sea");
  assert.equal([...box.files.keys()].sort().join(), before);
  assert.equal((await admin.patch("/api/photos/nothing", { title: "x" })).status, 404);
  assert.equal((await admin.patch(`/api/photos/${sea.id}`, { title: " / " })).status, 400);
  // a second painting with the same title gets its own name
  const p = await user.post(`/api/paintings?title=${encodeURIComponent("Sea (painted)")}`, tinyJpeg(480, 320));
  assert.equal(p.data.photo.title, "Sea (painted) (2)");
  // everyone who is logged in signs with the same key; visitors get none
  assert.equal((await user.get("/api/me")).data.key, (await admin.get("/api/me")).data.key);
  assert.match((await admin.get("/api/me")).data.key, /^[0-9a-f]{64}$/);
});

test("passwords and accounts", async () => {
  const me = (await admin.get("/api/me")).data.user,
    sam = (await admin.get("/api/users")).data.users.find((u) => u.name === "Sam");
  assert.ok(!("password_hash" in sam));
  assert.equal((await admin.patch(`/api/users/${me.id}`, { role: "user" })).status, 400);
  assert.equal((await admin.del(`/api/users/${me.id}`)).status, 400);
  assert.equal((await admin.post(`/api/users/${sam.id}/password`, { password: "a newer password" })).status, 200);
  assert.equal((await user.get("/api/me")).data.user, null, "a new password logs you out");
  assert.equal((await user.post("/api/login", { email: sam.email, password: "a newer password" })).status, 200);
  const other = visitor(site.url);
  await other.post("/api/login", { email: ADMIN.email, password: ADMIN.password });
  assert.equal((await admin.post("/api/me/password", { current: "wrong", next: "my newest password" })).status, 400);
  assert.equal((await admin.post("/api/me/password", { current: ADMIN.password, next: "my newest password" })).status, 200);
  assert.ok((await admin.get("/api/me")).data.user);
  assert.equal((await other.get("/api/me")).data.user, null);
  assert.equal((await admin.patch(`/api/users/${sam.id}`, { role: "admin" })).status, 200);
  assert.equal((await user.get("/api/users")).status, 200);
  assert.equal((await admin.del(`/api/users/${sam.id}`)).status, 200);
  assert.equal((await user.get("/api/me")).data.user, null);
  assert.equal((await admin.post("/api/logout")).status, 200);
  assert.equal((await admin.get("/api/me")).data.user, null);
});

test("the timer gives files the titles given on the site before, and guessing passwords stops", async () => {
  await admin.post("/api/login", { email: ADMIN.email, password: "my newest password" });
  // titles from before titles were file names wait in titles_todo
  const face = await byTitle("Yellow face");
  site.sql(`INSERT INTO titles_todo VALUES ('${face.id}', 'Face: in yellow'), ('gone-photo', 'Nothing')`);
  const ran = await fetch(`${site.url}/cdn-cgi/handler/scheduled?cron=*/30+*+*+*+*`);
  assert.equal(await ran.text(), "ok");
  assert.ok(box.files.has("/empty/face in yellow.png"), [...box.files.keys()].filter((k) => k.includes("face")).join());
  assert.deepEqual(site.sql("SELECT * FROM titles_todo"), [], "done, and a photo that is gone is forgotten too");
  assert.equal((await admin.del("/api/dropbox")).status, 200);
  assert.equal((await admin.get("/api/dropbox")).data.connected, false);
  let last;
  for (let i = 0; i < 11; i++) last = (await guest.post("/api/login", { email: "x@example.nl", password: "guess" })).status;
  assert.equal(last, 429);
});

test("without the database, visitors get the last good version and admins hear why", async () => {
  const face = await byTitle("Face in yellow");
  const g = {
    id: "last-good",
    name: "Kept",
    look: "plain",
    bg: "drawn",
    works: [{ photo: face.id, rev: face.rev, ar: 0.75, name: face.title, title: "", spots: [] }],
    version: 0,
  };
  assert.equal((await admin.put("/api/galleries/last-good", g)).status, 200);
  const site1 = (await guest.get("/api/site")).data,
    show1 = (await guest.get("/api/show/last-good")).data;
  assert.equal(show1.name, "Kept");
  await new Promise((ok) => setTimeout(ok, 300));
  // the database fails (here: its tables are away)
  site.sql("ALTER TABLE galleries RENAME TO galleries_away; ALTER TABLE painted RENAME TO painted_away");
  try {
    const s2 = await guest.get("/api/site"),
      g2 = await guest.get("/api/show/last-good");
    assert.equal(s2.status, 200);
    assert.deepEqual(s2.data, site1);
    assert.equal(g2.status, 200);
    assert.deepEqual(g2.data, show1);
    assert.equal((await guest.get("/api/show/never-seen")).status, 503, "what was never shown cannot come from the cache");
    const r = await admin.get("/api/galleries");
    assert.equal(r.status, 503);
    assert.match(r.data.error, /database cannot be reached/);
    assert.equal(r.headers.get("x-database"), null, "away is not the same as used up");
  } finally {
    site.sql("ALTER TABLE galleries_away RENAME TO galleries; ALTER TABLE painted_away RENAME TO painted");
  }
  assert.equal((await guest.get("/api/show/last-good")).status, 200);
});

test("admins hear that the database is used up for today", async () => {
  // Cloudflare's own words, here from a trigger
  site.sql(
    "CREATE TRIGGER used_up BEFORE DELETE ON galleries BEGIN SELECT RAISE(ABORT, 'Your account has exceeded D1''s free tier daily row write limit.'); END",
  );
  try {
    const r = await admin.del("/api/galleries/last-good");
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("x-database"), "used-up");
    assert.equal((await admin.get("/api/galleries")).headers.get("x-database"), null);
  } finally {
    site.sql("DROP TRIGGER used_up");
  }
});

test("pages", async () => {
  for (const p of ["/", "/login", "/admin/photos", "/g/abc"]) {
    const r = await fetch(site.url + p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<div id="root">/);
  }
  assert.equal((await guest.get("/api/nothing")).status, 404);
});
