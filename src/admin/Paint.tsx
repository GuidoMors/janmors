// Opens the painting table on a photo (?photo=) or on a Loodsloper view (?room=). Without either you choose a photo first.
import { Suspense, useEffect, useState } from "react";
import { photoSrc } from "../../shared/show";
import { api, ApiError } from "../api";
import { queue } from "../studio/keep";
import { VIEWS } from "../loodsloper/Loodsloper";
import { go, usePlace } from "../router";
import { Canvas, PhotoPicker, useAdmin } from "./Admin";
import { roomName } from "./roomNames";

interface Table {
  src: string;
  /** a smaller picture of the same, when the large one cannot be shown */
  fallback?: string;
  draft: string;
  width: number;
  height: number;
  title: string;
  room?: string;
}

export default function Paint() {
  const { t, photos, state, refresh, attempt } = useAdmin(),
    { query } = usePlace(),
    photo = query.get("photo"),
    room = query.get("room") ?? "";
  // set once: the list of photos changes after saving, and that must not start the painting again
  const [table, setTable] = useState<Table | null>(null);
  useEffect(() => {
    setTable(null);
  }, [photo, room]);
  useEffect(() => {
    if (table) return;
    if (photo) {
      const p = photos.find((x) => x.id === photo);
      // the photo itself, for painting at full size; its shape comes from the small picture, which is usually there already
      if (p)
        void measure(photoSrc(p, "s")).then((size) =>
          setTable({
            src: original(p.id, p.rev),
            fallback: photoSrc(p, "l"),
            ...size,
            title: p.title,
            draft: `photo:${p.id}`,
          }),
        );
      else if (state === "no-dropbox") go("/admin/photos", null, true);
    } else if (VIEWS[room])
      void attempt(async () => {
        const [r, m] = await Promise.all([api.rooms(), api.map()]);
        const done = r.painted[room],
          src = done?.src ?? `/rooms/${room}.webp`,
          // a name given on the map of the loods goes first
          given = m.map?.names?.[room.replace(/-(main|reverse)$/, "")];
        const title = given ? (room.endsWith("-main") ? given : t("{name}, looking back", { name: given })) : roomName(room, t);
        const rev = done && /\/img\/[^/]+\/([^/]+)\//.exec(done.src)?.[1];
        setTable({
          src: done && rev ? original(done.photo, rev) : src,
          fallback: done ? src : undefined,
          ...(await measure(src)),
          title,
          room,
          draft: `room:${room}`,
        });
      });
  }, [table, photo, room, photos, state]);

  if (!photo && !room)
    return (
      <>
        <h1>{t("Paint studio")}</h1>
        <p>{t("Pick a photo to paint on. Your painting becomes a new photo; the original never changes.")}</p>
        <PhotoPicker label={(n) => t("Paint on {name}", { name: n })} onPick={(p) => go(`/admin/paint?photo=${p.id}`)} />
      </>
    );
  if (!table)
    return (
      <p className="show-note show-wait" role="status">
        {t(photo && state === "ready" && !photos.some((p) => p.id === photo) ? "That photo is no longer there." : "One moment…")}
      </p>
    );
  const save = async (picture: Blob, how: "room" | "new"): Promise<void | "queued"> => {
    const title = `${table.title} (${t("painted")})`,
      room = how === "room" && table.room ? table.room : "";
    try {
      const { photo: made } = await api.savePainting(title, picture);
      if (room) await api.paintRoom(room, made.id);
    } catch (e) {
      // without internet it waits on this device, and goes as soon as there is a connection again (see Admin)
      if (e instanceof ApiError && e.status === 0) {
        await queue({ key: table.draft, title, picture, room, at: Date.now() });
        return "queued";
      }
      throw e;
    }
    await refresh();
  };
  return (
    <Suspense fallback={null}>
      <Canvas
        {...table}
        key={table.src}
        room={!!table.room}
        t={t}
        library={(pick) => <PhotoPicker label={(n) => t("Add {name}", { name: n })} onPick={(p) => pick(original(p.id, p.rev), photoSrc(p, "l"), p.title)} />}
        onSave={save}
        onLeave={() => go(table.room ? "/admin/loodsloper" : "/admin/photos")}
      />
    </Suspense>
  );
}

const original = (id: string, rev: string) => `/api/photos/${encodeURIComponent(id)}/original?rev=${encodeURIComponent(rev)}`;
const measure = async (src: string) => {
  const m = new Image();
  m.src = src;
  await m.decode().catch(() => {});
  return { width: m.naturalWidth || 1600, height: m.naturalHeight || 1200 };
};
