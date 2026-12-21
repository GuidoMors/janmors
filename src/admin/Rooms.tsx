// Loodsloper behind the scenes: which version of a view visitors see, and which places open a gallery.
import { useEffect, useState } from "react";
import type { Gallery } from "../../shared/show";
import { api, type Opening, type Painted } from "../api";
import { VIEWS } from "../loodsloper/Loodsloper";
import { Link, useAdmin } from "./Admin";
import BoxDrawer, { type Marked } from "./BoxDrawer";
import { roomName } from "./roomNames";

const KEYS = Object.keys(VIEWS);

export default function Rooms() {
  const { t, isAdmin, attempt } = useAdmin();
  const [painted, setPainted] = useState<Record<string, Painted>>({}),
    [openings, setOpenings] = useState<Opening[]>([]),
    [galleries, setGalleries] = useState<Gallery[]>([]);
  const [open, setOpen] = useState(""),
    [marks, setMarks] = useState<Marked[]>([]),
    [find, setFind] = useState(""),
    [only, setOnly] = useState(false),
    [ready, setReady] = useState(false);
  const load = async () => {
    const [r, g] = await Promise.all([api.rooms(), api.galleries()]);
    setPainted(r.painted);
    setOpenings(r.openings);
    setGalleries(g.galleries);
    setReady(true);
    return r.openings;
  };
  useEffect(() => {
    void attempt(load);
  }, []);

  const of = (key: string) => openings.filter((o) => o.room === key);
  // reads the room again first, so places that someone else just made are not lost
  const start = (key: string) =>
    void attempt(async () => {
      setMarks((await load()).filter((o) => o.room === key).map((o) => ({ b: o.b, to: o.gallery })));
      setOpen(key);
    });
  const version = (key: string, show: boolean) =>
    void attempt(async () => {
      await api.showRoom(key, show);
      setPainted({ ...painted, [key]: { ...painted[key], show } });
    });
  const src = (key: string, small: boolean) => (painted[key]?.show ? painted[key][small ? "small" : "src"] : `/rooms/${small ? "small/" : ""}${key}.webp`);
  const list = KEYS.filter((k) => roomName(k, t).toLowerCase().includes(find.trim().toLowerCase()) && (!only || painted[k] || of(k).length));

  return (
    <>
      <header>
        <h1>Loodsloper</h1>
        <input type="search" aria-label={t("Search a room")} placeholder={t("Search a room")} value={find} onChange={(e) => setFind(e.target.value)} />
        <button className="b line" aria-pressed={only} onClick={() => setOnly(!only)}>
          {t("Only changed rooms")}
        </button>
      </header>
      <p>
        {t(
          isAdmin
            ? "Paint on a room and visitors walk through your version. The original photo always stays. Under Galleries you choose which places in a room open a gallery."
            : "Choose which places in a room open a gallery. Only admins can paint on a room.",
        )}
      </p>
      {ready && (
        <div className="rooms">
          {list.map((k) => (
            <div key={k} className={k === open ? "wide" : ""}>
              {k === open ? (
                <>
                  <BoxDrawer
                    src={src(k, false)}
                    ar={4 / 3}
                    marks={marks}
                    galleries={galleries}
                    onChange={setMarks}
                    title={roomName(k, t)}
                    help={t("Drag a box around something in the room, then choose which gallery opens there.")}
                  />
                  <div className="row">
                    <button
                      className="b red"
                      onClick={() =>
                        void attempt(async () => {
                          await api.saveOpenings(
                            k,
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
                </>
              ) : (
                <>
                  <div className="rooms-photo">
                    <img loading="lazy" alt="" src={src(k, true)} />
                    {of(k).map((o) => (
                      <span key={o.id} style={{ left: `${o.b[0] * 100}%`, top: `${o.b[1] * 100}%`, width: `${o.b[2] * 100}%`, height: `${o.b[3] * 100}%` }} />
                    ))}
                  </div>
                  <strong>{roomName(k, t)}</strong>
                  <div className="row">
                    {isAdmin && (
                      <Link to={`/admin/paint?room=${k}`} className="b blue">
                        {t(painted[k] ? "Keep painting" : "Paint on it")}
                      </Link>
                    )}
                    <button className={isAdmin ? "b line" : "b blue"} onClick={() => start(k)}>
                      {t("Galleries")}
                      {of(k).length ? ` (${of(k).length})` : ""}
                    </button>
                  </div>
                  {isAdmin && painted[k] && (
                    <div role="group" aria-label={t("Which version visitors see")} className="switch">
                      <button aria-pressed={painted[k].show} onClick={() => version(k, true)}>
                        {t("Painted version")}
                      </button>
                      <button aria-pressed={!painted[k].show} onClick={() => version(k, false)}>
                        {t("Original photo")}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
