// The database files in migrations/, run on SQLite (as D1 is) the way server/schema.ts runs them: in order, split on ";".
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
/** runs `code` with node:sqlite, which still wants a flag in Node 22, in a process of its own; it prints JSON */
function sqlite(code) {
  const script = `
    import { DatabaseSync } from "node:sqlite";
    import { readdirSync, readFileSync } from "node:fs";
    const dir = ${JSON.stringify(dir)};
    const db = new DatabaseSync(":memory:");
    const run = (sql) => sql.replace(/--.*$/gm, "").split(";").map((s) => s.trim()).filter(Boolean).forEach((s) => db.exec(s));
    const file = (f) => run(readFileSync(dir + f, "utf8"));
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const all = (q) => db.prepare(q).all().map((r) => ({ ...r }));
    ${code}`;
  const r = spawnSync(process.execPath, ["--experimental-sqlite", "--no-warnings", "--input-type=module", "-e", script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("every database file runs on an empty database", () => {
  const tables = sqlite(`
    files.forEach(file);
    console.log(JSON.stringify(all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r) => r.name)));`);
  assert.deepEqual(tables, ["dropbox", "galleries", "login_failures", "loods_map", "openings", "painted", "sessions", "titles_todo", "users"]);
});

test("the files before the photo list went can run twice, as their comment asks", () => {
  assert.equal(sqlite(`files.filter((f) => f < "0004").forEach((f) => { file(f); file(f); }); console.log("true");`), true);
});

test("galleries, painted rooms and titles come along when the photo list goes", () => {
  const out = sqlite(`
    files.filter((f) => f < "0004").forEach(file);
    db.exec(\`INSERT INTO photos VALUES
      ('A', '/P/sea.jpg', '/p/sea.jpg', '/p', 'sea.jpg', NULL, 'r1', 480, 320, 't'),
      ('B', '/P/face.png', '/p/face.png', '/p', 'face.png', 'Yellow face', 'r2', 240, 320, 't'),
      ('C', '/P/x.tar.jpg', '/p/x.tar.jpg', '/p', 'x.tar.jpg', 'x.tar', 'r3', 100, 100, 't'),
      ('D', '/P/bad.jpg', '/p/bad.jpg', '/p', 'bad.jpg', NULL, 'r4', -1, -1, 't'),
      ('E', '/P/noext', '/p/noext', '/p', 'noext', NULL, 'r5', 10, 20, 't')\`);
    db.exec(\`INSERT INTO galleries VALUES
      ('g1', 'G', 'line', 'photo-A', '[{"photo":"A","title":"My","spots":[{"b":[0,0,1,1],"to":"g2"}]},{"photo":"gone","title":"","spots":[]},{"photo":"B","title":"","spots":[]},{"photo":"D","title":"","spots":[]},{"photo":"E","title":"","spots":[]}]', 1, 1),
      ('g2', 'H', 'dive', 'photo-zzz', '[]', 1, 1),
      ('g3', 'I', 'stack', 'garden', '[{"photo":"C","title":"","spots":[]}]', 1, 1)\`);
    db.exec("INSERT INTO rooms VALUES ('begin-main', 'B', 1), ('x-main', 'gone', 0), ('y-main', 'A', 0)");
    db.exec("INSERT INTO openings VALUES ('o1', 'begin-main', 0, 0, 0.5, 0.5, 'g1')");
    file(files.find((f) => f.startsWith("0004")));
    console.log(JSON.stringify({
      galleries: all("SELECT id, bg, works FROM galleries ORDER BY id").map((g) => ({ ...g, works: JSON.parse(g.works) })),
      painted: all("SELECT * FROM painted ORDER BY key"),
      titles: all("SELECT * FROM titles_todo"),
      openings: all("SELECT id, gallery FROM openings"),
    }));`);
  const [g1, g2, g3] = out.galleries;
  assert.equal(g1.bg, "photo-A~r1", "a background photo keeps its version");
  assert.equal(g2.bg, "drawn", "a background photo that is gone becomes the drawn one");
  assert.equal(g3.bg, "garden");
  assert.deepEqual(
    g1.works.map((w) => [w.photo, w.rev, w.ar, w.name, !!w.gone, w.title]),
    [
      ["A", "r1", 1.5, "sea", false, "My"],
      ["gone", "", 1, "", true, ""],
      ["B", "r2", 0.75, "Yellow face", false, ""],
      ["D", "", 1, "", true, ""],
      ["E", "r5", 0.5, "noext", false, ""],
    ],
    "in the same order; version, shape and name from the photo; gone when the photo or its picture is gone",
  );
  assert.deepEqual(g1.works[0].spots, [{ b: [0, 0, 1, 1], to: "g2" }], "the hidden galleries stay");
  assert.deepEqual(g2.works, []);
  assert.equal(g3.works[0].name, "x.tar", "only the last extension goes");
  assert.deepEqual(out.painted, [
    { key: "begin-main", photo: "B", rev: "r2", show: 1 },
    { key: "y-main", photo: "A", rev: "r1", show: 0 },
  ]);
  assert.deepEqual(out.titles, [{ id: "B", title: "Yellow face" }], "only titles that differ from the file name");
  assert.deepEqual(out.openings, [{ id: "o1", gallery: "g1" }]);
});
