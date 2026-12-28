// The painting table: layers, twelve brush strokes, colours, zoom with two fingers.
import { Component, Fragment, type ReactNode } from "react";
import type { T } from "../i18n";
import * as tf from "./transform";
import { dropDraft, getDraft, holdOn, putDraft, type Draft, type DraftLayer } from "./keep";

/** iPads and phones get less room: their browsers stop drawing canvases that together pass a few hundred MB */
const SMALL =
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod|Android/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ||
    ((navigator as any).deviceMemory ?? 8) < 4);
const SIDE = SMALL ? 3072 : 4096,
  /** bytes for all layers together, and for what undo keeps */
  ROOM = SMALL ? 300e6 : 1000e6,
  UNDO = SMALL ? 60e6 : 300e6;
type Box4 = number[];

export interface StudioProps {
  src: string;
  width: number;
  height: number;
  title: string;
  room: boolean;
  /** where this painting is kept on the device while you work: "photo:<id>" or "room:<view>" */
  draft: string;
  /** a smaller picture of the same photo, for when the large one cannot be shown */
  fallback?: string;
  t: T;
  /** the photos in Dropbox to choose from; `pick` gets the photo, a smaller picture of it and its name */
  library?: (pick: (src: string, fallback: string, name: string) => void) => ReactNode;
  /** "queued" when there was no internet: then it waits on the device */
  onSave: (picture: Blob, how: "room" | "new") => Promise<void | "queued">;
  onLeave: () => void;
}

