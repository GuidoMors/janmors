import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fakeDropbox, tinyJpeg } from "./fake-dropbox.mjs";
import { ADMIN, startSite, visitor } from "./site.mjs";

let box, site, admin, user, guest;
const byTitle = async (t) => (await admin.get("/api/photos")).data.photos.find((p) => p.title === t);
const syncAll = async (who = admin) => {
  for (;;) {
    const r = await who.post("/api/photos/sync");
    assert.equal(r.status, 200, JSON.stringify(r.data));
    if (!r.data.more) return;
  }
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
  assert.equal((await admin.post("/api/photos/sync")).status, 503);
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
  await syncAll();
  assert.equal((await admin.post("/api/photos/sync")).data.changed, false, "nothing new, so the list need not be read again");
  const { photos, folders } = (await user.get("/api/photos")).data;
  assert.equal(photos.length, 63);
  assert.deepEqual(
    folders.map((f) => f.path),
    ["/Empty", "/Many", "/Paintings"],
  );
  const sea = photos.find((p) => p.title === "wide sea");
  assert.equal(sea.width, 480);
  assert.equal(sea.folder, "/paintings");
  assert.equal((await user.get(`/api/photos/${sea.id}/dropbox`)).location, "https://www.dropbox.com/home/Paintings?preview=wide%20sea.jpg");
  assert.equal((await guest.get(`/api/photos/${sea.id}/dropbox`)).status, 401);
  // every file in a folder, photo or not
  assert.deepEqual((await user.get("/api/folders/files?id=%2Fpaintings")).data.files.map((f) => f.name).sort(), ["face.png", "wide sea.jpg"]);
  assert.ok((await user.get("/api/folders/files?id=")).data.files.some((f) => f.name === "notes.txt"));
});

test("photos are served, but only ones we know", async () => {
  const sea = await byTitle("wide sea"),
    r = await guest.get(`/img/${sea.id}/${sea.rev}/s.jpg`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.match(r.headers.get("cache-control"), /immutable/);
  assert.equal((await guest.get(`/img/${sea.id}/rev000/s.jpg`)).status, 404);
  assert.equal((await guest.get(`/img/${sea.id}/${sea.rev}/huge.jpg`)).status, 404);
  // the photo itself, for painting at full size: only for who is logged in, and only kinds a browser can show
  const o = `/api/photos/${encodeURIComponent(sea.id)}/original?rev=${sea.rev}`;
  assert.equal((await guest.get(o)).status, 401);
  const full = await user.get(o);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("content-type"), "image/jpeg");
  assert.equal((await user.get(`/api/photos/${encodeURIComponent(sea.id)}/original?rev=rev000`)).status, 404);
});

test("changes in Dropbox come along, and a moved photo keeps its title", async () => {
  const face = await byTitle("face");
  await admin.patch(`/api/photos/${face.id}`, { title: "Yellow face" });
  box.move("/Paintings/face.png", "/Empty/face2.png");
  box.remove("/top.jpg");
  box.put("/new.jpg");
  await syncAll();
  const moved = await byTitle("Yellow face");
  assert.equal(moved.id, face.id);
  assert.equal(moved.folder, "/empty");
  assert.equal(await byTitle("top"), undefined);
  assert.ok(await byTitle("new"));
  // a folder with a similar name survives when the other is deleted
  box.put("/Many more/x1.jpg");
  box.remove("/Many");
  await syncAll();
  assert.ok(await byTitle("x1"));
  assert.equal(await byTitle("7"), undefined);
  // Dropbox asks to start over: titles stay, and what is gone goes
  box.state.reset = true;
  box.remove("/new.jpg");
  await syncAll();
  assert.ok(await byTitle("Yellow face"));
  assert.equal(await byTitle("new"), undefined);
  assert.ok(await byTitle("wide sea"));
});

