// Opens the painting table on a photo (?photo=) or on a Loodsloper view (?room=, admins). Without either you choose a photo first.
import { Suspense, useEffect, useState } from "react";
import { photoSrc } from "../../shared/show";
import { api } from "../api";
import { VIEWS } from "../loodsloper/Loodsloper";
import { go, usePlace } from "../router";
import { Canvas, PhotoPicker, useAdmin } from "./Admin";
import { roomName } from "./roomNames";

interface Table {
  src: string;
  width: number;
  height: number;
  title: string;
  room?: string;
}

export default function Paint() {
  const { t, isAdmin, photos, state, refresh, attempt } = useAdmin(),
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
      if (p) void measure(photoSrc(p, "l")).then((size) => setTable({ src: photoSrc(p, "l"), ...size, title: p.title }));
      else if (state === "no-dropbox") go("/admin/photos", null, true);
    } else if (VIEWS[room] && isAdmin)
      void attempt(async () => {
        const src = (await api.rooms()).painted[room]?.src ?? `/rooms/${room}.webp`;
        setTable({ src, ...(await measure(src)), title: roomName(room, t), room });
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
  const save = async (picture: Blob, how: "room" | "new") => {
    const { photo: made } = await api.savePainting(`${table.title} (${t("painted")})`, picture);
    if (how === "room" && table.room) await api.paintRoom(table.room, made.id);
    await refresh();
  };
  return (
    <Suspense fallback={null}>
      <Canvas {...table} key={table.src} room={!!table.room} t={t} onSave={save} onLeave={() => go(table.room ? "/admin/loodsloper" : "/admin/photos")} />
    </Suspense>
  );
}

const measure = async (src: string) => {
  const m = new Image();
  m.src = src;
  await m.decode().catch(() => {});
  return { width: m.naturalWidth || 1600, height: m.naturalHeight || 1200 };
};