export default class Canvas extends Component<StudioProps, any> {
  [key: string]: any;
  constructor(p: StudioProps) {
    super(p);
    const q = SIDE / Math.max(p.width, p.height);
    this.W = Math.round(p.width * q);
    this.H = Math.round(p.height * q);
    this.unit = Math.max(this.W, this.H) / 1024;
    // the screen, a stroke being drawn, a spare and the photo take four canvases; layers get what is left
    this.most = Math.max(3, Math.min(12, Math.floor(ROOM / (this.W * this.H * 4)) - 3));
    /** per layer: how often it changed, and which of those changes is kept on the device */
    this.ver = {};
    this.kept = {};
    this.pngs = {};
    this.keptOk = true;
    this.B = [
      "Round",
      "Soft air",
      "Flat bristle",
      "Dry brush",
      "Ink pen",
      "Chisel marker",
      "Crayon",
      "Charcoal",
      "Spray can",
      "Watercolour",
      "Palette knife",
      "Splatter",
    ];
    this.toHsv = (rgb) => {
      const c = rgb.map((x) => x / 255),
        M = Math.max(...c),
        d = M - Math.min(...c);
      let h = 0;
      if (d) {
        const i = c.indexOf(M);
        h = (((c[(i + 1) % 3] - c[(i + 2) % 3]) / d + i * 2) * 60 + 360) % 360;
      }
      return { h: Math.round(h), s: M ? d / M : 0, v: M };
    };
    const wells = [
      "#ffcd00",
      "#f07814",
      "#e8432e",
      "#d6285a",
      "",
      "",
      "",
      "#1496a0",
      "#c9d94a",
      "#f2a3b8",
      "#efe3c0",
      "#7b4a2a",
      "#000000",
      "#4a4a4a",
      "#8a8a8a",
      "#c8c8c8",
      "#ffffff",
      "",
      "",
      "#2f7a3a",
      "#155a7a",
      "#1e96c8",
      "#8ed3ea",
      "#4d2a63",
    ].map((x) => (x ? this.toHsv([1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16))) : null));
    this.state = {
      panel: "",
      brush: 2,
      size: 48,
      opacity: 100,
      erase: false,
      /** the eraser has its own stroke, size and strength */
      eraseBrush: 0,
      eraseSize: 48,
      eraseOpacity: 100,
      /** the next tap on the painting takes the colour there */
      pick: false,
      /** the tool that moves, resizes and turns the chosen layer */
      move: false,
      h: 221,
      s: 0.82,
      v: 0.63,
      prev: { h: 221, s: 0.38, v: 0.69, a: 70 },
      wells,
      wipe: false,
      active: 1,
      note: "",
      busy: false,
      pen: false,
      pct: 100,
      tick: 0,
      /** a painting kept on this device from before, waiting for: go on, or start again */
      resume: null,
      /** choosing a photo from Dropbox to add as a layer */
      library: false,
      L: [
        { id: 0, name: this.props.t("Photo"), lock: true, eye: true, photo: true },
        { id: 1, name: this.props.t("Layer {n}", { n: 1 }), lock: false, eye: true },
      ],
    };
    this.C = {};
    /** per layer that was moved partly past the edge: its pixels from before, so moving it back loses nothing (never changed in place) */
    this.rec = {};
    /** counts every change, to know if something changed while saving */
    this.changes = 0;
    this.nid = 2;
    this.und = [];
    this.red = [];
    this.ptr = new Map();
    this.view = { s: 1, x: 0, y: 0 };
    this.hairs = Array.from({ length: 40 }, () => ({ o: Math.random() * 2 - 1, w: 0.5 + Math.random(), a: 0.3 + Math.random() * 0.7, f: Math.random() * 9 }));
    this.setRoot = (el) => {
      this.el = el;
    };
    this.stop = (e) => e.stopPropagation();
    this.down = (e) => this.onDown(e);
    this.move = (e) => this.onMove(e);
    this.up = (e) => this.onUp(e);
    this.setSize = (e) => {
      this.setState({ [this.state.erase ? "eraseSize" : "size"]: +e.target.value }, () => this.showRing());
    };
    this.setEraseOp = (e) => this.setState({ eraseOpacity: +e.target.value });
    // one undo step for a whole drag of the slider
    this.setLayerOp = (e) => {
      const l = this.cur(),
        op = +e.target.value;
      if (this.opOf !== l.id) this.keepList();
      this.opOf = l.id;
      this.touch();
      this.setState({ L: this.state.L.map((q) => (q.id === l.id ? { ...q, op } : q)) });
    };
    this.layerOpDone = () => {
      this.opOf = null;
    };
    this.tPick = () => {
      this.setState({ pick: true, panel: "" });
      this.say("Tap the painting to take the colour there.", 5000);
    };
    this.zoomIn = () => this.zoomBy(1.5);
    this.zoomOut = () => this.zoomBy(1 / 1.5);
    this.hover = () => this.ringAt(null);
    // after a click with the mouse a button does not keep the keyboard, so the spacebar moves the picture
    this.clicked = (e) => {
      const b = document.activeElement as HTMLElement | null;
      if (e.detail && b?.tagName === "BUTTON" && this.el.contains(b)) b.blur();
    };
    this.setOp = (e) => this.setState({ opacity: +e.target.value });
    const cl = (v) => Math.max(0, Math.min(1, v)),
      grab = (e) => {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch (x) {
          /* synthetic pointer */
        }
      };
    const sv = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      this.setState({ s: cl((e.clientX - r.left) / r.width), v: 1 - cl((e.clientY - r.top) / r.height) });
    };
    const hue = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      this.setState({ h: Math.round(((Math.atan2(r.top + r.height / 2 - e.clientY, e.clientX - r.left - r.width / 2) * 180) / Math.PI + 360) % 360) });
    };
    this.svDown = (e) => {
      grab(e);
      sv(e);
    };
    this.svMove = (e) => {
      if (e.buttons) sv(e);
    };
    this.hueDown = (e) => {
      grab(e);
      hue(e);
    };
    this.hueMove = (e) => {
      if (e.buttons) hue(e);
    };
    const arrow = (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (d) e.preventDefault();
      return d;
    };
    this.hueKey = (e) => {
      const d = arrow(e);
      if (d) this.setState({ h: (this.state.h + (d[0] + d[1]) * 4 + 360) % 360 });
    };
    this.svKey = (e) => {
      const d = arrow(e);
      if (d) this.setState({ s: cl(this.state.s + d[0] * 0.04), v: cl(this.state.v + d[1] * 0.04) });
    };
    this.usePrev = () => {
      const q = this.state.prev,
        z = this.state;
      this.setState({ h: q.h, s: q.s, v: q.v, opacity: q.a, prev: { h: z.h, s: z.s, v: z.v, a: z.opacity } });
    };
    const open = (n) => () => this.setState({ panel: this.state.panel === n ? "" : n, note: "" });
    this.oColor = () => {
      const z = this.state;
      this.setState({ prev: z.panel === "color" ? z.prev : { h: z.h, s: z.s, v: z.v, a: z.opacity }, wipe: false });
      open("color")();
    };
    // the red cross: stored colours shake, and a tap removes one
    this.tWipe = () => this.setState({ wipe: !this.state.wipe });
    this.oStroke = open("stroke");
    this.oLayers = open("layers");
    this.oGear = open("gear");
    this.oShare = open("share");
    this.tBrush = () => {
      this.tfEnd(true);
      this.setState({ erase: false, move: false, pick: false, panel: "" });
    };
    // a second tap on the eraser shows how strongly it erases
    this.tErase = () => {
      const z = this.state;
      if (z.erase && !z.move) return this.setState({ panel: z.panel === "erase" ? "" : "erase", pick: false });
      this.tfEnd(true);
      this.setState({ erase: true, move: false, pick: false, panel: "" });
      if (!this.toldErase) this.say("Tap the eraser again to set how strongly it erases.", 4000);
      this.toldErase = true;
    };
    this.tMove = () => {
      if (this.state.move) return this.tfDone();
      this.setState({ move: true, pick: false, panel: "" });
      if (this.tfBegin())
        this.say(
          "Drag to move. Pull a corner or an edge to resize, the round handle to turn. Two fingers on the layer resize and turn it, next to it they zoom.",
          6000,
        );
    };
    this.tfDone = () => {
      this.tfEnd(true);
      this.setState({ move: false });
    };
    this.tfReset = () => {
      this.tfEnd(false);
      this.tfBegin();
    };
    // undo first takes back changes that are not done yet
    const back = (a, b) => () => {
      if (this.live) return;
      if (this.tfo && !tf.same(this.tfo.p, this.tfo.p0)) return this.tfReset();
      this.tfEnd(false);
      this.step(a, b, () => {
        if (this.state.move) this.tfBegin();
      });
    };
    this.undo = back(this.und, this.red);
    this.redo = back(this.red, this.und);
    this.key = (e) => {
      const z = this.state,
        q = e.target as HTMLInputElement,
        k = e.key.toLowerCase();
      if (z.library || z.resume || /^(TEXTAREA|SELECT)$/.test(q.tagName) || (q.tagName === "INPUT" && q.type !== "range")) return;
      if (e.ctrlKey || e.metaKey) {
        const act =
          k === "z"
            ? e.shiftKey
              ? this.redo
              : this.undo
            : k === "y"
              ? this.redo
              : { "+": this.zoomIn, "=": this.zoomIn, "-": this.zoomOut, "0": this.fitNow }[k];
        if (!act) return;
        e.preventDefault();
        return act();
      }
      if (k === " " && q.tagName !== "BUTTON") {
        e.preventDefault();
        this.space = true;
        this.ringAt(null);
        this.stage.style.cursor = "grab";
      } else if (k === "escape" && z.pick) this.setState({ pick: false });
      else if (z.move && k === "escape") this.tfReset();
      else if (z.move && k === "enter" && q.tagName !== "BUTTON") this.tfDone();
    };
    this.keyUp = (e) => {
      if (e.type === "keyup" && e.key !== " ") return;
      if (this.space) this.stage.style.cursor = this.state.move ? "move" : "crosshair";
      this.space = false;
    };
    /** a new layer above the chosen one; false when there is no room for it */
    this.insert = (name, c, more = {}) => {
      if (this.state.L.length > this.most) {
        this.say("That is the most layers this picture can have.");
        return false;
      }
      this.keepList();
      const id = this.nid++;
      this.C[id] = c;
      this.bump(id);
      const L = [...this.state.L],
        i = L.findIndex((l) => l.id === this.state.active);
      L.splice(i + 1, 0, { id, name: name || this.props.t("Layer {n}", { n: id }), lock: false, eye: true, ...more });
      this.setState({ L, active: id });
      return id;
    };
    this.copyLayer = () => {
      this.tfEnd(true);
      const l = this.cur(),
        c = this.mk();
      if (!this.own(l)) return;
      c.getContext("2d")!.drawImage(this.C[l.id], 0, 0);
      const id = this.insert(this.props.t("{name} (copy)", { name: l.name }), c, { op: l.op });
      if (id && this.rec[l.id]) this.rec[id] = this.rec[l.id];
    };
    // the layer goes into the one below it, looking the same as before
    this.mergeLayer = () => {
      this.tfEnd(true);
      const l = this.cur(),
        i = this.state.L.indexOf(l),
        under = this.state.L[i - 1];
      if (!under) return;
      for (const q of [l, under]) {
        if (!q.eye) return this.say("“{name}” is hidden.", 2800, { name: q.name });
        if (q.lock) return this.say("“{name}” is locked. Unlock it first.", 2800, { name: q.name });
      }
      if (!this.own(l) || !this.own(under)) return;
      const c = this.mk(),
        g = c.getContext("2d")!;
      for (const q of [under, l]) {
        g.globalAlpha = (q.op ?? 100) / 100;
        g.drawImage(this.C[q.id], 0, 0);
      }
      this.keepList({
        gone: { [l.id]: { c: this.C[l.id], rec: this.rec[l.id] } },
        px: { id: under.id, c: this.C[under.id], rec: this.rec[under.id] },
      });
      delete this.C[l.id];
      delete this.rec[l.id];
      delete this.rec[under.id];
      this.C[under.id] = c;
      this.bump(under.id);
      // the photo merged into another layer stays the photo: that one cannot be deleted
      this.setState({
        L: this.state.L.filter((q) => q !== l).map((q) => (q.id === under.id ? { ...q, op: 100, photo: q.photo || l.photo } : q)),
        active: under.id,
      });
    };
    this.addLayer = () => this.insert("", this.mk());
    // a photo becomes a new layer, in the middle, at most 70% of the painting; move it with the move tool
    const place = (m, name) => {
      const c = this.mk(),
        k = Math.min(this.W / m.naturalWidth, this.H / m.naturalHeight) * 0.7,
        w = m.naturalWidth * k,
        h = m.naturalHeight * k,
        g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(m, (this.W - w) / 2, (this.H - h) / 2, w, h);
      if (!this.insert(name || this.props.t("Photo"), c)) return false;
      this.setState({ panel: "layers" });
      return true;
    };
    this.addPhoto = (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const m = new Image(),
        u = URL.createObjectURL(f);
      m.onload = () => {
        URL.revokeObjectURL(u);
        place(m, "");
      };
      m.onerror = () => {
        URL.revokeObjectURL(u);
        this.say("This file cannot be opened as a photo. Try a JPG or PNG.", 6000);
      };
      m.src = u;
      e.target.value = "";
    };
    this.oAdd = open("add");
    this.oLibrary = () => this.setState({ library: true, panel: "" });
    this.xLibrary = () => this.setState({ library: false });
    this.fromLibrary = (src, fallback, name) => {
      this.setState({ library: false });
      this.say("One moment…", 30000);
      const m = new Image();
      m.onload = () => {
        if (place(m, name)) this.say("Added as a new layer.");
      };
      m.onerror = () => {
        if (m.src.endsWith(fallback)) return this.say("The photo could not be loaded. Reload the page.");
        m.src = fallback;
      };
      m.src = src;
    };
    this.dropLayer = () => {
      const l = this.cur();
      if (l.photo) return;
      if (l.lock) return this.say("Unlock this layer before deleting it.");
      this.tfEnd(false);
      this.keepList({ gone: { [l.id]: { c: this.C[l.id], rec: this.rec[l.id] } } });
      delete this.C[l.id];
      delete this.rec[l.id];
      delete this.pngs[l.id];
      const i = this.state.L.indexOf(l),
        L = this.state.L.filter((q) => q !== l);
      this.setState({ L, active: L[Math.max(0, i - 1)].id });
      this.say("Layer deleted. Undo brings it back.");
    };
    this.shift = (d) => {
      const L = [...this.state.L],
        i = L.findIndex((l) => l.id === this.state.active),
        j = i + d;
      if (j < 0 || j >= L.length) return;
      this.keepList();
      [L[i], L[j]] = [L[j], L[i]];
      this.setState({ L });
    };
    this.raise = () => this.shift(1);
    this.lower = () => this.shift(-1);
    this.togglePen = () => this.setState({ pen: !this.state.pen });
    this.fitNow = () => this.fit();
    this.clearLayer = () => {
      const l = this.cur();
      if (l.lock) return this.say("This layer is locked.");
      this.tfEnd(false);
      if (!this.own(l)) return;
      this.keep(l.id, null, true);
      this.C[l.id] = this.mk();
      delete this.rec[l.id];
      if (this.state.move) this.tfBegin();
      this.paint();
      this.say("Layer cleared. Undo brings it back.");
    };
    const send = (how) => async () => {
      if (this.state.busy) return;
      this.setState({ panel: "", busy: true });
      this.say("Saving…", 60000);
      try {
        if (this.tfo) {
          this.tfEnd(true);
          this.tfBegin();
        }
        this.paint();
        const upTo = this.changes;
        // as sharp as a JPEG goes without growing much; a painting full of fine noise that becomes too large for Dropbox's pictures is made a little smaller
        const jpeg = (q) => new Promise<Blob>((ok, no) => this.cv.toBlob((b) => (b ? ok(b) : no(new Error("empty"))), "image/jpeg", q));
        let blob = await jpeg(0.96);
        if (blob.size > 18e6) blob = await jpeg(0.9);
        if ((await this.props.onSave(blob, how)) === "queued") {
          this.say("No internet. The painting waits on this device and goes to Dropbox as soon as there is a connection.", 8000);
        } else {
          // what was painted while it was being sent is not in the photo: then the painting on the device stays
          if (this.changes === upTo && !this.live) {
            this.dirtied = false;
            clearTimeout(this.st);
            this.st = 0;
            await this.keeping;
            if (!this.dirtied) void dropDraft(this.props.draft);
          }
          this.say(how === "room" ? "Visitors now see this version. The original photo is kept." : "Saved as a new photo in Dropbox.");
        }
      } catch (e) {
        this.say(e instanceof Error ? e.message : "Something went wrong. Try again.");
      }
      this.setState({ busy: false });
    };
    this.save = send("room");
    this.saveNew = send("new");
    // what is not in Dropbox yet stays on this device, so leaving loses nothing
    this.leave = async () => {
      this.tfEnd(true);
      if (this.dirtied && (this.st || this.keeping)) this.say("One moment…", 30000);
      while (this.dirtied && (this.st || this.keeping)) await this.keepNow();
      if (!this.dirtied || this.keptOk || confirm(this.props.t("Your painting is not saved. Leave anyway?"))) this.props.onLeave();
    };
    this.guard = (e) => {
      if (this.dirtied && (this.st || this.keeping || !this.keptOk)) e.preventDefault();
    };
    this.hidden = () => {
      if (document.visibilityState === "hidden" && this.st) void this.keepNow();
    };
    this.goOn = () => void this.restore(this.state.resume);
    this.fresh = () => {
      void dropDraft(this.props.draft);
      this.setState({ resume: null });
    };
  }
  mk(w?, h?) {
    const c = document.createElement("canvas");
    c.width = w || this.W;
    c.height = h || this.H;
    return c;
  }
  /** makes sure a layer has pixels of its own; the photo layer gets them when it is first changed (the photo in Dropbox stays as it is) */
  own(l) {
    if (this.C[l.id]) return true;
    if (!l.photo || !this.P) return false;
    const c = this.mk();
    c.getContext("2d")!.drawImage(this.P, 0, 0);
    this.C[l.id] = c;
    return true;
  }
  /** starts moving the chosen layer; false when it cannot be moved */
  tfBegin() {
    this.tfo = null;
    const l = this.cur(),
      whole = l.photo && !this.C[l.id];
    if (!l.eye) return (this.say("“{name}” is hidden.", 2800, { name: l.name }), this.frame(), false);
    if (l.lock && !l.photo) return (this.say("“{name}” is locked. Pick another layer or unlock it.", 2800, { name: l.name }), this.frame(), false);
    if (!this.own(l)) return false;
    const from = this.C[l.id],
      was = this.rec[l.id];
    let o;
    if (was?.clean) o = { src: was.src, box: was.box, p: { ...was.p }, under: was.under };
    else {
      const inside = whole ? { cx: this.W / 2, cy: this.H / 2, w: this.W, h: this.H } : tf.bounds(from),
        // painted on since it was moved: what lies past the edge comes along from before
        box = was ? tf.around(inside, tf.corners(was.p, was.box)) : inside;
      if (!box) return (this.say("This layer is empty."), this.frame(), false);
      o = { src: from, box, p: { x: box.cx, y: box.cy, sx: 1, sy: 1, r: 0 }, under: was };
    }
    this.tfo = { ...o, id: l.id, from, p0: { ...o.p } };
    this.paint();
    return true;
  }
  /** draws a layer where it is being moved to, with what lay past the edge before */
  drawMoved(g, o) {
    g.save();
    g.transform(...tf.matrix(o.p, o.box));
    if (o.under) {
      g.save();
      g.beginPath();
      g.rect(-1e5, -1e5, 2e5, 2e5);
      g.rect(1, 1, this.W - 2, this.H - 2);
      g.clip("evenodd");
      this.drawMoved(g, o.under);
      g.restore();
    }
    g.drawImage(o.src, 0, 0);
    g.restore();
  }
  /** the layer as it is after moving, as pixels */
  baked(o) {
    const c = this.mk(),
      g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    this.drawMoved(g, o);
    return c;
  }
  /** stops moving: apply puts the layer's pixels where they now are, otherwise it goes back */
  tfEnd(apply) {
    const o = this.tfo;
    if (!o) return;
    this.tfo = null;
    this.grip = null;
    if (apply && !tf.same(o.p, o.p0) && this.C[o.id] === o.from) {
      this.keep(o.id, null, true);
      this.C[o.id] = this.baked(o);
      delete this.rec[o.id];
      if (tf.corners(o.p, o.box).some(([x, y]) => x < -1 || y < -1 || x > this.W + 1 || y > this.H + 1)) {
        // each of these holds a canvas: only the last few are kept
        const cut = (q, n) => (q && n ? { ...q, under: cut(q.under, n - 1) } : undefined);
        this.rec[o.id] = { src: o.src, box: o.box, p: o.p, under: cut(o.under, SMALL ? 1 : 3), clean: true, at: ++this.changes };
        const ids = Object.keys(this.rec).sort((a, b) => this.rec[a].at - this.rec[b].at);
        while (ids.length > (SMALL ? 2 : 6)) delete this.rec[ids.shift()!];
      }
      this.setState({ tick: this.state.tick + 1 });
    }
    this.paint();
  }
  /** the frame with handles around the layer being moved, drawn over the canvas */
  frame() {
    const svg = this.el?.querySelector("[data-tf]");
    if (!svg) return;
    const o = this.tfo;
    if (!o) return void (svg.innerHTML = "");
    const v = this.view,
      on = (q) => `${(v.x + q[0] * v.s).toFixed(1)},${(v.y + q[1] * v.s).toFixed(1)}`,
      c = tf.corners(o.p, o.box),
      t = tf.turnHandle(o.p, o.box, 34 / v.s),
      mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      dot = (q, r) => {
        const [x, y] = on(q).split(",");
        return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" stroke="#1e6fd9" stroke-width="2"/>`;
      },
      [tx, ty] = on(t.to).split(",");
    svg.innerHTML =
      `<polygon points="${c.map(on).join(" ")}" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/>` +
      `<polygon points="${c.map(on).join(" ")}" fill="none" stroke="#1e6fd9" stroke-width="1.5"/>` +
      `<polyline points="${on(t.from)} ${on(t.to)}" stroke="#1e6fd9" stroke-width="2"/>` +
      c.map((q, i) => dot(mid(q, c[(i + 1) % 4]), 6)).join("") +
      c.map((q) => dot(q, 9)).join("") +
      `<circle cx="${tx}" cy="${ty}" r="11" fill="#1e6fd9" stroke="#fff" stroke-width="2"/>` +
      `<path d="M${+tx - 5} ${+ty + 1}a5 5 0 1 1 3 4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`;
  }
  /** what is under the pointer while moving, with room for a finger on touch screens */
  gripFor(e) {
    const v = this.view;
    return tf.gripAt(this.tfo.p, this.tfo.box, this.xy(e), (e.pointerType === "mouse" ? 12 : 26) / v.s, 34 / v.s);
  }
  cur() {
    return this.state.L.find((l) => l.id === this.state.active) || this.state.L[0];
  }
  say(note, ms = 2800, vars?) {
    clearTimeout(this.nt);
    this.setState({ note: this.props.t(note, vars) });
    this.nt = setTimeout(() => this.setState({ note: "" }), ms);
  }
  rgb() {
    const { h, s, v } = this.state,
      f = (n) => {
        const k = (n + h / 60) % 6;
        return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
      };
    return [f(5), f(3), f(1)];
  }
  componentDidMount() {
    this.cv = this.el.querySelector("[data-cv]");
    this.g = this.cv.getContext("2d");
    this.buf = this.mk();
    this.tmp = this.mk();
    this.cv.width = this.W;
    this.cv.height = this.H;
    this.C[1] = this.mk();
    const img = new Image();
    addEventListener("beforeunload", this.guard);
    document.addEventListener("visibilitychange", this.hidden);
    this.stage = this.el.querySelector("[data-stage]");
    this.ro = new ResizeObserver(() => this.resized());
    this.ro.observe(this.el);
    this.fit();
    const go = () => {
      if (!this.el) return;
      this.paint();
      this.demos();
    };
    // the photo is drawn once at the painting's size; the large original is not kept in memory after that
    img.onload = () => {
      const c = this.mk(),
        g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, this.W, this.H);
      this.P = c;
      // nothing more to hear from this picture; without a reference left it is freed
      img.onload = img.onerror = null;
      go();
    };
    img.onerror = () => {
      if (this.props.fallback && !this.fellBack) {
        this.fellBack = true;
        img.src = this.props.fallback;
      } else this.say("The photo could not be loaded. Reload the page.", 60000);
    };
    img.src = this.props.src;
    void getDraft(this.props.draft).then((d) => {
      if (d && this.el && !this.dirtied) this.setState({ resume: d });
    });
    this.wheel = (e) => {
      e.preventDefault();
      const q = this.sp(e),
        dy = e.deltaY * (e.deltaMode ? 33 : 1);
      // two fingers on a trackpad come in as small turns of the wheel with Ctrl
      this.zoom(Math.exp(e.ctrlKey ? -Math.max(-25, Math.min(25, dy)) * 0.01 : -dy * 0.0015), q[0], q[1]);
    };
    this.stage.addEventListener("wheel", this.wheel, { passive: false });
    // Safari on a Mac has its own events for the trackpad; on an iPad the fingers themselves are followed
    this.gesture = (e) => {
      e.preventDefault();
      if (this.ptr.size || navigator.maxTouchPoints > 1) return;
      const q = this.sp(e);
      if (e.type === "gesturechange") this.zoom(e.scale / this.gs, q[0], q[1]);
      this.gs = e.scale;
    };
    for (const n of ["gesturestart", "gesturechange"]) this.stage.addEventListener(n, this.gesture, { passive: false });
    addEventListener("keydown", this.key);
    addEventListener("keyup", this.keyUp);
    addEventListener("blur", this.keyUp);
  }
  componentWillUnmount() {
    removeEventListener("beforeunload", this.guard);
    document.removeEventListener("visibilitychange", this.hidden);
    // a layer still being moved is kept where it is now
    if (this.st) void this.keepNow();
    removeEventListener("keydown", this.key);
    removeEventListener("keyup", this.keyUp);
    removeEventListener("blur", this.keyUp);
    clearTimeout(this.rt);
    this.ro.disconnect();
    clearTimeout(this.nt);
    cancelAnimationFrame(this.raf);
  }
  componentDidUpdate(p, s) {
    // moving follows the chosen layer
    if (this.state.move && s.active !== this.state.active) {
      this.tfEnd(true);
      this.tfBegin();
    }
    if (s.L !== this.state.L || s.panel !== this.state.panel) {
      this.paint();
      this.demos();
    }
    // naming, hiding, locking, moving or deleting a layer is a change too
    if (s.L !== this.state.L && this.dirtied) this.later();
  }
  /** the size that fits between the two bars */
  measure() {
    const w = this.el.clientWidth,
      h = this.el.clientHeight,
      bar = w < 760 ? 124 : 68;
    this.base = Math.min((w - 24) / this.W, (h - 64 - bar - 24) / this.H);
    this.room = [w, h];
    return bar;
  }
  fit() {
    const bar = this.measure(),
      s = this.base,
      [w, h] = this.room;
    this.view = { s, x: (w - this.W * s) / 2, y: 64 + (h - 64 - bar - this.H * s) / 2 };
    this.fitted = true;
    this.place();
  }
  /** turning the tablet or resizing the window: who has zoomed in keeps that, with the same spot in the middle */
  resized() {
    if (!this.el) return;
    if (this.fitted || !this.room) return this.fit();
    const [w, h] = this.room;
    this.measure();
    this.view.x += (this.room[0] - w) / 2;
    this.view.y += (this.room[1] - h) / 2;
    this.place();
  }
  place() {
    const v = this.view,
      [w, h] = this.room,
      pct = Math.round((v.s / this.base) * 100);
    // a piece of the painting always stays in view
    v.x = Math.max(80 - this.W * v.s, Math.min(w - 80, v.x));
    v.y = Math.max(140 - this.H * v.s, Math.min(h - 200, v.y));
    this.cv.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.s})`;
    this.frame();
    if (this.ringP) this.ringAt(this.ringP);
    if (pct !== this.state.pct) this.setState({ pct });
  }
  zoom(k, x, y) {
    const v = this.view,
      s = Math.max(this.base * 0.4, Math.min(this.base * 8, v.s * k));
    v.x = x - ((x - v.x) * s) / v.s;
    v.y = y - ((y - v.y) * s) / v.s;
    v.s = s;
    this.fitted = false;
    this.place();
  }
  /** the buttons and keys zoom around the middle of the screen */
  zoomBy(k) {
    this.zoom(k, this.room[0] / 2, this.room[1] / 2);
  }
  panBy(x, y) {
    this.view.x += x;
    this.view.y += y;
    this.fitted = false;
    this.place();
  }
  /** the circle that shows how large the brush is; null hides it */
  ringAt(q) {
    const c = this.el?.querySelector("[data-ring]"),
      z = this.state;
    this.ringP = q;
    if (!c) return;
    c.style.display = q ? "block" : "none";
    if (!q) return;
    const d = Math.max(4, (z.erase ? z.eraseSize : z.size) * this.unit * this.view.s);
    c.style.width = c.style.height = d + "px";
    c.style.transform = `translate(${q[0] - d / 2}px,${q[1] - d / 2}px)`;
  }
  /** while the size slider moves, the circle shows in the middle for a moment */
  showRing() {
    clearTimeout(this.rt);
    this.ringAt([this.room[0] / 2, this.room[1] / 2]);
    this.rt = setTimeout(() => this.ringAt(null), 900);
  }
  /** takes the colour of the painting under the pointer, as it is seen with all layers */
  pickAt(e) {
    const [x, y] = this.xy(e);
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
    // read from a canvas of one pixel, so the browser keeps the large one fast
    this.one ||= this.mk(1, 1);
    const g = this.one.getContext("2d", { willReadFrequently: true });
    g.drawImage(this.cv, Math.floor(x), Math.floor(y), 1, 1, 0, 0, 1, 1);
    this.setState(this.toHsv([...g.getImageData(0, 0, 1, 1).data].slice(0, 3)));
  }
  sp(e) {
    const r = this.el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  xy(e) {
    const q = this.sp(e),
      v = this.view;
    return [(q[0] - v.x) / v.s, (q[1] - v.y) / v.s];
  }
  /** stops a stroke halfway, without a trace */
  dropLive() {
    if (!this.live) return;
    this.live = null;
    this.buf.getContext("2d").clearRect(0, 0, this.W, this.H);
    this.paint();
  }
  onDown(e) {
    if (e.pointerType === "mouse" && e.button === 2) return;
    // a hand resting on the screen while the pencil draws does nothing. (A pencil that was silent for long has left without saying so.)
    if (e.pointerType === "touch" && this.penId != null && performance.now() - this.penAt < 3000) return;
    if (e.pointerType === "pen") {
      this.penId = e.pointerId;
      this.penAt = performance.now();
      if (this.ptr.size) {
        this.ptr.clear();
        this.pan = this.pin = null;
        this.picking = false;
        this.dropLive();
        if (this.tfo && this.grip) this.tfo.p = this.grip.p0;
        this.grip = null;
      }
    }
    this.ptr.set(e.pointerId, this.sp(e));
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (x) {
      /* synthetic pointer */
    }
    const z = this.state;
    if (this.ptr.size === 1) {
      if (this.space || (e.pointerType === "mouse" && e.button === 1)) {
        e.preventDefault();
        this.pan = this.sp(e);
        this.ringAt(null);
        return;
      }
      if (z.pick || (e.altKey && !z.move && !z.panel)) {
        this.picking = true;
        if (!z.pick) this.setState({ prev: { h: z.h, s: z.s, v: z.v, a: z.opacity } });
        return this.pickAt(e);
      }
    } else this.picking = false;
    if (z.move) return this.moveDown(e);
    if (this.ptr.size === 2) {
      this.pan = null;
      this.dropLive();
      this.pin = this.pinch();
      return;
    } // two fingers: move and zoom
    if (this.ptr.size > 2) return;
    if (z.panel) {
      this.setState({ panel: "" });
      return;
    }
    if (z.pen && e.pointerType === "touch") {
      this.pan = this.sp(e);
      return;
    }
    const l = this.cur();
    if (l.lock) return this.say("“{name}” is locked. Pick another layer or unlock it.", 2800, { name: l.name });
    if (!l.eye) return this.say("“{name}” is hidden.", 2800, { name: l.name });
    if (!this.own(l)) return;
    const q = this.xy(e),
      pr = this.force(e),
      size = z.erase ? z.eraseSize : z.size;
    this.live = {
      id: e.pointerId,
      layer: l.id,
      erase: z.erase,
      op: z.erase ? z.eraseOpacity : z.opacity,
      p: q,
      run: 0,
      b: z.erase ? z.eraseBrush : z.brush,
      r: (size / 2) * this.unit,
      c: this.rgb(),
      pr,
      pts: [{ x: q[0], y: q[1], pr }],
    };
    this.seg(this.buf.getContext("2d"), this.live, q, [q[0] + 0.1, q[1]]);
    this.dirty(this.grow(q, q));
  }
  force(e) {
    return e.pointerType === "pen" && e.pressure ? 0.3 + e.pressure * 1.1 : 1;
  }
  pinch() {
    const [a, b] = [...this.ptr.values()];
    return [Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  moveDown(e) {
    if (this.state.panel) {
      this.ptr.delete(e.pointerId);
      return this.setState({ panel: "" });
    }
    if (this.ptr.size === 2) {
      const [a, b] = [...this.ptr.values()].map((q) => this.cxy(q)),
        o = this.tfo;
      // two fingers next to the layer zoom; what the first one moved by accident goes back
      if (!o || !tf.inside(o.p, o.box, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) {
        const k = this.grip;
        if (o && k && Math.hypot(o.p.x - k.p0.x, o.p.y - k.p0.y) * this.view.s < 12) o.p = k.p0;
        this.grip = null;
        this.pin = this.pinch();
        return this.dirty();
      }
      this.grip = { two: true, p0: { ...o.p }, a, b };
    } else if (this.ptr.size === 1 && (this.tfo || this.tfBegin())) this.grip = { g: this.gripFor(e), p0: { ...this.tfo.p }, q0: this.xy(e) };
  }
  /** a point on the stage, in canvas pixels */
  cxy(q) {
    const v = this.view;
    return [(q[0] - v.x) / v.s, (q[1] - v.y) / v.s];
  }
  moveMove(e) {
    const o = this.tfo,
      stage = e.currentTarget;
    if (!this.ptr.has(e.pointerId)) {
      // on a computer the pointer shows what a drag will do
      if (o && e.pointerType === "mouse") {
        const g = this.gripFor(e),
          a = (Math.round(((o.p.r * 180) / Math.PI + (g.kind === "corner" ? (g.ix * g.iy > 0 ? 45 : 135) : g.ix ? 0 : 90)) / 45) * 45 + 360) % 180;
        stage.style.cursor = g.kind === "move" ? "move" : g.kind === "turn" ? "grab" : ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][a / 45];
      }
      return;
    }
    const k = this.grip;
    if (!o || !k) return;
    if (k.two && this.ptr.size === 2) {
      const [a, b] = [...this.ptr.values()].map((q) => this.cxy(q));
      o.p = tf.pinch(k.p0, k.a, k.b, a, b);
    } else if (!k.two) o.p = tf.drag(k.p0, o.box, k.g, k.q0, this.xy(e), e.shiftKey);
    this.dirty();
  }
  moveUp(e) {
    const o = this.tfo;
    // from two fingers to one: the one left goes on moving, without a jump
    if (o && this.ptr.size === 1 && this.grip?.two) {
      const q = this.cxy([...this.ptr.values()][0]);
      this.grip = { g: { kind: "move", ix: 0, iy: 0 }, p0: { ...o.p }, q0: q };
    } else if (!this.ptr.size) this.grip = null;
    if (o && !this.ptr.size && !tf.same(o.p, o.p0)) this.touch();
  }
  onMove(e) {
    const z = this.state;
    if (e.pointerId === this.penId) this.penAt = performance.now();
    if (e.pointerType !== "touch") {
      clearTimeout(this.rt);
      this.ringAt(z.move || z.pick || this.space || this.pan ? null : this.sp(e));
    }
    if (!this.ptr.has(e.pointerId)) {
      if (z.move && !this.space) this.moveMove(e);
      return;
    }
    this.ptr.set(e.pointerId, this.sp(e));
    if (this.picking) return this.pickAt(e);
    if (this.ptr.size === 2 && this.pin) {
      const n = this.pinch(),
        o = this.pin;
      this.panBy(n[1] - o[1], n[2] - o[2]);
      this.zoom(n[0] / o[0], n[1], n[2]);
      this.pin = n;
      return;
    }
    if (this.pan) {
      const q = this.sp(e);
      this.panBy(q[0] - this.pan[0], q[1] - this.pan[1]);
      this.pan = q;
      return;
    }
    if (z.move) return this.moveMove(e);
    if (this.live?.id !== e.pointerId) return;
    // every point the pen gave since the last frame (an Apple Pencil gives 240 a second), not just the last one
    const ev = e.nativeEvent && e.nativeEvent.getCoalescedEvents ? e.nativeEvent.getCoalescedEvents() : [];
    let bb: Box4 | null = null;
    const pts = this.live.pts;
    (ev.length ? ev : [e]).forEach((q) => {
      const p = this.xy(q),
        last = pts[pts.length - 1];
      if (Math.hypot(p[0] - last.x, p[1] - last.y) < 0.75) return;
      // pressure a little smoothed, so a shaking hand gives no lumps
      pts.push({ x: p[0], y: p[1], pr: last.pr * 0.35 + this.force(q) * 0.65 });
      const n = pts.length;
      // a curve runs through the points; each piece is drawn once the point after it is known
      const piece = n >= 3 && this.curve(pts[Math.max(0, n - 4)], pts[n - 3], pts[n - 2], pts[n - 1]);
      if (piece) bb = join(bb, piece);
      if (pts.length > 8) pts.splice(0, pts.length - 4);
    });
    if (bb) this.dirty(bb);
  }
  onUp(e) {
    if (e.pointerId === this.penId) this.penId = null;
    // a hand that was ignored
    if (!this.ptr.delete(e.pointerId)) return;
    this.pan = null;
    if (this.ptr.size < 2) this.pin = null;
    if (this.picking) {
      this.picking = false;
      // with the colour comes the brush
      return this.setState({ pick: false, ...(this.state.pick && !this.state.move ? { erase: false } : {}) });
    }
    if (this.state.move) return this.moveUp(e);
    if (this.live?.id !== e.pointerId) return;
    // the last piece of the curve, up to where the pen left
    const pts = this.live.pts,
      n = pts.length;
    if (n >= 2) this.curve(pts[Math.max(0, n - 3)], pts[n - 2], pts[n - 1], pts[n - 1]);
    const st = this.live,
      id = st.layer,
      r = this.box(st.bb);
    this.live = null;
    if (r) {
      if (this.C[id]) {
        this.keep(id, r);
        this.blend(this.C[id].getContext("2d"), st, r);
      }
      this.buf.getContext("2d").clearRect(r[0], r[1], r[2], r[3]);
    }
    this.setState({ tick: this.state.tick + 1 });
    this.paint();
  }
  /**
   * Draws the stroke from b to c along a curve through a, b, c and d (centripetal Catmull-Rom: no loops or overshoot where the pen
   * slows down), in short steps with the pressure going over gradually. Returns where it reached.
   */
  curve(a, b, c, d) {
    const L = Math.hypot(c.x - b.x, c.y - b.y);
    if (!L) return null;
    const k = (p, q) => Math.max(1e-4, Math.sqrt(Math.hypot(q.x - p.x, q.y - p.y)));
    const t1 = k(a, b),
      t2 = t1 + k(b, c),
      t3 = t2 + k(c, d),
      at = (t) => {
        const m = (p, q, s0, s1) => {
          const w = s1 - s0 ? (t - s0) / (s1 - s0) : 0;
          return [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w];
        };
        const A = [a.x, a.y],
          B = [b.x, b.y],
          C = [c.x, c.y],
          D = [d.x, d.y];
        const A1 = m(A, B, 0, t1),
          A2 = m(B, C, t1, t2),
          A3 = m(C, D, t2, t3),
          B1 = m(A1, A2, 0, t2),
          B2 = m(A2, A3, t1, t3);
        return m(B1, B2, t1, t2);
      };
    // a step a few pixels long: round enough on a tight bend, and not too much work for a wide brush
    const steps = Math.max(1, Math.ceil(L / Math.max(1.5, Math.min(6, this.live.r * 0.35)))),
      g = this.buf.getContext("2d");
    let from = this.live.p,
      bb: Box4 | null = null;
    for (let i = 1; i <= steps; i++) {
      const u = i / steps,
        p = at(t1 + (t2 - t1) * u);
      this.live.pr = b.pr + (c.pr - b.pr) * u;
      this.seg(g, this.live, from, p);
      bb = join(bb, this.grow(from, p));
      from = p;
    }
    this.live.p = from;
    return bb;
  }
  /** where a stroke between a and b can reach: splatter and spray go well past the brush */
  grow(a, b) {
    const m = this.live.r * (this.live.pr || 1) * 3.6 + 6,
      bb = [Math.min(a[0], b[0]) - m, Math.min(a[1], b[1]) - m, Math.max(a[0], b[0]) + m, Math.max(a[1], b[1]) + m];
    this.live.bb = join(this.live.bb, bb);
    return bb;
  }
  /** a reach as whole pixels inside the painting: x, y, width, height; null when nothing is left */
  box(bb) {
    if (!bb) return null;
    const x = Math.max(0, Math.floor(bb[0])),
      y = Math.max(0, Math.floor(bb[1])),
      w = Math.min(this.W, Math.ceil(bb[2])) - x,
      h = Math.min(this.H, Math.ceil(bb[3])) - y;
    return w > 0 && h > 0 ? [x, y, w, h] : null;
  }
  /** before a change: what undo needs to bring it back. With r only that part of the layer, else all of it; swap when the canvas itself is replaced */
  keep(id, r?, swap?) {
    let c = this.C[id];
    if (!swap) {
      c = r ? this.mk(r[2], r[3]) : this.mk();
      c.getContext("2d")!.drawImage(this.C[id], r ? -r[0] : 0, r ? -r[1] : 0);
    }
    this.und.push({ id, r: r || null, c, rec: this.rec[id] });
    // painted on: what lies past the edge still counts, the rest of what was kept does not
    if (r && this.rec[id]) this.rec[id] = { ...this.rec[id], clean: false };
    this.trim();
    this.bump(id);
  }
  /** before layers are added, deleted, put in another order or made see-through. gone: pixels of layers that go; px: a layer whose pixels change along */
  keepList(more = {}) {
    this.opOf = null;
    this.und.push({ L: this.state.L, active: this.state.active, gone: {}, ...more });
    this.trim();
    this.touch();
  }
  /** a new change: nothing to redo any more, and the oldest steps go when they take too much memory */
  trim() {
    const size = (u) => [u.c, u.px?.c, ...Object.values(u.gone || {}).map((q: any) => q.c)].reduce((n, c) => n + (c ? c.width * c.height * 4 : 0), 0);
    let bytes = this.und.reduce((n, u) => n + size(u), 0);
    while (this.und.length > 1 && (bytes > UNDO || this.und.length > 40)) bytes -= size(this.und.shift());
    this.red.length = 0;
  }
  step(a, b, done) {
    const u = a.pop();
    if (!u) return done();
    this.opOf = null;
    const put = (id, q) => {
      this.C[id] = q.c;
      if (q.rec) this.rec[id] = q.rec;
      else delete this.rec[id];
      this.bump(id);
    };
    if (u.L) {
      const had = this.state.L,
        now: any = { L: had, active: this.state.active, gone: {} };
      for (const l of had)
        if (!u.L.some((q) => q.id === l.id)) {
          now.gone[l.id] = { c: this.C[l.id], rec: this.rec[l.id] };
          delete this.C[l.id];
          delete this.rec[l.id];
        }
      for (const id in u.gone) put(id, u.gone[id]);
      if (u.px) {
        now.px = { id: u.px.id, c: this.C[u.px.id], rec: this.rec[u.px.id] };
        put(u.px.id, u.px);
      }
      b.push(now);
      this.touch();
      // hiding and locking are no steps, so they stay as they are now
      const L = u.L.map((l) => {
        const q = had.find((x) => x.id === l.id);
        return q ? { ...l, eye: q.eye, lock: q.lock } : l;
      });
      return this.setState({ L, active: u.active }, () => {
        this.paint();
        done();
      });
    }
    const was = { id: u.id, r: u.r, c: this.C[u.id], rec: this.rec[u.id] };
    if (!u.r) put(u.id, u);
    else {
      const [x, y, w, h] = u.r,
        g = this.C[u.id].getContext("2d");
      was.c = this.mk(w, h);
      was.c.getContext("2d")!.drawImage(this.C[u.id], -x, -y);
      g.clearRect(x, y, w, h);
      g.drawImage(u.c, x, y);
      put(u.id, { c: this.C[u.id], rec: u.rec });
    }
    b.push(was);
    this.forceUpdate();
    this.paint();
    done();
  }
  blend(g, st, r?) {
    g.save();
    g.globalAlpha = st.op / 100;
    g.globalCompositeOperation = st.erase ? "destination-out" : "source-over";
    if (r) g.drawImage(this.buf, r[0], r[1], r[2], r[3], r[0], r[1], r[2], r[3]);
    else g.drawImage(this.buf, 0, 0);
    g.restore();
  }
  /** draws again at the next frame: only the reach bb while painting, else everything */
  dirty(bb?) {
    if (!bb) this.pend = "all";
    else if (this.pend !== "all") this.pend = join(this.pend, bb);
    if (!this.raf)
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        const p = this.pend;
        this.pend = null;
        if (p === "all") this.paint();
        else if (p) {
          const r = this.box(p);
          if (r) this.paint(r);
        }
      });
  }

  // ---- kept on this device
  /** a layer changed: it is written to the device a little later */
  bump(id) {
    this.ver[id] = (this.ver[id] || 0) + 1;
    this.touch();
  }
  /** something changed that is not in Dropbox yet */
  touch() {
    this.dirtied = true;
    this.changes++;
    this.later();
  }
  later() {
    clearTimeout(this.st);
    this.st = setTimeout(() => void this.keepNow(), 2500);
  }
  /** writes the layers that changed, as PNG, with everything needed to go on later */
  keepNow(): Promise<void> {
    clearTimeout(this.st);
    this.st = 0;
    if (this.keeping) {
      this.again = true;
      return this.keeping;
    }
    return (this.keeping = this.write().finally(() => {
      this.keeping = null;
      if (this.again && this.dirtied) this.later();
      this.again = false;
    }));
  }
  async write() {
    try {
      const layers: DraftLayer[] = [];
      for (const l of this.state.L) {
        const o = this.tfo?.id === l.id && !tf.same(this.tfo.p, this.tfo.p0) ? this.tfo : null,
          ver = this.ver[l.id] || 0,
          // a layer being moved is kept where it is now
          v = o ? ver + JSON.stringify(o.p) : ver,
          c = o && this.kept[l.id] !== v ? this.baked(o) : this.C[l.id];
        if (c && (this.kept[l.id] !== v || !this.pngs[l.id])) {
          this.pngs[l.id] = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("png"))), "image/png"));
          this.kept[l.id] = v;
        }
        layers.push({ id: l.id, name: l.name, lock: l.lock, eye: l.eye, op: l.op, photo: l.photo, png: c ? this.pngs[l.id] : undefined });
      }
      const z = this.state;
      await putDraft({
        key: this.props.draft,
        title: this.props.title,
        W: this.W,
        H: this.H,
        layers,
        active: z.active,
        nid: this.nid,
        tools: {
          brush: z.brush,
          size: z.size,
          opacity: z.opacity,
          h: z.h,
          s: z.s,
          v: z.v,
          wells: z.wells,
          prev: z.prev,
          eraseBrush: z.eraseBrush,
          eraseSize: z.eraseSize,
          eraseOpacity: z.eraseOpacity,
        },
        at: Date.now(),
      });
      this.keptOk = true;
      holdOn();
    } catch {
      // private browsing, or the device is full: then leaving asks first, as before
      this.keptOk = false;
    }
  }
  /** goes on with a painting kept on this device */
  async restore(d: Draft | null) {
    if (!d) return;
    this.setState({ resume: null });
    try {
      const C = {};
      for (const l of d.layers) {
        if (!l.png) continue;
        const m = await createImageBitmap(l.png),
          c = this.mk();
        c.getContext("2d")!.drawImage(m, 0, 0, this.W, this.H);
        m.close?.();
        C[l.id] = c;
        this.pngs[l.id] = l.png;
        this.kept[l.id] = this.ver[l.id] = 0;
      }
      this.C = C;
      this.rec = {};
      this.nid = d.nid;
      this.und.length = this.red.length = 0;
      this.dirtied = true;
      this.setState({
        ...d.tools,
        L: d.layers.map(({ png: _, ...l }) => l),
        active: d.layers.some((l) => l.id === d.active) ? d.active : d.layers[d.layers.length - 1].id,
      });
      this.paint();
    } catch {
      this.say("This painting could not be read back. Start again.", 6000);
    }
  }
  // twelve brush strokes: each draws one short piece between two points
  seg(g, st, a, b) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      d = Math.hypot(dx, dy) || 0.1,
      r = Math.max(0.5, st.r * (st.pr || 1)),
      [R, G, B] = st.c,
      col = (x) => `rgba(${R},${G},${B},${x})`,
      nx = -dy / d,
      ny = dx / d,
      rnd = Math.random;
    g.lineCap = "round";
    g.lineJoin = "round";
    st.run += d;
    const line = (w, x, o) => {
      g.lineWidth = w;
      g.strokeStyle = col(x);
      g.beginPath();
      g.moveTo(a[0] + nx * o, a[1] + ny * o);
      g.lineTo(b[0] + nx * o, b[1] + ny * o);
      g.stroke();
    };
    const dots = (every, fn) => {
      st.left = (st.left || 0) + d;
      while (st.left >= every) {
        st.left -= every;
        const t = 1 - st.left / d;
        fn(a[0] + dx * t, a[1] + dy * t);
      }
      if (!st.any) fn(b[0], b[1]);
      st.any = 1;
    };
    const hair = (gap) =>
      this.hairs.forEach((h) => {
        if (gap && Math.sin(st.run / 34 + h.f * 7) < gap - h.a * 0.5) return;
        line(Math.max(0.8, (h.w * r) / 11), gap ? h.a : 0.55 + h.a * 0.45, h.o * r);
      });
    const quad = (px, py) => {
      g.fillStyle = g.strokeStyle = col(1);
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(a[0] + px, a[1] + py);
      g.lineTo(b[0] + px, b[1] + py);
      g.lineTo(b[0] - px, b[1] - py);
      g.lineTo(a[0] - px, a[1] - py);
      g.closePath();
      g.fill();
      g.stroke();
    };
    const glow = (x, y, q, stops) => {
      const m = g.createRadialGradient(x, y, 0, x, y, q);
      stops.forEach(([o, v]) => m.addColorStop(o, col(v)));
      g.fillStyle = m;
      g.beginPath();
      g.arc(x, y, q, 0, 7);
      g.fill();
    };
    // paper grain: the same spot of paper always takes or refuses pigment
    const grain = (x, y, q, z, gate, ink) => {
      for (let u = Math.floor((x - q) / z); u * z < x + q; u++)
        for (let v = Math.floor((y - q) / z); v * z < y + q; v++) {
          const k = Math.hypot(u * z - x, v * z - y) / q;
          if (k > 1) continue;
          const n = Math.sin(u * 127.1 + v * 311.7) * 43758.5453,
            p = n - Math.floor(n);
          if (p < gate + k * k * 0.4) continue;
          g.fillStyle = col(ink(k));
          g.fillRect(u * z, v * z, z * 1.15, z * 1.15);
        }
    };
    const glowLine = () => {
      g.save();
      g.lineCap = "butt";
      line(r * 1.7, 0.3, 0);
      line(r * 1.1, 0.2, 0);
      g.restore();
    };
    switch (st.b) {
      case 0:
        line(r * 2, 1, 0);
        break;
      case 1:
        dots(Math.max(1, r / 6), (x, y) =>
          glow(x, y, r * 1.35, [
            [0, 0.16],
            [0.5, 0.07],
            [1, 0],
          ]),
        );
        break;
      case 2:
        hair(0);
        break;
      case 3:
        hair(0.35);
        break;
      case 4: {
        const w = Math.max(1, r * 1.7 * Math.max(0.16, 1 - d / (r * 1.4 + 8)));
        st.w = st.w === undefined ? r * 0.25 : st.w * 0.78 + w * 0.22;
        line(st.w, 1, 0);
        break;
      }
      case 5:
        quad(-r * 0.5, r * 0.95);
        break;
      case 6:
        dots(Math.max(1, r / 3), (x, y) => grain(x, y, r, Math.max(1.8, r / 11), 0.36, (q) => 0.95 - q * 0.25));
        break;
      case 7:
        glowLine();
        dots(Math.max(1, r / 4), (x, y) => grain(x, y, r, Math.max(1.2, r / 17), 0.5, (q) => 0.5 * (1 - q * q)));
        break;
      case 8:
        dots(Math.max(2, r / 6), (x, y) => {
          for (let i = 0; i < 10 + r * 0.7; i++) {
            const t = rnd() * 6.3,
              q = Math.pow(rnd(), 0.9) * r * 1.35,
              z = 0.8 + rnd() * 1.3;
            g.fillStyle = col(0.75);
            g.fillRect(x + Math.cos(t) * q, y + Math.sin(t) * q, z, z);
          }
        });
        break;
      case 9:
        dots(Math.max(1.5, r / 5), (x, y) =>
          glow(x, y, r * (1 + Math.sin(st.run / 30) * 0.14), [
            [0, 0.04],
            [0.8, 0.05],
            [0.93, 0.13],
            [1, 0],
          ]),
        );
        break;
      case 10:
        quad(nx * r * 1.1, ny * r * 1.1);
        g.lineCap = "butt";
        [
          [0.92, "255,255,255", 0.5, 7],
          [0.55, "0,0,0", 0.1, 5],
          [0.1, "255,255,255", 0.16, 4],
          [-0.4, "0,0,0", 0.1, 6],
          [-0.92, "0,0,0", 0.34, 7],
        ].forEach(([o, c, x, w]: any) => {
          g.lineWidth = Math.max(1, r / w);
          g.strokeStyle = `rgba(${c},${x})`;
          g.beginPath();
          g.moveTo(a[0] + nx * r * o, a[1] + ny * r * o);
          g.lineTo(b[0] + nx * r * o, b[1] + ny * r * o);
          g.stroke();
        });
        break;
      default:
        line(r * 0.5, 1, 0);
        dots(Math.max(3, r * 0.5), (x, y) => {
          g.fillStyle = col(1);
          for (let i = 0; i < 3; i++) {
            const t = rnd() * 6.3,
              q = r * (0.3 + rnd() * rnd() * 1.9),
              z = Math.max(0.6, r * 0.2 * rnd() * (1.9 - (q / r) * 0.6));
            g.beginPath();
            g.ellipse(x + Math.cos(t) * q, y + Math.sin(t) * q, z * (1 + rnd() * 0.8), z, t, 0, 7);
            g.fill();
          }
          if (rnd() < 0.1) {
            g.lineWidth = Math.max(1, r * 0.13);
            g.strokeStyle = col(1);
            const L = r * (0.7 + rnd() * 1.3);
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x, y + L);
            g.stroke();
            g.beginPath();
            g.arc(x, y + L, r * 0.11, 0, 7);
            g.fill();
          }
        });
    }
  }
  run(g, b, r, c, pts) {
    const st = { b, r, c, run: 0 };
    for (let i = 1; i < pts.length; i++) this.seg(g, st, pts[i - 1], pts[i]);
  }
  /** draws the layers on the screen canvas; with r only that part, for speed while painting */
  paint(r?) {
    if (!this.g) return;
    const g = this.g,
      [x, y, w, h] = r || [0, 0, this.W, this.H],
      put = (to, from) => (r ? to.drawImage(from, x, y, w, h, x, y, w, h) : to.drawImage(from, 0, 0));
    g.save();
    if (r) {
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
    }
    g.fillStyle = "#fff";
    g.fillRect(x, y, w, h);
    this.state.L.forEach((l) => {
      if (!l.eye) return;
      const o = this.tfo;
      g.globalAlpha = (l.op ?? 100) / 100;
      if (o && o.id === l.id) return this.drawMoved(g, o);
      if (l.photo && !this.C[l.id]) {
        if (this.P) put(g, this.P);
        return;
      }
      // a layer that was just deleted
      if (!this.C[l.id]) return;
      if (this.live && l.id === this.live.layer) {
        const t = this.tmp.getContext("2d");
        t.clearRect(x, y, w, h);
        put(t, this.C[l.id]);
        this.blend(t, this.live, r);
        put(g, this.tmp);
      } else put(g, this.C[l.id]);
    });
    g.restore();
    this.frame();
    if (!this.live && !r)
      this.el.querySelectorAll("[data-thumb]").forEach((c: any) => {
        const t = c.getContext("2d"),
          l = this.state.L.find((q) => q.id === +c.dataset.thumb);
        if (!l) return;
        t.clearRect(0, 0, 64, 48);
        const m = this.C[l.id] || (l.photo ? this.P : null);
        if (m && (m.naturalWidth || m.width)) {
          const k = Math.min(64 / this.W, 48 / this.H);
          t.drawImage(m, 32 - (this.W * k) / 2, 24 - (this.H * k) / 2, this.W * k, this.H * k);
        }
      });
  }
  demos() {
    this.el.querySelectorAll("[data-demo]").forEach((c: any) => {
      const g = c.getContext("2d"),
        i = +c.dataset.demo;
      g.clearRect(0, 0, 400, 140);
      this.run(
        g,
        i,
        [22, 26, 24, 24, 17, 24, 20, 26, 20, 26, 22, 17][i],
        this.rgb(),
        Array.from({ length: 60 }, (_, j) => [46 + j * 5.2, 72 + Math.sin((j / 59) * 6.28) * 27]),
      );
    });
  }
  renderVals(): any {
    const s = this.state,
      hex = (q) => {
        const f = (n) => {
          const k = (n + q.h / 60) % 6;
          return Math.round(255 * (q.v - q.v * q.s * Math.max(0, Math.min(k, 4 - k, 1))));
        };
        return `${f(5)},${f(3)},${f(1)}`;
      };
    const c = hex(s),
      fill = (q, a) => ({ display: "block", width: "100%", height: "100%", background: `rgba(${hex(q)},${a / 100})` }),
      an = (-s.h * Math.PI) / 180,
      box = (on) => ({
        width: "48px",
        height: "48px",
        flexShrink: 0,
        padding: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: on ? "2px solid #fff" : "2px solid transparent",
        borderRadius: "9px",
        background: on ? "rgba(12,18,32,.4)" : "transparent",
        color: "#fff",
      });
    const ring = {
      position: "absolute",
      width: "28px",
      height: "28px",
      boxSizing: "border-box",
      borderRadius: "50%",
      border: "4px solid #fff",
      boxShadow: "0 0 0 2px #4a505c, inset 0 0 0 1px #4a505c",
      pointerEvents: "none",
    };
    return {
      title: this.props.title,
      room: this.props.room,
      leave: this.leave,
      setRoot: this.setRoot,
      stop: this.stop,
      down: this.down,
      move: this.move,
      up: this.up,
      undo: this.undo,
      redo: this.redo,
      undoOp: this.und.length ? "1" : ".45",
      redoOp: this.red.length ? "1" : ".45",
      zoomPct: s.pct,
      addPhoto: this.addPhoto,
      oAdd: this.oAdd,
      addOpen: s.panel === "add",
      oColor: this.oColor,
      oStroke: this.oStroke,
      oLayers: this.oLayers,
      oGear: this.oGear,
      oShare: this.oShare,
      tBrush: this.tBrush,
      tErase: this.tErase,
      tMove: this.tMove,
      tfDone: this.tfDone,
      tfReset: this.tfReset,
      moving: s.move,
      picking: s.pick,
      erasing: s.erase,
      pErase: s.panel === "erase",
      eraseOpacity: s.eraseOpacity,
      eraseName: this.props.t(this.B[s.eraseBrush]),
      layerOp: this.cur().op ?? 100,
      canRaise: s.L.indexOf(this.cur()) < s.L.length - 1,
      canLower: s.L.indexOf(this.cur()) > 0,
      brushOn: !s.erase && !s.move ? "true" : "false",
      eraseOn: s.erase && !s.move ? "true" : "false",
      moveOn: s.move ? "true" : "false",
      brushBox: box(!s.erase && !s.move),
      eraseBox: box(s.erase && !s.move),
      moveBox: box(s.move),
      pColor: s.panel === "color",
      pStroke: s.panel === "stroke",
      pLayers: s.panel === "layers",
      pGear: s.panel === "gear",
      pShare: s.panel === "share",
      note: s.note,
      layerCount: s.L.length,
      fitNow: this.fitNow,
      clearLayer: this.clearLayer,
      togglePen: this.togglePen,
      penLabel: s.pen ? this.props.t("Paint with pencil only: on") : this.props.t("Paint with pencil only: off"),
      save: this.save,
      saveNew: this.saveNew,
      size: s.erase ? s.eraseSize : s.size,
      setSize: this.setSize,
      sizeThumb: {
        position: "absolute",
        top: "10px",
        left: `calc(${((s.erase ? s.eraseSize : s.size) - 1) / 299} * (100% - 52px))`,
        width: "52px",
        height: "27px",
        boxSizing: "border-box",
        border: "2px solid #fff",
        borderRadius: "14px",
        background: "#26304a",
        fontWeight: 700,
        fontSize: "15px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      },
      chip: fill(s, s.opacity),
      prevChip: fill(s.prev, s.prev.a),
      usePrev: this.usePrev,
      hue: s.h,
      sat: Math.round(s.s * 100),
      hueDown: this.hueDown,
      hueMove: this.hueMove,
      hueKey: this.hueKey,
      svDown: this.svDown,
      svMove: this.svMove,
      svKey: this.svKey,
      hueDot: { ...ring, left: 126 + Math.cos(an) * 120 + "px", top: 126 + Math.sin(an) * 120 + "px" },
      svStyle: {
        position: "relative",
        width: "286px",
        height: "280px",
        touchAction: "none",
        cursor: "crosshair",
        background: `linear-gradient(0deg, #000, transparent), linear-gradient(90deg, #fff, hsl(${s.h} 100% 50%))`,
      },
      svDot: { ...ring, left: `calc(${s.s * 100}% - 14px)`, top: `calc(${(1 - s.v) * 100}% - 14px)` },
      opacity: s.opacity,
      setOp: this.setOp,
      alphaFill: { display: "block", width: "100%", height: "100%", background: `linear-gradient(90deg, rgba(${c},0), rgb(${c}))` },
      alphaDot: { ...ring, top: "8px", left: `calc(${(s.opacity - 5) / 95} * (100% - 28px))` },
      wells: s.wells.map((w, i) => {
        const well = {
          position: "relative",
          height: "44px",
          padding: 0,
          border: 0,
          borderRadius: "7px",
          color: "#6d737d",
          fontSize: "24px",
          fontWeight: 700,
          lineHeight: 1,
          boxShadow: "inset 0 0 0 1px rgba(30,36,50,.3), inset 0 2px 3px rgba(30,36,50,.22)",
        };
        const put = () => {
          const W = [...this.state.wells],
            z = this.state;
          W[i] = { h: z.h, s: z.s, v: z.v };
          this.setState({ wells: W });
        };
        if (s.wipe)
          return {
            plus: "",
            label: w ? this.props.t("Remove colour {n}", { n: i + 1 }) : this.props.t("Empty place"),
            shake: !!w,
            delay: `${-((i * 37) % 100) / 400}s`,
            tap: () => {
              if (!w) return;
              const W = [...this.state.wells];
              W[i] = null;
              this.setState({ wells: W, wipe: W.some(Boolean) });
            },
            hold: undefined,
            free: undefined,
            style: { ...well, background: w ? `rgb(${hex(w)})` : "#e9eaec", cursor: w ? "pointer" : "default" },
          };
        return {
          plus: w ? "" : "+",
          label: w ? this.props.t("Colour {n}, hold to replace", { n: i + 1 }) : this.props.t("Keep the current colour here"),
          shake: false,
          delay: "",
          tap: () => {
            if (this.held) {
              this.held = false;
              return;
            }
            if (w) this.setState({ h: w.h, s: w.s, v: w.v });
            else put();
          },
          hold: () => {
            this.held = false;
            clearTimeout(this.ht);
            if (w)
              this.ht = setTimeout(() => {
                this.held = true;
                put();
              }, 550);
          },
          free: () => clearTimeout(this.ht),
          style: { ...well, background: w ? `rgb(${hex(w)})` : "#e9eaec" },
        };
      }),
      wipe: s.wipe,
      tWipe: this.tWipe,
      anyWell: s.wells.some(Boolean),
      strokes: this.B.map((name, i) => ({
        name: this.props.t(name),
        on: i === (s.erase ? s.eraseBrush : s.brush) ? "true" : "false",
        pick: () => this.setState({ [s.erase ? "eraseBrush" : "brush"]: i, panel: "" }),
        style: {
          padding: 0,
          border: 0,
          borderRadius: "7px",
          overflow: "hidden",
          background: i === (s.erase ? s.eraseBrush : s.brush) ? "#fff" : "#eceded",
          color: "#20242c",
          fontWeight: 600,
          textAlign: "center",
          boxShadow: i === (s.erase ? s.eraseBrush : s.brush) ? "0 0 0 4px #2f6fe0" : "inset 0 0 0 1px #c9ccd1",
        },
      })),
      addLayer: this.addLayer,
      dropLayer: this.dropLayer,
      raise: this.raise,
      lower: this.lower,
      canDrop: !this.cur().photo,
      layers: [...s.L].reverse().map((l) => {
        const set = (o) => {
            this.touch();
            this.setState({ L: this.state.L.map((q) => (q.id === l.id ? { ...q, ...o } : q)) });
          },
          on = l.id === s.active;
        return {
          id: l.id,
          name: l.name,
          on: on ? "true" : "false",
          pick: () => this.setState({ active: l.id }),
          toggleEye: () => set({ eye: !l.eye }),
          toggleLock: () => {
            if (l.photo && l.lock) this.say("You can now paint and erase on the photo. The original in Dropbox never changes.", 5000);
            set({ lock: !l.lock });
          },
          eyeLabel: l.eye ? this.props.t("Hide layer") : this.props.t("Show layer"),
          lockLabel: l.lock ? this.props.t("Unlock layer") : this.props.t("Lock layer"),
          eyeOp: l.eye ? "1" : ".4",
          lockOp: l.lock ? "1" : ".4",
          lockPath: l.lock ? "M8 11V7a4 4 0 0 1 8 0v4" : "M8 11V7a4 4 0 0 1 7.6-1.6",
          style: {
            display: "flex",
            alignItems: "center",
            padding: "3px 2px 3px 7px",
            borderRadius: "7px",
            background: on ? "#2f6fe0" : "#e3e5e8",
            color: on ? "#fff" : "#20242c",
          },
        };
      }),
    };
  }
  render() {
    const v = this.renderVals(),
      t = this.props.t,
      pill = (main: boolean): any => ({
        minHeight: "44px",
        padding: "0 20px",
        borderRadius: "22px",
        border: "2px solid #fff",
        background: main ? "#fff" : "rgba(12,18,32,.55)",
        color: main ? "#20242c" : "#fff",
        font: "inherit",
        fontWeight: 700,
        boxShadow: "0 2px 10px rgba(0,0,0,.45)",
      }),
      flat = (can: boolean): any => ({
        minHeight: "48px",
        padding: "0",
        border: "0",
        borderRadius: "7px",
        background: "#e3e5e8",
        color: "#20242c",
        fontWeight: "600",
        textAlign: "center",
        opacity: can ? 1 : 0.4,
      }),
      round: any = {
        width: "44px",
        height: "44px",
        border: "0",
        borderRadius: "22px",
        padding: "0",
        background: "transparent",
        color: "#fff",
        fontSize: "24px",
        fontWeight: 700,
        lineHeight: 1,
      };
    return (
      <div
        ref={v.setRoot}
        onClick={this.clicked}
        style={{
          position: "fixed",
          inset: "0",
          overflow: "hidden",
          background: "#3a4048",
          font: "400 16px/1.4 'Familjen Grotesk Variable', sans-serif",
          color: "#fff",
          userSelect: "none",
        }}
      >
        <div
          data-stage="1"
          onPointerDown={v.down}
          onPointerMove={v.move}
          onPointerUp={v.up}
          onPointerCancel={v.up}
          onPointerLeave={this.hover}
          style={{ position: "absolute", inset: "0", overflow: "hidden", touchAction: "none", cursor: v.moving && !v.picking ? "move" : "crosshair" }}
        >
          <canvas data-cv="1" style={{ position: "absolute", left: "0", top: "0", transformOrigin: "0 0", boxShadow: "0 0 0 1px #14181a" }} />
          <svg
            data-tf="1"
            aria-hidden="true"
            style={{ position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none", overflow: "visible" }}
          />
          <span
            data-ring="1"
            aria-hidden="true"
            style={{
              position: "absolute",
              left: "0",
              top: "0",
              display: "none",
              boxSizing: "border-box",
              borderRadius: "50%",
              border: "1.5px solid #fff",
              boxShadow: "0 0 0 1px rgba(0,0,0,.7), inset 0 0 0 1px rgba(0,0,0,.35)",
              pointerEvents: "none",
            }}
          />
        </div>
        <div
          role="group"
          aria-label={t("Zoom")}
          style={{
            position: "absolute",
            left: "12px",
            top: "74px",
            display: "flex",
            alignItems: "center",
            borderRadius: "22px",
            background: "rgba(12,18,32,.6)",
          }}
        >
          <button onClick={this.zoomOut} aria-label={t("Zoom out")} style={round}>
            −
          </button>
          <button
            onClick={v.fitNow}
            title={t("Fit the picture to the screen")}
            aria-label={t("{n}%, fit the picture to the screen", { n: v.zoomPct })}
            style={{ ...round, width: "56px", fontSize: "16px" }}
          >
            {v.zoomPct}%
          </button>
          <button onClick={this.zoomIn} aria-label={t("Zoom in")} style={round}>
            +
          </button>
        </div>
        {v.moving && !this.state.panel && (
          <div
            style={{
              position: "absolute",
              left: "50%",
              bottom: "calc(var(--bar) + 16px)",
              transform: "translateX(-50%)",
              display: "flex",
              gap: "8px",
              zIndex: 2,
            }}
          >
            <button onClick={v.tfReset} style={pill(false)}>
              {t("Reset")}
            </button>
            <button onClick={v.tfDone} style={pill(true)}>
              {t("Done")}
            </button>
          </div>
        )}
        <header
          style={{
            position: "absolute",
            left: "0",
            right: "0",
            top: "0",
            height: "64px",
            boxSizing: "border-box",
            padding: "0 12px",
            background: "linear-gradient(rgba(12,18,32,.72), rgba(12,18,32,.4))",
            display: "grid",
            gridTemplateColumns: "1fr minmax(0, auto) 1fr",
            alignItems: "center",
          }}
        >
          <button
            onClick={v.leave}
            style={{
              border: "0",
              background: "transparent",
              justifySelf: "start",
              position: "relative",
              minHeight: "44px",
              display: "flex",
              alignItems: "center",
              padding: "0 14px 0 26px",
              color: "#fff",
              fontWeight: "700",
              textDecoration: "none",
            }}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 92 36"
              preserveAspectRatio="none"
              style={{ position: "absolute", left: "0", top: "4px", width: "100%", height: "36px" }}
            >
              <path
                d="M15 2H86a4 4 0 0 1 4 4V30a4 4 0 0 1-4 4H15L2 18Z"
                fill="rgba(12,18,32,.35)"
                stroke="#fff"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <span style={{ position: "relative" }}>{t("Back")}</span>
          </button>
          <h1
            style={{
              margin: "0",
              fontSize: "clamp(15px, 2.4vw, 21px)",
              fontWeight: "700",
              minWidth: "0",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              textShadow: "0 1px 2px rgba(0,0,0,.7)",
            }}
          >
            {v.title}
          </h1>
          <div style={{ justifySelf: "end", display: "flex", gap: "4px" }}>
            <button
              onClick={v.oAdd}
              aria-label={t("Add a photo as a new layer")}
              aria-expanded={v.addOpen}
              style={{
                width: "48px",
                height: "48px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "0",
                border: "0",
                borderRadius: "9px",
                background: v.addOpen ? "rgba(255,255,255,.18)" : "transparent",
                color: "#fff",
                cursor: "pointer",
              }}
            >
              <svg
                aria-hidden="true"
                width="28"
                height="28"
                viewBox="0 0 28 28"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
              >
                <path d="M3 5h22v18H3Z" />
                <path d="M6 20l6-7 4 4 3-3 4 6Z" fill="currentColor" strokeWidth="1" />
                <circle cx="19" cy="10" r="1.6" fill="currentColor" />
              </svg>
            </button>
            <input id="addimg" type="file" accept="image/*" onChange={v.addPhoto} style={{ position: "absolute", width: "1px", height: "1px", opacity: "0" }} />
            <button
              onClick={v.oShare}
              aria-label={t("Save and share")}
              style={{
                width: "48px",
                height: "48px",
                flexShrink: "0",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: "0",
                border: "0",
                borderRadius: "9px",
                background: "transparent",
                color: "#fff",
              }}
            >
              <svg
                aria-hidden="true"
                width="28"
                height="28"
                viewBox="0 0 28 28"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
              >
                <path d="M11 8H4v16h18v-7" />
                <path d="M10 17c0-6 4-9 10-9M17 3l7 5-7 5Z" />
              </svg>
            </button>
          </div>
        </header>
        <footer
          className="studio-bar"
          style={{
            position: "absolute",
            left: "0",
            right: "0",
            bottom: "0",
            boxSizing: "border-box",
            padding: "0 12px",
            background: "linear-gradient(rgba(12,18,32,.4), rgba(12,18,32,.78))",
            display: "flex",
            alignItems: "center",
            gap: "6px",
          }}
        >
          <button
            onClick={v.oColor}
            aria-label={t("Colour")}
            style={{
              width: "64px",
              height: "44px",
              flexShrink: "0",
              padding: "0",
              border: "2px solid #fff",
              borderRadius: "7px",
              overflow: "hidden",
              background: "repeating-conic-gradient(#c9ccd1 0 25%, #fff 0 50%) 0 0 / 12px 12px",
            }}
          >
            <span style={v.chip} />
          </button>
          <div className="studio-gap" style={{ width: "26px" }} />
          <button onClick={v.tBrush} aria-label={t("Brush")} aria-pressed={v.brushOn} style={v.brushBox}>
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
            >
              <path d="M24 3C18 6 13 12 11 16l3 3c4-3 9-9 10-16Z" fill="currentColor" strokeWidth="1" />
              <path d="M10 17c-4 0-3 5-7 6c4 3 11 1 10-3Z" fill="currentColor" strokeWidth="1" />
            </svg>
          </button>
          <button onClick={v.tErase} aria-label={t("Eraser")} aria-expanded={v.pErase} aria-pressed={v.eraseOn} style={v.eraseBox}>
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
            >
              <path d="M4 18L16 5l8 5L13 23H7Z" fill="currentColor" strokeWidth="1.5" />
              <path d="M9 12.500l8 5.500" stroke="#26304a" strokeWidth="1.800" />
            </svg>
          </button>
          <button
            onClick={v.tMove}
            aria-label={t("Move, resize and turn the layer")}
            title={t("Move, resize and turn the layer")}
            aria-pressed={v.moveOn}
            style={v.moveBox}
          >
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
            >
              <path d="M6 8h14v14H6Z" strokeDasharray="3 3" />
              <rect x="3.500" y="5.500" width="5" height="5" fill="currentColor" strokeWidth="1" />
              <rect x="17.500" y="19.500" width="5" height="5" fill="currentColor" strokeWidth="1" />
              <path d="M17 4.500a6 6 0 0 1 7 6" />
              <path d="M24 7l0 3.800-3.600-.8" />
            </svg>
          </button>
          <div className="studio-gap" style={{ width: "18px" }} />
          <button
            onClick={v.oStroke}
            aria-label={t("Choose one of 12 brush strokes")}
            style={{
              width: "48px",
              height: "48px",
              flexShrink: "0",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0",
              border: "0",
              borderRadius: "9px",
              background: "transparent",
              color: "#fff",
            }}
          >
            <svg
              aria-hidden="true"
              width="32"
              height="32"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
            >
              <path d="M2 23C6 19 9 9 12 8s-2 11 1 11S18 7 20 7s-1 6 1 6 3-4 5-7" strokeWidth="3" />
            </svg>
          </button>
          <div className="studio-size" style={{ position: "relative", flex: "1", height: "48px", margin: "0 14px" }}>
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "0",
                right: "0",
                top: "19px",
                height: "8px",
                border: "1.500px solid #fff",
                borderRadius: "6px",
                background: "rgba(12,18,32,.35)",
              }}
            />
            <span aria-hidden="true" style={v.sizeThumb}>
              {v.size}
            </span>
            <input
              id="sz"
              aria-label={v.erasing ? t("Eraser size") : t("Brush size")}
              type="range"
              min="1"
              max="300"
              value={v.size}
              onChange={v.setSize}
              style={{ position: "absolute", inset: "0", width: "100%", height: "48px", margin: "0", opacity: "0", cursor: "pointer" }}
            />
          </div>
          <button
            onClick={v.undo}
            aria-label={t("Undo")}
            style={{
              width: "48px",
              height: "48px",
              flexShrink: "0",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0",
              border: "0",
              borderRadius: "9px",
              background: "transparent",
              color: "#fff",
              opacity: v.undoOp,
            }}
          >
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
            >
              <path d="M9 4L4 9l6 4M4 9h12c8 0 8 7 1 7h-5c-5 0-5 7 1 7h6" />
            </svg>
          </button>
          <button
            onClick={v.redo}
            aria-label={t("Redo")}
            style={{
              width: "48px",
              height: "48px",
              flexShrink: "0",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0",
              border: "0",
              borderRadius: "9px",
              background: "transparent",
              color: "#fff",
              opacity: v.redoOp,
            }}
          >
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
            >
              <path d="M19 4l5 5-6 4M24 9H12c-8 0-8 7-1 7h5c5 0 5 7-1 7H9" />
            </svg>
          </button>
          <button
            onClick={v.oGear}
            aria-label={t("Studio settings")}
            style={{
              width: "48px",
              height: "48px",
              flexShrink: "0",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "0",
              border: "0",
              borderRadius: "9px",
              background: "transparent",
              color: "#fff",
            }}
          >
            <svg
              aria-hidden="true"
              width="28"
              height="28"
              viewBox="0 0 28 28"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 1px 1px rgba(0,0,0,.6))" }}
            >
              <circle cx="14" cy="14" r="6.500" strokeWidth="5" />
              <path
                d="M14 2.500v4M14 21.500v4M2.500 14h4M21.500 14h4M5.900 5.900l2.800 2.800M19.300 19.300l2.800 2.800M5.900 22.100l2.800-2.800M19.300 8.700l2.800-2.800"
                strokeWidth="4"
                strokeLinecap="butt"
              />
            </svg>
          </button>
          <button
            onClick={v.oLayers}
            aria-label={t("Layers")}
            style={{
              position: "relative",
              width: "48px",
              height: "48px",
              flexShrink: "0",
              padding: "0",
              border: "0",
              background: "transparent",
              color: "#fff",
            }}
          >
            <span
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "7px",
                top: "8px",
                width: "26px",
                height: "27px",
                border: "2px solid #fff",
                borderRadius: "6px",
                boxSizing: "border-box",
              }}
            />
            <span
              style={{
                position: "absolute",
                left: "13px",
                top: "14px",
                width: "28px",
                height: "28px",
                border: "2px solid #fff",
                borderRadius: "6px",
                boxSizing: "border-box",
                background: "#26304a",
                fontWeight: "700",
                fontSize: "15px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {v.layerCount}
            </span>
          </button>
        </footer>
        {v.pColor && (
          <>
            <section
              className="studio-pop"
              aria-label={t("Colour")}
              style={{
                position: "absolute",
                left: "12px",
                bottom: "calc(var(--bar) + 16px)",
                width: "640px",
                background: "#f6f6f4",
                color: "#20242c",
                border: "6px solid #1b2440",
                borderRadius: "10px",
                boxShadow: "0 10px 30px rgba(0,0,0,.5)",
                padding: "18px",
                boxSizing: "border-box",
              }}
            >
              <span
                aria-hidden="true"
                className="studio-tip"
                style={{
                  position: "absolute",
                  left: "16px",
                  bottom: "-23px",
                  width: "38px",
                  height: "18px",
                  background: "#1b2440",
                  clipPath: "polygon(0 0, 100% 0, 50% 100%)",
                }}
              />
              <div style={{ position: "relative", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "24px" }}>
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={t("Hue")}
                  aria-valuemin={0}
                  aria-valuemax={359}
                  aria-valuenow={v.hue}
                  onKeyDown={v.hueKey}
                  onPointerDown={v.hueDown}
                  onPointerMove={v.hueMove}
                  style={{
                    position: "relative",
                    width: "280px",
                    height: "280px",
                    flexShrink: "0",
                    borderRadius: "50%",
                    touchAction: "none",
                    cursor: "pointer",
                    background: "conic-gradient(from 90deg, #f00, #f0f, #00f, #0ff, #0f0, #ff0, #f00)",
                  }}
                >
                  <span aria-hidden="true" style={{ position: "absolute", inset: "40px", borderRadius: "50%", background: "#f6f6f4" }} />
                  <span aria-hidden="true" style={v.hueDot} />
                  <button
                    onClick={this.tPick}
                    onPointerDown={v.stop}
                    onKeyDown={v.stop}
                    aria-label={t("Take a colour from the painting")}
                    title={t("Take a colour from the painting")}
                    style={{
                      position: "absolute",
                      left: "-6px",
                      top: "-6px",
                      width: "46px",
                      height: "46px",
                      padding: "0",
                      display: "grid",
                      placeItems: "center",
                      border: "0",
                      borderRadius: "50%",
                      background: "#1b2440",
                      color: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12.500 8.500L4 17v3h3l8.500-8.500" />
                      <path d="M11 7l6 6M14 8l3.500-3.500a2 2 0 0 1 3 3L17 11Z" fill="currentColor" />
                    </svg>
                  </button>
                  <button
                    onClick={v.usePrev}
                    onPointerDown={v.stop}
                    aria-label={t("Back to the previous colour")}
                    style={{
                      position: "absolute",
                      left: "72px",
                      top: "74px",
                      width: "68px",
                      height: "68px",
                      borderRadius: "50%",
                      padding: "0",
                      border: "0",
                      overflow: "hidden",
                      background: "repeating-conic-gradient(#c9ccd1 0 25%, #fff 0 50%) 0 0 / 12px 12px",
                    }}
                  >
                    <span style={v.prevChip} />
                  </button>
                  <span
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      left: "106px",
                      top: "106px",
                      width: "100px",
                      height: "100px",
                      borderRadius: "50%",
                      border: "4px solid #f6f6f4",
                      boxSizing: "border-box",
                      overflow: "hidden",
                      background: "repeating-conic-gradient(#c9ccd1 0 25%, #fff 0 50%) 0 0 / 12px 12px",
                    }}
                  >
                    <span style={v.chip} />
                  </span>
                </div>
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label={t("Shade")}
                  aria-valuenow={v.sat}
                  onKeyDown={v.svKey}
                  onPointerDown={v.svDown}
                  onPointerMove={v.svMove}
                  style={v.svStyle}
                >
                  <span style={v.svDot} />
                </div>
              </div>
              <div style={{ position: "relative", height: "44px", margin: "12px 0 10px" }}>
                <span
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: "0",
                    right: "0",
                    top: "13px",
                    height: "18px",
                    borderRadius: "9px",
                    overflow: "hidden",
                    background: "repeating-conic-gradient(#c9ccd1 0 25%, #fff 0 50%) 0 0 / 12px 12px",
                    boxShadow: "inset 0 0 0 1px #8b909a",
                  }}
                >
                  <span style={v.alphaFill} />
                </span>
                <span aria-hidden="true" style={v.alphaDot} />
                <input
                  id="op"
                  aria-label={t("How opaque the paint is")}
                  type="range"
                  min="5"
                  max="100"
                  value={v.opacity}
                  onChange={v.setOp}
                  style={{ position: "absolute", inset: "0", width: "100%", height: "44px", margin: "0", opacity: "0", cursor: "pointer" }}
                />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div style={{ flex: "1", minWidth: "0", display: "grid", gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gap: "6px" }}>
                  {v.wells.map((w, i) => (
                    <Fragment key={i}>
                      <button
                        aria-label={w.label}
                        onClick={w.tap}
                        onPointerDown={w.hold}
                        onPointerUp={w.free}
                        onPointerLeave={w.free}
                        className={w.shake ? "studio-shake" : undefined}
                        style={{ ...w.style, animationDelay: w.delay }}
                      >
                        {w.plus}
                        {w.shake && <span aria-hidden="true" className="studio-x" />}
                      </button>
                    </Fragment>
                  ))}
                </div>
                <button
                  onClick={v.tWipe}
                  disabled={!v.anyWell && !v.wipe}
                  aria-pressed={v.wipe}
                  aria-label={v.wipe ? t("Stop removing colours") : t("Remove stored colours")}
                  title={v.wipe ? t("Stop removing colours") : t("Remove stored colours")}
                  style={{
                    flex: "0 0 44px",
                    width: "44px",
                    height: "44px",
                    padding: "0",
                    borderRadius: "50%",
                    border: "3px solid #d62a1e",
                    background: v.wipe ? "#d62a1e" : "#fff",
                    color: v.wipe ? "#fff" : "#d62a1e",
                    opacity: !v.anyWell && !v.wipe ? 0.35 : 1,
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
                    <path d="M3 3l12 12M15 3L3 15" />
                  </svg>
                </button>
              </div>
            </section>
          </>
        )}
        {v.pErase && (
          <section
            className="studio-pop"
            aria-label={t("Eraser")}
            style={{
              position: "absolute",
              left: "12px",
              bottom: "calc(var(--bar) + 16px)",
              width: "360px",
              background: "#f6f6f4",
              color: "#20242c",
              border: "6px solid #1b2440",
              borderRadius: "10px",
              boxShadow: "0 10px 30px rgba(0,0,0,.5)",
              padding: "14px 18px",
              boxSizing: "border-box",
            }}
          >
            <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "10px", fontWeight: "600" }}>
              {t("Strength")}
              <input
                type="range"
                min="5"
                max="100"
                value={v.eraseOpacity}
                onChange={this.setEraseOp}
                style={{ flex: "1", minWidth: "0", height: "44px", margin: "0", padding: "0", accentColor: "#2f6fe0" }}
              />
              <span style={{ width: "48px", textAlign: "right" }}>{v.eraseOpacity}%</span>
            </label>
            <p style={{ margin: "4px 0 0" }}>{t("The squiggle in the bar chooses the shape of the eraser: {name}.", { name: v.eraseName })}</p>
          </section>
        )}
        {v.pStroke && (
          <>
            <section
              className="studio-pop"
              aria-label={t("Brush strokes")}
              style={{
                position: "absolute",
                left: "12px",
                bottom: "calc(var(--bar) + 16px)",
                width: "700px",
                background: "#f6f6f4",
                color: "#20242c",
                border: "6px solid #1b2440",
                borderRadius: "10px",
                boxShadow: "0 10px 30px rgba(0,0,0,.5)",
                padding: "18px",
                boxSizing: "border-box",
              }}
            >
              <span
                aria-hidden="true"
                className="studio-tip"
                style={{
                  position: "absolute",
                  left: "238px",
                  bottom: "-23px",
                  width: "38px",
                  height: "18px",
                  background: "#1b2440",
                  clipPath: "polygon(0 0, 100% 0, 50% 100%)",
                }}
              />
              <div style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
                {v.strokes.map((b, i) => (
                  <Fragment key={i}>
                    <button onClick={b.pick} aria-pressed={b.on} style={b.style}>
                      <canvas data-demo={i} aria-hidden="true" width="400" height="140" style={{ width: "100%", height: "auto", display: "block" }} />
                      <span style={{ display: "block", padding: "0 10px 8px" }}>{b.name}</span>
                    </button>
                  </Fragment>
                ))}
              </div>
            </section>
          </>
        )}
        {v.pLayers && (
          <>
            <section
              className="studio-pop"
              aria-label={t("Layers")}
              style={{
                position: "absolute",
                right: "12px",
                bottom: "calc(var(--bar) + 16px)",
                width: "330px",
                background: "#f6f6f4",
                color: "#20242c",
                border: "6px solid #1b2440",
                borderRadius: "10px",
                boxShadow: "0 10px 30px rgba(0,0,0,.5)",
                padding: "18px",
                boxSizing: "border-box",
              }}
            >
              <span
                aria-hidden="true"
                className="studio-tip"
                style={{
                  position: "absolute",
                  right: "14px",
                  bottom: "-23px",
                  width: "38px",
                  height: "18px",
                  background: "#1b2440",
                  clipPath: "polygon(0 0, 100% 0, 50% 100%)",
                }}
              />
              <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: "7px" }}>
                <div style={{ display: "flex", alignItems: "center" }}>
                  <h2 style={{ margin: "0", fontSize: "18px", flex: "1" }}>{t("Layers")}</h2>
                  <button
                    onClick={v.addLayer}
                    aria-label={t("Add layer")}
                    style={{
                      width: "48px",
                      height: "44px",
                      border: "0",
                      borderRadius: "7px",
                      background: "#1b2440",
                      color: "#fff",
                      fontSize: "24px",
                      lineHeight: "1",
                    }}
                  >
                    {"+"}
                  </button>
                </div>
                {v.layers.map((l, i) => (
                  <Fragment key={i}>
                    <div style={l.style}>
                      <button
                        onClick={l.pick}
                        aria-pressed={l.on}
                        style={{
                          flex: "1",
                          minWidth: "0",
                          minHeight: "54px",
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          border: "0",
                          background: "transparent",
                          color: "inherit",
                          textAlign: "left",
                          padding: "0",
                          fontWeight: "600",
                        }}
                      >
                        <canvas
                          data-thumb={l.id}
                          aria-hidden="true"
                          width="64"
                          height="48"
                          style={{ width: "64px", height: "48px", borderRadius: "4px", background: "#fff", flexShrink: "0" }}
                        />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</span>
                      </button>
                      <button
                        onClick={l.toggleEye}
                        aria-label={l.eyeLabel}
                        style={{ width: "44px", height: "44px", border: "0", background: "transparent", color: "inherit", opacity: l.eyeOp, padding: "0" }}
                      >
                        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                          <path d="M2 12c4-7 16-7 20 0c-4 7-16 7-20 0Z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </button>
                      <button
                        onClick={l.toggleLock}
                        aria-label={l.lockLabel}
                        style={{ width: "44px", height: "44px", border: "0", background: "transparent", color: "inherit", opacity: l.lockOp, padding: "0" }}
                      >
                        <svg
                          aria-hidden="true"
                          width="24"
                          height="24"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinejoin="round"
                        >
                          <path d="M5 11h14v10H5Z" />
                          <path d={l.lockPath} />
                        </svg>
                      </button>
                    </div>
                  </Fragment>
                ))}
                <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "10px", minHeight: "44px", fontWeight: "600" }}>
                  {t("Opacity")}
                  <input
                    aria-label={t("Opacity of this layer")}
                    type="range"
                    min="0"
                    max="100"
                    value={v.layerOp}
                    onChange={this.setLayerOp}
                    onPointerUp={this.layerOpDone}
                    onKeyUp={this.layerOpDone}
                    style={{ flex: "1", minWidth: "0", height: "44px", margin: "0", padding: "0", accentColor: "#2f6fe0" }}
                  />
                  <span style={{ width: "44px", textAlign: "right" }}>{v.layerOp}%</span>
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "7px" }}>
                  <button onClick={v.raise} disabled={!v.canRaise} style={flat(v.canRaise)}>
                    {t("Up")}
                  </button>
                  <button onClick={v.lower} disabled={!v.canLower} style={flat(v.canLower)}>
                    {t("Down")}
                  </button>
                  <button onClick={this.copyLayer} style={flat(true)}>
                    {t("Duplicate")}
                  </button>
                  <button onClick={this.mergeLayer} disabled={!v.canLower} style={flat(v.canLower)}>
                    {t("Merge down")}
                  </button>
                  {v.canDrop && (
                    <button onClick={v.dropLayer} style={{ ...flat(true), gridColumn: "1 / -1", color: "#a8200e" }}>
                      {t("Delete")}
                    </button>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
        {v.pGear && (
          <>
            <section
              className="studio-pop"
              aria-label={t("Studio settings")}
              style={{
                position: "absolute",
                right: "12px",
                bottom: "calc(var(--bar) + 16px)",
                width: "330px",
                background: "#f6f6f4",
                color: "#20242c",
                border: "6px solid #1b2440",
                borderRadius: "10px",
                boxShadow: "0 10px 30px rgba(0,0,0,.5)",
                padding: "18px",
                boxSizing: "border-box",
              }}
            >
              <span
                aria-hidden="true"
                className="studio-tip"
                style={{
                  position: "absolute",
                  right: "68px",
                  bottom: "-23px",
                  width: "38px",
                  height: "18px",
                  background: "#1b2440",
                  clipPath: "polygon(0 0, 100% 0, 50% 100%)",
                }}
              />
              <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: "7px" }}>
                <button
                  onClick={v.fitNow}
                  style={{
                    minHeight: "48px",
                    width: "100%",
                    padding: "0 14px",
                    border: "0",
                    borderRadius: "7px",
                    background: "#e3e5e8",
                    color: "#20242c",
                    fontWeight: "600",
                    textAlign: "left",
                  }}
                >
                  {t("Fit the picture to the screen")}
                </button>
                <button
                  onClick={v.clearLayer}
                  style={{
                    minHeight: "48px",
                    width: "100%",
                    padding: "0 14px",
                    border: "0",
                    borderRadius: "7px",
                    background: "#e3e5e8",
                    color: "#20242c",
                    fontWeight: "600",
                    textAlign: "left",
                  }}
                >
                  {t("Clear this layer")}
                </button>
                <button
                  onClick={v.togglePen}
                  style={{
                    minHeight: "48px",
                    width: "100%",
                    padding: "0 14px",
                    border: "0",
                    borderRadius: "7px",
                    background: "#e3e5e8",
                    color: "#20242c",
                    fontWeight: "600",
                    textAlign: "left",
                  }}
                >
                  {v.penLabel}
                </button>
                <p style={{ margin: "6px 4px 0" }}>{t("With the pencil setting on, a finger moves the picture instead of painting.")}</p>
              </div>
            </section>
          </>
        )}
        {v.pShare && (
          <>
            <section
              className="studio-pop"
              aria-label={t("Save")}
              style={{
                position: "absolute",
                right: "12px",
                top: "76px",
                width: "330px",
                background: "#f6f6f4",
                color: "#20242c",
                border: "6px solid #1b2440",
                borderRadius: "10px",
                boxShadow: "0 10px 30px rgba(0,0,0,.5)",
                padding: "18px",
                boxSizing: "border-box",
              }}
            >
              <span
                aria-hidden="true"
                className="studio-tip"
                style={{
                  position: "absolute",
                  right: "14px",
                  top: "-23px",
                  width: "38px",
                  height: "18px",
                  background: "#1b2440",
                  clipPath: "polygon(50% 0, 100% 100%, 0 100%)",
                }}
              />
              <div style={{ position: "relative", display: "flex", flexDirection: "column", gap: "7px" }}>
                {v.room && (
                  <>
                    <button
                      onClick={v.save}
                      style={{
                        minHeight: "48px",
                        width: "100%",
                        padding: "0 14px",
                        border: "0",
                        borderRadius: "7px",
                        fontWeight: "600",
                        textAlign: "left",
                        background: "#1b2440",
                        color: "#fff",
                      }}
                    >
                      {t("Show this version in Loodsloper")}
                    </button>
                  </>
                )}
                <button
                  onClick={v.saveNew}
                  style={{
                    minHeight: "48px",
                    width: "100%",
                    padding: "0 14px",
                    border: "0",
                    borderRadius: "7px",
                    fontWeight: "600",
                    textAlign: "left",
                    background: "#e3e5e8",
                    color: "#20242c",
                  }}
                >
                  {t("Save as a new photo")}
                </button>
                <p style={{ margin: "6px 4px 0" }}>{t("The original photo is never changed.")}</p>
              </div>
            </section>
          </>
        )}
        {v.addOpen && (
          <div
            role="menu"
            aria-label={t("Add a photo as a new layer")}
            onPointerDown={this.stop}
            style={{
              position: "absolute",
              top: "60px",
              right: "60px",
              zIndex: 5,
              display: "flex",
              flexDirection: "column",
              gap: "4px",
              padding: "8px",
              borderRadius: "12px",
              background: "#1b2440",
              boxShadow: "0 8px 30px rgba(0,0,0,.5)",
            }}
          >
            {this.props.library && (
              <button role="menuitem" onClick={this.oLibrary} style={{ ...pill(false), border: "0", boxShadow: "none", textAlign: "left" }}>
                {t("From Dropbox")}
              </button>
            )}
            <label
              role="menuitem"
              htmlFor="addimg"
              onClick={() => this.setState({ panel: "" })}
              style={{ ...pill(false), border: "0", boxShadow: "none", display: "flex", alignItems: "center", cursor: "pointer" }}
            >
              {t("From this device")}
            </label>
          </div>
        )}
        {this.state.library && this.props.library && (
          <div
            onPointerDown={(e) => e.target === e.currentTarget && this.xLibrary()}
            style={{ position: "absolute", inset: "0", zIndex: 6, background: "rgba(20,24,30,.6)", display: "grid", placeItems: "center", padding: "20px" }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("Add a photo from Dropbox")}
              style={{
                width: "min(820px, 100%)",
                maxHeight: "calc(100dvh - 40px)",
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "14px",
                background: "#fff",
                color: "#14181a",
                borderRadius: "16px",
                padding: "20px",
                boxShadow: "0 10px 40px rgba(0,0,0,.4)",
                userSelect: "text",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <h2 style={{ flex: "1", margin: "0", font: "400 30px/1.1 'Caveat Brush', cursive" }}>{t("Add a photo from Dropbox")}</h2>
                <button
                  onClick={this.xLibrary}
                  aria-label={t("Close")}
                  style={{ width: "44px", height: "44px", border: "0", borderRadius: "50%", background: "#e8ecec", fontSize: "24px", lineHeight: "1" }}
                >
                  ×
                </button>
              </div>
              {this.props.library(this.fromLibrary)}
            </div>
          </div>
        )}
        {this.state.resume && (
          <div style={{ position: "absolute", inset: "0", background: "rgba(20,24,30,.6)", display: "grid", placeItems: "center", padding: "20px" }}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("Go on painting?")}
              style={{
                maxWidth: "420px",
                background: "#fff",
                color: "#14181a",
                borderRadius: "16px",
                padding: "24px",
                boxShadow: "0 10px 40px rgba(0,0,0,.4)",
              }}
            >
              <h2 style={{ margin: "0 0 8px", font: "400 32px/1.1 'Caveat Brush', cursive" }}>{t("Go on painting?")}</h2>
              <p style={{ margin: "0 0 18px" }}>
                {t("This device still has a painting on this photo from {when}, that is not in Dropbox yet.", {
                  when: new Date(this.state.resume.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
                })}
              </p>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button onClick={this.goOn} style={{ ...pill(true), border: "0", background: "#155a7a", color: "#fff" }}>
                  {t("Keep painting")}
                </button>
                <button onClick={this.fresh} style={{ ...pill(true), border: "2px solid #14181a", boxShadow: "none" }}>
                  {t("Start again")}
                </button>
              </div>
            </div>
          </div>
        )}
        {v.note && (
          <>
            <div
              role="status"
              style={{
                position: "absolute",
                left: "50%",
                top: "126px",
                transform: "translateX(-50%)",
                background: "#1b2440",
                color: "#fff",
                borderRadius: "8px",
                padding: "12px 20px",
                fontWeight: "600",
                width: "max-content",
                maxWidth: "min(640px, calc(100% - 24px))",
                boxSizing: "border-box",
                pointerEvents: "none",
              }}
            >
              {v.note}
            </div>
          </>
        )}
      </div>
    );
  }
}

/** the smallest reach holding both */
function join(a: Box4 | null | undefined, b: Box4): Box4 {
  return a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b;
}
