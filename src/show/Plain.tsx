// The standard gallery: one large picture at the top, the others in a row at the bottom to choose from.
import { createRef } from "react";
import { LookBase, type LookProps } from "./look";

const INK = "#14181a";

export default class Plain extends LookBase {
  [key: string]: any;
  strip = createRef<HTMLDivElement>();
  constructor(p: LookProps) {
    super(p);
    this.state = { at: 0 };
  }
  go = (i: number) => {
    const n = this.props.works.length;
    this.setState({ at: (i + n) % n });
  };
  key = (e: KeyboardEvent) => {
    if (e.key === "ArrowLeft") this.go(this.state.at - 1);
    else if (e.key === "ArrowRight") this.go(this.state.at + 1);
    else if (e.key === "Home") this.go(0);
    else if (e.key === "End") this.go(this.props.works.length - 1);
    else return;
    e.preventDefault();
  };
  // a sideways swipe over the large picture goes to the next or the previous one
  down = (e: React.PointerEvent) => {
    this.from = e.pointerType === "mouse" ? null : [e.clientX, e.clientY];
  };
  up = (e: React.PointerEvent) => {
    const f = this.from;
    this.from = null;
    if (!f) return;
    const dx = e.clientX - f[0],
      dy = e.clientY - f[1];
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) this.go(this.state.at + (dx < 0 ? 1 : -1));
  };
  componentDidUpdate(_: LookProps, old: any) {
    if (old.at === this.state.at) return;
    // keeps the chosen picture in view in the row at the bottom
    const row = this.strip.current,
      b = row?.children[this.state.at] as HTMLElement | undefined;
    if (row && b) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
  }
  render() {
    const { works, title, t } = this.props,
      { W, H } = this,
      n = works.length,
      w = works[Math.min(this.state.at, n - 1)],
      narrow = W < 700;
    // room for the picture: below the title, above the caption and the row
    const side = narrow ? 16 : 90,
      top = 96,
      bottom = w.text ? 300 : 210,
      roomW = W - side * 2,
      roomH = Math.max(120, H - top - bottom),
      ph = Math.min(roomH, roomW / w.ar),
      pw = ph * w.ar,
      left = (W - pw) / 2,
      ptop = top + (roomH - ph) / 2;
    const arrow = (d: -1 | 1) => (
      <button
        aria-label={t(d < 0 ? "Previous work" : "Next work")}
        title={t(d < 0 ? "Previous work" : "Next work")}
        onClick={() => this.go(this.state.at + d)}
        style={{
          position: "absolute",
          top: top + roomH / 2 - 26 + "px",
          [d < 0 ? "left" : "right"]: (narrow ? 8 : 22) + "px",
          width: "52px",
          height: "52px",
          border: 0,
          borderRadius: "50%",
          background: "rgb(255 255 255 / .92)",
          boxShadow: "0 2px 10px rgb(0 0 0 / .18)",
          display: "grid",
          placeItems: "center",
          zIndex: 2,
        }}
      >
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22">
          <path d={d < 0 ? "M14 4L7 11l7 7" : "M8 4l7 7-7 7"} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
    return (
      <div
        data-look="1"
        tabIndex={0}
        onKeyDown={(e) => this.key(e.nativeEvent)}
        style={{
          position: "relative",
          width: W + "px",
          height: H + "px",
          overflow: "hidden",
          background: "#f4f5f2",
          color: INK,
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
        }}
      >
        {this.styles()}
        <h1
          style={{
            position: "absolute",
            left: "28px",
            right: "var(--corner)",
            top: "22px",
            margin: 0,
            font: "400 clamp(32px, 5vw, 48px)/1 'Caveat Brush', cursive",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {title}
        </h1>
        <div
          role="img"
          aria-label={w.t}
          className={"i-" + w.k}
          onPointerDown={this.down}
          onPointerUp={this.up}
          style={{
            position: "absolute",
            left: left + "px",
            top: ptop + "px",
            width: pw + "px",
            height: ph + "px",
            backgroundSize: "100% 100%",
            backgroundColor: "#e3e6e2",
            boxShadow: "0 10px 30px rgb(0 0 0 / .18)",
            touchAction: "pan-y",
          }}
        >
          {w.spots.map((s, i) => (
            <button
              key={i}
              onClick={(e) => this.outside(s, e)}
              aria-label={t("Open the gallery behind this detail")}
              title={s.t}
              style={{
                position: "absolute",
                left: s.b[0] * 100 + "%",
                top: s.b[1] * 100 + "%",
                width: s.b[2] * 100 + "%",
                height: s.b[3] * 100 + "%",
                border: "3px dashed rgb(255 255 255 / .85)",
                borderRadius: "8px",
                background: "transparent",
                boxShadow: "0 0 0 1px rgb(0 0 0 / .25)",
                cursor: "pointer",
              }}
            />
          ))}
        </div>
        {n > 1 && arrow(-1)}
        {n > 1 && arrow(1)}
        <div style={{ position: "absolute", left: "24px", right: "24px", top: top + roomH + 14 + "px", textAlign: "center" }}>
          <strong style={{ fontSize: "19px" }}>{w.t}</strong>
          <span style={{ marginLeft: "12px", opacity: 0.6 }}>
            {this.state.at + 1} / {n}
          </span>
          {this.story(w.text, 104, { maxWidth: "640px", margin: "4px auto 0" })}
        </div>
        <div
          ref={this.strip}
          role="group"
          aria-label={t("All works")}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: "18px",
            height: "120px",
            display: "flex",
            gap: "10px",
            padding: "8px 24px",
            overflowX: "auto",
            overflowY: "hidden",
            justifyContent: n * 110 < W ? "center" : "flex-start",
            scrollbarWidth: "thin",
          }}
        >
          {works.map((x, i) => (
            <button
              key={i}
              aria-label={x.t}
              aria-current={i === this.state.at ? "true" : undefined}
              onClick={() => this.go(i)}
              className={"i-" + x.k}
              style={{
                flex: `0 0 ${Math.round(Math.max(60, Math.min(150, 96 * x.ar)))}px`,
                height: "96px",
                padding: 0,
                border: 0,
                borderRadius: "4px",
                backgroundSize: "cover",
                backgroundPosition: "center",
                backgroundColor: "#e3e6e2",
                opacity: i === this.state.at ? 1 : 0.7,
                boxShadow: i === this.state.at ? `0 0 0 3px #f4f5f2, 0 0 0 6px ${INK}` : "none",
                cursor: "pointer",
              }}
            />
          ))}
        </div>
      </div>
    );
  }
}
