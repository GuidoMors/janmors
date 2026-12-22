// A gallery on the whole screen. It has the close button and the language switch, and plays the change from one gallery to the next.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type KeyboardEvent } from "react";
import type { Show } from "../../shared/show";
import type { Lang, T } from "../i18n";
import type { LookBase, LookProps } from "./look";
import Dive from "./Dive";
import Line from "./Line";
import Over from "./Over";
import Plain from "./Plain";
import Shards from "./Shards";
import Stack from "./Stack";
import Torch from "./Torch";

const LOOKS: Record<string, ComponentType<any>> = { plain: Plain, line: Line, over: Over, stack: Stack, dive: Dive, shards: Shards, torch: Torch };
type Point = [xPercent: number, yPercent: number];
/** A gallery on screen. The last one is on top; during a change there are two. */
interface Slot {
  n: number;
  show: Show | null;
  error?: string;
  at: Point;
  move?: "in" | "out";
}

interface Props {
  /** ids of the galleries you went into; the last one is shown */
  stack: string[];
  load: (id: string) => Promise<Show>;
  t: T;
  lang?: Lang;
  onLang?: (lang: Lang) => void;
  onEnter: (id: string) => void;
  onBack: () => void;
  onClose: () => void;
}

export default function ShowView({ stack, load, t, lang, onLang, onEnter, onBack, onClose }: Props) {
  const [slots, setSlots] = useState<Slot[]>([]);
  const root = useRef<HTMLDivElement>(null),
    look = useRef<LookBase>(null),
    tapped = useRef<Point>([50, 50]);
  const seen = useRef({ n: 0, depth: 0 });
  const size = useStage(root);
  const id = stack[stack.length - 1],
    depth = stack.length;

  useEffect(() => {
    let stale = false;
    const back = depth < seen.current.depth,
      n = ++seen.current.n;
    const put = (show: Show | null, error?: string) => {
      if (stale) return;
      seen.current.depth = depth;
      const at = tapped.current;
      tapped.current = [50, 50];
      setSlots((s) => {
        const old = s.at(-1);
        if (!old) return [{ n, show, error, at }];
        return back
          ? [
              { n, show, error, at: old.at },
              { ...old, move: "out" },
            ]
          : [
              { ...old, move: undefined },
              { n, show, error, at, move: "in" },
            ];
      });
    };
    load(id)
      .then(async (show) => {
        await arrive(show);
        put(show);
      })
      .catch((e) => put(null, e instanceof Error ? e.message : ""));
    return () => {
      stale = true;
    };
  }, [id, depth, load]);

  const done = useCallback(
    (n: number, move: "in" | "out") =>
      setSlots((s) => {
        if (move === "out") return s.filter((x) => x.n !== n);
        const i = s.findIndex((x) => x.n === n);
        return i < 0 ? s : s.slice(i).map((x) => (x.n === n ? { ...x, move: undefined } : x));
      }),
    [],
  );

  // Escape first puts a picked-up work back; the look does that itself
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || look.current?.opened) {
      // the look also hears keys while a button in the corner has the focus
      if (!(e.target as Element).closest("[data-look]")) look.current?.key?.(e);
      return;
    }
    e.stopPropagation();
    if (depth > 1) onBack();
    else onClose();
  };
  const enter = (to: string, e?: { clientX: number; clientY: number }) => {
    const r = root.current!.getBoundingClientRect();
    if (e && e.clientX) tapped.current = [((e.clientX - r.left) / r.width) * 100, ((e.clientY - r.top) / r.height) * 100];
    onEnter(to);
  };
  const top = slots.at(-1),
    current = slots.filter((s) => s.move !== "out").at(-1);
  // the look gets the keyboard, so the arrow keys work at once
  useEffect(() => {
    const el = root.current!;
    (el.querySelector<HTMLElement>(`[data-n="${current?.n}"] [data-look]`) ?? el.querySelector<HTMLElement>("[data-close]"))?.focus({ preventScroll: true });
  }, [current?.n, size]);

  return (
    <div ref={root} className="show" role="dialog" aria-modal="true" aria-label={current?.show?.name ?? t("Gallery")} lang={lang} onKeyDownCapture={key}>
      {slots.map((s) => (
        <Layer key={s.n} slot={s} done={done}>
          {s.show && s.show.works.length > 0 && size && (
            <Stage
              key={`${size.w}x${size.h}`}
              show={s.show}
              size={size}
              corner={(lang ? 178 : 84) + (depth > 1 ? 58 : 0)}
              t={t}
              onEnter={enter}
              hold={s === current ? look : undefined}
            />
          )}
          {s.show?.works.length === 0 && <p className="show-note">{t("There are no photos in this gallery yet.")}</p>}
          {s.error && <p className="show-note">{t(s.error)}</p>}
        </Layer>
      ))}
      {!top && (
        <p className="show-note show-wait" role="status">
          {t("One moment…")}
        </p>
      )}
      <div className="show-corner">
        {lang && onLang && (
          <div className="show-lang" role="group" aria-label={t("Language")}>
            <button lang="nl" aria-pressed={lang === "nl"} aria-label="Nederlands" onClick={() => onLang("nl")}>
              NL
            </button>
            <button lang="en" aria-pressed={lang === "en"} aria-label="English" onClick={() => onLang("en")}>
              EN
            </button>
          </div>
        )}
        {depth > 1 && (
          <button className="show-button" onClick={onBack} aria-label={t("Back to the previous gallery")} title={t("Back to the previous gallery")}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
              <path d="M12 3L5 10l7 7" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <button className="show-button" data-close onClick={onClose} aria-label={t("Close")} title={t("Close")}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
            <path d="M3 3l14 14M17 3L3 17" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/** Waits for the first pictures, but not longer than three seconds. */
function arrive(show: Show) {
  const pictures = show.works.slice(0, 6).map((w) => {
    const m = new Image();
    m.src = w.src;
    return m.decode().catch(() => {});
  });
  return Promise.race([Promise.all(pictures), new Promise((ok) => setTimeout(ok, 3000))]);
}

/** One gallery; it opens as a growing circle where you tapped, and closes back into it. */
function Layer({ slot, done, children }: { slot: Slot; done: (n: number, move: "in" | "out") => void; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null),
    { n, move, at } = slot;
  useLayoutEffect(() => {
    if (!move) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done(n, move);
    const c = (r: number) => `circle(${r}% at ${at[0]}% ${at[1]}%)`;
    const a = el.current!.animate([{ clipPath: c(0) }, { clipPath: c(9), offset: 0.3 }, { clipPath: c(150) }], {
      duration: 1100,
      easing: "cubic-bezier(.5,0,.3,1)",
      direction: move === "out" ? "reverse" : "normal",
      fill: "both",
    });
    a.onfinish = () => {
      done(n, move);
      if (move === "in") a.cancel();
    };
    return () => a.cancel();
  }, [n, move]);
  return (
    <div ref={el} data-n={n} className="show-layer" inert={move === "out"}>
      {children}
    </div>
  );
}

interface Size {
  w: number;
  h: number;
  s: number;
  k: number;
}
/** `corner` is how wide the buttons at the top right are; the title of a look stays clear of them. */
function Stage({
  show,
  size,
  corner,
  t,
  onEnter,
  hold,
}: {
  show: Show;
  size: Size;
  corner: number;
  t: T;
  onEnter: LookProps["onEnter"];
  hold?: React.Ref<LookBase>;
}) {
  const Look = LOOKS[show.look] ?? Line;
  return (
    <div className="show-stage" style={{ width: size.w, height: size.h, transform: `scale(${size.s})`, "--corner": `${corner / size.s}px` } as CSSProperties}>
      <Look ref={hold} works={show.works} title={show.name} bg={show.bg} bgSrc={show.bgSrc} w={size.w} h={size.h} k={size.k} t={t} onEnter={onEnter} />
    </div>
  );
}

/** The looks are drawn for a screen about 800 high; this picks a size close to that with the shape of the real screen. */
function useStage(root: React.RefObject<HTMLDivElement | null>) {
  const [size, set] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = root.current!;
    let timer = 0;
    const measure = () => {
      const cw = el.clientWidth,
        ch = el.clientHeight;
      if (!cw || !ch) return;
      let s = Math.min(1.6, Math.max(0.62, ch / 800));
      if (cw / s < 480) s = cw / 480;
      const next = { w: Math.round(cw / s), h: Math.round(ch / s), s, k: Math.min(2, s * devicePixelRatio) };
      set((old) => (old && old.w === next.w && old.h === next.h && old.s === next.s ? old : next));
    };
    measure();
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(measure, 200);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);
  return size;
}
