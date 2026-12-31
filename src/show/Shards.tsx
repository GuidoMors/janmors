// A painting cut into pieces that flip into the next one.
import { Fragment } from "react";
import { LookBase, type LookProps } from "./look";

export default class Shards extends LookBase {
  [key: string]: any;
  constructor(p: LookProps) {
    super(p);
    this.state = this.start();
    this.build();
    this.m = null;
    this.off = {};
    this.rm = matchMedia("(prefers-reduced-motion: reduce)");
    let sd = 7;
    const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    this.R = R;
    this.cut();
    this.setRoot = (el) => {
      this.el = el;
    };
    this.pt = (e) => {
      const r = this.el.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * this.W, ((e.clientY - r.top) / r.height) * this.H];
    };
    this.move = (e) => {
      this.m = this.pt(e);
      this.wake();
    };
    this.leave = () => {
      this.m = null;
      this.wake();
    };
    this.down = (e) => {
      this.dn = this.pt(e);
    };
    this.up = (e) => {
      if (!this.dn || this.tr) return;
      const q = this.pt(e),
        h = this.hit(q);
      this.m = q;
      if (h < 0) return;
      const w = this.w();
      const L = this.loose(w)[h];
      if (L) this.go(null, h, () => this.outside(L, e));
      else this.next(q, h);
    };
    this.next = (q, h) => this.go((this.state.i + 1) % this.items.length, typeof h === "number" ? h : 27);
    this.key = (e) => {
      if (e.key === "ArrowRight") this.next();
    };
  }
  start() {
    return { i: 0, busy: false };
  }
  build() {}
  loose(w) {
    // pieces that open a gallery of their own: the ones nearest to the marked details
    if (w.L) return w.L;
    const L: any = {},
      near = (b, v) => {
        let m = 9,
          q = 0;
        this.P.forEach((p, i) => {
          const d = Math.hypot(p.c[0] - b[0] - b[2] / 2, p.c[1] - b[1] - b[3] / 2);
          if (d < m && !L[i]) {
            m = d;
            q = i;
          }
        });
        L[q] = v;
      };
    w.spots.forEach((s) => near(s.b, s));
    return (w.L = L);
  }
  w() {
    return this.items[this.state.i];
  }
  cut() {
    // one shared cutting pattern: wobbly cells whose curved edges fit exactly
    const C = 8,
      Q = 7,
      R = this.R,
      V: number[][] = [];
    for (let y = 0; y <= Q; y++) for (let x = 0; x <= C; x++) V.push([x / C + (x % C ? (R() - 0.5) * 0.085 : 0), y / Q + (y % Q ? (R() - 0.5) * 0.1 : 0)]);
    const v = (x, y) => V[y * (C + 1) + x],
      E: any = {};
    const edge = (a, b, flat, id) =>
      E[id] || (E[id] = { a, b, c: [(a[0] + b[0]) / 2 + (flat ? 0 : (R() - 0.5) * 0.09), (a[1] + b[1]) / 2 + (flat ? 0 : (R() - 0.5) * 0.1)] });
    this.P = [] as any[];
    for (let y = 0; y < Q; y++)
      for (let x = 0; x < C; x++) {
        const e = [
          edge(v(x, y), v(x + 1, y), y === 0, `h${x},${y}`),
          edge(v(x + 1, y), v(x + 1, y + 1), x === C - 1, `v${x + 1},${y}`),
          edge(v(x, y + 1), v(x + 1, y + 1), y === Q - 1, `h${x},${y + 1}`),
          edge(v(x, y), v(x, y + 1), x === 0, `v${x},${y}`),
        ];
        const pts = [e[0].a, e[0].c, e[0].b, e[1].c, e[1].b, e[2].c, e[2].a, e[3].c];
        const xs = pts.map((q) => q[0]),
          ys = pts.map((q) => q[1]);
        const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        this.P.push({ pts, b, c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], r: R() * 2 - 1, r2: R() * 2 - 1, r3: R() });
      }
  }
  path(p, x, y, W, H) {
    const q: any = new Path2D(),
      f = (a) => [x + a[0] * W, y + a[1] * H],
      a = p.pts.map(f);
    q.moveTo(...a[0]);
    q.quadraticCurveTo(...a[1], ...a[2]);
    q.quadraticCurveTo(...a[3], ...a[4]);
    q.quadraticCurveTo(...a[5], ...a[6]);
    q.quadraticCurveTo(...a[7], ...a[0]);
    q.closePath();
    return q;
  }
  load(w) {
    // artwork rectangle plus one small bitmap per piece
    if (w.d) return w.d;
    const m = this.el.querySelector(`[data-k="${w.k}"]`),
      z = this.props.k,
      sw = m.naturalWidth,
      sh = m.naturalHeight,
      wide = this.W >= 900,
      s = Math.min((wide ? this.W - 470 : this.W - 48) / sw, (this.H - (wide ? 88 : w.text ? 390 : 300)) / sh),
      W = sw * s,
      H = sh * s,
      X = this.W / 2 + (wide ? 40 : 0) - W / 2,
      Y = this.H / 2 + (wide ? 0 : w.text ? 85 : 40) - H / 2;
    const src: any = [m, 0, 0, sw, sh];
    const bits = this.P.map((p) => {
      // each piece is a hair larger than its hole, so neighbours overlap and no line shows
      const pad = 4,
        bw = (p.b[2] - p.b[0]) * W + pad * 2,
        bh = (p.b[3] - p.b[1]) * H + pad * 2,
        cv = document.createElement("canvas");
      cv.width = Math.ceil(bw * z);
      cv.height = Math.ceil(bh * z);
      const g: any = cv.getContext("2d");
      g.scale(z, z);
      const q = this.path(p, pad - p.b[0] * W, pad - p.b[1] * H, W, H);
      g.fill(q);
      g.lineWidth = 2.5;
      g.stroke(q);
      g.globalCompositeOperation = "source-in";
      g.drawImage(...src, pad - p.b[0] * W, pad - p.b[1] * H, W, H);
      return { cv, w: cv.width / z, h: cv.height / z, bw, bh };
    });
    const whole = document.createElement("canvas");
    whole.width = Math.ceil(W * z);
    whole.height = Math.ceil(H * z);
    (whole.getContext("2d") as any).drawImage(...src, 0, 0, whole.width, whole.height);
    const mini = document.createElement("canvas");
    mini.width = 14;
    mini.height = 9;
    (mini.getContext("2d") as any).drawImage(...src, 0, 0, 14, 9);
    return (w.d = { X, Y, W, H, bits, whole, mini });
  }
  hit(q) {
    const d = this.load(this.w()),
      z = this.props.k;
    return this.P.findIndex((p) => this.g.isPointInPath(this.path(p, d.X, d.Y, d.W, d.H), q[0] * z, q[1] * z));
  }
  componentDidMount() {
    const cv = this.el.querySelector("[data-cv]");
    cv.width = this.W * this.props.k;
    cv.height = this.H * this.props.k;
    this.g = cv.getContext("2d");
    this.g.scale(this.props.k, this.props.k);
    this.ag = this.el.querySelector("[data-amb]").getContext("2d");
    const mk = (w, h) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c.getContext("2d");
    };
    this.s1 = mk(200, 140);
    this.s2 = mk(200, 140);
    const n = this.el.querySelector("[data-grain]").getContext("2d"),
      d = n.createImageData(640, 400);
    for (let i = 0; i < d.data.length; i += 4) {
      d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() * 150;
      d.data[i + 3] = 255;
    }
    n.putImageData(d, 0, 0);
    this.begin();
  }
  begin() {
    this.ok = false;
    this.tr = null;
    this.off = {};
    this.loaded(() => {
      this.ok = true;
      this.m = null;
      this.wake();
      if (!this.araf) this.ambient(0);
    });
  }
  componentDidUpdate() {
    if (this.rm.matches && this.ok) {
      this.ambient(0);
      this.wake();
    }
  }
  /** a picture that failed came back: cut it up again */
  pictureBack() {
    for (const w of this.items) delete w.d;
    this.begin();
  }
  componentWillUnmount() {
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.araf);
  }
  ambient(t) {
    // the painting's own colours, melted and drifting; css darkens them so white text stays readable
    if (!this.el) return;
    this.araf = this.rm.matches ? 0 : requestAnimationFrame((q) => this.ambient(q));
    if (!this.ok || (t && t - (this.at || -99) < 32)) return;
    const first = !this.at;
    this.at = t || 1;
    const w = this.tr ? this.tr.B : this.w(),
      a = this.s1,
      b = this.s2,
      g = this.ag,
      T = t / 1000;
    a.imageSmoothingQuality = "high";
    a.globalAlpha = first || this.rm.matches ? 1 : 0.05;
    a.drawImage(this.load(w).mini, 0, 0, 200, 140);
    a.globalAlpha = 1;
    b.drawImage(a.canvas, 0, 0);
    for (let x = 0; x < 200; x += 2) b.drawImage(a.canvas, x, 0, 2, 140, x, Math.sin(x * 0.045 + T * 0.35) * 13 + Math.sin(x * 0.017 - T * 0.22) * 15, 2, 140);
    for (let y = 0; y < 100; y += 1)
      g.drawImage(b.canvas, 20 + Math.sin(y * 0.06 + T * 0.3) * 11 + Math.sin(y * 0.021 - T * 0.19) * 8, y + 20, 160, 1, 0, y, 160, 1);
  }
  wake() {
    if (this.raf || !this.ok) return;
    const f = (t) => {
      this.raf = 0;
      if (this.draw(t)) this.raf = requestAnimationFrame(f);
    };
    this.raf = requestAnimationFrame(f);
  }
  go(i, from, then?) {
    // flips to work i, or with `then`: the pieces fall away and one flies up to open its gallery
    if (this.tr || !this.ok || (!then && i === this.state.i)) return;
    const A = this.w(),
      B = then ? A : this.items[i];
    if (then) {
      if (this.rm.matches) return then();
      this.tr = {
        A,
        B: A,
        from,
        mode: "dive",
        t0: performance.now(),
        end: () => {
          then();
          setTimeout(() => {
            this.tr = null;
            if (this.el) this.wake();
          }, 1200);
        },
      };
      return this.wake();
    }
    if (this.rm.matches) return this.setState({ i }, () => this.wake());
    this.load(B);
    this.tr = {
      A,
      B,
      from,
      mode: "flip",
      t0: performance.now(),
      end: () => {
        this.tr = null;
        this.setState({ i, busy: false }, () => this.wake());
      },
    };
    this.setState({ busy: true });
    this.wake();
  }
  bit(d, j, x, y, r, sx, sy, up) {
    const g = this.g,
      b = d.bits[j];
    g.save();
    if (up > 0.01) {
      g.shadowColor = `rgba(0,0,0,${Math.min(0.5, up)})`;
      g.shadowBlur = 14 * up;
      g.shadowOffsetY = 12 * up;
    }
    g.translate(x, y);
    g.rotate(r);
    g.scale(sx, sy);
    g.drawImage(b.cv, -b.bw / 2, -b.bh / 2, b.w, b.h);
    g.restore();
  }
  draw(t) {
    const g = this.g;
    g.clearRect(0, 0, this.W, this.H);
    const T = this.tr,
      ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2),
      cl = (u) => Math.max(0, Math.min(1, u));
    const at = (d, p) => [d.X + p.c[0] * d.W, d.Y + p.c[1] * d.H];
    if (T) {
      const a = this.load(T.A),
        b = this.load(T.B),
        o = at(a, this.P[T.from]),
        ms = T.mode === "flip" ? 1700 : 1000,
        u = (t - T.t0) / ms;
      const still: any[] = [],
        fly: any[] = [];
      if (T.mode === "flip") {
        this.P.forEach((p, j) => {
          const A = at(a, p),
            B = at(b, p),
            dl = Math.min(0.42, Math.hypot(A[0] - o[0], A[1] - o[1]) / 1500),
            q = cl((u - dl) / 0.58),
            e = ease(q),
            k = Math.sin(Math.PI * e),
            x = A[0] + (B[0] - A[0]) * e + p.r * 170 * k,
            y = A[1] + (B[1] - A[1]) * e + p.r2 * 120 * k - 40 * k,
            cs = Math.cos(Math.PI * e),
            d = q < 0.5 ? a : b;
          (k < 0.01 ? still : fly).push([d, j, x, y, p.r * 1.6 * k, Math.max(0.03, Math.abs(cs)) * (1 + 0.25 * k), 1 + 0.25 * k, k]);
        });
        still.forEach((q: any) => (this.bit as any)(...q));
        fly.sort((x, y) => x[7] - y[7]).forEach((q: any) => (this.bit as any)(...q));
      } else {
        const mid = [this.W / 2, this.H / 2],
          e = ease(cl(u));
        this.P.forEach((p, j) => {
          if (j === T.from) return;
          const A = at(a, p),
            q = cl(u * 1.5 - p.r3 * 0.35),
            f = q * q;
          this.bit(a, j, A[0] + p.r * 160 * f, A[1] + this.H * 1.3 * f, p.r * 3 * f, 1, 1, f * 3);
        });
        this.bit(a, T.from, o[0] + (mid[0] - o[0]) * e, o[1] + (mid[1] - o[1]) * e, -0.4 * e, 1 + e * 3, 1 + e * 3, e);
      }
      if (u >= 1) {
        T.end();
        return false;
      }
      return true;
    }
    const w = this.w(),
      d = this.load(w),
      L = this.loose(w),
      up: any[] = [];
    let busy = false;
    g.save();
    g.shadowColor = "rgba(0,0,0,.55)";
    g.shadowBlur = 34;
    g.shadowOffsetY = 16;
    g.drawImage(d.whole, d.X, d.Y, d.W, d.H);
    g.restore();
    // at rest this is one whole picture; only pieces near the pointer, and the loose ones, rise from it
    this.P.forEach((p, j) => {
      const [x, y] = at(d, p);
      let gx = 0,
        gy = 0,
        gr = 0,
        gu = 0;
      if (this.m) {
        const dx = x - this.m[0],
          dy = y - this.m[1],
          r = Math.hypot(dx, dy) || 1;
        if (r < 105) {
          const f = (1 - r / 105) ** 2;
          gx = (dx / r) * f * 9;
          gy = (dy / r) * f * 9 - f * 6;
          gr = p.r * f * 0.07;
          gu = f;
        }
      }
      if (L[j]) {
        gu = Math.max(gu, 0.35);
        gr += 0.05;
      }
      const o = this.off[j] || (this.off[j] = [0, 0, 0, 0]);
      [gx, gy, gr, gu].forEach((v, k) => {
        o[k] += (v - o[k]) * 0.16;
        if (Math.abs(v - o[k]) > (k > 1 ? 0.002 : 0.1)) busy = true;
        else o[k] = v;
      });
      if (o[3] > 0.015) up.push([p, j, x, y, o]);
    });
    up.sort((x, y) => (L[x[1]] ? 9 : x[4][3]) - (L[y[1]] ? 9 : y[4][3])).forEach(([p, j, x, y, o]) => {
      const s = 1 + o[3] * 0.11;
      this.bit(d, j, x + o[0], y + o[1], o[2], s, s, o[3]);
      if (!L[j]) return;
      g.save();
      g.translate(x + o[0], y + o[1]);
      g.rotate(o[2]);
      g.scale(s, s);
      g.lineWidth = 2.5;
      g.strokeStyle = "#fff";
      g.stroke(this.path(p, -p.c[0] * d.W, -p.c[1] * d.H, d.W, d.H));
      g.restore();
    });
    return busy;
  }
  renderVals(): any {
    const w = this.w(),
      s = this.state,
      n = Object.keys(this.loose(w)).length;
    return {
      ...this.scene(),
      W: this.W + "px",
      H: this.H + "px",
      setRoot: this.setRoot,
      key: this.key,
      down: this.down,
      move: this.move,
      leave: this.leave,
      up: this.up,
      next: this.next,
      headW: this.W >= 900 ? "205px" : "calc(100% - 24px - var(--corner))",
      title: w.t,
      story: this.story(w.text, this.W >= 900 ? this.H - 400 : 88, { marginTop: "12px" }),
      hint: this.t(
        n > 1
          ? "Tap anywhere to flip the pieces. The loose ones hide a gallery."
          : n
            ? "Tap anywhere to flip the pieces. The loose one hides a gallery."
            : "Tap anywhere to flip the pieces.",
      ),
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
          background: "#191c1e",
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
          color: "#fff",
          userSelect: "none",
        }}
      >
        {this.styles()}
        {this.bank()}
        <canvas
          data-amb="1"
          aria-hidden="true"
          width="160"
          height="100"
          style={{ position: "absolute", left: "-3%", top: "-4%", width: "106%", height: "108%", filter: "blur(9px) saturate(.72) brightness(.46)" }}
        />
        <canvas
          data-grain="1"
          aria-hidden="true"
          width="640"
          height="400"
          style={{ position: "absolute", inset: "0", width: "100%", height: "100%", opacity: ".1", pointerEvents: "none" }}
        />
        <canvas
          data-cv="1"
          onPointerDown={v.down}
          onPointerMove={v.move}
          onPointerLeave={v.leave}
          onPointerUp={v.up}
          style={{ position: "absolute", inset: "0", width: "100%", height: "100%", touchAction: "none", cursor: "pointer" }}
        />
        <div style={{ position: "absolute", left: "24px", top: "22px", width: v.headW, pointerEvents: "none" }}>
          <h1 style={{ margin: "0", font: "400 clamp(34px, 5vw, 54px)/.95 'Caveat Brush', cursive" }}>{v.title}</h1>
          {v.story}
          <p style={{ margin: "12px 0 0" }}>{v.hint}</p>
        </div>
        <div style={{ position: "absolute", left: "24px", bottom: "22px", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "10px" }}>
          <button
            onClick={v.next}
            style={{ minHeight: "48px", padding: "0 22px", border: "0", borderRadius: "24px", background: "#14181a", color: "#fff", fontWeight: "600" }}
          >
            {t("Shuffle to the next")}
          </button>
        </div>
      </div>
    );
  }
}
