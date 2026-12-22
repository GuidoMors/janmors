// Choosing many photos at once by dragging a box over them, with a mouse or a finger.
// A finger has to start sideways, so sliding up and down still scrolls the page.

export interface Sweep {
  /** the ids that end up chosen, from the ones chosen at the start and the ones inside the box */
  choose: (inside: Set<string>) => void;
  /** the box on the screen, or null when it is gone */
  box: (r: { left: number; top: number; width: number; height: number } | null) => void;
}

/** call from pointerdown on the grid; tiles carry data-id. Returns a function that says whether a click came from a drag. */
export function startSweep(e: PointerEvent, grid: HTMLElement, s: Sweep) {
  const x0 = e.clientX,
    y0 = e.clientY + scrollY,
    touch = e.pointerType !== "mouse";
  let on = false,
    gone = false,
    x = e.clientX,
    y = e.clientY,
    raf = 0;
  const update = () => {
    const top = Math.min(y0, y + scrollY),
      bottom = Math.max(y0, y + scrollY),
      left = Math.min(x0, x),
      right = Math.max(x0, x);
    s.box({ left, top: top - scrollY, width: right - left, height: bottom - top });
    const inside = new Set<string>();
    grid.querySelectorAll<HTMLElement>("[data-id]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.right >= left && r.left <= right && r.bottom + scrollY >= top && r.top + scrollY <= bottom) inside.add(el.dataset.id!);
    });
    s.choose(inside);
  };
  // near the top or bottom of the screen the page scrolls along
  const roll = () => {
    raf = requestAnimationFrame(roll);
    const edge = 70,
      d = y < edge ? -(edge - y) / 4 : y > innerHeight - edge ? (y - innerHeight + edge) / 4 : 0;
    if (d) {
      scrollBy(0, d);
      update();
    }
  };
  const move = (m: PointerEvent) => {
    if (m.pointerId !== e.pointerId || gone) return;
    x = m.clientX;
    y = m.clientY;
    if (!on) {
      const dx = Math.abs(x - x0),
        dy = Math.abs(y + scrollY - y0);
      if (Math.max(dx, dy) < 8) return;
      // a finger that goes up or down scrolls instead
      if (touch && dy > dx) return stop();
      on = true;
      roll();
    }
    m.preventDefault();
    update();
  };
  const stop = () => {
    gone = true;
    cancelAnimationFrame(raf);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", stop);
    removeEventListener("pointercancel", stop);
    s.box(null);
  };
  addEventListener("pointermove", move, { passive: false });
  addEventListener("pointerup", stop);
  addEventListener("pointercancel", stop);
  return () => on;
}
