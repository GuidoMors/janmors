// A small stand-in for Dropbox, with only what server/dropbox.ts uses.
import { createServer } from "node:http";

/** The start of a JPEG of w by h: enough to measure it. */
export const tinyJpeg = (w, h) =>
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0]);

/** `picture(file, size)` returns the bytes of a scaled photo, or null when it cannot be made. */
export async function fakeDropbox({ port = 0, picture = async (f) => tinyJpeg(f.name.includes("wide") ? 480 : 240, 320) } = {}) {
  const files = new Map(),
    journal = [],
    calls = [];
  let n = 0;
  const state = { reset: false };
  const put = (path, data = Buffer.alloc(0)) => {
    const parts = path.split("/");
    for (let i = 2; i < parts.length; i++) folder(parts.slice(0, i).join("/"));
    const old = files.get(path.toLowerCase());
    return add({
      ".tag": "file",
      id: old?.id ?? `id:f${++n}_-A`,
      name: parts.at(-1),
      path_display: path,
      path_lower: path.toLowerCase(),
      rev: `rev${String(++n).padStart(9, "0")}`,
      server_modified: new Date(1.7e12 + n * 1000).toISOString(),
      size: data.length,
      data,
    });
  };
  const add = (e) => {
    files.set(e.path_lower, e);
    journal.push(e);
    return e;
  };
  const folder = (path) =>
    files.get(path.toLowerCase()) ??
    add({ ".tag": "folder", id: `id:d${++n}`, name: path.split("/").at(-1), path_display: path, path_lower: path.toLowerCase() });
  const remove = (path) => {
    const low = path.toLowerCase();
    if (!files.has(low)) return false;
    for (const k of [...files.keys()]) if (k === low || k.startsWith(low + "/")) files.delete(k);
    journal.push({ ".tag": "deleted", name: low, path_lower: low, path_display: path });
    return true;
  };
  const move = (from, to) => {
    // a folder takes everything inside it along
    const low = from.toLowerCase(),
      all = [...files.values()].filter((f) => f.path_lower === low || f.path_lower.startsWith(low + "/"));
    remove(from);
    for (const f of all) {
      const p = to + f.path_display.slice(from.length);
      add({ ...f, name: p.split("/").at(-1), path_display: p, path_lower: p.toLowerCase() });
    }
  };
  const plain = ({ data, ...e }) => e,
    // a photo by "rev:..." or "id:..."
    byRev = (path) => [...files.values()].find((f) => f[".tag"] === "file" && (`rev:${f.rev}` === path || f.id === path));

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks),
      url = new URL(req.url, "http://x"),
      path = url.pathname.replace(/^\/2\//, "");
    const json = (v, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(v));
    };
    const problem = (s) => json({ error_summary: s }, 409),
      body = () => (raw.length ? JSON.parse(raw) : null);
    calls.push(path);
    if (path === "/oauth2/authorize") {
      res.writeHead(302, { Location: `${url.searchParams.get("redirect_uri")}?code=good&state=${url.searchParams.get("state")}` });
      return res.end();
    }
    if (path === "/oauth2/token") {
      const p = new URLSearchParams(raw.toString());
      if (p.get("grant_type") === "authorization_code" ? p.get("code") !== "good" : p.get("refresh_token") !== "refresh")
        return json({ error: "invalid_grant" }, 400);
      return json({ access_token: "access", expires_in: state.expires ?? 14400, ...(p.get("code") ? { refresh_token: "refresh" } : {}) });
    }
    if (req.headers.authorization !== "Bearer access") return json({}, 401);
    if (path === "users/get_current_account") return json({ name: { display_name: "Test Box" } });
    if (path === "auth/token/revoke") return res.end("null");
    if (path === "files/list_folder") {
      const { path: dir, recursive } = body(),
        all = [...files.values()].filter((f) => recursive !== false || f.path_lower.slice(0, f.path_lower.lastIndexOf("/")) === dir.toLowerCase());
      return json({ entries: all.map(plain), cursor: String(journal.length), has_more: false });
    }
    if (path === "files/list_folder/continue") {
      if (state.reset) {
        state.reset = false;
        return problem("reset/..");
      }
      const from = Number(body().cursor);
      return json({ entries: journal.slice(from).map(plain), cursor: String(journal.length), has_more: false });
    }
    if (path === "files/create_folder_v2") {
      const p = body().path;
      return files.has(p.toLowerCase()) ? problem("path/conflict/folder/..") : json({ metadata: plain(folder(p)) });
    }
    // Dropbox takes "id:..." wherever it takes a path
    const real = (p) => (p.startsWith("id:") ? ([...files.values()].find((f) => f.id === p)?.path_display ?? p) : p);
    if (path === "files/get_metadata") {
      const f = files.get(real(body().path).toLowerCase());
      return f ? json(plain(f)) : problem("path/not_found/..");
    }
    if (path === "files/move_v2") {
      const { to_path, autorename } = body(),
        from_path = real(body().from_path);
      if (!files.has(from_path.toLowerCase())) return problem("from_lookup/not_found/..");
      if (!files.has(to_path.toLowerCase().slice(0, to_path.lastIndexOf("/"))) && to_path.lastIndexOf("/") > 0) return problem("to/not_found/..");
      let p = to_path;
      // only other capitals: the same file
      if (p.toLowerCase() === from_path.toLowerCase()) {
        move(from_path, p);
        return json({ metadata: plain(files.get(p.toLowerCase())) });
      }
      if (autorename === false && files.has(p.toLowerCase())) return problem("to/conflict/folder/..");
      for (let i = 1; files.has(p.toLowerCase()); i++) p = p.replace(/( \(\d+\))?(\.\w+)$/, ` (${i})$2`);
      move(from_path, p);
      return json({ metadata: plain(files.get(p.toLowerCase())) });
    }
    if (path === "files/delete_v2") return remove(real(body().path)) ? json({}) : problem("path_lookup/not_found/..");
    if (path === "files/upload") {
      let { path: p } = JSON.parse(req.headers["dropbox-api-arg"]);
      for (let i = 1; files.has(p.toLowerCase()); i++) p = p.replace(/( \(\d+\))?(\.\w+)$/, ` (${i})$2`);
      return json(plain(put(p, raw)));
    }
    if (path === "files/get_thumbnail_v2") {
      if (state.busy > 0) {
        state.busy--;
        return json({ error_summary: "too_many_requests/.." }, 429);
      }
      const arg = JSON.parse(req.headers["dropbox-api-arg"]),
        f = byRev(arg.resource.path),
        data = f && (await picture(f, arg.size));
      if (!data) return problem("path/not_found/..");
      res.writeHead(200, { "Content-Type": "image/jpeg" });
      return res.end(data);
    }
    if (path === "files/download") {
      const f = byRev(JSON.parse(req.headers["dropbox-api-arg"]).path);
      if (!f) return problem("path/not_found/..");
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Dropbox-API-Result": JSON.stringify({ name: f.name, size: f.data.length }) });
      return res.end(f.data);
    }
    if (path === "files/get_thumbnail_batch") {
      const { entries } = body();
      return json({
        entries: await Promise.all(
          entries.map(async (e) => {
            const f = byRev(e.path),
              data = f && (await picture(f, e.size));
            return data ? { ".tag": "success", thumbnail: data.toString("base64") } : { ".tag": "failure" };
          }),
        ),
      });
    }
    json({ error: path }, 404);
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${server.address().port}`, put, folder, remove, move, files, state, calls, close: () => server.close() };
}
