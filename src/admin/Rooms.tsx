// Loodsloper behind the scenes: a map of the loods with a node for every place. Choose a node to paint its two views
// or place galleries in them. In "Change the map" nodes, rooms, stairs, names and lines can be put right.
import { useEffect, useRef, useState, type PointerEvent as Press } from "react";
import type { Gallery } from "../../shared/show";
import { api, type Opening, type Painted } from "../api";
import { Link, Sure, useAdmin } from "./Admin";
import BoxDrawer, { type Marked } from "./BoxDrawer";
import { diagonal, KINDS, mapFrom, PLACES, placeName, type Kind, type LoodsMap, type Rect } from "./loodsMap";

type Pick = { node: string } | { room: number } | null;
const KIND_NAMES: Record<Kind, string> = {
  room: "Room",
  stairs: "Vertical stairs",
  "stairs-h": "Horizontal stairs",
  "stairs-d": "Diagonal stairs",
  void: "Open space",
  out: "Outside",
  label: "Only text",
};
/** how big a new one is, as a part of the floor's width and of its height */
const newSize = (kind: Kind, vw: number, vh: number) => {
  const wide = vw * 0.04,
    long = vh * 0.2;
  return kind === "stairs" ? [wide, long] : kind === "stairs-h" ? [long, wide] : kind === "stairs-d" ? [long, long] : [vw * 0.2, vh * 0.25];
};
const SIDES = ["main", "reverse"] as const;

