// Canvases leaning against a wall: tip them forward, lift one out, look behind it.
import { Fragment } from "react";
import { LookBase, type LookProps } from "./look";

export default class Stack extends LookBase {
  [key: string]: any;
  constructor(p: LookProps) {
    super(p);
    this.state = this.start();
    this.build();
    this.pos = 0.22;
    this.lift = 0;
    this.spin = 0;
    this.enter = 1;
    this.moved = 0;
    this.rm = matchMedia("(prefers-reduced-motion: reduce)");
    this.setRoot = (el) => {
      this.el = el;
    };
    this.py = (e) => {
      const r = this.el.getBoundingClientRect();
      return ((e.clientY - r.top) / r.height) * this.H;
    };
    this.down = (e) => {
      this.moved = 0;
      if (this.state.lift) return;
      this.drag = { y: this.py(e), p: this.pos };
    };
    this.move = (e) => {
      if (!this.drag) return;
      const d = this.py(e) - this.drag.y;
      this.moved = Math.max(this.moved, Math.abs(d));
      if (this.moved > 5) {
        this.pos = Math.max(0, Math.min(this.n() - 1, this.drag.p + d / 260));
        this.wake();
      }
    };
    this.up = () => {
      if (!this.drag) return;
      const from = Math.round(this.drag.p);
      this.drag = null;
      if (this.moved > 5) {
        const d = this.pos - from;
        this.go(from + (Math.abs(d) > 0.2 ? Math.sign(d) * Math.max(1, Math.round(Math.abs(d))) : 0));
      }
    };
    this.key = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowRight") this.next();
      if (e.key === "ArrowUp" || e.key === "ArrowLeft") this.prev();
      if (e.key === "Escape") this.put();
    };
    this.next = () => this.go(this.state.cur + 1);
    this.prev = () => this.go(this.state.cur - 1);
    this.put = () => {
      this.setState({ lift: false, back: false });
      this.wake();
    };
    this.turn = () => {
      this.setState({ back: !this.state.back });
      this.wake();
    };
  }
  start() {
    return { cur: 0, lift: false, back: false };
  }
  build() {}
  works() {
    return this.items;
  }
  taped(w) {
    return w.spots.slice(0, 4);
  } // photos on the back
  n() {
    return this.works().length;
  }
  go(i) {
    i = Math.max(0, Math.min(this.n() - 1, i));
    if (!this.state.lift) this.setState({ cur: i });
    this.wake();
  }
  componentDidMount() {
    this.wheel = (e) => {
      if (this.reading(e)) return;
      e.preventDefault();
      if (this.wt && performance.now() - this.wt < 260) return;
      this.wt = performance.now();
      this.go(this.state.cur + Math.sign(e.deltaY));
    };
    this.el.addEventListener("wheel", this.wheel, { passive: false });
    this.frame();
  }
  componentWillUnmount() {
    cancelAnimationFrame(this.raf);
  }
  componentDidUpdate() {
    this.frame();
  }
  wake() {
    if (this.raf) return;
    const f = () => {
      this.raf = 0;
      if (!this.el) return;
      if (this.step()) this.raf = requestAnimationFrame(f);
    };
    this.raf = requestAnimationFrame(f);
  }
  step() {
    const s = this.state,
      k = this.rm.matches ? 1 : 0.11,
      to = (v, g) => (Math.abs(g - v) < 0.0015 ? g : v + (g - v) * k);
    if (!this.drag) this.pos = to(this.pos, s.cur);
    this.lift = to(this.lift, s.lift ? 1 : 0);
    this.spin = to(this.spin, s.back ? 1 : 0);
    this.enter = to(this.enter, 1);
    this.frame();
    return !!this.drag || this.pos !== s.cur || this.lift !== (s.lift ? 1 : 0) || this.spin !== (s.back ? 1 : 0) || this.enter !== 1;
  }
  frame() {
    if (!this.el) return;
    const cur = this.state.cur;
    this.el.querySelectorAll("[data-card]").forEach((el, i) => {
      const d = i - this.pos,
        side = Math.sin(i * 2.4) * 74,
        L = i === cur ? this.lift : 0;
      let t,
        op = 1,
        sh;
      if (d >= 0) {
        t = [side * Math.min(1, d + 0.35), -d * 5, -d * 62, 9 + Math.sin(i * 5) * 1.5, Math.sin(i * 3.1) * 1.6];
        sh = Math.min(0.62, d * 0.13);
      } else {
        const f = Math.min(1, -d),
          e = f * f;
        t = [side * 0.35, e * 40, e * 210, 9 - e * 104, 0];
        op = f > 0.82 ? Math.max(0, 1 - (f - 0.82) * 6) : 1;
        sh = f * 0.3;
        if (d < -1) op = 0;
      }
      const y = t[1] - (1 - this.enter) * (500 + i * 120);
      el.style.transform = `translate3d(${t[0] * (1 - L)}px,${y * (1 - L) - 34 * L}px,${t[2] + L * 190}px) rotateX(${t[3] * (1 - L)}deg) rotateZ(${t[4] * (1 - L)}deg) rotateY(${this.spin * L * 180}deg)`;
      el.style.opacity = op;
      el.style.visibility = op ? "visible" : "hidden";
      el.style.pointerEvents = d < -0.5 ? "none" : "auto";
      el.querySelector("[data-shade]").style.opacity = Math.max(sh, i === cur ? 0 : this.lift * 0.6);
    });
  }
  renderVals(): any {
    const s = this.state,
      W = this.works(),
      w = W[s.cur],
      back = this.taped(w),
      wide = this.W >= 900,
      room = wide ? Math.min(540, this.W - 680) : this.W * 0.76,
      tall = Math.min(544, this.H - (wide ? 190 : W.some((c) => c.text) ? 400 : 330)) / 544;
    const cards = W.map((c, i) => {
      const a = c.ar;
      const h = Math.min((520 + Math.sin(i * 4) * 24) * tall, room / a),
        wd = h * a;
      const spots = [
        [10, 10],
        [53, 9],
        [12, 58],
        [54, 60],
      ];
      return {
        title: c.t,
        cls: "i-" + c.k,
        open: () => {
          if (this.moved > 5) return;
          if (i === s.cur) {
            if (!s.lift) this.setState({ lift: true }, () => this.wake());
          } else this.go(i);
        },
        style: {
          position: "absolute",
          left: this.W / 2 - wd / 2 + "px",
          top: this.H - 84 - h + "px",
          width: wd + "px",
          height: h + "px",
          transformStyle: "preserve-3d",
          transformOrigin: "50% 100%",
        },
        front: {
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          padding: 0,
          border: 0,
          backfaceVisibility: "hidden",
          boxShadow: "0 0 0 2px #7d5a35, 5px 0 0 2px #cdb48a",
          ...this.crop(c.c),
        },
        notes:
          i !== s.cur
            ? []
            : back.map((q, j) => ({
                title: this.t("Open {name}", { name: q.t }),
                cls: "i-" + q.cover.k,
                pick: (e) => this.outside(q, e),
                style: {
                  position: "absolute",
                  left: spots[j][0] + "%",
                  top: spots[j][1] + "%",
                  width: "35%",
                  height: "30%",
                  padding: 0,
                  border: "7px solid #fff",
                  boxSizing: "border-box",
                  backgroundOrigin: "content-box",
                  transform: `rotate(${[-4, 3, 2, -5][j]}deg)`,
                  boxShadow: "4px 6px 0 rgba(60,35,10,.35)",
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                },
              })),
      };
    });
    return {
      ...this.scene(),
      W: this.W + "px",
      H: this.H + "px",
      setRoot: this.setRoot,
      key: this.key,
      down: this.down,
      move: this.move,
      up: this.up,
      next: this.next,
      prev: this.prev,
      put: this.put,
      turn: this.turn,
      cards,
      title: w.t,
      story: this.story(w.text, wide ? this.H - 400 : 88, { marginTop: "12px" }),
      headW: wide ? "290px" : "calc(100% - 24px - var(--corner))",
      lifted: s.lift,
      canTurn: s.lift && back.length > 0,
      browsing: !s.lift,
      turnLabel: s.back ? this.t("Show the front") : this.t("Look behind it"),
      hint:
        s.lift && back.length
          ? s.back
            ? this.t("Pick a photo taped to the back to open its gallery.")
            : this.t("There is something on the back of this one.")
          : this.t("Pull down to tip a canvas forward. Tap the front one to lift it out."),
    };
  }
  render() {
    const v = this.renderVals(),
      t = this.t;
    return (
      <div
        ref={v.setRoot}
        data-look="1"
        tabIndex={0}
        onKeyDown={v.key}
        onPointerDown={v.down}
        onPointerMove={v.move}
        onPointerUp={v.up}
        onPointerLeave={v.up}
        style={{
          position: "relative",
          width: v.W,
          height: v.H,
          overflow: "hidden",
          background: "#e6e8e2",
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
          color: "#14181a",
          touchAction: "none",
          userSelect: "none",
        }}
      >
        {this.styles()}
        {v.bgPhoto && (
          <>
            <div aria-hidden="true" className={v.bgCls} style={v.bgStyle} />
          </>
        )}
        {v.bgOwn && (
          <>
            <img alt="" src={v.bgSrc} style={{ position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover" }} />
          </>
        )}
        {v.bgDrawn && (
          <>
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "0",
                right: "0",
                top: "0",
                height: "70%",
                background: "repeating-linear-gradient(90deg, #eceee9 0 52px, #d6dad4 52px 58px, #f6f7f4 58px 64px)",
              }}
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 1280 240"
              preserveAspectRatio="none"
              style={{ position: "absolute", left: "0", top: "70%", width: "100%", height: "30%" }}
            >
              <rect width="1280" height="240" fill="#a9b6b6" />
              <rect width="1280" height="16" fill="#6b4a33" />
              <ellipse cx="180" cy="80" rx="96" ry="22" fill="#3f7391" />
              <ellipse cx="1010" cy="66" rx="70" ry="15" fill="#3f7391" />
              <ellipse cx="1130" cy="150" rx="130" ry="30" fill="#2f6484" />
              <ellipse cx="330" cy="180" rx="150" ry="34" fill="#2f6484" />
              <ellipse cx="60" cy="210" rx="70" ry="18" fill="#c9502e" />
              <path d="M860 200c40-14 80 4 130-8" stroke="#e8e4d8" strokeWidth="7" fill="none" />
            </svg>
          </>
        )}
        <div style={{ position: "absolute", inset: "0", perspective: "1500px", perspectiveOrigin: "50% 32%", pointerEvents: "none" }}>
          <div style={{ position: "absolute", inset: "0", transformStyle: "preserve-3d" }}>
            {v.cards.map((c, i) => (
              <Fragment key={i}>
                <div data-card={i} style={c.style}>
                  <button aria-label={c.title} onClick={c.open} className={c.cls} style={c.front}>
                    <span data-shade="1" style={{ position: "absolute", inset: "0", background: "#1b2528", opacity: "0" }} />
                  </button>
                  <div
                    style={{
                      position: "absolute",
                      inset: "0",
                      transform: "rotateY(180deg)",
                      backfaceVisibility: "hidden",
                      background: "#d9c6a0",
                      boxShadow: "inset 0 0 0 26px #b98a54, inset 0 0 0 28px #8d6237",
                    }}
                  >
                    <div
                      aria-hidden="true"
                      style={{
                        position: "absolute",
                        left: "26px",
                        right: "26px",
                        top: "48%",
                        height: "24px",
                        background: "#b98a54",
                        borderTop: "2px solid #8d6237",
                        borderBottom: "2px solid #8d6237",
                      }}
                    />
                    {c.notes.map((n, i) => (
                      <Fragment key={i}>
                        <button aria-label={n.title} onClick={n.pick} className={n.cls} style={n.style}>
                          <span
                            style={{
                              position: "absolute",
                              left: "34%",
                              top: "-20px",
                              width: "32%",
                              height: "20px",
                              background: "#f3e46b",
                              transform: "rotate(-4deg)",
                            }}
                          />
                        </button>
                      </Fragment>
                    ))}
                  </div>
                </div>
              </Fragment>
            ))}
          </div>
        </div>
        <div style={{ position: "absolute", left: "24px", top: "20px", width: v.headW, zIndex: "5", pointerEvents: "none" }}>
          <div style={v.headStyle}>
            <h1 style={{ margin: "0", font: "400 clamp(32px, 5vw, 50px)/.95 'Caveat Brush', cursive" }}>{v.title}</h1>
            {v.story}
            <p style={{ margin: "12px 0 0" }}>{v.hint}</p>
          </div>
        </div>
        <div style={{ position: "absolute", right: "24px", bottom: "22px", zIndex: "5", display: "flex", gap: "10px" }}>
          {v.canTurn && (
            <>
              <button
                onClick={v.turn}
                style={{ minHeight: "48px", padding: "0 24px", border: "0", borderRadius: "24px", background: "#c42a18", color: "#fff", fontWeight: "600" }}
              >
                {v.turnLabel}
              </button>
            </>
          )}
          {v.lifted && (
            <>
              <button
                onClick={v.put}
                style={{ minHeight: "48px", padding: "0 24px", border: "0", borderRadius: "24px", background: "#14181a", color: "#fff", fontWeight: "600" }}
              >
                {t("Put it back")}
              </button>
            </>
          )}
          {v.browsing && (
            <>
              <button
                onClick={v.prev}
                style={{ minHeight: "48px", padding: "0 24px", border: "0", borderRadius: "24px", background: "#fff", color: "#14181a", fontWeight: "600" }}
              >
                {t("Previous")}
              </button>
              <button
                onClick={v.next}
                style={{ minHeight: "48px", padding: "0 24px", border: "0", borderRadius: "24px", background: "#14181a", color: "#fff", fontWeight: "600" }}
              >
                {t("Tip forward")}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }
}
