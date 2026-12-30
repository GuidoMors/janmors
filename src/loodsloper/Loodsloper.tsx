// Loodsloper: the walk through the loods. Every view is one photo; its doorways lead to other views and its paintings open galleries.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { api, type Opening } from "../api";
import { translator, type Lang } from "../i18n";
import { go as visit, usePlace } from "../router";
import data from "./rooms.json";

const ShowView = lazy(() => import("../show/ShowView"));
type View = { to: string; shape: number[][] }[];
export const VIEWS = data as unknown as Record<string, View>;
const START = "begin-main";
/** this long without a touch, move or key, and a hint appears */
const WAIT = 10_000;
const HINTS: Record<string, string> = {
  "begin-main": "Tap the painted door to go inside",
  "door-loods-main": "It is dark, but the door is open",
  "door-loods-reverse": "Walk into the garden, or turn around to the loods",
  "entrance-main": "Walk on to the back",
  "entrance-further-main": "The stairs are on the left, the big space is straight ahead",
  "entrance-further-reverse": "Back to the front door, or turn around",
};
const RING = "M52 3C20 0 2 24 4 54C7 88 34 99 62 95C92 89 100 62 95 38C89 12 66 2 40 7";
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const middle = (shape: number[][]) => [0, 1].map((i) => shape.reduce((sum, p) => sum + p[i], 0) / shape.length);

