// While something is dragged over a list that scrolls, holding it near the top or the bottom scrolls the list.
// Browsers only do this themselves right at the edge of the window, which the folder list does not reach.

const EDGE = 70, // px from the edge where scrolling starts
  FAST = 18; // px a frame, right at the edge

/** Gives an onDragOver for a scrolling element; where it does not scroll itself (a phone), the page scrolls. */
export function edgeScroller() {
  let speed = 0,
    el: HTMLElement | null = null,
    frame = 0,
    quiet = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(quiet);
    frame = 0;
    speed = 0;
  };
  const step = () => {
    if (!speed || !el) return stop();
    if (el.scrollHeight > el.clientHeight + 1) el.scrollTop += speed;
    else window.scrollBy(0, speed);
    frame = requestAnimationFrame(step);
  };
  return (e: { clientY: number; currentTarget: EventTarget }) => {
    el = e.currentTarget as HTMLElement;
    const own = el.scrollHeight > el.clientHeight + 1,
      r = el.getBoundingClientRect(),
      top = own ? Math.max(r.top, 0) : 0,
      bottom = own ? Math.min(r.bottom, innerHeight) : innerHeight,
      y = e.clientY;
    speed = y < top + EDGE ? -FAST * Math.min(1, (top + EDGE - y) / EDGE) : y > bottom - EDGE ? FAST * Math.min(1, (y - bottom + EDGE) / EDGE) : 0;
    // dragover keeps coming while the pointer is over the list; when it stops (dropped, or gone elsewhere) so does the scrolling
    clearTimeout(quiet);
    quiet = window.setTimeout(stop, 200);
    if (speed && !frame) frame = requestAnimationFrame(step);
  };
}
