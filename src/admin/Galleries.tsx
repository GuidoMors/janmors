// Making galleries: the look, the background, the works and the galleries hidden inside them.
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { BACKGROUNDS, bgOf, buildShow, ownBg, photoSrc, TEXT_MAX, type Gallery, type GalleryWork, type Photo } from "../../shared/show";
import { folderOf } from "../../shared/folder";
import { api } from "../api";
import { guard, usePlace } from "../router";
import ShowView from "../show/ShowView";
import { healed, PhotoPicker, Sure, useAdmin } from "./Admin";
import { fileGallery, filing, onFiled, useFiling } from "./filing";
import { shapeOf } from "./library";
import LookPreview from "./LookPreview";
import SpotMaker from "./SpotMaker";
import { forUpload } from "./picture";

const LOOKS: Record<string, { name: string; ground?: string }> = {
  plain: { name: "Plain gallery", ground: "A calm light wall, so the works speak for themselves." },
  line: { name: "Washing line" },
  over: { name: "Painted over", ground: "The paintings fill the whole screen." },
  stack: { name: "The stack" },
  dive: { name: "Dive into the paint", ground: "The paintings fill the whole screen." },
  shards: { name: "Cut to pieces", ground: "Mixed from the colours of the painting you are looking at." },
  torch: { name: "Night in the loods", ground: "The asphalt floor of the loods." },
};
const GROUNDS: Record<string, string> = {
  garden: "Real garden",
  evening: "Garden at night",
  wall: "Outside wall",
  lamps: "Under the lamps",
  studio: "Loods floor",
  attic: "Wooden attic",
  piano: "By the piano",
};

/** crypto.randomUUID does not exist on plain http and on older iPads */
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

