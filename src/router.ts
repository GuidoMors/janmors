// A very small router on top of the browser history.
import { useSyncExternalStore } from "react";

const EVENT = "place";
const subscribe = (f: () => void) => {
  addEventListener("popstate", f);
  addEventListener(EVENT, f);
  return () => {
    removeEventListener("popstate", f);
    removeEventListener(EVENT, f);
  };
};
let place = read();
function read() {
  return { path: location.pathname, query: new URLSearchParams(location.search), state: history.state as Record<string, any> | null };
}
const current = () => {
  if (place.path !== location.pathname || place.query.toString() !== new URLSearchParams(location.search).toString() || place.state !== history.state)
    place = read();
  return place;
};
export const usePlace = () => useSyncExternalStore(subscribe, current);

/** Set by a page with unsaved work: returns true when it is fine to leave. */
export const guard: { ask: (() => boolean) | null } = { ask: null };

export function go(to: string, state: unknown = null, replace = false) {
  if (guard.ask && !guard.ask()) return;
  history[replace ? "replaceState" : "pushState"](state, "", to);
  dispatchEvent(new Event(EVENT));
}
