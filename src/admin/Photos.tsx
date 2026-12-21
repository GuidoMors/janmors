// The photos in Dropbox: folders, uploading, titles.
import { useEffect, useState } from "react";
import { photoSrc } from "../../shared/show";
import { api } from "../api";
import { Link, Sure, useAdmin } from "./Admin";
import { forUpload } from "./picture";

export default function Photos() {
  const { t, isAdmin, photos, folders, refresh, state, attempt, say } = useAdmin();
  const [dir, setDir] = useState("*"),
    [sel, setSel] = useState(""),
    [max, setMax] = useState(120);
  const [naming, setNaming] = useState(false),
    [name, setName] = useState(""),
    [ask, setAsk] = useState<"" | "folder" | "photo">(""),
    [busy, setBusy] = useState("");
  const here = folders.find((f) => f.id === dir),
    list = photos.filter((p) => dir === "*" || p.folder === dir),
    photo = list.find((p) => p.id === sel);
  const [title, setTitle] = useState("");
  useEffect(() => {
    setTitle(photo?.title ?? "");
    setAsk("");
  }, [photo?.id]);
  const open = (id: string) => {
    setDir(id);
    setSel("");
    setAsk("");
    setMax(120);
  };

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
      <header>
        <h1>{here ? here.path.slice(1) : t("All photos")}</h1>
        {isAdmin && (
          <>
            <button
              className="b line"
              onClick={() => {
                setNaming(!naming);
                setName("");
              }}
            >
              {t("New folder")}
            </button>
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
          </>
        )}
      </header>
      {!isAdmin && <p>{t("Paint on a photo, or put it in a gallery. Only admins can change what is in Dropbox.")}</p>}
      <div className="cols">
        <section aria-label={t("Folders")} className="folders">
          {[{ id: "*", path: "/" + t("All photos") }, ...folders].map((f) => (
            <button key={f.id} aria-pressed={f.id === dir} onClick={() => open(f.id)} style={{ paddingLeft: 12 + 14 * (f.path.split("/").length - 2) }}>
              <svg aria-hidden="true" width="22" height="18" viewBox="0 0 22 18">
                <path d="M1 3a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2Z" fill={f.id === dir ? "#ffd200" : "#7a9fb0"} />
              </svg>
              <span>{f.path.split("/").pop()}</span>
              <span>{f.id === "*" ? photos.length : photos.filter((p) => p.folder === f.id).length}</span>
            </button>
          ))}
          {naming && (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                void attempt(async () => {
                  const f = await api.makeFolder(name);
                  await refresh();
                  setNaming(false);
                  open(f.id);
                });
              }}
            >
              <input autoFocus required aria-label={t("Folder name")} placeholder={t("Folder name")} value={name} onChange={(e) => setName(e.target.value)} />
              <button className="b blue">{t("Make")}</button>
            </form>
          )}
          {isAdmin && here && ask !== "folder" && (
            <button className="danger" onClick={() => setAsk("folder")}>
              {t("Delete this folder")}
            </button>
          )}
          {here && ask === "folder" && (
            <Sure
              question={t("Delete “{name}” and everything in it from Dropbox? Dropbox keeps deleted files for a while, so you can still restore them there.", {
                name: here.path.slice(1),
              })}
              yes={t("Delete")}
              no={t("Keep")}
              onNo={() => setAsk("")}
              onYes={() =>
                void attempt(async () => {
                  await api.deleteFolder(here.id);
                  await refresh();
                  open("*");
                })
              }
            />
          )}
        </section>
        <section aria-label={t("Photos")} className="photos">
          {!list.length && <p>{state === "loading" ? t("One moment…") : t("There are no photos here yet.")}</p>}
          {list.slice(0, max).map((p) => (
            <button key={p.id} aria-pressed={p.id === sel} onClick={() => setSel(p.id)}>
              <img loading="lazy" alt="" src={photoSrc(p, "s")} />
              <span>{p.title}</span>
            </button>
          ))}
          {list.length > max && (
            <button className="b line" onClick={() => setMax(max + 240)}>
              {t("Show more")}
            </button>
          )}
        </section>
        {photo && (
          <section aria-label={t("Selected photo")} className="chosen">
            <img alt={photo.title} src={photoSrc(photo, "m")} />
            <button className="chosen-close" aria-label={t("Close")} onClick={() => setSel("")}>
              ×
            </button>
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
            {isAdmin && ask !== "photo" && (
              <button className="danger" onClick={() => setAsk("photo")}>
                {t("Delete photo")}
              </button>
            )}
            {ask === "photo" && (
              <Sure
                question={t("Delete “{name}” from Dropbox? It also disappears from galleries.", { name: photo.title })}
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
          </section>
        )}
      </div>
    </>
  );
}