export default function Galleries() {
  const { t, photos, state, attempt, refresh } = useAdmin(),
    { query } = usePlace();
  const [saved, setSaved] = useState<Gallery[] | null>(null),
    [drafts, setDrafts] = useState<Record<string, Gallery>>({}),
    [id, setId] = useState(() => filing()?.gallery ?? "");
  const [pick, setPick] = useState<"" | "works" | "ground">(query.has("add") ? "works" : ""),
    [sel, setSel] = useState(0),
    [ask, setAsk] = useState(false),
    [preview, setPreview] = useState<string[]>([]),
    [naming, setNaming] = useState(false),
    [bgOpen, setBgOpen] = useState(false),
    [hiding, setHiding] = useState(false);
  // while photos move to a gallery's folder: how far it is. The saved galleries change along, so this page waits
  const busy = useFiling(),
    moving = busy && (busy.all ? t("Moving {n} of {all}…", { n: busy.n, all: busy.all }) : t("One moment…"));
  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  useEffect(() => {
    void attempt(async () => {
      const { galleries } = await api.galleries();
      setSaved(galleries);
      setId((i) => i || (galleries[0]?.id ?? ""));
    });
  }, []);
  useEffect(
    () =>
      onFiled(
        () =>
          void api.galleries().then(
            (r) => setSaved(r.galleries),
            () => {},
          ),
      ),
    [],
  );
  // what you changed stays while you look at other galleries, until you save or leave this page
  const all = useMemo(() => {
    const list = saved ?? [];
    return [...list.map((g) => drafts[g.id] ?? g), ...Object.values(drafts).filter((d) => !list.some((g) => g.id === d.id))];
  }, [saved, drafts]);
  const g = all.find((x) => x.id === id),
    dirty = Object.keys(drafts).length > 0;
  useEffect(() => {
    if (!dirty) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stop);
    guard.ask = () => {
      const ok = confirm(t("You have galleries that are not saved. Leave anyway?"));
      if (ok) guard.ask = null;
      return ok;
    };
    return () => {
      removeEventListener("beforeunload", stop);
      guard.ask = null;
    };
  }, [dirty, t]);

  const edit = (change: Partial<Gallery>) => {
    if (g) setDrafts((d) => ({ ...d, [g.id]: { ...(d[g.id] ?? g), ...change } }));
  };
  const choose = (next: string) => {
    setId(next);
    setSel(0);
    setPick("");
    setAsk(false);
    setNaming(false);
    setHiding(false);
  };
  const make = () => {
    const n: Gallery = { id: newId(), name: t("New gallery"), look: "line", bg: "drawn", works: [], version: 0 };
    setDrafts((d) => ({ ...d, [n.id]: n }));
    choose(n.id);
    setNaming(true);
  };
  const save = () =>
    g &&
    attempt(async () => {
      // what the works know of their photos is brought up to date from the list; a photo that is not in Dropbox any more is marked
      const known = state === "ready" && photos.length > 0;
      const works = await Promise.all(
        g.works.map(async (w) => {
          const p = byId.get(w.photo);
          if (!p) return known ? { ...w, gone: true } : w;
          return { ...w, rev: p.rev, name: p.title, ar: p.rev === w.rev && w.ar > 0 ? w.ar : await shapeOf(photoSrc(p, "s")), gone: undefined };
        }),
      );
      const own = ownBg(g.bg),
        ownP = own && byId.get(own.id),
        fresh = { ...g, works, bg: ownP ? bgOf(ownP) : g.bg };
      const { version } = await api.saveGallery(fresh),
        next = { ...fresh, version };
      setSaved((l) => (l!.some((x) => x.id === g.id) ? l!.map((x) => (x.id === g.id ? next : x)) : [...l!, next]));
      setDrafts(({ [g.id]: _, ...rest }) => rest);
    }, t("Saved"));
  const remove = () =>
    g &&
    attempt(async () => {
      if (g.version) await api.deleteGallery(g.id);
      const rest = all.filter((x) => x.id !== g.id);
      setSaved((l) => l!.filter((x) => x.id !== g.id));
      setDrafts(({ [g.id]: _, ...d }) => d);
      choose(rest[0]?.id ?? "");
    });

  const shows = useMemo(() => new Map(all.map((x) => [x.id, x])), [all]);
  const load = useCallback(
    async (x: string) => {
      const one = shows.get(x);
      if (!one) throw new Error("This gallery is no longer there.");
      return buildShow(one, shows, (k) => byId.get(k)?.k);
    },
    [shows, byId],
  );

  if (!saved) return <h1>{t("Galleries")}</h1>;
  // a work keeps the shape of its photo, from its small picture, which the list of photos has shown already
  const add = (p: Photo) => {
    if (!g) return;
    const gid = g.id,
      start = g;
    void shapeOf(photoSrc(p, "s")).then((ar) =>
      setDrafts((d) => {
        const cur = d[gid] ?? start;
        // a photo is in a gallery only once, also after two quick taps
        if (cur.works.some((w) => w.photo === p.id)) return d;
        return { ...d, [gid]: { ...cur, works: [...cur.works, { photo: p.id, rev: p.rev, ar, name: p.title, title: "", spots: [] }] } };
      }),
    );
  };
  const setWork = (i: number, change: Partial<GalleryWork>) => edit({ works: g!.works.map((w, j) => (j === i ? { ...w, ...change } : w)) });
  const swap = (i: number, j: number) => {
    const w = [...g!.works];
    [w[i], w[j]] = [w[j], w[i]];
    edit({ works: w });
    setSel(j);
  };
  // the photos that are still in Dropbox: when all of them are in the folder of this gallery there is nothing to move
  const inDropbox = g ? g.works.flatMap((w) => byId.get(w.photo) ?? []) : [],
    filed = !!g && inDropbox.length > 0 && inDropbox.every((p) => p.folder === folderOf(g.name));
  const wanted = byId.get(query.get("add") ?? "");
  const work = g?.works[sel],
    photo = work && byId.get(work.photo),
    own = g && ownBg(g.bg) ? byId.get(ownBg(g.bg)!.id) : undefined;
  const others = all.filter((x) => x.id !== id && x.version > 0);
  const marks = work ? work.spots.filter((s) => others.some((o) => o.id === s.to)) : [];
  const hidden = (w: GalleryWork) => w.spots.filter((s) => others.some((o) => o.id === s.to)).length;
  const fixedGround = g ? LOOKS[g.look].ground : undefined;

  return (
    <div className="cols photos-page" inert={!!moving}>
      {/* the galleries: a light blue bar of their own, like the folders on the photos page */}
      <div className="folders-bar">
        <section aria-label={t("Your galleries")} className="folders">
          <h1>{t("Galleries")}</h1>
          <div className="gal-new">
            <button className="b line" onClick={make}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
                <path d="M8 2v12M2 8h12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
              {t("New gallery")}
            </button>
          </div>
          {all.map((x) => (
            <button key={x.id} className="gal-item" aria-pressed={x.id === id} onClick={() => choose(x.id)}>
              <strong>
                {x.name || t("No name")}
                {drafts[x.id] ? " *" : ""}
              </strong>
              <span>
                {t(LOOKS[x.look].name)} · {t(x.works.length === 1 ? "1 work" : "{n} works", { n: x.works.length })}
              </span>
            </button>
          ))}
        </section>
      </div>
      <div className="gal-main">
        {moving && (
          <p role="status" className="gal-moving">
            {moving}
          </p>
        )}
        {wanted && (
          <div className="wanted">
            <img alt="" src={photoSrc(wanted, "s")} />
            <p>{t("Choose a gallery for “{name}”, then add it.", { name: wanted.title })}</p>
            {g && (
              <button className="b blue" disabled={g.works.some((w) => w.photo === wanted.id)} onClick={() => add(wanted)}>
                {g.works.some((w) => w.photo === wanted.id) ? t("It is in this gallery") : t("Add to “{name}”", { name: g.name })}
              </button>
            )}
          </div>
        )}
        {!g ? (
          <p className="gal-empty">{t("There are no galleries yet. Make the first one.")}</p>
        ) : (
          <>
            <section aria-label={t("Name")} className="gal-row gal-name">
              {naming ? (
                <form
                  className="gal-naming"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setNaming(false);
                  }}
                >
                  <label>
                    {t("Name of this gallery")}
                    <input autoFocus className="big-name" maxLength={120} value={g.name} onChange={(e) => edit({ name: e.target.value })} />
                  </label>
                  <button className="b blue">{t("Done")}</button>
                </form>
              ) : (
                <>
                  <h2 className="gal-title">{g.name || t("No name")}</h2>
                  <button className="gal-pencil" aria-label={t("Change the name")} title={t("Change the name")} onClick={() => setNaming(true)}>
                    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                      <path d="M3 17l1-4L14 3l3 3L7 16Z" />
                      <path d="M12 5l3 3" />
                    </svg>
                  </button>
                </>
              )}
            </section>
            <section aria-label={t("Save and look")} className="gal-row gal-actions">
              <button className="b blue" onClick={() => setPreview([g.id])}>
                <svg aria-hidden="true" width="24" height="18" viewBox="0 0 24 18" fill="none" stroke="#fff" strokeWidth="2">
                  <path d="M1.500 9C5 3.500 8.500 1.500 12 1.500S19 3.500 22.500 9C19 14.500 15.500 16.500 12 16.500S5 14.500 1.500 9Z" />
                  <circle cx="12" cy="9" r="3.200" />
                </svg>
                {t("Preview")}
              </button>
              <button className="b red" disabled={!drafts[g.id]} onClick={() => void save()}>
                {t(drafts[g.id] ? "Save gallery" : "Saved")}
              </button>
              {drafts[g.id] && <small>{t("Unsaved changes")}</small>}
              {!ask && (
                <button className="danger gal-delete" onClick={() => setAsk(true)}>
                  {t("Delete gallery")}
                </button>
              )}
              {ask && (
                <Sure
                  question={t("Delete this gallery? The photos stay in Dropbox.")}
                  yes={t("Yes, delete it")}
                  no={t("Keep")}
                  onYes={() => void remove()}
                  onNo={() => setAsk(false)}
                />
              )}
            </section>
            <section aria-label={t("Look")} className="gal-row">
              <h2>{t("Look")}</h2>
              <div className="looks">
                {Object.entries(LOOKS).map(([k, l]) => (
                  <button key={k} aria-pressed={g.look === k} aria-label={t(l.name)} title={t(l.name)} onClick={() => edit({ look: k })}>
                    <LookPreview look={k} />
                  </button>
                ))}
              </div>
            </section>
            <section aria-label={t("Background")} className="gal-row">
              <h2>{t("Background")}</h2>
              {fixedGround ? (
                <p>{t(fixedGround)}</p>
              ) : (
                <div className="gal-bg">
                  <figure>
                    {own ? <img alt="" src={photoSrc(own, "m")} /> : <span className={g.bg === "evening" ? "night" : ""} style={groundStyle(g.bg, g.look)} />}
                    <figcaption>{own ? own.title : t(groundName(g.bg, g.look))}</figcaption>
                  </figure>
                  <button className="b line" onClick={() => setBgOpen(true)}>
                    <svg
                      aria-hidden="true"
                      width="22"
                      height="18"
                      viewBox="0 0 28 22"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    >
                      <path d="M2 2h24v18H2ZM2 17l7-7 6 6 4-4 7 6" />
                    </svg>
                    {t("Choose another background")}
                  </button>
                </div>
              )}
            </section>
            <section aria-label={t("Works")} className="gal-row">
              <div className="gal-file">
                <button
                  className="b line"
                  disabled={!!moving || filed || dirty || !g.works.length || state !== "ready"}
                  onClick={() => void fileGallery(g, () => refresh().then(healed))}
                >
                  {t(filed ? "All images are already in this gallery folder" : "Move images to this gallery folder")}
                </button>
                {dirty && !filed && <small>{t("Save your changes first.")}</small>}
              </div>
              <div className="gal-works">
                {g.works.map((w, i) => {
                  const p = byId.get(w.photo),
                    n = hidden(w);
                  return (
                    <div key={`${w.photo}-${i}`}>
                      <button
                        className="works-photo"
                        aria-pressed={i === sel}
                        aria-label={t("Select {name}", { name: w.title || p?.title || "" })}
                        onClick={() => {
                          setSel(i);
                          setHiding(false);
                        }}
                      >
                        {p ? <img loading="lazy" alt="" src={photoSrc(p, "s")} /> : <span>{state === "loading" ? "" : t("This photo is gone")}</span>}
                        {n > 0 && <b className="gal-badge">{t(n === 1 ? "1 gallery" : "{n} galleries", { n })}</b>}
                      </button>
                      <input
                        aria-label={t("Title")}
                        placeholder={p?.title}
                        maxLength={160}
                        value={w.title}
                        onFocus={() => {
                          if (i === sel) return;
                          setSel(i);
                          setHiding(false);
                        }}
                        onChange={(e) => setWork(i, { title: e.target.value })}
                      />
                      <div className="works-move">
                        <button aria-label={t("Move earlier")} disabled={i === 0} onClick={() => swap(i, i - 1)}>
                          ←
                        </button>
                        <button aria-label={t("Move later")} disabled={i === g.works.length - 1} onClick={() => swap(i, i + 1)}>
                          →
                        </button>
                        <button
                          aria-label={t("Take out of the gallery")}
                          onClick={() => {
                            edit({ works: g.works.filter((_, j) => j !== i) });
                            setSel(0);
                            setHiding(false);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
                <button className="gal-add" aria-expanded={pick === "works"} onClick={() => setPick(pick === "works" ? "" : "works")}>
                  <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26">
                    <path d="M13 4v18M4 13h18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                  {t(pick === "works" ? "Done adding" : "Add photos")}
                </button>
              </div>
              {pick === "works" && <PhotoPicker chosen={new Set(g.works.map((w) => w.photo))} label={(n) => t("Add {name}", { name: n })} onPick={add} />}
            </section>
            {work && photo && (
              <section aria-label={t("Text")} className="gal-row">
                <h2>{t("Text with “{name}”", { name: work.title || photo.title })}</h2>
                <textarea
                  className="gal-text"
                  aria-label={t("Text with “{name}”", { name: work.title || photo.title })}
                  placeholder={t("Visitors read this text with the title.")}
                  maxLength={TEXT_MAX}
                  rows={5}
                  value={work.text ?? ""}
                  onChange={(e) => setWork(sel, { text: e.target.value })}
                />
              </section>
            )}
            {work && photo && (
              <section aria-label={t("Hidden galleries")} className="gal-row gal-last">
                <h2>{t("Hidden galleries in “{name}”", { name: work.title || photo.title })}</h2>
                {marks.map((m, i) => (
                  <div key={i} className="gal-spot">
                    <span aria-hidden="true" />
                    <p>{t("Detail {n} opens “{name}”", { n: i + 1, name: others.find((o) => o.id === m.to)?.name || t("No name") })}</p>
                    <button className="danger" onClick={() => setWork(sel, { spots: work.spots.filter((s) => s !== m) })}>
                      {t("Remove")}
                    </button>
                  </div>
                ))}
                {!others.length ? (
                  <p>{t("Make and save a gallery first.")}</p>
                ) : hiding ? (
                  <SpotMaker
                    key={`${id}-${sel}`}
                    src={photoSrc(photo, "m")}
                    ar={work.ar}
                    marks={marks}
                    galleries={others}
                    onDone={(m) => {
                      setWork(sel, { spots: [...work.spots, m] });
                      setHiding(false);
                    }}
                    onCancel={() => setHiding(false)}
                  />
                ) : (
                  <button className="b line gal-hide" onClick={() => setHiding(true)}>
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="2" y="2" width="14" height="14" rx="2" strokeDasharray="3 2.5" />
                      <path d="M9 6v6M6 9h6" />
                    </svg>
                    {t(marks.length ? "Hide another gallery" : "Hide a gallery in this work")}
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>
      {bgOpen && g && (
        <BackgroundPicker
          bg={g.bg}
          look={g.look}
          onPick={(bg) => {
            edit({ bg });
            setBgOpen(false);
          }}
          onClose={() => setBgOpen(false)}
        />
      )}
      {preview.length > 0 && (
        <ShowView
          stack={preview}
          load={load}
          t={t}
          onEnter={(x) => setPreview((p) => [...p, x])}
          onBack={() => setPreview((p) => p.slice(0, -1))}
          onClose={() => setPreview([])}
        />
      )}
    </div>
  );
}

const groundStyle = (k: string, look: string): CSSProperties =>
  k === "drawn"
    ? { background: look === "stack" ? "linear-gradient(#dfe2dc 70%, #a9b6b6 70%)" : "linear-gradient(#8ed3ea 70%, #7cb93f 70%)" }
    : { backgroundImage: `url(/bg/${k === "evening" ? "garden" : k}.webp)` };
const groundName = (k: string, look: string) => (k === "drawn" ? (look === "stack" ? "White wall" : "Drawn garden") : (GROUNDS[k] ?? "Drawn garden"));

/** A pop-up to choose a background: a photo from the library, or one of the standard ones */
function BackgroundPicker({ bg, look, onPick, onClose }: { bg: string; look: string; onPick: (bg: string) => void; onClose: () => void }) {
  const { t, isAdmin, attempt, refresh } = useAdmin();
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("Choose a background")} className="modal">
        <div className="modal-head">
          <h2>{t("Choose a background")}</h2>
          {isAdmin && (
            <label className="b red">
              {t("Upload")}
              <input
                type="file"
                accept="image/*,.heic"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f)
                    void attempt(async () => {
                      const u = await forUpload(f),
                        { photo } = await api.upload("", u.name, u.data);
                      await refresh();
                      onPick(bgOf(photo));
                    });
                }}
              />
            </label>
          )}
          <button className="modal-close" aria-label={t("Close")} onClick={onClose}>
            ×
          </button>
        </div>
        <PhotoPicker label={(n) => t("Use {name} as background", { name: n })} onPick={(p) => onPick(bgOf(p))} />
        <div className="modal-standard">
          <strong>{t("Standard backgrounds")}</strong>
          <div className="grounds">
            {BACKGROUNDS.map((k) => (
              <button key={k} aria-pressed={bg === k} onClick={() => onPick(k)}>
                <span className={k === "evening" ? "night" : ""} style={groundStyle(k, look)} />
                {t(groundName(k, look))}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