export function useLang(): [Lang, (l: Lang) => void] {
  const [lang, set] = useState<Lang>(() => {
    try {
      return localStorage.getItem("lang") === "en" ? "en" : "nl";
    } catch {
      return "nl";
    }
  });
  const change = useCallback((l: Lang) => {
    set(l);
    try {
      localStorage.setItem("lang", l);
    } catch {
      /* private window */
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return [lang, change];
}

export default function Loodsloper() {
  const { path, state } = usePlace(),
    [lang, setLang] = useLang(),
    t = translator(lang);
  const [site, setSite] = useState<{ painted: Record<string, string>; openings: Opening[] }>({ painted: {}, openings: [] });
  const [now, setNow] = useState(START),
    [move, setMove] = useState<{ to: string; from?: number[]; back?: boolean } | null>(null);
  // Every photo keeps a frame of its own, and the frame that moved away is thrown out. Used again, Chrome could keep it
  // "moved away" for the mouse (after a gallery was closed), and then no doorway or gallery could be clicked.
  const [step, setStep] = useState(0);
  const [hover, setHover] = useState(-1),
    [idle, setIdle] = useState(false),
    [loading, setLoading] = useState(false),
    [late, setLate] = useState(false);
  const root = useRef<HTMLDivElement>(null),
    A = useRef<HTMLDivElement>(null),
    B = useRef<HTMLDivElement>(null);
  // busy: a walk is moving on screen. tries: counts taps, so only the latest one walks while photos load
  const busy = useRef(false),
    tries = useRef(0),
    timer = useRef(0);

  useEffect(() => {
    document.title = "Jan Mors";
    api.site().then(setSite, () => {
      /* the walk itself works without galleries */
    });
  }, []);

  // ---- galleries live in the address, so the back button of a phone closes them
  const direct = path.match(/^\/g\/([\w-]+)$/)?.[1];
  const stackKey = JSON.stringify(state?.stack ?? (direct ? [direct] : []));
  const stack = useMemo<string[]>(() => JSON.parse(stackKey), [stackKey]);
  const pushed: number = state?.pushed ?? 0;
  const enter = (id: string) => visit(`/g/${id}`, { stack: [...stack, id], pushed: pushed + 1 });
  const back = () => (pushed ? history.back() : visit(`/g/${stack[stack.length - 2]}`, { stack: stack.slice(0, -1) }, true));
  const close = () => (pushed >= stack.length ? history.go(-stack.length) : visit("/", null, true));
  const inside = stack.length > 0;

  const src = (view: string) => site.painted[view] ?? `/rooms/${view}.webp`;
  const zones = VIEWS[now],
    openings = site.openings.filter((o) => o.room === now);
  const { boxOf, pan, dragged } = usePan(root, now),
    box = boxOf(now);

  // ---- the hint
  const poke = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setIdle(true), WAIT);
    setIdle(false);
  }, []);
  useEffect(() => {
    poke();
    return () => clearTimeout(timer.current);
  }, [now, inside, poke]);

  // ---- walking
  const walk = async (to: string, from?: number[], back?: boolean) => {
    if (busy.current) return;
    const mine = ++tries.current;
    poke();
    setHover(-1);
    setLate(false);
    const slow = setTimeout(() => setLoading(true), 400);
    // a photo that does not come must not lock the walk: another tap takes over, and after a while we stop waiting
    const came = await ready(src(to));
    clearTimeout(slow);
    if (mine !== tries.current || busy.current) return;
    setLoading(false);
    if (!came) return setLate(true);
    busy.current = true;
    if (reduced()) {
      setNow(to);
      busy.current = false;
    } else setMove({ to, from, back });
  };
  useLayoutEffect(() => {
    if (!move || !A.current || !B.current) return;
    const { from, back } = move,
      o: KeyframeAnimationOptions = { duration: 900, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" },
      W = root.current!.clientWidth;
    let list: Animation[];
    if (from && !back) {
      // footsteps: walking toward the doorway, the picture bobs a little with each step, and the next photo comes on as you arrive
      const r = root.current!.getBoundingClientRect(),
        p = A.current.querySelector("img")!.getBoundingClientRect(),
        x = p.left - r.left + from[0] * p.width,
        y = p.top - r.top + from[1] * p.height,
        qx = (W / 2 - x) * 0.6,
        qy = (r.height / 2 - y) * 0.6;
      A.current.style.transformOrigin = `${x}px ${y}px`;
      B.current.style.transformOrigin = "50% 50%";
      const steps: KeyframeAnimationOptions = { duration: 1300, fill: "forwards" };
      list = [
        A.current.animate(
          [
            { transform: "translate(0px, 0px) scale(1)", opacity: 1, filter: "blur(0px)" },
            { transform: `translate(${qx * 0.25}px, ${qy * 0.25 - 9}px) scale(1.12)`, offset: 0.25 },
            { transform: `translate(${qx * 0.5}px, ${qy * 0.5 + 6}px) scale(1.25)`, opacity: 1, offset: 0.5 },
            { transform: `translate(${qx * 0.75}px, ${qy * 0.75 - 7}px) scale(1.4)`, opacity: 0.3, filter: "blur(2px)", offset: 0.75 },
            { transform: `translate(${qx}px, ${qy}px) scale(1.55)`, opacity: 0, filter: "blur(3px)" },
          ],
          { ...steps, easing: "cubic-bezier(.4,0,.5,1)" },
        ),
        B.current.animate(
          [{ transform: "translateY(4px) scale(1.3)" }, { transform: "translateY(-6px) scale(1.12)", offset: 0.75 }, { transform: "translateY(0px) scale(1)" }],
          { ...steps, easing: "cubic-bezier(.4,0,.3,1)" },
        ),
      ];
    } else if (from) {
      A.current.style.transformOrigin = `${from[0] * 100}% ${from[1] * 100}%`;
      list = [
        A.current.animate(
          [
            { transform: "scale(1)", opacity: 1 },
            { opacity: 1, offset: 0.35 },
            { transform: back ? "scale(.62)" : "scale(2.6)", opacity: 0 },
          ],
          o,
        ),
        B.current.animate([{ transform: back ? "scale(1.7)" : "scale(.86)" }, { transform: "scale(1)" }], { ...o, easing: "cubic-bezier(.3,0,.2,1)" }),
      ];
    } else {
      list = [
        A.current.animate(
          [
            { transform: "translateX(0)", filter: "blur(0px)" },
            { filter: "blur(7px)", offset: 0.5 },
            { transform: `translateX(-${W}px)`, filter: "blur(0px)" },
          ],
          o,
        ),
        B.current.animate(
          [
            { transform: `translateX(${W - 1}px)`, filter: "blur(0px)" },
            { filter: "blur(7px)", offset: 0.5 },
            { transform: "translateX(0)", filter: "blur(0px)" },
          ],
          o,
        ),
      ];
    }
    list[0].onfinish = () => {
      setNow(move.to);
      setStep((n) => n + 1);
      setMove(null);
      busy.current = false;
    };
    list[0].oncancel = () => {
      busy.current = false;
    };
    return () => list.forEach((a) => a.cancel());
  }, [move]);
  useEffect(() => {
    for (const z of [{ to: flip(now) }, ...VIEWS[now]]) new Image().src = src(z.to);
  }, [now, site]);

  const turn = () => walk(flip(now));
  const home = () => {
    if (now !== START) void walk(START, [0.5, 0.5], true);
  };
  const show = idle && !move && !inside;
  const hint = openings.length
    ? "Tap a circled part to see what is there"
    : (HINTS[now] ?? (zones.length ? "Tap a doorway to walk on" : "Turn around, there is more behind you"));

  return (
    <>
      <main
        ref={root}
        className="walk"
        tabIndex={-1}
        inert={inside}
        {...pan}
        onPointerMoveCapture={poke}
        onPointerDownCapture={poke}
        onWheel={poke}
        onKeyDown={(e) => {
          poke();
          if (e.key === "ArrowDown") void turn();
          if (e.key === "Home") home();
        }}
      >
        <h1 className="hidden">Loodsloper, Jan Mors</h1>
        {move && (
          <div key={step + 1} className="walk-frame" ref={B}>
            <img className="walk-photo" alt="" draggable={false} src={src(move.to)} style={boxOf(move.to)} />
          </div>
        )}
        <div key={step} className="walk-frame" ref={A}>
          <img className="walk-photo" alt="" draggable={false} src={src(now)} style={box} />
          {!move && (
            <div className="walk-photo" style={box}>
              <svg aria-hidden="true" viewBox="0 0 1 1" preserveAspectRatio="none" className="walk-outline">
                {/* every doorway blinks now and then, so people see where they can go */}
                {zones.map(
                  (z, i) =>
                    i !== hover && (
                      <polygon key={i} className="walk-blink" points={z.shape.map((p) => p.join(",")).join(" ")} vectorEffect="non-scaling-stroke" />
                    ),
                )}
                {zones[hover] && <polygon points={zones[hover].shape.map((p) => p.join(",")).join(" ")} vectorEffect="non-scaling-stroke" />}
              </svg>
              {zones.map((z, i) => (
                <button
                  key={i}
                  className="walk-zone"
                  aria-label={t("Walk on")}
                  onClick={() => {
                    if (!dragged()) void walk(z.to, middle(z.shape));
                  }}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(-1)}
                  onFocus={(e) => e.currentTarget.matches(":focus-visible") && setHover(i)}
                  onBlur={() => setHover(-1)}
                  style={{ clipPath: `polygon(${z.shape.map(([x, y]) => `${x * 100}% ${y * 100}%`).join(",")})` }}
                />
              ))}
              {openings.map((o) => (
                <button
                  key={o.id}
                  className={show ? "walk-art lit" : "walk-art"}
                  aria-label={t("Open the gallery {name}", { name: o.name })}
                  onClick={() => {
                    if (!dragged()) enter(o.gallery);
                  }}
                  style={{ left: `${o.b[0] * 100}%`, top: `${o.b[1] * 100}%`, width: `${o.b[2] * 100}%`, height: `${o.b[3] * 100}%` }}
                >
                  <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <path d={RING} fill="none" stroke="#14181a" strokeWidth="10" opacity=".4" vectorEffect="non-scaling-stroke" />
                    <path d={RING} fill="none" stroke="#fff" strokeWidth="5" vectorEffect="non-scaling-stroke" />
                  </svg>
                </button>
              ))}
            </div>
          )}
        </div>
        <div role="status" className={show || (late && !loading) ? "walk-hint on" : "walk-hint"}>
          {show ? t(hint) : loading ? <span className="walk-dots" aria-label={t("One moment…")} /> : late ? t("The photo is slow to come. Tap again.") : ""}
        </div>
        <div className="walk-buttons">
          <button onClick={home} aria-label={t("Back to the start")} title={t("Back to the start")}>
            <svg
              aria-hidden="true"
              width="26"
              height="26"
              viewBox="0 0 26 26"
              fill="none"
              stroke="#fff"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3.5 12.5L13 4l9.5 8.5M6 10.5V22h14V10.5M11 22v-6.500h4V22" />
            </svg>
          </button>
          {/* a view without doorways or galleries is a dead end: there the way out blinks */}
          <button
            className={!move && !zones.length && !openings.length ? "walk-out" : undefined}
            onClick={() => void turn()}
            aria-label={t("Turn around")}
            title={t("Turn around")}
          >
            <svg
              aria-hidden="true"
              width="26"
              height="26"
              viewBox="0 0 26 26"
              fill="none"
              stroke="#fff"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 22V11a7 7 0 0 0-14 0v9M2 16l4 4.500L10 16" />
            </svg>
          </button>
        </div>
      </main>
      {inside && (
        <Suspense fallback={<div className="show" />}>
          <ShowView stack={stack} load={api.show} t={t} lang={lang} onLang={setLang} onEnter={enter} onBack={back} onClose={close} />
        </Suspense>
      )}
    </>
  );
}

