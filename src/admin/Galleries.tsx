// Making galleries: the look, the background, the works and the galleries hidden inside them.
import { useCallback, useEffect, useMemo, useState } from "react";
import { BACKGROUNDS, buildShow, photoSrc, type Gallery, type GalleryWork, type Photo } from "../../shared/show";
import { api } from "../api";
import { guard, usePlace } from "../router";
import ShowView from "../show/ShowView";
import { PhotoPicker, Sure, useAdmin } from "./Admin";
import BoxDrawer from "./BoxDrawer";
import { forUpload } from "./picture";

const LOOKS: Record<string, { name: string; back: string; text: string; ground?: string }> = {
  line: { name: "Washing line", back: "#8ed3ea", text: "#14181a" },
  over: { name: "Painted over", back: "#c42a18", text: "#fff", ground: "The paintings fill the whole screen." },
  stack: { name: "The stack", back: "#dfe2dc", text: "#14181a" },
  dive: { name: "Dive into the paint", back: "#0f5d6b", text: "#fff", ground: "The paintings fill the whole screen." },
  shards: { name: "Cut to pieces", back: "#3a3340", text: "#fff", ground: "Mixed from the colours of the painting you are looking at." },
  torch: { name: "Night in the loods", back: "#14181a", text: "#fff", ground: "The asphalt floor of the loods." },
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
  const { t, isAdmin, photos, state, attempt, refresh } = useAdmin(),
    { query } = usePlace();
  const [saved, setSaved] = useState<Gallery[] | null>(null),
    [drafts, setDrafts] = useState<Record<string, Gallery>>({}),
    [id, setId] = useState("");
  const [pick, setPick] = useState<"" | "works" | "ground">(query.has("add") ? "works" : ""),
    [sel, setSel] = useState(0),
    [ask, setAsk] = useState(false),
    [preview, setPreview] = useState<string[]>([]);
  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);

  useEffect(() => {
    void attempt(async () => {
      const { galleries } = await api.galleries();
      setSaved(galleries);
      setId((i) => i || (galleries[0]?.id ?? ""));
    });
  }, []);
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
  };
  const make = () => {
    const n: Gallery = { id: newId(), name: t("New gallery"), look: "line", bg: "drawn", works: [], version: 0 };
    setDrafts((d) => ({ ...d, [n.id]: n }));
    choose(n.id);
    setPick("works");
  };
  const save = () =>
    g &&
    attempt(async () => {
      const { version } = await api.saveGallery(g),
        next = { ...g, version };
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
      return buildShow(one, shows, byId);
    },
    [shows, byId],
  );

  if (!saved) return <h1>{t("Galleries")}</h1>;
  const add = (p: Photo) => edit({ works: [...(g?.works ?? []), { photo: p.id, title: "", spots: [] }] });
  const setWork = (i: number, change: Partial<GalleryWork>) => edit({ works: g!.works.map((w, j) => (j === i ? { ...w, ...change } : w)) });
  const swap = (i: number, j: number) => {
    const w = [...g!.works];
    [w[i], w[j]] = [w[j], w[i]];
    edit({ works: w });
    setSel(j);
  };
  const wanted = byId.get(query.get("add") ?? "");
  const work = g?.works[sel],
    photo = work && byId.get(work.photo),
    own = g?.bg.startsWith("photo-") ? byId.get(g.bg.slice(6)) : undefined;
  const others = all.filter((x) => x.id !== id && x.version > 0);

  return (
    <>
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
      <div role="group" aria-label={t("Your galleries")} className="tabs">
        {all.map((x) => (
          <button key={x.id} aria-pressed={x.id === id} onClick={() => choose(x.id)}>
            <strong>
              {x.name || t("No name")}
              {drafts[x.id] ? " *" : ""}
            </strong>
            <span>{t(LOOKS[x.look].name)}</span>
          </button>
        ))}
        <button className="tabs-new" onClick={make}>
          {t("New gallery")}
        </button>
      </div>
      {!g ? (
        <p>{t("There are no galleries yet. Make the first one.")}</p>
      ) : (
        <>
          <header>
            <input
              className="big-name"
              aria-label={t("Name of this gallery")}
              maxLength={120}
              value={g.name}
              onChange={(e) => edit({ name: e.target.value })}
            />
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
            {!ask && (
              <button className="danger" onClick={() => setAsk(true)}>
                {t("Delete gallery")}
              </button>
            )}
          </header>
          {ask && (
            <Sure
              question={t("Delete this gallery? The photos stay in Dropbox.")}
              yes={t("Yes, delete it")}
              no={t("Keep")}
              onYes={() => void remove()}
              onNo={() => setAsk(false)}
            />
          )}
          <div className="cols even">
            <section aria-label={t("How this gallery looks")}>
              <h2>{t("How this gallery looks")}</h2>
              <div className="looks">
                {Object.entries(LOOKS).map(([k, l]) => (
                  <button key={k} aria-pressed={g.look === k} style={{ background: l.back, color: l.text }} onClick={() => edit({ look: k })}>
                    {t(l.name)}
                  </button>
                ))}
              </div>
            </section>
            <section aria-label={t("Background")}>
              <h2>{t("Background")}</h2>
              {LOOKS[g.look].ground ? (
                <p>{t(LOOKS[g.look].ground!)}</p>
              ) : (
                <>
                  <div className="grounds">
                    {BACKGROUNDS.map((k) => (
                      <button key={k} aria-pressed={g.bg === k} onClick={() => edit({ bg: k })}>
                        <span
                          className={k === "evening" ? "night" : ""}
                          style={
                            k === "drawn"
                              ? g.look === "stack"
                                ? { background: "linear-gradient(#dfe2dc 70%, #a9b6b6 70%)" }
                                : { background: "linear-gradient(#8ed3ea 70%, #7cb93f 70%)" }
                              : { backgroundImage: `url(/bg/${k === "evening" ? "garden" : k}.webp)` }
                          }
                        />
                        {t(k === "drawn" ? (g.look === "stack" ? "White wall" : "Drawn garden") : GROUNDS[k])}
                      </button>
                    ))}
                    <button aria-pressed={!!own} aria-expanded={pick === "ground"} onClick={() => setPick(pick === "ground" ? "" : "ground")}>
                      <span style={own ? { backgroundImage: `url(${photoSrc(own, "s")})` } : {}}>
                        {!own && (
                          <svg
                            aria-hidden="true"
                            width="28"
                            height="22"
                            viewBox="0 0 28 22"
                            fill="none"
                            stroke="#155a7a"
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                          >
                            <path d="M2 2h24v18H2ZM2 17l7-7 6 6 4-4 7 6" />
                          </svg>
                        )}
                      </span>
                      {t("From Photos")}
                    </button>
                    {isAdmin && (
                      <label>
                        <span>
                          <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26">
                            <path d="M13 4v18M4 13h18" stroke="#155a7a" strokeWidth="3" strokeLinecap="round" />
                          </svg>
                        </span>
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
                                edit({ bg: `photo-${photo.id}` });
                              });
                          }}
                        />
                      </label>
                    )}
                  </div>
                  {pick === "ground" && (
                    <PhotoPicker
                      label={(n) => t("Use {name} as background", { name: n })}
                      onPick={(p) => {
                        edit({ bg: `photo-${p.id}` });
                        setPick("");
                      }}
                    />
                  )}
                </>
              )}
            </section>
          </div>
          <section aria-label={t("Works, in order")}>
            <div className="row">
              <h2>{t("Works, in order")}</h2>
              <button className="b line" aria-expanded={pick === "works"} onClick={() => setPick(pick === "works" ? "" : "works")}>
                {t(pick === "works" ? "Done adding" : "Add photos")}
              </button>
            </div>
            {pick === "works" && <PhotoPicker label={(n) => t("Add {name}", { name: n })} onPick={add} />}
            <div className="works">
              {g.works.map((w, i) => {
                const p = byId.get(w.photo);
                return (
                  <div key={`${w.photo}-${i}`}>
                    <button
                      className="works-photo"
                      aria-pressed={i === sel}
                      aria-label={t("Select {name}", { name: w.title || p?.title || "" })}
                      onClick={() => setSel(i)}
                    >
                      {p ? <img loading="lazy" alt="" src={photoSrc(p, "s")} /> : <span>{state === "loading" ? "" : t("This photo is gone")}</span>}
                    </button>
                    <input
                      aria-label={t("Title")}
                      placeholder={p?.title}
                      maxLength={160}
                      value={w.title}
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
                        }}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          {work && photo && (
            <BoxDrawer
              src={photoSrc(photo, "m")}
              ar={photo.width / photo.height}
              galleries={others}
              marks={work.spots.filter((s) => others.some((o) => o.id === s.to))}
              onChange={(spots) => setWork(sel, { spots })}
              title={t("Hide a gallery inside “{name}”", { name: work.title || photo.title })}
              help={t("Drag a box around a detail, then choose which gallery opens behind it. It opens in its own look.")}
            />
          )}
        </>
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
    </>
  );
}
