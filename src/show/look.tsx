// What the gallery looks share. A look draws itself in a box of w by h; Show.tsx scales that box to the screen.
import { Component, type CSSProperties } from "react";
import type { T } from "../i18n";
import type { Spot, Work } from "../../shared/show";

export interface LookProps {
  works: Work[];
  title: string;
  bg: string;
  bgSrc: string;
  w: number;
  h: number;
  /** canvas pixels per unit, for sharp pictures on every screen */
  k: number;
  t: T;
  onEnter: (gallery: string, e?: { clientX: number; clientY: number }) => void;
}

// The looks are mostly animation code that keeps its own fields, so those are not typed one by one.
export abstract class LookBase extends Component<LookProps, any> {
  [key: string]: any;
  items: any[] = this.props.works.map((w, i) => ({ ...w, i }));

  get W() {
    return this.props.w;
  }
  get H() {
    return this.props.h;
  }
  t = (text: string, vars?: Record<string, string | number>) => this.props.t(text, vars);

  /** true while a work is taken out or dived into, so Escape first goes back to the whole gallery */
  get opened() {
    const s = this.state;
    return (s.open ?? null) !== null || !!s.lift || s.path?.length > 1;
  }
  outside(s: Spot, e?: any) {
    this.props.onEnter(s.to, e?.clientX === undefined ? undefined : { clientX: e.clientX, clientY: e.clientY });
  }
  /** pictures that failed and loaded later, at the address that worked (see retry.ts) */
  back: Record<string, string> = {};
  pictures() {
    const all = new Map<string, string>();
    for (const w of this.props.works) {
      all.set(w.k, this.back[w.src] ?? w.src);
      for (const s of w.spots) all.set(s.cover.k, this.back[s.cover.src] ?? s.cover.src);
    }
    return [...all];
  }
  /** a background picture that fails says nothing, so a hidden copy of each picture notices instead */
  watch = (el: HTMLElement | null) => {
    if (!el) return;
    const on = (e: Event) => {
      const { from, to } = (e as CustomEvent).detail;
      if (!this.pictures().some(([, src]) => src.startsWith(from))) return;
      this.back[from] = to;
      this.forceUpdate();
      this.pictureBack?.();
    };
    window.addEventListener("picture-back", on);
    return () => window.removeEventListener("picture-back", on);
  };
  /** gives every picture a class, i-<key>, with the picture as its background */
  styles() {
    const all = this.pictures();
    return (
      <>
        <style>{all.map(([k, src]) => `.i-${k}{background-image:url(${src})}`).join("")}</style>
        <div aria-hidden="true" ref={this.watch} style={{ display: "none" }}>
          {all.map(([k, src]) => (
            <img key={k} alt="" src={src} />
          ))}
        </div>
      </>
    );
  }
  /** the same pictures as hidden images, for the looks that draw on a canvas */
  bank() {
    return (
      <div aria-hidden="true" style={{ display: "none" }}>
        {this.pictures().map(([k, src]) => (
          <img key={k} data-k={k} alt="" src={src} />
        ))}
      </div>
    );
  }
  loaded(then: () => void) {
    const images = [...this.el.querySelectorAll("[data-k]")] as HTMLImageElement[];
    Promise.all(
      images.map((m) =>
        m.complete
          ? 1
          : new Promise((ok) => {
              m.addEventListener("load", ok);
              m.addEventListener("error", ok);
            }),
      ),
    ).then(() => {
      if (this.el) then();
    });
  }
  /** two details of a work, to fill a line when there are few works */
  bits(w: any) {
    return [
      [0.08, 0.06, 0.42, 0.36],
      [0.46, 0.44, 0.4, 0.38],
    ].map((c) => ({ ...w, c, ar: (w.ar * c[2]) / c[3], spots: [] }));
  }
  crop(c?: number[]): CSSProperties {
    return c
      ? { backgroundSize: `${100 / c[2]}% ${100 / c[3]}%`, backgroundPosition: `${(c[0] / (1 - c[2])) * 100}% ${(c[1] / (1 - c[3])) * 100}%` }
      : { backgroundSize: "100% 100%", backgroundPosition: "0 0" };
  }
  /** fades the last line of a text while there is more to read below it */
  more = (el: HTMLElement | null) => {
    if (!el) return;
    const mask = el.scrollHeight - el.clientHeight - el.scrollTop > 4 ? "linear-gradient(#000 calc(100% - 28px), transparent)" : "none";
    el.style.setProperty("-webkit-mask-image", mask);
    el.style.setProperty("mask-image", mask);
  };
  /** The text of a work, if it has one. It scrolls when it is longer than `room`, without moving the look behind it. */
  story(text: string | undefined, room: number, style?: CSSProperties) {
    if (!text) return null;
    const stay = (e: React.SyntheticEvent) => e.stopPropagation();
    return (
      <div
        key={text}
        data-story="1"
        ref={this.more}
        onScroll={(e) => this.more(e.currentTarget)}
        onPointerDown={stay}
        style={{
          maxHeight: room + "px",
          overflowY: "auto",
          overscrollBehavior: "contain",
          touchAction: "pan-y",
          pointerEvents: "auto",
          userSelect: "text",
          WebkitUserSelect: "text",
          cursor: "auto",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          scrollbarWidth: "thin",
          ...style,
        }}
      >
        {text}
      </div>
    );
  }
  /** the looks listen to the wheel themselves; over a text it scrolls that text */
  reading(e: Event) {
    return !!(e.target as Element).closest?.("[data-story]");
  }
  /**
   * where a single enlarged work goes, with its caption beside it, or below it on a narrow screen;
   * `room` is how high the text of the work can be
   */
  frameBox(ar: number, text?: string) {
    const { W, H } = this,
      wide = W >= 900;
    const maxW = wide ? Math.min(850, W - 420) : W - 48,
      maxH = wide ? H - 110 : H - (text ? 420 : 310),
      h = Math.min(maxH, maxW / ar),
      w = h * ar;
    const left = wide ? Math.max(50, (W - w - 300) / 2) : (W - w) / 2,
      top = wide ? (H - h) / 2 : 90;
    const cap: CSSProperties = wide
      ? { position: "absolute", left: left + w + 44, width: 256, bottom: 90, color: "#fff" }
      : { position: "absolute", left: 24, right: 24, top: top + h + 24, color: "#fff" };
    return { left, top, w, h, cap, room: wide ? H - 440 : H - (top + h + 24) - 200 };
  }
  scene() {
    const { bg, bgSrc } = this.props,
      own = bg === "own" && !!bgSrc,
      photo = !own && bg !== "drawn" && bg !== "own";
    return {
      bgDrawn: !own && !photo,
      bgPhoto: photo,
      bgOwn: own,
      bgSrc,
      bgCls: "",
      bgStyle: {
        position: "absolute",
        inset: 0,
        backgroundImage: photo ? `url(/bg/${bg === "evening" ? "garden" : bg}.webp)` : "none",
        backgroundSize: "cover",
        backgroundPosition: "50% 100%",
        filter: bg === "evening" ? "brightness(.42) saturate(.75) hue-rotate(14deg)" : "none",
      },
      headStyle: own || photo ? { background: "#f4f5f2", borderRadius: "14px", padding: "12px 18px" } : {},
    };
  }
}