const flip = (view: string) => (view.endsWith("-main") ? view.replace(/-main$/, "-reverse") : view.replace(/-reverse$/, "-main"));
/** true when the photo is there (or failed, then the walk goes on without it); false when it took too long */
async function ready(src: string, wait = 8000) {
  const m = new Image();
  m.src = src;
  let stop = 0;
  const came = await Promise.race([m.decode().then(OK, OK), new Promise<boolean>((r) => (stop = window.setTimeout(r, wait, false)))]);
  clearTimeout(stop);
  return came;
}
const OK = () => true;

/** The photo covers the screen. What does not fit can be dragged into view; every view starts with the middle of the photo in the middle of the screen. */
function usePan(root: React.RefObject<HTMLElement | null>, view: string) {
  const [size, setSize] = useState([innerWidth, innerHeight]),
    [shift, setShift] = useState([0, 0]);
  const drag = useRef<{ x: number; y: number; from: number[] } | null>(null),
    far = useRef(false);
  useLayoutEffect(() => {
    const el = root.current!,
      ro = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => setShift([0, 0]), [view]);
  const [w, h] = size,
    W = Math.max(w, (h * 4) / 3),
    H = (W * 3) / 4,
    limit = (v: number, room: number) => Math.min(0, Math.max(-room, v));
  const start = [(w - W) / 2, (h - H) / 2];
  const boxOf = (v: string) => {
    const [x, y] = start,
      [dx, dy] = v === view ? shift : [0, 0];
    return { width: W, height: H, left: limit(x + dx, W - w), top: limit(y + dy, H - h) };
  };
  return {
    boxOf,
    /** true when the pointer was dragged, so the click that follows does not count */
    dragged: () => far.current,
    pan: {
      onPointerDown: (e: PointerEvent) => {
        far.current = false;
        if (e.isPrimary) drag.current = { x: e.clientX, y: e.clientY, from: [boxOf(view).left - start[0], boxOf(view).top - start[1]] };
      },
      onPointerMove: (e: PointerEvent) => {
        const d = drag.current;
        if (!d || !e.isPrimary || (e.pointerType === "mouse" && !e.buttons)) return;
        const dx = e.clientX - d.x,
          dy = e.clientY - d.y;
        if (Math.hypot(dx, dy) > 8) far.current = true;
        if (far.current) setShift([d.from[0] + dx, d.from[1] + dy]);
      },
      onPointerUp: () => {
        drag.current = null;
      },
      onPointerCancel: () => {
        drag.current = null;
      },
    },
  };
}
