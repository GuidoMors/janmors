// Pictures from /img/ that fail, for example while the database or Dropbox is briefly away, are tried again:
// later and later, and at once when the page comes back into view or the internet returns.
// When one loads after all, a "picture-back" event says so, for the galleries that draw pictures themselves.
const WAIT = [2, 5, 10, 20, 30, 60, 300]; // seconds; the last one repeats
const tries = new WeakMap<HTMLImageElement, number>();
const waiting = new Map<HTMLImageElement, number>();
/** the address without the mark of an earlier try; the signature (k) stays, because the server refuses a picture without it */
function base(src: string) {
  const u = new URL(src, location.href);
  u.searchParams.delete("try");
  return u;
}
const ours = (m: EventTarget | null): m is HTMLImageElement => m instanceof HTMLImageElement && new URL(m.src, location.href).pathname.startsWith("/img/");

function again(m: HTMLImageElement) {
  clearTimeout(waiting.get(m));
  waiting.delete(m);
  // a new address, so no browser keeps answering with the old failure
  if (!m.isConnected) return;
  const u = base(m.src);
  u.searchParams.set("try", String(Date.now()));
  m.src = u.pathname + u.search;
}
function failed(m: HTMLImageElement) {
  if (waiting.has(m)) return;
  const n = tries.get(m) ?? 0;
  tries.set(m, n + 1);
  waiting.set(
    m,
    // not all at the same moment: many pictures can fail together
    window.setTimeout(() => again(m), WAIT[Math.min(n, WAIT.length - 1)] * 1000 * (1 + Math.random() / 2)),
  );
}
const all = () => [...waiting.keys()].forEach(again);

export function retryPictures() {
  document.addEventListener("error", (e) => ours(e.target) && failed(e.target), true);
  document.addEventListener(
    "load",
    (e) => {
      const m = e.target;
      if (!ours(m) || !tries.has(m)) return;
      tries.delete(m);
      const from = base(m.src),
        to = new URL(m.src, location.href);
      window.dispatchEvent(new CustomEvent("picture-back", { detail: { from: from.pathname + from.search, to: to.pathname + to.search } }));
    },
    true,
  );
  window.addEventListener("online", all);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && all());
}
