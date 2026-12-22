// Hiding a gallery in a work: drag a box around a detail, then choose the gallery that opens behind it.
import { useRef, useState, type PointerEvent } from "react";
import type { Box, Gallery } from "../../shared/show";
import { useAdmin } from "./Admin";
import type { Marked } from "./BoxDrawer";

interface Props {
  src: string;
  ar: number;
  /** the boxes the work has already, shown faintly */
  marks: Marked[];
  galleries: Gallery[];
  onDone: (m: Marked) => void;
  onCancel: () => void;
}

const LEAST = 0.04;

export default function SpotMaker({ src, ar, marks, galleries, onDone, onCancel }: Props) {
  const { t } = useAdmin(),
    [box, setBox] = useState<Box | null>(null),
    [to, setTo] = useState(""),
    drag = useRef<{ how: "new" | "move" | "size"; a: number[]; b0: Box | null } | null>(null);
  const at = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect(),
      f = (v: number) => Math.max(0, Math.min(1, v));
    return [f((e.clientX - r.left) / r.width), f((e.clientY - r.top) / r.height)];
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const q = at(e),
      r = e.currentTarget.getBoundingClientRect(),
      // the round handle at the bottom right, with room for a finger
      near = box && Math.hypot((q[0] - box[0] - box[2]) * r.width, (q[1] - box[1] - box[3]) * r.height) < (e.pointerType === "mouse" ? 14 : 26),
      inside = box && q[0] >= box[0] && q[0] <= box[0] + box[2] && q[1] >= box[1] && q[1] <= box[1] + box[3];
    drag.current = { how: near ? "size" : inside ? "move" : "new", a: q, b0: box };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const q = at(e);
    if (d.how === "new") setBox([Math.min(d.a[0], q[0]), Math.min(d.a[1], q[1]), Math.abs(d.a[0] - q[0]), Math.abs(d.a[1] - q[1])]);
    else if (d.how === "move") {
      const b = d.b0!;
      setBox([Math.max(0, Math.min(1 - b[2], b[0] + q[0] - d.a[0])), Math.max(0, Math.min(1 - b[3], b[1] + q[1] - d.a[1])), b[2], b[3]]);
    } else {
      const b = d.b0!;
      setBox([b[0], b[1], Math.max(LEAST, q[0] - b[0]), Math.max(LEAST, q[1] - b[1])]);
    }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.how === "new" && box && (box[2] < LEAST || box[3] < LEAST)) setBox(d.b0);
  };
  const place = (b: Box) => ({ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` });
  return (
    <div className="spot-maker">
      <div
        className="spot-picture"
        style={{ aspectRatio: ar, width: `min(100%, ${Math.round(Math.min(520, 440 * ar))}px)` }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <img alt="" src={src} draggable={false} />
        {marks.map((m, i) => (
          <span key={i} className="spot-old" style={place(m.b)} />
        ))}
        {box && (
          <span className="spot-new" style={place(box)}>
            <span className="spot-handle" />
          </span>
        )}
      </div>
      <div className="spot-side">
        <p>{t("1. Drag a box around the detail that hides a gallery. Drag the box to move it, the round handle to resize it.")}</p>
        <label>
          {t("2. Which gallery opens?")}
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="" disabled>
              {t("Choose a gallery")}
            </option>
            {galleries.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name || t("No name")}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <button className="b blue" disabled={!box || !to} onClick={() => box && onDone({ b: box, to })}>
            {t("Done")}
          </button>
          <button className="b line" onClick={onCancel}>
            {t("Cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