test("uploading, folders and deleting", async () => {
  // only Dropbox itself makes folders at the top
  assert.equal((await admin.post("/api/folders", { name: "Top" })).status, 400);
  assert.equal((await admin.post("/api/folders", { name: "Top", parent: "" })).status, 400);
  box.folder("/Été 2026");
  await syncAll();
  // users make folders inside another one, and move photos around
  const inner = await user.post("/api/folders", { name: "Binnen", parent: "/été 2026" });
  assert.equal(inner.data.id, "/été 2026/binnen");
  assert.equal((await user.post("/api/folders", { name: "binnen", parent: "/été 2026" })).status, 409);
  assert.equal((await user.post("/api/folders", { name: "x", parent: "/nothing" })).status, 404);
  assert.equal((await guest.post("/api/folders", { name: "x" })).status, 401);
  const sea = await byTitle("wide sea"),
    yellow = await byTitle("Yellow face");
  box.put("/Été 2026/Binnen/wide sea.jpg");
  let mv = await user.post("/api/photos/move", { ids: [sea.id, yellow.id], folder: inner.data.id });
  assert.equal(mv.data.moved, 2, JSON.stringify(mv));
  const there = await byTitle("wide sea");
  assert.equal(there?.id, sea.id, "same photo with the same title, so galleries keep it");
  assert.equal(there.folder, "/été 2026/binnen");
  assert.ok(box.files.has("/été 2026/binnen/wide sea (1).jpg"), "a photo with the same name is not overwritten");
  assert.equal((await byTitle("Yellow face")).folder, "/été 2026/binnen");
  await syncAll();
  assert.equal((await byTitle("Yellow face")).id, yellow.id);
  assert.equal((await admin.get("/api/photos")).data.photos.filter((p) => p.id === sea.id).length, 1);
  mv = await user.post("/api/photos/move", { ids: [sea.id], folder: "" });
  assert.equal(mv.data.moved, 1);
  assert.equal((await admin.get("/api/photos")).data.photos.find((p) => p.id === sea.id).folder, "");
  await user.post("/api/photos/move", { ids: [sea.id, yellow.id], folder: "/paintings" });
  await user.post("/api/photos/move", { ids: [yellow.id], folder: "/empty" });
  // a file that is no photo can only be moved
  box.put("/Paintings/notes.txt");
  const notes = (await user.get("/api/folders/files?id=%2Fpaintings")).data.files.find((f) => f.name === "notes.txt");
  assert.equal((await user.post("/api/photos/move", { ids: [notes.id], folder: "/empty" })).data.moved, 1);
  assert.ok((await user.get("/api/folders/files?id=%2Fempty")).data.files.some((f) => f.name === "notes.txt"));
  assert.equal((await user.post("/api/photos/move", { ids: [box.files.get("/paintings").id.slice(3)], folder: "/empty" })).status, 400, "not a folder");
  for (const bad of [{ ids: [], folder: "" }, { ids: "x", folder: "" }, { ids: [sea.id] }])
    assert.equal((await user.post("/api/photos/move", bad)).status, 400);
  assert.equal((await user.post("/api/photos/move", { ids: [sea.id], folder: "/nothing" })).status, 404);
  assert.equal((await guest.post("/api/photos/move", { ids: [sea.id], folder: "" })).status, 401);
  // folders move into other folders, with what is in them; the top folders stay
  box.put("/Été 2026/Binnen/inside.jpg");
  await syncAll();
  const inside = await byTitle("inside");
  const fm = await user.post("/api/folders/move", { id: "/été 2026/binnen", to: "/paintings" });
  assert.equal(fm.data.id, "/paintings/binnen", JSON.stringify(fm.data));
  assert.equal((await byTitle("inside")).folder, "/paintings/binnen");
  assert.ok((await admin.get("/api/photos")).data.folders.some((f) => f.path === "/Paintings/Binnen"));
  assert.ok(!(await admin.get("/api/photos")).data.folders.some((f) => f.id === "/été 2026/binnen"));
  await syncAll();
  assert.equal((await byTitle("inside")).id, inside.id, "the same photo, so galleries keep it");
  assert.equal((await byTitle("inside")).folder, "/paintings/binnen");
  // two moves before Dropbox is read again leave no folder behind
  await user.post("/api/folders/move", { id: "/paintings/binnen", to: "/empty" });
  await user.post("/api/folders/move", { id: "/empty/binnen", to: "/paintings" });
  await syncAll();
  assert.deepEqual(
    (await admin.get("/api/photos")).data.folders.filter((f) => f.id.endsWith("/binnen")).map((f) => f.id),
    ["/paintings/binnen"],
  );
  assert.equal((await byTitle("inside")).folder, "/paintings/binnen");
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
  assert.equal((await byTitle("inside")).folder, "/paintings/binnen kant");
  assert.equal((await byTitle("inside")).id, inside.id);
  await syncAll();
  assert.equal((await byTitle("inside")).folder, "/paintings/binnen kant");
  assert.equal((await user.post("/api/folders/rename", { id: "/paintings/binnen kant", name: "  " })).status, 400);
  assert.equal((await user.post("/api/folders/rename", { id: "/nothing", name: "x" })).status, 404);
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
    ["get", "/api/photos"],
    ["post", "/api/photos/sync"],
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
  const deep = { id: "gallery-deep", name: "Deep", look: "dive", bg: "drawn", works: [{ photo: face.id, title: "", spots: [] }], version: 0 };
  const main = {
    id: "gallery-main",
    name: "Main",
    look: "line",
    bg: `photo-${sea.id}`,
    works: [
      {
        photo: sea.id,
        title: "My sea",
        spots: [
          { b: [0.1, 0.1, 0.3, 0.3], to: "gallery-deep" },
          { b: [0, 0, 1, 1], to: "gone" },
        ],
      },
      { photo: "gone", title: "", spots: [] },
    ],
    version: 0,
  };
  assert.equal((await user.put("/api/galleries/gallery-deep", deep)).status, 200);
  const { version } = (await user.put("/api/galleries/gallery-main", main)).data;
  const show = (await guest.get("/api/show/gallery-main")).data;
  assert.equal(show.works.length, 1);
  assert.equal(show.works[0].t, "My sea");
  assert.equal(show.works[0].ar, 1.5);
  assert.equal(show.bg, "own");
  assert.ok(show.bgSrc);
  assert.deepEqual(
    show.works[0].spots.map((s) => [s.to, s.t, s.cover.k]),
    [["gallery-deep", "Deep", face.id]],
  );
  // two people at once: the second one hears about it
  assert.equal((await admin.put("/api/galleries/gallery-main", { ...main, name: "Newer", version })).status, 200);
  assert.equal((await user.put("/api/galleries/gallery-main", { ...main, name: "Older", version })).status, 409);
  assert.equal((await user.put("/api/galleries/gallery-main", { ...main, version: 0 })).status, 409);
  for (const bad of [{ look: "x" }, { bg: "url(x)" }, { works: [{ photo: 1, spots: [] }] }, { works: [{ photo: "a", spots: [{ b: [0, 0, 2, 1], to: "x" }] }] }])
    assert.equal((await user.put("/api/galleries/other-one", { ...deep, ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await user.put("/api/galleries/other-one", { ...deep, name: " " })).status, 400);
});

test("the map of the loods is saved whole, and nobody overwrites someone else", async () => {
  const map = {
    floors: [{ id: "g", name: "Begane grond", vb: [0, 0, 700, 400], rooms: [{ r: [10, 10, 200, 100], label: "De loods", kind: "room", extra: "no" }] }],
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
  assert.match(s.painted["begin-main"], /^\/img\//);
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

test("the timer reads Dropbox, and guessing passwords stops", async () => {
  box.put("/by timer.jpg");
  const ran = await fetch(`${site.url}/cdn-cgi/handler/scheduled?cron=*/30+*+*+*+*`);
  assert.equal(await ran.text(), "ok");
  await admin.post("/api/login", { email: ADMIN.email, password: "my newest password" });
  assert.ok(await byTitle("by timer"));
  assert.equal((await admin.del("/api/dropbox")).status, 200);
  assert.equal((await admin.get("/api/dropbox")).data.connected, false);
  let last;
  for (let i = 0; i < 11; i++) last = (await guest.post("/api/login", { email: "x@example.nl", password: "guess" })).status;
  assert.equal(last, 429);
});

test("pages", async () => {
  for (const p of ["/", "/login", "/admin/photos", "/g/abc"]) {
    const r = await fetch(site.url + p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<div id="root">/);
  }
  assert.equal((await guest.get("/api/nothing")).status, 404);
});
