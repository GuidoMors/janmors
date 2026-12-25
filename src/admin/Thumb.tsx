import { useEffect, useRef, useState } from "react";

// Lists show hundreds of small pictures, and Dropbox makes each new one while we wait. Asking for all of them at once is too
// much for it, so only a few load at a time, and only the ones in or near view.
const AT_ONCE = 6;
let loading = 0;
const queue = new Set<() => void>();
function next() {
  for (const start of queue) {
    if (loading >= AT_ONCE) return;
    queue.delete(start);
    loading++;
    start();
  }
}

export function Thumb({ src, draggable }: { src: string; draggable?: boolean }) {
  const el = useRef<HTMLImageElement>(null),
    done = useRef(() => {}),
    [go, setGo] = useState(false);
  useEffect(() => {
    let busy = false,
      timer = 0;
    const start = () => {
      busy = true;
      seen.disconnect();
      timer = window.setTimeout(done.current, 15_000); // a picture that hangs does not hold up the others
      setGo(true);
    };
    done.current = () => {
      if (!busy) return;
      busy = false;
      clearTimeout(timer);
      loading--;
      next();
    };
    const seen = new IntersectionObserver(
      (all) => {
        if (all[all.length - 1].isIntersecting) queue.add(start);
        else queue.delete(start);
        next();
      },
      { rootMargin: "300px" },
    );
    seen.observe(el.current!);
    return () => {
      seen.disconnect();
      queue.delete(start);
      done.current();
    };
  }, []);
  // one that fails gives its place to the next; retry.ts tries it again later
  return <img ref={el} alt="" draggable={draggable} src={go ? src : undefined} onLoad={() => done.current()} onError={() => done.current()} />;
}
