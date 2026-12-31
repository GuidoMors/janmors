// Endless zoom: every painting holds the next one.
import { Fragment } from "react";
import { LookBase, type LookProps } from "./look";

// where the bubbles float: x, y and width as fractions of the screen
const DIVES = [
  [
    [0.17, 0.2, 0.19],
    [0.63, 0.42, 0.17],
  ],
  [
    [0.3, 0.27, 0.17],
    [0.08, 0.02, 0.2],
  ],
  [
    [0.33, 0.32, 0.2],
    [0.05, 0.56, 0.18],
  ],
  [
    [0.45, 0.12, 0.17],
    [0.1, 0.42, 0.18],
  ],
  [
    [0.27, 0.16, 0.18],
    [0.66, 0.4, 0.17],
  ],
  [
    [0.38, 0.06, 0.18],
    [0.1, 0.5, 0.18],
  ],
  [
    [0.12, 0.5, 0.19],
    [0.5, 0.36, 0.18],
  ],
];

export default class Dive extends LookBase {
  [key: string]: any;
  constructor(p: LookProps) {
    super(p);
    this.state = this.start();
    this.build();
    this.f = 0;
    this.goal = 0;
    this.si = 0;
    this.rm = matchMedia("(prefers-reduced-motion: reduce)");
    this.setRoot = (el) => {
      this.el = el;
    };
    this.move = (e) => {
      if (this.f > 0.02) return;
      const r = this.el.getBoundingClientRect(),
        x = (e.clientX - r.left) / r.width,
        y = (e.clientY - r.top) / r.height;
      const d = this.sp().map((s) => Math.hypot(x - s[0] - s[2] / 2, y - s[1] - s[2] / 2));
      const i = d.indexOf(Math.min(...d));
      if (i !== this.si) {
        this.si = i;
        this.forceUpdate();
      }
    };
    this.key = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowRight") this.dive(this.si);
      if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "Escape") this.out();
    };
    this.out = () => {
      if (this.f > 0) {
        this.run(0);
        return;
      }
      if (this.state.path.length < 2) return;
      this.pop(() => this.run(0));
    };
  }
  start() {
    this.f = 0;
    this.si = 0;
    return { path: [{ k: 0 }], going: false };
  }
  build() {
    // N[i] = title, image, then bubbles: x, y, width as fractions of the screen, image inside, work it leads to, hidden gallery
    const I = this.items,
      n = I.length;
    this.N = I.map((w, i) => {
      const A = this.W / this.H,
        // on a narrow screen a text makes the panel at the bottom higher; the bubbles stay above it
        low = w.text && this.W < 900 ? 0.5 : 0.62,
        dive = DIVES[i % DIVES.length].map((d) => [d[0], Math.min(d[1], low), d[2]]),
        hid = w.spots.map((s) => {
          const v = Math.min(1, w.ar / A),
            h = Math.min(1, A / w.ar),
            c = (q, m) => Math.max(0.02, Math.min(m, q - 0.09));
          return [c((s.b[0] + s.b[2] / 2 - (1 - h) / 2) / h, 0.8), c((s.b[1] + s.b[3] / 2 - (1 - v) / 2) / v, low), 0.18, s.cover.k, i, s];
        });
      const free = dive.filter((d) => hid.every((q) => Math.hypot(q[0] - d[0], q[1] - d[1]) > 0.2)),
        a = (i + 1) % n,
        b = (i + Math.max(2, Math.floor(n / 2))) % n,
        out: any[] = [];
      if ((free[0] || !hid.length) && (n > 1 || !hid.length)) out.push([...(free[0] || dive[0]), I[a].k, a]);
      if (free[1] && !hid.length && b !== a && b !== i) out.push([...free[1], I[b].k, b]);
      out.push(...hid);
      return [w.t, w.k, ...out];
    });
  }
  top() {
    const p = this.state.path;
    return p[p.length - 1];
  }
  sp() {
    return this.N[this.top().k].slice(2);
  }
  push(cb?) {
    const s = this.sp()[this.si];
    if (s[5]) {
      this.f = 0;
      this.setState({ going: false }, () => this.frame());
      this.outside(s[5]);
      return;
    }
    this.f = 0;
    this.setState({ path: [...this.state.path.slice(0, -1), { k: this.top().k, si: this.si }, { k: s[4] }], going: false }, () => {
      this.frame();
      cb && cb();
    });
  }
  pop(cb) {
    const p = this.state.path.slice(0, -1),
      t = p[p.length - 1];
    this.si = t.si || 0;
    this.f = 1;
    this.setState({ path: [...p.slice(0, -1), { k: t.k }], going: true }, () => {
      this.frame();
      cb && cb();
    });
  }
  dive(i) {
    if (this.f > 0.02) return;
    this.si = i;
    this.setState({ going: true }, () => this.run(1));
  }
  run(goal) {
    cancelAnimationFrame(this.raf);
    const from = this.f,
      t0 = performance.now(),
      ms = this.rm.matches ? 1 : 1700 * Math.abs(goal - from) + 60;
    const f = (t) => {
      const u = Math.max(0, Math.min(1, (t - t0) / ms));
      this.f = from + (goal - from) * (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
      this.frame();
      if (u < 1) this.raf = requestAnimationFrame(f);
      else if (goal === 1) this.push(undefined);
      else this.setState({ going: false });
    };
    this.raf = requestAnimationFrame(f);
  }
  componentDidMount() {
    this.wheel = (e) => {
      if (this.reading(e)) return;
      e.preventDefault();
      cancelAnimationFrame(this.raf);
      const d = Math.max(-0.09, Math.min(0.09, e.deltaY * -0.0009));
      if (this.f + d < 0) {
        if (this.state.path.length > 1 && this.f <= 0) this.pop(undefined);
        else {
          this.f = 0;
          this.frame();
        }
        return;
      }
      this.f += d;
      if (!this.state.going && this.f > 0.02) this.setState({ going: true });
      if (this.state.going && this.f <= 0.02) this.setState({ going: false });
      if (this.f >= 1) this.push(undefined);
      else this.frame();
      clearTimeout(this.idle);
      this.idle = setTimeout(() => {
        if (this.f > 0 && this.f < 1) this.run(this.f > 0.45 ? 1 : 0);
      }, 420);
    };
    this.el.addEventListener("wheel", this.wheel, { passive: false });
    this.frame();
  }
  componentDidUpdate() {
    this.frame();
  }
  componentWillUnmount() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.idle);
  }
  frame() {
    if (!this.el) return;
    const a = this.el.querySelector("[data-a]"),
      b = this.el.querySelector("[data-b]"),
      q = this.el.querySelector("[data-spots]"),
      [x, y, w] = this.sp()[this.si],
      f = this.f;
    // the target rectangle keeps the screen's shape, so zooming around this fixed point is a perfect dive
    const o = `${(x / (1 - w)) * 100}% ${(y / (1 - w)) * 100}%`,
      s = Math.pow(1 / w, f);
    a.style.transformOrigin = b.style.transformOrigin = o;
    a.style.transform = `scale(${s})`;
    b.style.transform = `scale(${s * w})`;
    const op = Math.max(0, Math.min(1, (f - 0.12) / 0.4)),
      m = 100 + Math.max(0, f - 0.3) * 320,
      e = 24 * Math.sqrt(1 - f);
    b.style.opacity = op;
    const lin = (a) => `linear-gradient(${a}, transparent, #000 ${e}%, #000 ${100 - e}%, transparent)`,
      mask = f > 0.995 ? "none" : `radial-gradient(ellipse closest-side at center, #000 ${m - 45}%, transparent ${m}%), ${lin("90deg")}, ${lin("0deg")}`;
    b.style.maskImage = mask;
    b.style.maskComposite = "intersect";
    q.style.opacity = Math.max(0, 1 - f * 9);
    q.style.pointerEvents = f > 0.05 ? "none" : "auto";
  }
  renderVals(): any {
    const { path, going } = this.state,
      n = this.N[this.top().k],
      S = this.sp();
    return {
      ...this.scene(),
      W: this.W + "px",
      H: this.H + "px",
      setRoot: this.setRoot,
      key: this.key,
      move: this.move,
      out: this.out,
      aCls: "i-" + n[1],
      bCls: "i-" + S[this.si][3],
      title: n[0],
      // beside the title, or on a line of its own that does not make the panel wider
      story: this.story(
        this.items[this.top().k].text,
        this.W < 900 ? 68 : 90,
        this.W < 900 ? { width: 0, minWidth: "100%" } : { flex: "1 1 300px", maxWidth: "440px" },
      ),
      outBg: path.length > 1 || going ? "#ffd200" : "#8d9699",
      hint:
        path.length === 2
          ? this.t("1 painting deep")
          : path.length > 2
            ? this.t("{n} paintings deep", { n: path.length - 1 })
            : this.t("Scroll or tap a bubble to dive in."),
      spots: S.map((s, i) => ({
        cls: "i-" + s[3],
        label: this.t("Dive into {name}", { name: s[5] ? s[5].t : this.N[s[4]][0] }),
        go: () => this.dive(i),
        aim: () => {
          if (this.f < 0.02 && this.si !== i) {
            this.si = i;
            this.forceUpdate();
          }
        },
        style: {
          position: "absolute",
          left: `calc(${(s[0] + s[2] / 2) * 100}% - 62px)`,
          top: `calc(${(s[1] + s[2] / 2) * 100}% - 62px)`,
          width: "124px",
          height: "124px",
          padding: 0,
          borderRadius: "50%",
          border: "4px solid #fff",
          background: "rgba(20,24,26,.45)",
          transform: i === this.si ? "scale(1.12)" : "scale(.86)",
          transition: "transform .3s",
        },
      })),
      trail: path.slice(this.W < 700 ? -4 : -7).map((t, i, l) => {
        const back = l.length - 1 - i;
        return {
          cls: "i-" + this.N[t.k][1],
          label: this.t("Back to {name}", { name: this.N[t.k][0] }),
          go: () => {
            if (!back || this.f > 0) return;
            this.setState({ path: path.slice(0, path.length - back + 1) }, () => this.out());
          },
          style: {
            width: "56px",
            height: "56px",
            marginLeft: i ? "-12px" : 0,
            borderRadius: "50%",
            border: back ? "3px solid #14181a" : "3px solid #ffd200",
            padding: 0,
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
        onPointerMove={v.move}
        style={{
          position: "relative",
          width: v.W,
          height: v.H,
          overflow: "hidden",
          background: "#0d2f38",
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
          color: "#fff",
          userSelect: "none",
        }}
      >
        {this.styles()}
        <div
          data-a="1"
          className={v.aCls}
          style={{ position: "absolute", inset: "0", backgroundSize: "cover", backgroundPosition: "center", willChange: "transform" }}
        />
        <div
          data-b="1"
          className={v.bCls}
          style={{ position: "absolute", inset: "0", backgroundSize: "cover", backgroundPosition: "center", willChange: "transform", opacity: "0" }}
        />
        <div data-spots="1">
          {v.spots.map((s, i) => (
            <Fragment key={i}>
              <button onClick={s.go} onPointerEnter={s.aim} aria-label={s.label} style={s.style}>
                <span
                  className={s.cls}
                  style={{ position: "absolute", inset: "9px", borderRadius: "50%", backgroundSize: "cover", backgroundPosition: "center" }}
                />
              </button>
            </Fragment>
          ))}
        </div>
        <div
          style={{
            position: "absolute",
            left: "24px",
            bottom: "22px",
            zIndex: "5",
            maxWidth: "calc(100% - 48px)",
            boxSizing: "border-box",
            background: "#14181a",
            borderRadius: "14px",
            padding: "14px 18px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "10px 22px",
          }}
        >
          <div style={{ flex: "1 0 190px" }}>
            <h1 style={{ margin: "0", font: "400 40px/1 'Caveat Brush', cursive" }}>{v.title}</h1>
            <p style={{ margin: "5px 0 0" }}>{v.hint}</p>
          </div>
          {v.story}
          <div style={{ display: "flex", alignItems: "center" }}>
            {v.trail.map((t, i) => (
              <Fragment key={i}>
                <button aria-label={t.label} onClick={t.go} className={t.cls} style={t.style} />
              </Fragment>
            ))}
          </div>
          <button
            onClick={v.out}
            style={{ minHeight: "48px", padding: "0 22px", border: "0", borderRadius: "24px", background: v.outBg, color: "#14181a", fontWeight: "600" }}
          >
            {t("Swim back up")}
          </button>
        </div>
      </div>
    );
  }
}
