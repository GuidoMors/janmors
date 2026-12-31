// Works hang on washing lines and swing when you pull them along.
import { Fragment } from "react";
import { LookBase, type LookProps } from "./look";

export default class Line extends LookBase {
  [key: string]: any;
  constructor(p: LookProps) {
    super(p);
    this.state = this.start();
    this.build();

    this.wind = 0;
    // a few works hang in the middle; a full line starts at its first work
    const wide = this.set.front.reduce((sum, w) => sum + this.size(w, this.sizes().front)[0] + 54, -54);
    this.scroll = Math.min(60, (wide - this.W) / 2);
    this.vel = 0;
    this.px = 0;
    this.moved = 0;
    this.th = {};
    this.om = {};
    this.rm = matchMedia("(prefers-reduced-motion: reduce)");
    this.setRoot = (el) => {
      this.el = el;
    };
    this.key = (e) => {
      if (e.key === "ArrowRight") this.push(16);
      if (e.key === "ArrowLeft") this.push(-16);
      if (e.key === "Escape") this.shut();
    };
    this.pt = (e) => {
      const r = this.el.getBoundingClientRect();
      return ((e.clientX - r.left) / r.width) * this.W;
    };
    this.down = (e) => {
      this.drag = true;
      this.moved = 0;
      this.px = this.pt(e);
    };
    this.move = (e) => {
      const x = this.pt(e),
        d = x - this.px;
      this.px = x;
      if (this.state.open) return;
      if (this.drag) {
        this.moved += Math.abs(d);
        this.scroll -= d;
        this.vel = -d;
        this.wind += d * 0.0011;
      } else {
        this.gx = x;
        this.wind += d * 0.00012;
      }
      this.wake();
    };
    this.up = () => {
      this.drag = false;
    };
    this.close = () => this.shut();
  }
  start() {
    return { open: null };
  }
  build() {
    // big works in front; the rest, or details when there are few, on the far line
    const I = this.items,
      n = I.length,
      m = n > 7 ? Math.ceil(n / 2) : n;
    let back = n > 7 ? I.slice(m) : I.flatMap((w) => this.bits(w));
    while (back.length && back.length < 8) back = [...back, ...back];
    this.set = { front: I.slice(0, m), back };
  }
  sizes() {
    const y = this.H / 800;
    return { front: Math.min(380 * y, this.W * 0.8), back: Math.min(150 * y, this.W * 0.36), y };
  }
  push(v) {
    this.vel = v;
    this.wind -= v * 0.002;
    this.moved = 0;
    this.wake();
  }
  size(c, h) {
    const a = c.ar;
    let W = h * a,
      H = h;
    if (W > h * 1.15) {
      W = h * 1.15;
      H = W / a;
    }
    return [W, H];
  }
  componentDidMount() {
    this.wheel = (e) => {
      if (this.reading(e)) return;
      e.preventDefault();
      if (!this.state.open) this.push((e.deltaY + e.deltaX) * 0.12);
    };
    this.el.addEventListener("wheel", this.wheel, { passive: false });
    this.wind = this.rm.matches ? 0 : 0.05;
    this.frame();
    this.wake();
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
      if (this.frame()) this.raf = requestAnimationFrame(f);
    };
    this.raf = requestAnimationFrame(f);
  }
  frame() {
    if (!this.el) return false;
    const set = this.set,
      z = this.sizes(),
      half = this.W / 2;
    let busy = this.drag;
    if (!this.drag) {
      this.scroll += this.vel;
      this.vel *= 0.94;
    }
    if (Math.abs(this.vel) > 0.05) busy = true;
    const row = (sel, list, h, gap, y0, sag, par, kk) => {
      const sizes = list.map((c) => this.size(c, h)[0]);
      let total = 0;
      const at = sizes.map((w) => {
        const x = total + w / 2;
        total += w + gap;
        return x;
      });
      total = Math.max(total, this.W + h * 1.4);
      this.el.querySelectorAll(sel).forEach((el, i) => {
        if (at[i] === undefined) return;
        let x = ((((at[i] - this.scroll * par + h * 0.7) % total) + total) % total) - h * 0.7;
        const u = (x - half) / (half + 100),
          y = y0 + sag * (1 - u * u),
          id = kk + i;
        let th = this.th[id] || 0,
          om = this.om[id] || 0;
        const near = this.drag ? 1 : Math.max(0.15, 1 - Math.abs(x - (this.gx || half)) / 420);
        om += this.wind * near * (0.8 + 0.4 * Math.sin(i * 7)) - th * 0.012;
        om *= 0.972;
        th = Math.max(-0.6, Math.min(0.6, th + om));
        if (this.rm.matches) th = om = 0;
        this.th[id] = th;
        this.om[id] = om;
        if (Math.abs(om) > 0.0003 || Math.abs(th) > 0.002) busy = true;
        el.style.transform = `translate(${(x - sizes[i] / 2).toFixed(2)}px,${y.toFixed(2)}px) rotate(${(th - u * 0.05).toFixed(4)}rad)`;
      });
    };
    row("[data-front]", set.front, z.front, 54, 196 * z.y, 70 * z.y, 1, "f");
    row("[data-back]", set.back, z.back, 90 * z.y, 92 * z.y, 40 * z.y, 0.45, "b");
    this.wind *= 0.5;
    return busy;
  }
  openCard(c, sel, i) {
    if (this.moved > 8) return;
    const el = this.el.querySelector(`[${sel}="${i}"]`);
    const m = el.style.transform.match(/-?\d+(\.\d+)?/g).map(Number);
    const from = { x: m[0], y: m[1], r: m[2], w: el.offsetWidth };
    this.setState({ open: c }, () => {
      const b = this.el.querySelector("[data-big]");
      if (!b || this.rm.matches) return;
      const s = from.w / b.offsetWidth;
      b.animate(
        [
          { transform: `translate(${from.x - b.offsetLeft}px,${from.y - b.offsetTop}px) scale(${s}) rotate(${from.r}rad)` },
          { transform: "translate(0px,40px) scale(1.03) rotate(-.03rad)", offset: 0.7 },
          { transform: "translate(0px,0px) scale(1) rotate(0rad)" },
        ],
        { duration: 750, easing: "cubic-bezier(.3,.8,.3,1)" },
      );
    });
  }
  shut() {
    if (!this.state.open) return;
    this.setState({ open: null });
    this.wind += 0.05;
    this.wake();
  }
  renderVals(): any {
    const { open } = this.state,
      set = this.set,
      z = this.sizes();
    const mk = (list, h, sel) =>
      list.map((c, i) => {
        const [w, H] = this.size(c, h),
          big = sel === "data-front";
        return {
          title: c.t,
          cls: "i-" + c.k,
          open: () => this.openCard(c, sel, i),
          style: {
            position: "absolute",
            left: 0,
            top: 0,
            width: w + "px",
            height: H + "px",
            padding: 0,
            border: big ? "8px solid #fff" : "4px solid #fff",
            boxSizing: "border-box",
            transformOrigin: "50% 0",
            backgroundColor: "#fff",
            backgroundOrigin: "content-box",
            boxShadow: big ? "10px 16px 0 rgba(20,60,40,.22)" : "none",
            cursor: "inherit",
            ...this.crop(c.c),
          },
        };
      });
    let big: any = false;
    if (open) {
      const b = this.frameBox(open.ar, open.text),
        H = open.spots;
      big = {
        cls: "i-" + open.k,
        title: open.t,
        story: this.story(open.text, b.room, { marginTop: "12px" }),
        hot: H.length > 0,
        hots: H.map((s, j) => ({
          enter: (e) => this.outside(s, e),
          style: {
            position: "absolute",
            left: s.b[0] * 100 + "%",
            top: s.b[1] * 100 + "%",
            width: s.b[2] * 100 + "%",
            height: s.b[3] * 100 + "%",
            border: 0,
            background: "transparent",
          },
        })),
        style: {
          position: "absolute",
          left: b.left + "px",
          top: b.top + "px",
          width: b.w + "px",
          height: b.h + "px",
          transformOrigin: "0 0",
          boxShadow: "0 0 0 12px #fff, 26px 34px 0 rgba(0,0,0,.28)",
          ...this.crop(open.c),
        },
        capStyle: b.cap,
      };
    }
    return {
      ...this.scene(),
      W: this.W + "px",
      H: this.H + "px",
      setRoot: this.setRoot,
      key: this.key,
      down: this.down,
      move: this.move,
      up: this.up,
      close: this.close,
      title: this.props.title,
      rope1: `M-100 ${92 * z.y}Q${this.W / 2} ${172 * z.y} ${this.W + 100} ${92 * z.y}`,
      rope2: `M-100 ${196 * z.y}Q${this.W / 2} ${336 * z.y} ${this.W + 100} ${196 * z.y}`,
      fronts: mk(set.front, z.front, "data-front"),
      backs: mk(set.back, z.back, "data-back"),
      big,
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
          background: "#8ed3ea",
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
          color: "#14181a",
          touchAction: "none",
          userSelect: "none",
          cursor: "grab",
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
            <svg
              aria-hidden="true"
              viewBox="0 0 1280 800"
              preserveAspectRatio="xMidYMax slice"
              style={{ position: "absolute", inset: "0", width: "100%", height: "100%" }}
            >
              <path d="M0 0H1280V330C980 300 760 380 430 330C250 305 120 335 0 360Z" fill="#a9e0f0" />
              <path d="M-20 560L70 430H900L1010 560Z" fill="#c9502e" />
              <path d="M-20 560L70 430H900L912 444H92L10 560Z" fill="#df6a42" />
              <path
                d="M110 430L40 560M190 430L135 560M270 430L230 560M350 430L325 560M430 430L420 560M510 430L515 560M590 430L610 560M670 430L705 560M750 430L800 560M830 430L895 560"
                stroke="#a83d20"
                strokeWidth="3"
              />
              <rect x="0" y="558" width="985" height="70" fill="#f1efe6" />
              <rect x="0" y="558" width="985" height="12" fill="#cfd3cc" />
              <path d="M960 640C930 540 1010 500 1040 440C1080 380 1190 370 1230 420C1290 400 1330 480 1290 640Z" fill="#2f7a3a" />
              <path d="M1040 640C1020 560 1090 530 1110 480C1160 440 1230 470 1240 530C1290 560 1290 640 1290 640Z" fill="#469a47" />
              <path d="M0 615C300 600 700 632 1280 606V800H0Z" fill="#7cb93f" />
              <path d="M0 690C320 655 820 720 1280 672V800H0Z" fill="#63a336" />
              <path d="M620 800C700 730 860 690 1280 690V730C980 735 850 760 790 800Z" fill="#d9c9a0" />
            </svg>
          </>
        )}
        <div data-lines="1" style={{ position: "absolute", inset: "0" }}>
          <svg aria-hidden="true" style={{ position: "absolute", inset: "0", width: "100%", height: "100%" }}>
            <path d={v.rope1} fill="none" stroke="#fff" strokeWidth="3" />
          </svg>
          {v.backs.map((c, i) => (
            <Fragment key={i}>
              <button data-back={i} aria-label={c.title} onClick={c.open} className={c.cls} style={c.style}>
                <span
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: "-13px",
                    width: "9px",
                    height: "26px",
                    marginLeft: "-4px",
                    borderRadius: "2px",
                    background: "#d9a55c",
                  }}
                />
              </button>
            </Fragment>
          ))}
          <svg aria-hidden="true" style={{ position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" }}>
            <path d={v.rope2} fill="none" stroke="#14181a" strokeWidth="4" />
          </svg>
          {v.fronts.map((c, i) => (
            <Fragment key={i}>
              <button data-front={i} aria-label={c.title} onClick={c.open} className={c.cls} style={c.style}>
                <span
                  style={{
                    position: "absolute",
                    left: "14%",
                    top: "-18px",
                    width: "13px",
                    height: "38px",
                    borderRadius: "3px",
                    background: "#e0ad63",
                    boxShadow: "inset -4px 0 0 #b9813c",
                  }}
                />
                <span
                  style={{
                    position: "absolute",
                    right: "14%",
                    top: "-18px",
                    width: "13px",
                    height: "38px",
                    borderRadius: "3px",
                    background: "#e0ad63",
                    boxShadow: "inset -4px 0 0 #b9813c",
                  }}
                />
              </button>
            </Fragment>
          ))}
        </div>
        <div style={{ position: "absolute", left: "24px", right: "var(--corner)", top: "18px", zIndex: "5", display: "flex" }}>
          <div style={v.headStyle}>
            <h1 style={{ margin: "0", font: "400 clamp(30px, 5vw, 46px)/1 'Caveat Brush', cursive" }}>{v.title}</h1>
          </div>
        </div>
        {v.big && (
          <>
            <div style={{ position: "absolute", inset: "0", zIndex: "20", background: "rgba(9, 58, 78, .82)" }}>
              <button
                onClick={v.close}
                aria-label={t("Hang it back")}
                style={{ position: "absolute", inset: "0", width: "100%", border: "0", background: "transparent" }}
              />
              <div data-big="1" className={v.big.cls} style={v.big.style}>
                {v.big.hots.map((h, i) => (
                  <Fragment key={i}>
                    <button onClick={h.enter} aria-label={t("Open the gallery behind this detail")} style={h.style}>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        style={{ position: "absolute", inset: "0", width: "100%", height: "100%", overflow: "visible" }}
                      >
                        <path
                          d="M52 3C20 0 2 24 4 54C7 88 34 99 62 95C92 89 100 62 95 38C89 12 66 2 40 7"
                          fill="none"
                          stroke="#14181a"
                          strokeWidth="10"
                          opacity=".4"
                          vectorEffect="non-scaling-stroke"
                        />
                        <path
                          d="M52 3C20 0 2 24 4 54C7 88 34 99 62 95C92 89 100 62 95 38C89 12 66 2 40 7"
                          fill="none"
                          stroke="#fff"
                          strokeWidth="5"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                    </button>
                  </Fragment>
                ))}
              </div>
              <div style={v.big.capStyle}>
                <div style={{ font: "400 44px/1.05 'Caveat Brush', cursive" }}>{v.big.title}</div>
                {v.big.story}
                {v.big.hot && (
                  <>
                    <p style={{ margin: "12px 0 0" }}>{t("Tap the circled part to see what is behind it.")}</p>
                  </>
                )}
                <button
                  onClick={v.close}
                  style={{
                    marginTop: "20px",
                    minHeight: "44px",
                    padding: "0 20px",
                    border: "0",
                    borderRadius: "22px",
                    background: "#fff",
                    color: "#14181a",
                    fontWeight: "600",
                  }}
                >
                  {t("Hang it back")}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }
}