export default function Rooms() {
  const { t, attempt, isAdmin } = useAdmin();
  const [painted, setPainted] = useState<Record<string, Painted>>({}),
    [openings, setOpenings] = useState<Opening[]>([]),
    [galleries, setGalleries] = useState<Gallery[]>([]),
    [saved, setSaved] = useState<LoodsMap | null>(null),
    [version, setVersion] = useState(0);
  const [floor, setFloor] = useState(""),
    [sel, setSel] = useState(""),
    [find, setFind] = useState(""),
    // placing galleries in one view
    [open, setOpen] = useState(""),
    [marks, setMarks] = useState<Marked[]>([]);
  // changing the map
  const [draft, setDraft] = useState<LoodsMap | null>(null),
    [tool, setTool] = useState<"move" | "link">("move"),
    [picked, setPicked] = useState<Pick>(null),
    [from, setFrom] = useState(""),
    [reset, setReset] = useState(false),
    [names, setNames] = useState(false);

  const load = async () => {
    const [r, g] = await Promise.all([api.rooms(), api.galleries()]);
    setPainted(r.painted);
    setOpenings(r.openings);
    setGalleries(g.galleries);
    return r.openings;
  };
  useEffect(() => {
    void attempt(async () => {
      const [m] = await Promise.all([api.map(), load()]);
      const full = mapFrom(m.map);
      setSaved(full);
      setVersion(m.version);
      setFloor(full.floors[0].id);
    });
  }, []);

  const map = draft ?? saved;
  if (!map) return <h1>Loodsloper</h1>;
  const F = map.floors.find((f) => f.id === floor) ?? map.floors[0];
  const name = (id: string) => placeName(map, id, t);
  const of = (view: string) => openings.filter((o) => o.room === view);
  const src = (view: string, small: boolean) => (painted[view]?.show ? painted[view][small ? "small" : "src"] : `/rooms/${small ? "small/" : ""}${view}.webp`);
  const isPainted = (id: string) => SIDES.some((s) => painted[`${id}-${s}`]);
  const galleriesIn = (id: string) => SIDES.reduce((n, s) => n + of(`${id}-${s}`).length, 0);
  const linked = (id: string) => map.edges.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
  const choose = (id: string) => {
    setSel(id);
    setFloor(map.nodes[id].f);
    setFind("");
  };

  // ---- painted or original, and galleries in a view
  const version_ = (view: string, show: boolean) =>
    void attempt(async () => {
      await api.showRoom(view, show);
      setPainted({ ...painted, [view]: { ...painted[view], show } });
    });
  const start = (view: string) =>
    void attempt(async () => {
      // reads the room again first, so places that someone else just made are not lost
      setMarks((await load()).filter((o) => o.room === view).map((o) => ({ b: o.b, to: o.gallery })));
      setOpen(view);
    });

  // ---- changing the map
  const change = (f: (m: LoodsMap) => LoodsMap) => setDraft((d) => d && f(d));
  const setRoom = (i: number, r: Partial<Rect>) =>
    change((m) => ({ ...m, floors: m.floors.map((x) => (x.id === F.id ? { ...x, rooms: x.rooms.map((y, j) => (j === i ? { ...y, ...r } : y)) } : x)) }));
  const addRoom = (kind: Kind) => {
    const [vx, vy, vw, vh] = F.vb,
      [w, h] = newSize(kind, vw, vh).map(Math.round);
    const r: Rect = { r: [Math.round(vx + (vw - w) / 2), Math.round(vy + (vh - h) / 2), w, h], label: kind === "room" ? t("New room") : "", kind };
    change((m) => ({ ...m, floors: m.floors.map((x) => (x.id === F.id ? { ...x, rooms: [...x.rooms, r] } : x)) }));
    setPicked({ room: F.rooms.length });
  };
  const toggleEdge = (a: string, b: string) =>
    change((m) => {
      const has = m.edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      return { ...m, edges: has ? m.edges.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a))) : [...m.edges, [a, b]] };
    });
  const edit = () => {
    setDraft(saved);
    setTool("move");
    setPicked(sel ? { node: sel } : null);
    setFrom("");
  };
  const stop = () => {
    setDraft(null);
    setPicked(null);
    setReset(false);
  };
  const store = () =>
    draft &&
    void attempt(async () => {
      const r = await api.saveMap(draft, version);
      setSaved(draft);
      setVersion(r.version);
      stop();
    }, t("Saved"));
  const tap = (id: string) => {
    if (!draft) return choose(id);
    if (tool === "move") return setPicked({ node: id });
    if (!from) return setFrom(id);
    if (from !== id) toggleEdge(from, id);
    setFrom("");
  };

  const pickedNode = picked && "node" in picked ? picked.node : "",
    pickedRoom = picked && "room" in picked ? F.rooms[picked.room] : undefined;
  const found = find.trim() ? PLACES.filter((p) => name(p).toLowerCase().includes(find.trim().toLowerCase())).slice(0, 8) : [];

  return (
    <>
      <header className="loods-head">
        <h1>Loodsloper</h1>
        <div role="group" aria-label={t("Floor")} className="switch loods-floors">
          {map.floors.map((f) => (
            <button key={f.id} aria-pressed={f.id === F.id} onClick={() => setFloor(f.id)}>
              {t(f.name)}
            </button>
          ))}
        </div>
        {!draft && (
          <>
            <div className="loods-find">
              <input type="search" aria-label={t("Search a place")} placeholder={t("Search a place")} value={find} onChange={(e) => setFind(e.target.value)} />
              {found.length > 0 && (
                <div className="loods-found">
                  {found.map((p) => (
                    <button key={p} onClick={() => choose(p)}>
                      {name(p)}
                      <small>{t(map.floors.find((f) => f.id === map.nodes[p].f)?.name ?? "")}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {isAdmin && (
              <button className="b line" onClick={edit}>
                {t("Change the map")}
              </button>
            )}
          </>
        )}
      </header>
      {!draft && (
        <div className="loods-legend" aria-hidden="true">
          <span>
            <i className="lmap-dot" />
            {t("Original photo")}
          </span>
          <span>
            <i className="lmap-dot painted" />
            {t("Painted")}
          </span>
          <span>
            <i className="lmap-count">2</i>
            {t("Galleries")}
          </span>
        </div>
      )}
      <div className="loods-page">
        <MapView
          key={F.id}
          map={map}
          floor={F.id}
          editing={!!draft}
          names={names}
          tool={tool}
          sel={draft ? pickedNode || from : sel}
          pickedRoom={picked && "room" in picked ? picked.room : -1}
          name={name}
          painted={isPainted}
          count={galleriesIn}
          onTap={tap}
          onPickRoom={(i) => setPicked({ room: i })}
          onMove={(id, x, y) => change((m) => ({ ...m, nodes: { ...m.nodes, [id]: { ...m.nodes[id], x, y } } }))}
          onRoom={setRoom}
        />
        {draft ? (
          <aside className="loods-side" aria-label={t("Change the map")}>
            <div role="group" aria-label={t("Tool")} className="switch">
              <button aria-pressed={tool === "move"} onClick={() => (setTool("move"), setFrom(""))}>
                {t("Move")}
              </button>
              <button aria-pressed={tool === "link"} onClick={() => (setTool("link"), setPicked(null))}>
                {t("Connect")}
              </button>
            </div>
            <p className="loods-hint">
              {tool === "move"
                ? t("Drag places and rooms to where they belong. Drag the corner of a room to make it bigger or smaller. Tap one to change its name.")
                : from
                  ? t("Now tap the place to connect “{name}” with. Tap a line's two places again to take the line away.", { name: name(from) })
                  : t("Tap two places to draw a line between them, or to take the line away.")}
            </p>
            <label className="loods-check">
              <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />
              {t("Show all names")}
            </label>
            <div className="row">
              <button className="b line" onClick={() => addRoom("room")}>
                {t("Add a room")}
              </button>
              <button className="b line" onClick={() => addRoom("stairs")}>
                {t("Add vertical stairs")}
              </button>
              <button className="b line" onClick={() => addRoom("stairs-h")}>
                {t("Add horizontal stairs")}
              </button>
              <button className="b line" onClick={() => addRoom("stairs-d")}>
                {t("Add diagonal stairs")}
              </button>
              <button className="b line" onClick={() => addRoom("label")}>
                {t("Add text")}
              </button>
            </div>
            {pickedNode && (
              <section className="loods-box" aria-label={t("Place")}>
                <label>
                  {t("Name")}
                  <input
                    value={draft.names[pickedNode] ?? ""}
                    placeholder={placeName({ ...draft, names: {} }, pickedNode, t)}
                    maxLength={80}
                    onChange={(e) => change((m) => ({ ...m, names: { ...m.names, [pickedNode]: e.target.value } }))}
                  />
                </label>
                <label>
                  {t("Floor")}
                  <select
                    value={draft.nodes[pickedNode].f}
                    onChange={(e) => {
                      const f = e.target.value;
                      change((m) => ({ ...m, nodes: { ...m.nodes, [pickedNode]: { ...m.nodes[pickedNode], f } } }));
                      setFloor(f);
                    }}
                  >
                    {draft.floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {t(f.name)}
                      </option>
                    ))}
                  </select>
                </label>
                <strong>{t("Lines to")}</strong>
                {linked(pickedNode).length === 0 && <small>{t("No lines yet. Choose Connect to draw one.")}</small>}
                {linked(pickedNode).map((o) => (
                  <div key={o} className="loods-line">
                    <span>{name(o)}</span>
                    <button className="danger" aria-label={t("Take away the line to {name}", { name: name(o) })} onClick={() => toggleEdge(pickedNode, o)}>
                      ×
                    </button>
                  </div>
                ))}
              </section>
            )}
            {pickedRoom && picked && "room" in picked && (
              <section className="loods-box" aria-label={t("Room")}>
                <label>
                  {t("Text")}
                  <input value={pickedRoom.label} maxLength={60} onChange={(e) => setRoom(picked.room, { label: e.target.value })} />
                </label>
                <label>
                  {t("What it is")}
                  <select value={pickedRoom.kind} onChange={(e) => setRoom(picked.room, { kind: e.target.value as Kind })}>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(KIND_NAMES[k])}
                      </option>
                    ))}
                  </select>
                </label>
                {pickedRoom.kind === "stairs-d" && (
                  <label className="loods-check">
                    <input type="checkbox" checked={!!pickedRoom.flip} onChange={(e) => setRoom(picked.room, { flip: e.target.checked || undefined })} />
                    {t("Mirror the stairs")}
                  </label>
                )}
                <label className="loods-check">
                  <input type="checkbox" checked={pickedRoom.at === "br"} onChange={(e) => setRoom(picked.room, { at: e.target.checked ? "br" : undefined })} />
                  {t("Text at the bottom right")}
                </label>
                <button
                  className="danger"
                  onClick={() => {
                    const i = picked.room;
                    change((m) => ({ ...m, floors: m.floors.map((x) => (x.id === F.id ? { ...x, rooms: x.rooms.filter((_, j) => j !== i) } : x)) }));
                    setPicked(null);
                  }}
                >
                  {t("Delete")}
                </button>
              </section>
            )}
            <label>
              {t("Name of this floor")}
              <input
                value={t(F.name)}
                maxLength={60}
                onChange={(e) => change((m) => ({ ...m, floors: m.floors.map((x) => (x.id === F.id ? { ...x, name: e.target.value } : x)) }))}
              />
            </label>
            <div className="row">
              <button className="b red" onClick={store}>
                {t("Save the map")}
              </button>
              <button className="b line" onClick={stop}>
                {t("Cancel")}
              </button>
            </div>
            {!reset ? (
              <button className="danger loods-reset" onClick={() => setReset(true)}>
                {t("Back to the first version")}
              </button>
            ) : (
              <Sure
                question={t("Put every place, room and line back as it was at first? Nothing is saved until you press Save the map.")}
                yes={t("Yes, put it back")}
                no={t("Keep")}
                onYes={() => {
                  setDraft(mapFrom(null));
                  setPicked(null);
                  setReset(false);
                }}
                onNo={() => setReset(false)}
              />
            )}
          </aside>
        ) : (
          sel && (
            <aside className="loods-side" aria-label={t("Chosen place")}>
              <div className="loods-title">
                <div>
                  <small>{t(map.floors.find((f) => f.id === map.nodes[sel].f)?.name ?? "")}</small>
                  <h2>{name(sel)}</h2>
                </div>
                <button className="chosen-close" aria-label={t("Close")} onClick={() => setSel("")}>
                  ×
                </button>
              </div>
              {SIDES.map((side) => {
                const view = `${sel}-${side}`,
                  p = painted[view],
                  o = of(view);
                return (
                  <section key={view} className="loods-box" aria-label={t(side === "main" ? "Front side" : "Back side")}>
                    <div className="loods-side-head">
                      <strong>{t(side === "main" ? "Front side" : "Back side")}</strong>
                      <span className={p ? "loods-chip painted" : "loods-chip"}>{t(p ? "Painted" : "Original photo")}</span>
                    </div>
                    <div className="rooms-photo">
                      <img loading="lazy" alt="" src={src(view, true)} />
                      {o.map((x) => (
                        <span key={x.id} style={{ left: `${x.b[0] * 100}%`, top: `${x.b[1] * 100}%`, width: `${x.b[2] * 100}%`, height: `${x.b[3] * 100}%` }} />
                      ))}
                    </div>
                    <div className="row">
                      <Link to={`/admin/paint?room=${view}`} className="b blue">
                        {t(p ? "Keep painting" : "Paint on it")}
                      </Link>
                      <button className="b line" onClick={() => start(view)}>
                        {t("Galleries")}
                        {o.length ? ` (${o.length})` : ""}
                      </button>
                    </div>
                    {p && (
                      <div role="group" aria-label={t("Which version visitors see")} className="switch">
                        <button aria-pressed={p.show} onClick={() => version_(view, true)}>
                          {t("Painted version")}
                        </button>
                        <button aria-pressed={!p.show} onClick={() => version_(view, false)}>
                          {t("Original photo")}
                        </button>
                      </div>
                    )}
                  </section>
                );
              })}
              {linked(sel).length > 0 && (
                <div>
                  <strong className="loods-small">{t("From here you walk to")}</strong>
                  <div className="loods-chips">
                    {linked(sel).map((o) => (
                      <button key={o} onClick={() => choose(o)}>
                        {name(o)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          )
        )}
      </div>
      {open && (
        <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && setOpen("")}>
          <div role="dialog" aria-modal="true" aria-label={t("Galleries")} className="modal">
            <BoxDrawer
              src={src(open, false)}
              ar={4 / 3}
              marks={marks}
              galleries={galleries}
              onChange={setMarks}
              title={`${name(open.replace(/-(main|reverse)$/, ""))} · ${t(open.endsWith("-main") ? "Front side" : "Back side")}`}
              help={t("Drag a box around something in the room, then choose which gallery opens there.")}
            />
            <div className="row">
              <button
                className="b red"
                onClick={() =>
                  void attempt(async () => {
                    await api.saveOpenings(
                      open,
                      marks.map((m) => ({ b: m.b, gallery: m.to })),
                    );
                    await load();
                    setOpen("");
                  }, t("Saved"))
                }
              >
                {t("Save")}
              </button>
              <button className="b line" onClick={() => setOpen("")}>
                {t("Cancel")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

interface MapProps {
  map: LoodsMap;
  names: boolean;
  floor: string;
  editing: boolean;
  tool: "move" | "link";
  sel: string;
  pickedRoom: number;
  name: (id: string) => string;
  painted: (id: string) => boolean;
  count: (id: string) => number;
  onTap: (id: string) => void;
  onPickRoom: (i: number) => void;
  onMove: (id: string, x: number, y: number) => void;
  onRoom: (i: number, r: Partial<Rect>) => void;
}

function Diagonal({ r }: { r: Rect }) {
  const [, , w, h] = r.r,
    d = diagonal(w, h, r.flip);
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <path className="outline" d={d.outline} />
      <path d={d.steps} />
    </svg>
  );
}

/** One floor of the map. While changing the map, places and rooms can be dragged, and rooms resized by their corner. */
function MapView({ map, names, floor, editing, tool, sel, pickedRoom, name, painted, count, onTap, onPickRoom, onMove, onRoom }: MapProps) {
  const F = map.floors.find((f) => f.id === floor)!,
    [vx, vy, vw, vh] = F.vb;
  const box = useRef<HTMLDivElement>(null),
    drag = useRef<{ what: "node" | "room" | "grip"; id: string; i: number; at: number[]; start: number[]; moved: boolean } | null>(null);
  const units = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return [vx + ((e.clientX - r.left) / r.width) * vw, vy + ((e.clientY - r.top) / r.height) * vh];
  };
  const pct = (x: number, y: number) => ({ left: `${((x - vx) / vw) * 100}%`, top: `${((y - vy) / vh) * 100}%` });
  const begin = (e: Press, what: "node" | "room" | "grip", id: string, i: number, start: number[]) => {
    if (!editing || (tool === "link" && what !== "node")) return;
    if (tool === "link") return;
    e.stopPropagation();
    box.current!.setPointerCapture(e.pointerId);
    drag.current = { what, id, i, at: units(e), start, moved: false };
  };
  const move = (e: Press) => {
    const d = drag.current;
    if (!d) return;
    const q = units(e),
      dx = q[0] - d.at[0],
      dy = q[1] - d.at[1];
    if (!d.moved && Math.hypot((dx / vw) * box.current!.clientWidth, (dy / vh) * box.current!.clientHeight) < 4) return;
    d.moved = true;
    const R = Math.round;
    if (d.what === "node") onMove(d.id, R(d.start[0] + dx), R(d.start[1] + dy));
    else if (d.what === "room") onRoom(d.i, { r: [R(d.start[0] + dx), R(d.start[1] + dy), d.start[2], d.start[3]] });
    else onRoom(d.i, { r: [d.start[0], d.start[1], Math.max(6, R(d.start[2] + dx)), Math.max(6, R(d.start[3] + dy))] });
  };
  // what was dragged or tapped is the one the panel then shows
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.what === "node") onTap(d.id);
    else onPickRoom(d.i);
  };
  const here = Object.entries(map.nodes).filter(([, s]) => s.f === floor);
  const edges = map.edges
    .map(([a, b]) => [map.nodes[a], map.nodes[b]])
    .filter(([a, b]) => a && b && a.f === floor && b.f === floor)
    .map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`)
    .join("");
  return (
    <div className="loods-map">
      <div
        ref={box}
        className={"lmap" + (editing ? " editing" : "") + (editing && names ? " names" : "")}
        style={{ aspectRatio: `${vw} / ${vh}`, width: `min(100%, calc((100dvh - 250px) * ${vw / vh}))` }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={() => (drag.current = null)}
      >
        {F.rooms.map((r, i) => (
          <div
            key={i}
            className={`lmap-room ${r.kind}` + (i === pickedRoom ? " picked" : "")}
            style={{ ...pct(r.r[0], r.r[1]), width: `${(r.r[2] / vw) * 100}%`, height: `${(r.r[3] / vh) * 100}%` }}
            onPointerDown={(e) => begin(e, "room", "", i, r.r)}
          >
            {r.kind === "stairs-d" && <Diagonal r={r} />}
            {r.label && <span className={r.at === "br" ? "br" : ""}>{r.label}</span>}
            {editing && tool === "move" && <i className="lmap-grip" onPointerDown={(e) => begin(e, "grip", "", i, r.r)} />}
          </div>
        ))}
        <svg aria-hidden="true" viewBox={F.vb.join(" ")} preserveAspectRatio="none">
          <path d={edges} />
        </svg>
        {here.map(([id, s]) => {
          const n = count(id);
          return (
            <button
              key={id}
              className={"lmap-node" + (painted(id) ? " painted" : "") + (id === sel ? " on" : "")}
              style={pct(s.x, s.y)}
              aria-label={name(id)}
              aria-pressed={id === sel}
              title={name(id)}
              onPointerDown={(e) => begin(e, "node", id, -1, [s.x, s.y])}
              // a click from the keyboard has no pointer before it
              onClick={(e) => (!editing || tool === "link" || e.detail === 0) && onTap(id)}
            >
              {n > 0 && !editing && <i className="lmap-count">{n}</i>}
              {editing && <span className="lmap-name">{name(id)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
