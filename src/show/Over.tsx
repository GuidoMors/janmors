// Every work is painted over the last one, with your own strokes or by itself.
import { Fragment } from "react";
import { LookBase, type LookProps } from "./look";

export default class Over extends LookBase {
  [key: string]: any;
  constructor(p: LookProps) {
    super(p);
    this.state = this.start();
    this.build();

    this.rm = matchMedia("(prefers-reduced-motion: reduce)");
    this.bris = Array.from({ length: 54 }, (_, i) => ({
      o: (i / 53) * 2 - 1 + (Math.random() - 0.5) * 0.05,
      w: 2 + Math.random() * 6,
      a: Math.random() < 0.1 ? 0.15 : 0.75 + Math.random() * 0.25,
      f: Math.random() * 9,
    }));
    this.setRoot = (el) => {
      this.el = el;
    };
    this.pt = (e) => {
      const r = this.el.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * this.W, ((e.clientY - r.top) / r.height) * this.H];
    };
    this.down = (e) => {
      if (this.auto) return;
      this.last = this.pt(e);
      this.drag = true;
    };
    this.move = (e) => {
      if (!this.drag || this.auto) return;
      const q = this.pt(e);
      this.stroke(this.last, q, 78);
      this.last = q;
      this.dirty();
    };
    this.up = () => {
      if (!this.drag) return;
      this.drag = false;
      if (this.cover() > 0.42) this.finish();
    };
    this.key = (e) => {
      if (e.key === "ArrowRight") this.next();
    };
    this.next = () => this.to((this.state.i + 1) % this.list().length);
  }
  start() {
    return { i: 0, busy: false, ready: false };
  }
  get PH() {
    return this.H - this.bar;
  }
  build() {
    this.bar = this.W < 560 ? 222 : this.W < 760 ? 188 : 122;
    // the texts get a line of their own in the bar; it stays as high for every work, so the painting does not jump
    this.texts = this.items.some((w) => w.text);
    if (this.texts) this.bar += 80;
    this.L = this.items.map((w) => [w.k, w.t, w.spots.map((s) => ({ s, at: [s.b[0] + s.b[2] / 2, s.b[1] + s.b[3] / 2] }))]);
  }
  list() {
    return this.L;
  }
  img(k) {
    return this.el.querySelector(`[data-k="${k}"]`);
  }
  box(w) {
    // the part of the painting that fills the screen; a hidden gallery always stays in view
    const m = this.img(w[0]),
      P = this.PH,
      W = m.naturalWidth || 1100,
      H = m.naturalHeight || 800,
      s = Math.max(this.W / W, P / H),
      vw = this.W / s,
      vh = P / s,
      keep = (free, at) => Math.max(0, Math.min(free, at));
    let sx = (W - vw) / 2,
      sy = (H - vh) * 0.35;
    const a = w[2][0] && w[2][0].at;
    if (a) {
      const x = a[0] * W,
        y = a[1] * H;
      if (x < sx + vw * 0.12 || x > sx + vw * 0.88) sx = keep(W - vw, x - vw / 2);
      if (y < sy + vh * 0.15 || y > sy + vh * 0.85) sy = keep(H - vh, y - vh / 2);
    }
    return { m, sx, sy, vw, vh, s, W, H };
  }
  hotPx(w, h) {
    const b = this.box(w),
      c = (v, m) => Math.max(80, Math.min(m, v));
    return [c((h.at[0] * b.W - b.sx) * b.s, this.W - 80), c((h.at[1] * b.H - b.sy) * b.s, this.PH - 80)];
  }
  paint(g, w) {
    const b = this.box(w);
    if (b.m.naturalWidth) g.drawImage(b.m, b.sx, b.sy, b.vw, b.vh, 0, 0, this.W, this.PH);
  }
  componentDidMount() {
    const k = Math.min(1.5, this.props.k),
      cv = this.el.querySelector("[data-cv]");
    cv.width = this.W * k;
    cv.height = this.H * k;
    cv.getContext("2d").scale(k, k);
    const mk = () => {
      const c = document.createElement("canvas");
      c.width = this.W * k;
      c.height = this.H * k;
      c.getContext("2d")!.scale(k, k);
      return c;
    };
    this.g = this.el.querySelector("[data-cv]").getContext("2d");
    this.mask = mk();
    this.mg = this.mask.getContext("2d");
    this.tmp = mk();
    this.tg = this.tmp.getContext("2d");
    this.reset();
    this.begin();
  }
  begin() {
    // loads, then a first few strokes show what happens
    this.nextI = 1 % this.items.length;
    this.reset();
    this.loaded(() => {
      if (this.auto) return;
      this.setState({ ready: true });
      if (this.items.length < 2) return this.draw();
      const R = this.W + 50,
        X = this.W,
        Y = this.PH / 690;
      let a = [R, 60 * Y],
        pp: any = null;
      [
        [X * 0.67, 120 * Y],
        [R, 230 * Y],
        [X * 0.6, 340 * Y],
        [R, 440 * Y],
        [X * 0.75, 560 * Y],
      ].forEach((b) => {
        for (let i = 1; i <= 24; i++) {
          const q = [a[0] + ((b[0] - a[0]) * i) / 24, a[1] + ((b[1] - a[1]) * i) / 24 + Math.sin(i / 4) * 9];
          this.stroke(pp || q, q, 78);
          pp = q;
        }
        a = b;
      });
      this.cells.clear();
      this.draw();
    });
  }
  componentWillUnmount() {
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.auto);
  }
  reset() {
    this.mg.clearRect(0, 0, this.W, this.H);
    this.cells = new Set();
  }
  cover() {
    return this.cells.size / 220;
  }
  stroke(a, b, r) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.hypot(dx, dy);
    if (d < 0.5) return;
    const nx = -dy / d,
      ny = dx / d,
      g = this.mg;
    g.lineCap = "round";
    g.strokeStyle = "#fff";
    this.run = (this.run || 0) + d;
    for (const h of this.bris) {
      const edge = Math.abs(h.o);
      if (edge > 0.72 && Math.sin(this.run / 60 + h.f * 5) < edge * 1.6 - 1.3) continue;
      const o = h.o * r + Math.sin(this.run / 40 + h.f) * 2;
      g.globalAlpha = h.a;
      g.lineWidth = h.w;
      g.beginPath();
      g.moveTo(a[0] + nx * o, a[1] + ny * o);
      g.lineTo(b[0] + nx * o, b[1] + ny * o);
      g.stroke();
    }
    g.globalAlpha = 1;
    for (let i = 0; i <= d; i += 25) {
      const x = a[0] + (dx * i) / d,
        y = a[1] + (dy * i) / d;
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++) {
          const X = Math.floor(((x + u * 50) / this.W) * 20),
            Y = Math.floor(((y + v * 50) / this.PH) * 11);
          if (X >= 0 && X < 20 && Y >= 0 && Y < 11) this.cells.add(X + Y * 20);
        }
    }
  }
  /** a picture that failed came back: paint again */
  pictureBack() {
    this.dirty();
  }
  dirty() {
    if (!this.raf)
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.draw();
      });
  }
  draw() {
    const g = this.g,
      t = this.tg;
    this.paint(g, this.list()[this.state.i]);
    t.globalCompositeOperation = "source-over";
    t.clearRect(0, 0, this.W, this.H);
    t.drawImage(this.mask, 0, 0, this.W, this.H);
    t.globalCompositeOperation = "source-in";
    this.paint(t, this.list()[this.nextI]);
    g.save();
    g.shadowColor = "rgba(0,0,0,.5)";
    g.shadowBlur = 7;
    g.shadowOffsetY = 4;
    g.drawImage(this.tmp, 0, 0, this.W, this.H);
    g.restore();
  }
  land() {
    const i = this.nextI;
    this.auto = 0;
    this.setState({ i, busy: false }, () => {
      this.reset();
      this.nextI = (i + 1) % this.L.length;
      this.draw();
    });
  }
  play(path, r, ms) {
    if (this.rm.matches) return this.land();
    this.setState({ busy: true });
    let len = 0;
    const seg = path.slice(1).map((b, i) => {
      const a = path[i],
        d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const s = { a, b, d, at: len };
      len += d;
      return s;
    });
    const t0 = performance.now();
    let done = 0,
      last = path[0];
    const f = (t) => {
      const u = Math.max(0, Math.min(1, (t - t0) / ms)),
        goal = len * (u * u * (3 - 2 * u) * 0.5 + u * 0.5);
      while (done < goal) {
        done = Math.min(goal, done + 18);
        const s = seg.find((q) => done <= q.at + q.d) || seg[seg.length - 1],
          k = (done - s.at) / s.d,
          q = [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k + Math.sin(done / 70) * 10];
        this.stroke(last, q, r);
        last = q;
      }
      this.draw();
      if (u < 1) this.auto = requestAnimationFrame(f);
      else this.land();
    };
    this.auto = requestAnimationFrame(f);
  }
  finish() {
    const p: number[][] = [],
      n = Math.ceil(this.PH / 105) + 1;
    for (let i = 0; i < n; i++) p.push(i % 2 ? [this.W + 60, 30 + i * 105] : [-60, 30 + i * 105]);
    this.play(p, 100, 1500);
  }
  to(i) {
    if (this.auto || i === this.state.i) return;
    if (i !== this.nextI) this.reset();
    this.nextI = i;
    this.finish();
  }
  renderVals(): any {
    const { i, busy, ready } = this.state,
      w = this.list()[i];
    const narrow = this.W < 760,
      hots =
        busy || !ready
          ? []
          : w[2].map((h) => {
              const [x, y] = this.hotPx(w, h);
              return {
                enter: (e) => this.outside(h.s, e),
                style: {
                  position: "absolute",
                  left: x - 70 + "px",
                  top: y - 70 + "px",
                  width: "140px",
                  height: "140px",
                  border: 0,
                  padding: 0,
                  background: "transparent",
                  borderRadius: "50%",
                },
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
      title: w[1],
      story: this.story(this.items[i].text, 68, { flex: "1 0 100%", order: 4 }),
      bar: this.bar + "px",
      wrap: narrow || this.texts ? "wrap" : "nowrap",
      headBox: narrow ? { flex: "1 1 40%", minWidth: 0 } : { width: "300px", flexShrink: 0 },
      dabBox: {
        display: "flex",
        gap: "14px",
        alignItems: "center",
        minWidth: 0,
        overflowX: "auto",
        padding: "6px 0",
        flex: narrow ? "1 0 100%" : 1,
        order: narrow ? 3 : 0,
      },
      hots,
      hint: this.t("Drag to paint the next work over this one."),
      dabs: this.list().map((q, j) => {
        return {
          label: this.t("Paint {name}", { name: q[1] }),
          cls: "i-" + q[0],
          pick: () => this.to(j),
          style: {
            flexShrink: 0,
            width: "74px",
            height: "66px",
            border: j === i ? "5px solid #14181a" : "0",
            boxSizing: "border-box",
            padding: 0,
            borderRadius: ["58% 42% 63% 37% / 44% 58% 42% 56%", "40% 60% 38% 62% / 60% 44% 56% 40%", "62% 38% 46% 54% / 42% 62% 38% 58%"][j % 3],
            backgroundSize: "cover",
            backgroundPosition: "center",
          },
        };
      }),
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
        style={{
          position: "relative",
          width: v.W,
          height: v.H,
          overflow: "hidden",
          background: "#14181a",
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
          color: "#fff",
          userSelect: "none",
        }}
      >
        {this.styles()}
        {this.bank()}
        <canvas
          data-cv="1"
          onPointerDown={v.down}
          onPointerMove={v.move}
          onPointerUp={v.up}
          onPointerLeave={v.up}
          style={{ position: "absolute", inset: "0", width: "100%", height: "100%", touchAction: "none", cursor: "crosshair" }}
        />
        {v.hots.map((h, i) => (
          <Fragment key={i}>
            <button onClick={h.enter} aria-label={t("Paint your way into this detail")} style={h.style}>
              <svg aria-hidden="true" viewBox="0 0 100 100" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", overflow: "visible" }}>
                <path d="M52 3C20 0 2 24 4 54C7 88 34 99 62 95C92 89 100 62 95 38C89 12 66 2 40 7" fill="none" stroke="#14181a" strokeWidth="9" opacity=".45" />
                <path d="M52 3C20 0 2 24 4 54C7 88 34 99 62 95C92 89 100 62 95 38C89 12 66 2 40 7" fill="none" stroke="#fff" strokeWidth="5" />
              </svg>
            </button>
          </Fragment>
        ))}
        <div
          style={{
            position: "absolute",
            left: "0",
            right: "0",
            bottom: "0",
            height: v.bar,
            background: "#f4f5f2",
            color: "#14181a",
            display: "flex",
            flexWrap: v.wrap,
            alignItems: "center",
            alignContent: "center",
            gap: "12px 26px",
            padding: "0 24px",
            boxSizing: "border-box",
          }}
        >
          <div style={v.headBox}>
            <h1 style={{ margin: "0", font: "400 40px/1 'Caveat Brush', cursive" }}>{v.title}</h1>
            <p style={{ margin: "6px 0 0" }}>{v.hint}</p>
          </div>
          <div style={v.dabBox}>
            {v.dabs.map((d, i) => (
              <Fragment key={i}>
                <button aria-label={d.label} onClick={d.pick} className={d.cls} style={d.style} />
              </Fragment>
            ))}
          </div>
          <button
            onClick={v.next}
            style={{ minHeight: "48px", padding: "0 24px", border: "0", borderRadius: "24px", background: "#c42a18", color: "#fff", fontWeight: "600" }}
          >
            {t("Paint the next one")}
          </button>
          {v.story}
        </div>
      </div>
    );
  }
}
