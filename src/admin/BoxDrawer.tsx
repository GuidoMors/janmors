// A picture on which you drag boxes; each box opens a gallery.
import { useRef, useState, type PointerEvent } from "react";
import type { Box, Gallery } from "../../shared/show";
import { useAdmin } from "./Admin";

export interface Marked {
  b: Box;
  to: string;
}
interface Props {
  src: string;
  ar: number;
  marks: Marked[];
  galleries: Gallery[];
  title: string;
  help: string;
  onChange: (m: Marked[]) => void;
}

export default function BoxDrawer({ src, ar, marks, galleries, title, help, onChange }: Props) {
  const { t } = useAdmin(),
    [box, setBox] = useState<Box | null>(null),
    start = useRef<number[] | null>(null);
  const at = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect(),
      f = (v: number) => Math.max(0, Math.min(1, v));
    return [f((e.clientX - r.left) / r.width), f((e.clientY - r.top) / r.height)];
  };
  const between = (e: PointerEvent): Box => {
    const a = start.current!,
      q = at(e);
    return [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.abs(a[0] - q[0]), Math.abs(a[1] - q[1])];
  };
  const up = (e: PointerEvent) => {
    if (!start.current) return;
    const box = between(e); // not from the state: that can be a moment behind
    start.current = null;
    if (box[2] > 0.04 && box[3] > 0.04 && galleries.length) onChange([...marks, { b: box, to: galleries[0].id }]);
    setBox(null);
  };
  const place = (b: Box) => ({ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` });
  return (
    <section aria-label={title} className="boxes">
      <div
        className="boxes-picture"
        style={{ aspectRatio: ar, width: `min(100%, ${Math.round(Math.min(ar >= 1.2 ? 560 : 380, 420 * ar))}px)` }}
        onPointerDown={(e) => {
          if (!galleries.length) return;
          start.current = at(e);
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (start.current) setBox(between(e));
        }}
        onPointerUp={up}
        onPointerCancel={() => {
          start.current = null;
          setBox(null);
        }}
      >
        <img alt="" src={src} draggable={false} />
        {marks.map((m, i) => (
          <div key={i} className="boxes-mark" style={place(m.b)}>
            <span>{i + 1}</span>
          </div>
        ))}
        {box && <div className="boxes-mark" style={place(box)} />}
      </div>
      <div className="boxes-side">
        <h2>{title}</h2>
        <p>{galleries.length ? help : t("Make and save a gallery first.")}</p>
        {marks.map((m, i) => (
          <div key={i} className="row">
            <span className="boxes-n">{i + 1}</span>
            <select
              aria-label={t("Gallery behind box {n}", { n: i + 1 })}
              value={m.to}
              onChange={(e) => onChange(marks.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))}
            >
              {galleries.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button className="danger" onClick={() => onChange(marks.filter((_, j) => j !== i))}>
              {t("Remove")}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
