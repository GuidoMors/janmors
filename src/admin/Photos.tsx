// The photos in Dropbox: folders, moving, uploading, titles.
import { useEffect, useMemo, useRef, useState, type PointerEvent as Press } from "react";
import { photosOf, photoSrc, type Gallery } from "../../shared/show";
import { Thumb } from "./Thumb";
import { api } from "../api";
import { Link, Sure, useAdmin } from "./Admin";
import { forUpload } from "./picture";
import { edgeScroller } from "./edgeScroll";
import { startSweep } from "./sweep";

export default function Photos() {
  const { t, isAdmin, photos, folders, refresh, adjust, state, attempt, say } = useAdmin();
  const [dir, setDir] = useState("*"),
    [sel, setSel] = useState(""),
    [max, setMax] = useState(120);
  const [naming, setNaming] = useState<"" | "new" | "rename">(""),
    [name, setName] = useState(""),
    [ask, setAsk] = useState<"" | "photo" | "many">(""),
    [busy, setBusy] = useState(""),
    // photos chosen to move together; null when choosing one at a time
    [many, setMany] = useState<Set<string> | null>(null),
    [over, setOver] = useState(""),
    // the folder being dragged onto another
    [dragging, setDragging] = useState(""),
    // dragging a folder or photos near the top or bottom of the folders scrolls them
    [nearEdge] = useState(edgeScroller);
  // what else is in the folder: files that are no photo are shown, and can only be moved
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]),
    // the folder those files belong to, once they are read
    [filesOf, setFilesOf] = useState(""),
    [filesRead, setFilesRead] = useState(0);
  useEffect(() => {
    setFiles([]);
    if (dir === "*" || state === "no-dropbox") return;
    let on = true;
    api.filesIn(dir).then(
      (r) => {
        if (!on) return;
        setFiles(r.files);
        setFilesOf(dir);
      },
      () => {},
    );
    return () => {
      on = false;
    };
  }, [dir, photos.length, state, filesRead]);
  const here = folders.find((f) => f.id === dir),
    list = photos.filter((p) => dir === "*" || p.folder === dir),
    photo = list.find((p) => p.id === sel),
    known = new Set(photos.map((p) => p.id)),
    others = files.filter((f) => !known.has(f.id)),
    other = others.find((f) => f.id === sel),
    empty = !!here && filesOf === dir && !list.length && !files.length && !folders.some((f) => f.id.startsWith(here.id + "/")),
    chosenPhotos = many ? [...many].filter((id) => known.has(id)) : [];
  // photos in a gallery cannot be deleted; the server checks it too, so without this list the page only finds out later
  const [galleries, setGalleries] = useState<Gallery[]>([]);
  useEffect(() => {
    if (isAdmin)
      api.galleries().then(
        (r) => setGalleries(r.galleries),
        () => {},
      );
  }, [isAdmin]);
  const inGallery = useMemo(() => new Map(galleries.flatMap((g) => photosOf(g).map((id) => [id, g.name] as const))), [galleries]),
    deletable = chosenPhotos.filter((id) => !inGallery.has(id)),
    staying = chosenPhotos.length - deletable.length;
  const [title, setTitle] = useState("");
  useEffect(() => {
    setTitle(photo?.title ?? "");
    setAsk("");
  }, [photo?.id]);
  const removeFolder = () =>
    here &&
    void attempt(async () => {
      await api.deleteFolder(here.id);
      await refresh();
      open("*");
    }, t("Folder deleted."));
  const open = (id: string) => {
    setDir(id);
    setNaming("");
    setSel("");
    setAsk("");
    setMax(120);
    setMany(null);
  };

  // a double tap closes a folder (what is inside it is hidden) or opens it again; this device remembers which are closed
  const [closed, setClosed] = useState(readClosed),
    lastTap = useRef({ id: "", at: 0 }),
    hasInside = (id: string) => folders.some((f) => f.id.startsWith(id + "/")),
    /** what is directly in a folder: photos and folders */
    inside = (id: string) => photos.filter((p) => p.folder === id).length + folders.filter((f) => f.id.slice(0, f.id.lastIndexOf("/")) === id).length,
    foldTo = (next: Set<string>) => {
      setClosed(next);
      keepClosed(next);
    },
    fold = (id: string, close = !closed.has(id)) => {
      if (!hasInside(id) || close === closed.has(id)) return;
      const next = new Set(closed);
      if (close) next.add(id);
      else next.delete(id);
      foldTo(next);
      // the chosen folder is never out of sight
      if (close && dir.startsWith(id + "/")) open(id);
    },
    tapFolder = (id: string) => {
      const now = performance.now(),
        twice = lastTap.current.id === id && now - lastTap.current.at < 400;
      lastTap.current = { id: twice ? "" : id, at: now };
      if (twice) fold(id);
      else open(id);
    },
    shown = folders.filter((f) => ![...closed].some((id) => f.id.startsWith(id + "/")));
  // a folder that was just made, moved or renamed is chosen: the folders around it open
  useEffect(() => {
    const next = new Set([...closed].filter((id) => !dir.startsWith(id + "/")));
    if (next.size !== closed.size) foldTo(next);
  }, [dir]);

  /** where a folder may go: into any other folder, but not to the top, into itself, or where it already is */
  const canTake = (to: string, id: string) => !!id && to !== "*" && to !== id && !to.startsWith(id + "/") && id.slice(0, id.lastIndexOf("/")) !== to;
  const top = (id: string) => id.lastIndexOf("/") === 0;
  /**
   * Moves show at once; Dropbox does them in the background, one after another, so the next move can start straight away.
   * When one fails the list is read again, so it shows what is really there.
   */
  const queue = useRef(Promise.resolve()),
    waiting = useRef(0),
    [pending, setPending] = useState(0);
  const later = (work: () => Promise<unknown>) => {
    setPending((n) => n + 1);
    waiting.current++;
    queue.current = queue.current.then(async () => {
      const ok = await attempt(work);
      // when the last one is done (or one failed), the list asks Dropbox what is really there
      if (--waiting.current === 0 || !ok) await refresh();
      setPending((n) => n - 1);
    });
  };
  useEffect(() => {
    if (!pending) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", stay);
    return () => removeEventListener("beforeunload", stay);
  }, [pending]);
  const moveFolder = (id: string, to: string) => {
    const name = folders
        .find((f) => f.id === id)!
        .path.split("/")
        .pop()!,
      dest = folders.find((f) => f.id === to)!,
      nid = `${to}/${name.toLowerCase()}`,
      npath = `${dest.path}/${name}`,
      under = (x: string) => x === id || x.startsWith(id + "/");
    adjust((l) => ({
      photos: l.photos.map((p) => (under(p.folder) ? { ...p, folder: nid + p.folder.slice(id.length) } : p)),
      folders: l.folders
        .map((f) => (under(f.id) ? { id: nid + f.id.slice(id.length), path: npath + f.path.slice(id.length) } : f))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    }));
    if (under(dir)) setDir(nid + dir.slice(id.length));
    say(t("Folder moved."));
    later(() => api.moveFolder(id, to));
  };
  const move = (all: string[], folder: string) => {
    // Dropbox needs the file names; what is in that folder already stays where it is
    const names = new Map<string, string>();
    for (const p of photos) if (p.name) names.set(p.id, p.name);
    for (const f of files) names.set(f.id, f.name);
    const ids = all.filter((id) => names.has(id) && (photos.find((p) => p.id === id)?.folder ?? dir) !== folder);
    if (!ids.length) return;
    const chosen = new Set(ids);
    adjust((l) => ({ ...l, photos: l.photos.map((p) => (chosen.has(p.id) ? { ...p, folder } : p)) }));
    // the list of files holds the photos too: without them the folder can show as empty at once
    if (folder !== dir) setFiles((all) => all.filter((f) => !chosen.has(f.id)));
    say(t(ids.length === 1 ? "1 photo moved." : "{n} photos moved.", { n: ids.length }));
    setMany(null);
    setSel("");
    for (let i = 0; i < ids.length; i += 25) {
      const part = ids.slice(i, i + 25);
      later(async () => {
        await api.movePhotos(
          part.map((id) => ({ id, name: names.get(id)! })),
          folder,
        );
        setFilesRead((n) => n + 1);
      });
    }
  };
  const remove = async (ids: string[]) => {
    let done = 0;
    setAsk("");
    await attempt(async () => {
      for (const id of ids) {
        setBusy(t("Deleting {n} of {all}…", { n: done + 1, all: ids.length }));
        await api.deletePhoto(id);
        done++;
      }
    });
    setBusy("");
    await refresh();
    if (done) say(t(done === 1 ? "1 photo deleted." : "{n} photos deleted.", { n: done }));
    if (done === ids.length) setMany(null);
    else setMany(new Set(ids.slice(done)));
  };
  // choosing many: Shift chooses everything since the last tap, and a box dragged over the tiles chooses what it touches
  const anchor = useRef(""),
    swept = useRef<() => boolean>(() => false),
    [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null),
    order = [...list.slice(0, max).map((p) => p.id), ...(list.length <= max ? others.map((f) => f.id) : [])];
  const pick = (id: string, shift = false) => {
    if (swept.current()) return; // the click at the end of a box
    if (!many) return setSel(id);
    const next = new Set(many),
      a = order.indexOf(anchor.current),
      b = order.indexOf(id);
    if (shift && a >= 0 && b >= 0) order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => next.add(x));
    else {
      if (!next.delete(id)) next.add(id);
      anchor.current = id;
    }
    setMany(next);
  };
  const sweepDown = (e: Press<HTMLElement>) => {
    swept.current = () => false;
    if (!many || e.button !== 0 || e.shiftKey) return;
    const on = ((e.target as HTMLElement).closest("[data-id]") as HTMLElement | null)?.dataset.id,
      mouse = e.pointerType === "mouse";
    // with a mouse, a chosen photo is dragged onto a folder instead
    if (mouse && on && many.has(on)) return;
    if (mouse) e.preventDefault();
    const base = [...many],
      off = !mouse && !!on && many.has(on);
    swept.current = startSweep(e.nativeEvent, e.currentTarget, {
      choose: (inside) => setMany(new Set(off ? base.filter((i) => !inside.has(i)) : [...base, ...inside])),
      box: setBox,
    });
  };
  /** dragging a chosen photo takes the other chosen ones along */
  const dragged = (id: string) => (many?.has(id) ? [...many] : [id]);

  const upload = async (files: File[]) => {
    let good = 0;
    for (const [i, f] of files.entries()) {
      setBusy(t("Uploading {n} of {all}…", { n: i + 1, all: files.length }));
      if (
        await attempt(async () => {
          const u = await forUpload(f);
          await api.upload(dir === "*" ? "" : dir, u.name, u.data);
        })
      )
        good++;
      else break;
    }
    setBusy("");
    await refresh();
    if (good === files.length) say(t(good === 1 ? "The photo is in Dropbox." : "The photos are in Dropbox."));
  };
  const rename = () => {
    if (photo && title.trim() !== photo.title)
      void attempt(async () => {
        await api.renamePhoto(photo.id, title);
        await refresh();
      }, t("Saved"));
  };

  if (state === "no-dropbox")
    return (
      <>
        <h1>{t("Photos")}</h1>
        <p>{isAdmin ? t("Connect Dropbox to choose and upload photos.") : t("Dropbox is not connected yet. Ask an admin.")}</p>
        {isAdmin && (
          <Link to="/admin/settings" className="b red">
            {t("Go to settings")}
          </Link>
        )}
      </>
    );
  return (
    <>
      <div className="cols photos-page">
        {/* a light blue bar of its own, from the top of the page to the bottom, with the title and the folders */}
        <div className="folders-bar">
          <section aria-label={t("Folders")} className="folders" onDragOver={nearEdge}>
            <h1>{t("Photos")}</h1>
            {pending > 0 && (
              <small className="photos-busy" role="status">
                {t("Busy in Dropbox…")}
              </small>
            )}
            {[{ id: "*", path: "/" + t("All photos") }, ...shown].map((f) => (
              <button
                key={f.id}
                aria-pressed={f.id === dir}
                aria-expanded={hasInside(f.id) ? !closed.has(f.id) : undefined}
                title={hasInside(f.id) ? t(closed.has(f.id) ? "Double tap to open" : "Double tap to close") : undefined}
                onClick={() => tapFolder(f.id)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") fold(f.id, true);
                  if (e.key === "ArrowRight") fold(f.id, false);
                }}
                className={over === f.id ? "drop" : ""}
                // folders inside a top folder can be dragged onto another folder
                draggable={f.id !== "*" && !top(f.id)}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/x-folder", f.id);
                  e.dataTransfer.effectAllowed = "move";
                  setDragging(f.id);
                }}
                onDragEnd={() => {
                  setDragging("");
                  setOver("");
                }}
                onDragOver={(e) => {
                  const ok = e.dataTransfer.types.includes("text/x-folder")
                    ? canTake(f.id, dragging)
                    : f.id !== "*" && e.dataTransfer.types.includes("text/x-photos");
                  if (!ok) return;
                  e.preventDefault();
                  setOver(f.id);
                }}
                onDragLeave={() => setOver("")}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver("");
                  const folder = e.dataTransfer.getData("text/x-folder");
                  setDragging("");
                  if (folder) return void (canTake(f.id, folder) && moveFolder(folder, f.id));
                  const ids = JSON.parse(e.dataTransfer.getData("text/x-photos") || "[]");
                  if (f.id !== "*" && ids.length) void move(ids, f.id);
                }}
                style={{ paddingLeft: 12 + 14 * (f.path.split("/").length - 2) }}
              >
                {hasInside(f.id) && <i aria-hidden="true" className="folders-fold" />}
                <svg aria-hidden="true" width="22" height="18" viewBox="0 0 22 18">
                  <path d="M1 3a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2Z" fill={f.id === dir ? "#ffd200" : "#7a9fb0"} />
                </svg>
                <span>{f.path.split("/").pop()}</span>
                {isAdmin && f.id === dir && empty ? (
                  <span
                    role="button"
                    tabIndex={0}
                    className="folders-x"
                    aria-label={t("Delete the empty folder “{name}”", { name: f.path.split("/").pop()! })}
                    title={t("Delete the empty folder “{name}”", { name: f.path.split("/").pop()! })}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeFolder();
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      e.stopPropagation();
                      removeFolder();
                    }}
                  >
                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
                      <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                    </svg>
                  </span>
                ) : (
                  <span>{f.id === "*" ? photos.length : inside(f.id)}</span>
                )}
              </button>
            ))}
            {!isAdmin && (
              <p className="folders-in">{t("Paint on a photo, put it in a gallery, or move it to another folder. Only admins can upload and delete.")}</p>
            )}
          </section>
        </div>
        <div className="photos-col">
          <div className="photos-top">
            <div className="row">
              <button
                className="b line"
                aria-pressed={!!many}
                onClick={() => {
                  setMany(many ? null : new Set(sel ? [sel] : []));
                  setSel("");
                  setAsk("");
                }}
              >
                {t("Select several")}
              </button>
              {isAdmin && (
                <label className="b red" aria-disabled={!!busy}>
                  {busy || t("Upload to Dropbox")}
                  <input
                    type="file"
                    accept="image/*,.heic"
                    multiple
                    disabled={!!busy}
                    onChange={(e) => {
                      const f = [...e.target.files!];
                      e.target.value = "";
                      void upload(f);
                    }}
                  />
                </label>
              )}
              <button
                className="b line"
                aria-pressed={naming === "new"}
                disabled={!here}
                title={here ? undefined : t("Choose a folder first: the new folder goes inside it.")}
                onClick={() => {
                  setNaming(naming === "new" ? "" : "new");
                  setName("");
                }}
              >
                {t("New folder")}
              </button>
              <button
                className="b line"
                aria-pressed={naming === "rename"}
                disabled={!here || here.id === "/schilderstudio"}
                title={
                  !here
                    ? t("Choose a folder first.")
                    : here.id === "/schilderstudio"
                      ? t("The paint studio puts its paintings in this folder, so its name stays.")
                      : undefined
                }
                onClick={() => {
                  setNaming(naming === "rename" ? "" : "rename");
                  setName(here ? here.path.split("/").pop()! : "");
                }}
              >
                {t("Rename folder")}
              </button>
            </div>
            {naming && (
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const renaming = naming === "rename";
                  void attempt(
                    async () => {
                      const f = renaming ? await api.renameFolder(dir, name) : await api.makeFolder(name, dir);
                      await refresh();
                      setNaming("");
                      if (renaming) setDir(f.id);
                      else open(f.id);
                    },
                    renaming ? t("Folder renamed.") : undefined,
                  );
                }}
              >
                {here && naming === "new" && <small className="folders-in">{t("Inside “{name}”", { name: here.path.split("/").pop()! })}</small>}
                <input
                  autoFocus
                  required
                  aria-label={naming === "rename" ? t("New name") : t("Folder name")}
                  placeholder={t("Folder name")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onFocus={(e) => naming === "rename" && e.target.select()}
                />
                <button className="b blue">{naming === "rename" ? t("Rename") : t("Make")}</button>
                <button type="button" className="b line" onClick={() => setNaming("")}>
                  {t("Cancel")}
                </button>
              </form>
            )}
          </div>
          <section aria-label={t("Photos")} className={"photos" + (many ? " many" : "")} onPointerDown={sweepDown}>
            {box && <div className="sweep-box" style={box} />}
            {!list.length && !others.length && <p>{state === "loading" ? t("One moment…") : t("There are no photos here yet.")}</p>}
            {list.slice(0, max).map((p) => (
              <button
                key={p.id}
                aria-pressed={many ? many.has(p.id) : p.id === sel}
                data-id={p.id}
                onClick={(e) => pick(p.id, e.shiftKey)}
                draggable={!many || many.has(p.id)}
                onDragStart={(e) => {
                  e.dataTransfer.setData("text/x-photos", JSON.stringify(dragged(p.id)));
                  e.dataTransfer.effectAllowed = "move";
                }}
              >
                <Thumb draggable={false} src={photoSrc(p, "s")} />
                <span>{p.title}</span>
              </button>
            ))}
            {list.length <= max &&
              others.map((f) => (
                <button
                  key={f.id}
                  className="photos-file"
                  title={t("{name} (not a photo)", { name: f.name })}
                  aria-pressed={many ? many.has(f.id) : f.id === sel}
                  data-id={f.id}
                  onClick={(e) => pick(f.id, e.shiftKey)}
                  draggable={!many || many.has(f.id)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/x-photos", JSON.stringify(dragged(f.id)));
                    e.dataTransfer.effectAllowed = "move";
                  }}
                >
                  <b aria-hidden="true">{/\.(\w{1,5})$/.exec(f.name)?.[1] ?? "?"}</b>
                  <span>{f.name}</span>
                </button>
              ))}
            {list.length > max && (
              <button className="b line" onClick={() => setMax(max + 240)}>
                {t("Show more")}
              </button>
            )}
          </section>
        </div>
        <section
          aria-label={t(many ? "Chosen photos" : photo || other ? "Selected photo" : "Photo tools")}
          className={"chosen" + (many || photo || other ? "" : " empty")}
        >
          {(photo || other) && !many && (
            <div className="chosen-tools">
              <button className="chosen-close" aria-label={t("Close")} onClick={() => setSel("")}>
                ×
              </button>
            </div>
          )}
          {!many && !photo && !other && <p className="chosen-hint">{t("Tap a photo to see it here.")}</p>}
          {many && (
            <>
              <strong>{t(many.size === 1 ? "1 photo chosen" : "{n} photos chosen", { n: many.size })}</strong>
              <p>
                {t(
                  "Tap photos to choose them, or drag a box over them; with Shift you choose everything in between. Then pick where they go, or drag them onto a folder.",
                )}
              </p>
              <MoveTo ids={[...many]} busy={busy} onMove={move} />
              {isAdmin && staying > 0 && (
                <p>
                  {t(staying === 1 ? "1 chosen photo is in a gallery and cannot be deleted." : "{n} chosen photos are in a gallery and cannot be deleted.", {
                    n: staying,
                  })}
                </p>
              )}
              {isAdmin && ask !== "many" && (
                <button className="danger" disabled={!deletable.length || !!busy} onClick={() => setAsk("many")}>
                  {busy || t("Delete chosen photos")}
                </button>
              )}
              {ask === "many" && deletable.length > 0 && (
                <Sure
                  question={t(deletable.length === 1 ? "Delete 1 photo from Dropbox?" : "Delete {n} photos from Dropbox?", { n: deletable.length })}
                  yes={t("Delete")}
                  no={t("Keep")}
                  onNo={() => setAsk("")}
                  onYes={() => void remove(deletable)}
                />
              )}
            </>
          )}
          {other && !many && (
            <>
              <strong className="chosen-name">{other.name}</strong>
              <p>{t("This is not a photo: it can only be moved to another folder.")}</p>
              <MoveTo key={other.id} ids={[other.id]} from={dir} busy={busy} onMove={move} />
            </>
          )}
          {photo && !many && (
            <>
              <img alt={photo.title} src={photoSrc(photo, "m")} />
              {isAdmin ? (
                <label>
                  {t("Title")}
                  <input
                    value={title}
                    maxLength={160}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={rename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                </label>
              ) : (
                <strong>{photo.title}</strong>
              )}
              <Link to={`/admin/paint?photo=${photo.id}`} className="b blue">
                {t("Paint on it")}
              </Link>
              <Link to={`/admin/galleries?add=${photo.id}`} className="b line">
                {t("Put in a gallery")}
              </Link>
              <a href={`/api/photos/${encodeURIComponent(photo.id)}/dropbox`} target="_blank" rel="noopener" className="b line">
                {t("Open in Dropbox")}
              </a>
              <MoveTo ids={[photo.id]} from={photo.folder} busy={busy} onMove={move} />
              {isAdmin && inGallery.has(photo.id) && (
                <p>{t("This photo is in the gallery “{name}”, so it cannot be deleted.", { name: inGallery.get(photo.id)! })}</p>
              )}
              {isAdmin && !inGallery.has(photo.id) && ask !== "photo" && (
                <button className="danger" onClick={() => setAsk("photo")}>
                  {t("Delete photo")}
                </button>
              )}
              {ask === "photo" && !inGallery.has(photo.id) && (
                <Sure
                  question={t("Delete “{name}” from Dropbox?", { name: photo.title })}
                  yes={t("Delete photo")}
                  no={t("Keep photo")}
                  onNo={() => setAsk("")}
                  onYes={() =>
                    void attempt(async () => {
                      await api.deletePhoto(photo.id);
                      setSel("");
                      await refresh();
                    })
                  }
                />
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}

const CLOSED = "folders-closed";
function readClosed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(CLOSED) || "[]"));
  } catch {
    return new Set();
  }
}
function keepClosed(ids: Set<string>) {
  try {
    localStorage.setItem(CLOSED, JSON.stringify([...ids]));
  } catch {
    /* private browsing: then it is only for now */
  }
}

/** A choice of folder and a button that moves the photos there */
function MoveTo({ ids, from, busy, onMove }: { ids: string[]; from?: string; busy: string; onMove: (ids: string[], folder: string) => void }) {
  const { t, folders } = useAdmin(),
    [to, setTo] = useState("-");
  return (
    <label>
      {t("Move to")}
      <span className="row">
        <select value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="-" disabled>
            {t("Choose a folder")}
          </option>
          <option value="" disabled={from === ""}>
            {t("The top of Dropbox")}
          </option>
          {folders.map((f) => (
            <option key={f.id} value={f.id} disabled={f.id === from}>
              {f.path.slice(1)}
            </option>
          ))}
        </select>
        <button type="button" className="b blue" disabled={to === "-" || !ids.length || !!busy} onClick={() => onMove(ids, to)}>
          {busy || t("Move")}
        </button>
      </span>
    </label>
  );
}
