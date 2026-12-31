// Paintings on the dark floor of the loods, found with a torch.
import { Fragment } from "react";
import { LookBase, type LookProps } from "./look";

export default class Torch extends LookBase {
  [key: string]: any;
  constructor(p: LookProps) {
    super(p);
    this.state = this.start();
    this.build();
    this.x = this.tx = this.W * 0.7;
    this.y = this.ty = this.H * 0.4;
    this.pan = 0.5;
    this.rm = matchMedia("(prefers-reduced-motion: reduce)");
    this.setRoot = (el) => {
      this.el = el;
    };
    this.move = (e) => {
      const r = this.el.getBoundingClientRect();
      this.tx = ((e.clientX - r.left) / r.width) * this.W;
      this.ty = ((e.clientY - r.top) / r.height) * this.H;
      this.wake();
    };
    this.key = (e) => {
      const d = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[e.key];
      if (d) {
        this.tx = Math.max(0, Math.min(this.W, this.tx + d[0]));
        this.ty = Math.max(0, Math.min(this.H, this.ty + d[1]));
        this.wake();
      }
      if (e.key === "Escape") this.close();
    };
    this.close = () => {
      this.setState({ open: null }, () => this.wake());
    };
  }
  start() {
    return { open: null };
  }
  build() {
    this.wide = null;
  }
  floor() {
    // lays the works out on the asphalt: wide ones in pairs, tall ones on their own
    if (this.wide) return this.wide;
    const L = this.items,
      S = Math.min(this.H / 800, 1.3),
      room = this.W * 0.86;
    let x = 70;
    const at: number[][] = [],
      q = L.map((w, i) => i);
    while (q.length) {
      const i = q.shift()!,
        a = L[i].ar,
        r = [-2, 1, 0, 2, -1, 1][i % 6];
      if (a < 1.12) {
        const h = Math.min([450, 540, 410, 480][i % 4] * S, room / a);
        at[i] = [x, [80, 60, 130, 95][i % 4] * S, h, r];
        x += h * a + 70;
        continue;
      }
      const j = q.findIndex((n) => L[n].ar >= 1.12),
        w1 = Math.min(560, 330 * a * S, room),
        h1 = w1 / a;
      if (j < 0) {
        const w = Math.min(760, 440 * a * S, room);
        at[i] = [x, 340 * S - w / a / 2, w / a, r];
        x += w + 70;
        continue;
      }
      const two = q.splice(j, 1)[0],
        b = L[two].ar,
        h2 = Math.min(Math.min(560, room) / b, 590 * S - h1);
      at[i] = [x, 50, h1, r];
      at[two] = [x + 20, 50 + h1 + 44, h2, -r];
      x += Math.max(w1, h2 * b + 20) + 70;
    }
    return (this.wide = { L, at, w: Math.max(this.W, x) });
  }
  width() {
    return this.floor().w;
  }
  under(w, i) {
    // what the torch finds beneath a painting: its hidden gallery, or else another work
    const s = w.spots[0];
    if (s) return { x: s.cover, s };
    const j = (i + 1) % this.items.length;
    return j === i ? null : { x: this.items[j], j };
  }
  componentDidMount() {
    this.frame();
    if (!this.rm.matches) {
      this.el
        .querySelector("[data-flash]")
        .animate([{ opacity: 1 }, { opacity: 0, offset: 0.25 }, { opacity: 0.8, offset: 0.35 }, { opacity: 0 }], { duration: 700 });
    }
  }
  componentDidUpdate() {
    this.frame();
  }
  componentWillUnmount() {
    cancelAnimationFrame(this.raf);
  }
  wake() {
    if (this.raf) return;
    const f = () => {
      this.raf = 0;
      if (!this.el) return;
      const k = this.rm.matches ? 1 : 0.16;
      this.x += (this.tx - this.x) * k;
      this.y += (this.ty - this.y) * k;
      const g = this.state.open !== null ? this.pan : Math.max(0, Math.min(1, (this.x - this.W * 0.125) / (this.W * 0.75)));
      this.pan += (g - this.pan) * (this.rm.matches ? 1 : 0.05);
      this.frame();
      if (Math.abs(this.tx - this.x) + Math.abs(this.ty - this.y) > 0.3 || Math.abs(g - this.pan) > 0.001) this.raf = requestAnimationFrame(f);
    };
    this.raf = requestAnimationFrame(f);
  }
  frame() {
    if (!this.el) return;
    const off = -this.pan * Math.max(0, this.width() - this.W);
    this.el.querySelectorAll("[data-wall]").forEach((w) => {
      w.style.transform = `translateX(${off.toFixed(1)}px)`;
    });
    const v = Math.hypot(this.tx - this.x, this.ty - this.y),
      r = Math.min(250, this.W * 0.42) + Math.min(70, v * 0.3),
      mk = (x, y, R) =>
        `radial-gradient(circle at ${x.toFixed(1)}px ${y.toFixed(1)}px, #000 0, #000 ${R * 0.5}px, rgba(0,0,0,.55) ${R * 0.74}px, transparent ${R}px)`;
    const L = this.el.querySelector("[data-lit]");
    L.style.maskImage = L.style.webkitMaskImage = mk(this.x, this.y, r);
    const U = this.el.querySelector("[data-under]");
    if (U) {
      const b = U.parentNode;
      U.style.maskImage = U.style.webkitMaskImage = mk(this.x - b.offsetLeft, this.y - b.offsetTop, 170);
    }
  }
  open(i) {
    const s = this.el.querySelectorAll("[data-lit] button")[i],
      r = this.el.getBoundingClientRect(),
      q = s.getBoundingClientRect(),
      z = this.W / r.width,
      f = { x: (q.left - r.left) * z, y: (q.top - r.top) * z, w: q.width * z };
    this.setState({ open: i }, () => {
      const b = this.el.querySelector("[data-big]");
      if (!b || this.rm.matches) return;
      b.animate(
        [
          { transform: `translate(${f.x - b.offsetLeft}px,${f.y - b.offsetTop}px) scale(${f.w / b.offsetWidth})` },
          { transform: "translate(0px,0px) scale(1)" },
        ],
        { duration: 800, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
    });
  }
  renderVals(): any {
    const s = this.state,
      F = this.floor(),
      W = F.L;
    let big: any = false;
    if (s.open !== null && W[s.open]) {
      const o = W[s.open],
        a = o.ar,
        u = this.under(o, s.open);
      const b = this.frameBox(a, o.text);
      big = {
        cls: "i-" + o.k,
        face: { position: "absolute", inset: 0, ...this.crop(o.c) },
        has: !!u,
        under: u ? "i-" + u.x.k : "",
        underStyle: {
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          padding: 0,
          border: 0,
          backgroundSize: "cover",
          backgroundPosition: "center",
        },
        title: o.t,
        story: this.story(o.text, b.room, { marginTop: "12px" }),
        hint: u ? this.t("Something is painted underneath. Find it with the torch, then tap to go through.") : this.t("Nothing is hidden under this one."),
        enter: (e) => {
          if (!u) return;
          if (u.s) this.outside(u.s, e);
          else this.setState({ open: u.j }, () => this.wake());
        },
        style: { position: "absolute", left: b.left + "px", top: b.top + "px", width: b.w + "px", height: b.h + "px", transformOrigin: "0 0" },
        capStyle: b.cap,
      };
    }
    return {
      ...this.scene(),
      W: this.W + "px",
      H: this.H + "px",
      setRoot: this.setRoot,
      key: this.key,
      move: this.move,
      close: this.close,
      big,
      wallMode: s.open === null,
      title: this.props.title,
      wallStyle: { position: "absolute", left: 0, top: 0, width: this.width() + "px", height: "100%", backgroundSize: "660px auto" },
      works: W.map((w, i) => {
        const [x, y, h, r] = F.at[i];
        return {
          cls: "i-" + w.k,
          label: this.t("Light up {name}", { name: w.t }),
          open: () => this.open(i),
          style: {
            position: "absolute",
            left: x + "px",
            top: y + "px",
            width: h * w.ar + "px",
            height: h + "px",
            padding: 0,
            border: 0,
            ...this.crop(w.c),
            transform: `rotate(${r}deg)`,
            boxShadow: "0 0 0 3px #e9e4d8, 10px 14px 16px rgba(0,0,0,.6)",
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
        onPointerDown={v.move}
        style={{
          position: "relative",
          width: v.W,
          height: v.H,
          overflow: "hidden",
          background: "#0b0d10",
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
          color: "#fff",
          userSelect: "none",
          touchAction: "none",
        }}
      >
        {this.styles()}
        <div aria-hidden="true" style={{ position: "absolute", inset: "0", filter: "brightness(.13) saturate(.5)" }}>
          <div data-wall="1" className="i-bg-asphalt" style={v.wallStyle}>
            {v.works.map((w, i) => (
              <Fragment key={i}>
                <div className={w.cls} style={w.style} />
              </Fragment>
            ))}
          </div>
        </div>
        <div data-lit="1" style={{ position: "absolute", inset: "0" }}>
          <div data-wall="1" className="i-bg-asphalt" style={v.wallStyle}>
            {v.works.map((w, i) => (
              <Fragment key={i}>
                <button aria-label={w.label} onClick={w.open} className={w.cls} style={w.style} />
              </Fragment>
            ))}
          </div>
        </div>
        {v.big && (
          <>
            <div style={{ position: "absolute", inset: "0", background: "rgba(6, 7, 9, .93)" }}>
              <button
                aria-label={t("Back to the floor")}
                onClick={v.close}
                style={{ position: "absolute", inset: "0", width: "100%", border: "0", background: "transparent" }}
              />
              <div data-big="1" style={v.big.style}>
                <div className={v.big.cls} style={v.big.face} />
                {v.big.has && (
                  <>
                    <button
                      data-under="1"
                      aria-label={t("Go through to the painting underneath")}
                      onClick={v.big.enter}
                      className={v.big.under}
                      style={v.big.underStyle}
                    />
                  </>
                )}
              </div>
              <div style={v.big.capStyle}>
                <div style={{ font: "400 46px/1 'Caveat Brush', cursive" }}>{v.big.title}</div>
                {v.big.story}
                <p style={{ margin: "12px 0 0" }}>{v.big.hint}</p>
                <button
                  onClick={v.close}
                  style={{
                    marginTop: "20px",
                    minHeight: "48px",
                    padding: "0 22px",
                    border: "0",
                    borderRadius: "24px",
                    background: "#fff",
                    color: "#14181a",
                    fontWeight: "600",
                  }}
                >
                  {t("Back to the floor")}
                </button>
              </div>
            </div>
          </>
        )}
        {v.wallMode && (
          <>
            <div style={{ position: "absolute", left: "24px", right: "24px", bottom: "22px", pointerEvents: "none" }}>
              <h1 style={{ margin: "0", font: "400 clamp(34px, 5vw, 54px)/1 'Caveat Brush', cursive" }}>{v.title}</h1>
              <p style={{ margin: "8px 0 0" }}>{t("Move the torch over the asphalt. Tap a work to light it.")}</p>
            </div>
          </>
        )}
        <div data-flash="1" style={{ position: "absolute", inset: "0", background: "#000", opacity: "0", pointerEvents: "none" }} />
      </div>
    );
  }
}
