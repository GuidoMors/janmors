// Keeps paintings on this device, in IndexedDB: the painting you are working on, so a reload or a lost connection
// loses nothing, and finished paintings that could not be sent yet, until Dropbox has them. Nothing goes to the server.

export interface DraftLayer {
  id: number;
  name: string;
  lock: boolean;
  eye: boolean;
  /** how opaque the layer is, in percent; 100 when not given */
  op?: number;
  photo?: boolean;
  /** the pixels, as PNG; none for the photo layer while it is still the photo itself */
  png?: Blob;
}
export interface Draft {
  /** "photo:<id>" or "room:<view>" */
  key: string;
  title: string;
  W: number;
  H: number;
  layers: DraftLayer[];
  active: number;
  nid: number;
  /** brush, size, colour and the stored colours */
  tools: Record<string, unknown>;
  at: number;
}
export interface Outgoing {
  n?: number;
  key: string;
  title: string;
  picture: Blob;
  /** a Loodsloper view whose version this becomes, or "" for a new photo only */
  room: string;
  at: number;
}

let db: Promise<IDBDatabase> | null = null;
function open() {
  db ??= new Promise((ok, no) => {
    const r = indexedDB.open("janmors-studio", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("drafts", { keyPath: "key" });
      r.result.createObjectStore("outbox", { keyPath: "n", autoIncrement: true });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => {
      db = null;
      no(r.error);
    };
  });
  return db;
}
async function run<T>(store: "drafts" | "outbox", mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await open();
  return new Promise<T>((ok, no) => {
    const tx = d.transaction(store, mode),
      r = f(tx.objectStore(store));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () => no(tx.error ?? r.error);
  });
}

export const getDraft = (key: string) => run<Draft | undefined>("drafts", "readonly", (s) => s.get(key)).catch(() => undefined);
export const putDraft = (d: Draft) => run("drafts", "readwrite", (s) => s.put(d));
export const dropDraft = (key: string) => run("drafts", "readwrite", (s) => s.delete(key)).catch(() => {});

export const queue = (o: Outgoing) => run("outbox", "readwrite", (s) => s.add(o));
export const waiting = () => run<Outgoing[]>("outbox", "readonly", (s) => s.getAll()).catch(() => [] as Outgoing[]);
const sent = (n: number) => run("outbox", "readwrite", (s) => s.delete(n));

/** asks the browser once not to clear what is kept here by itself */
let asked = false;
export function holdOn() {
  if (asked) return;
  asked = true;
  void navigator.storage?.persist?.().catch(() => {});
}

/** sends what waits, oldest first; stops at the first that fails, to try again later. Returns how many went. */
let busy = false;
export async function sendWaiting(send: (o: Outgoing) => Promise<void>) {
  if (busy || !navigator.onLine) return 0;
  busy = true;
  let n = 0;
  try {
    for (const o of (await waiting()).sort((a, b) => a.at - b.at)) {
      await send(o);
      await sent(o.n!);
      n++;
    }
  } catch {
    /* still offline, or Dropbox did not answer: it stays and goes next time */
  } finally {
    busy = false;
  }
  return n;
}
