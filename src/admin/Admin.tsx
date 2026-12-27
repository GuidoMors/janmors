// Behind the door: logging in, the menu, and what the pages share.
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { bgOf, ownBg, photoSrc, type Photo } from "../../shared/show";
import { Thumb } from "./Thumb";
import { api, ApiError, type Folder, type User } from "../api";
import { translator, type T } from "../i18n";
import { useLang } from "../loodsloper/Loodsloper";
import { go, usePlace } from "../router";
import { sendWaiting } from "../studio/keep";
import Accounts from "./Accounts";
import { onFiled } from "./filing";
import Galleries from "./Galleries";
import { library, shapeOf, type Changed } from "./library";
import Paint from "./Paint";
import Photos from "./Photos";
import Rooms from "./Rooms";
import Settings from "./Settings";
import { UsedUp } from "./UsedUp";

const Canvas = lazy(() => import("../studio/Canvas"));
export { Canvas };

interface Shared {
  t: T;
  me: User;
  isAdmin: boolean;
  setMe: (u: User | null) => void;
  photos: Photo[];
  folders: Folder[];
  /** asks Dropbox what changed, and shows the list again */
  refresh: () => Promise<void>;
  /** changes the list here at once, before Dropbox has done it, so moving feels instant */
  adjust: (change: (list: { photos: Photo[]; folders: Folder[] }) => { photos: Photo[]; folders: Folder[] }) => void;
  /** 'loading' until the first list is there */
  state: "loading" | "ready" | "no-dropbox";
  /** runs something and shows its error, if any; true when it went well */
  attempt: (what: () => Promise<unknown>, done?: string) => Promise<boolean>;
  say: (note: string) => void;
}
const Context = createContext<Shared>(null!);
export const useAdmin = () => useContext(Context);

export function Link({ to, className, children, ...rest }: { to: string; className?: string; children: ReactNode; "aria-current"?: "page" }) {
  return (
    <a
      href={to}
      className={className}
      {...rest}
      onClick={(e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}

/** signs the photos in the list (shared/sign.ts); comes with logging in */
let signKey = "";

export default function Admin() {
  const [lang] = useLang(),
    [me, setMe] = useState<User | null | undefined>();
  const { path } = usePlace();
  useEffect(() => {
    api.me().then(
      (r) => {
        signKey = r.key ?? "";
        setMe(r.user);
      },
      () => setMe(null),
    );
  }, []);
  useEffect(() => {
    if (me && !path.startsWith("/admin")) go("/admin/photos", null, true);
  }, [me, path]);
  useEffect(() => {
    document.documentElement.lang = me?.lang ?? lang;
  }, [me, lang]);
  return (
    <>
      {me === undefined ? null : me ? <Inside me={me} setMe={setMe} /> : <Login t={translator(lang)} onUser={setMe} />}
      <UsedUp t={translator(me?.lang ?? lang)} />
    </>
  );
}

function Login({ t, onUser }: { t: T; onUser: (u: User) => void }) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [note, setNote] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = "Jan Mors";
  }, []);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.login(email, password);
      signKey = r.key;
      onUser(r.user);
    } catch (x) {
      setNote(t(x instanceof Error ? x.message : ""));
      setBusy(false);
    }
  };
  return (
    <main className="login">
      <form onSubmit={send}>
        <h1>{t("Behind the door")}</h1>
        <p>{t("For the people who hang the paintings.")}</p>
        <label>
          {t("Email")}
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t("Password")}
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <p role="alert" className="login-note">
          {note}
        </p>
        <button className="b blue" disabled={busy}>
          {t("Log in")}
        </button>
        <Link to="/">{t("Back to Loodsloper")}</Link>
      </form>
    </main>
  );
}

const PAGES = [
  { path: "/admin/photos", name: "Photos", page: Photos },
  { path: "/admin/galleries", name: "Galleries", page: Galleries },
  { path: "/admin/loodsloper", name: "Loodsloper", page: Rooms },
  { path: "/admin/paint", name: "Paint studio", page: Paint },
  { path: "/admin/accounts", name: "Accounts", page: Accounts, admin: true },
  { path: "/admin/settings", name: "Settings", page: Settings },
];

function Inside({ me, setMe }: { me: User; setMe: (u: User | null) => void }) {
  const t = translator(me.lang),
    isAdmin = me.role === "admin",
    { path, query } = usePlace();
  const [list, setList] = useState<{ photos: Photo[]; folders: Folder[] }>({ photos: [], folders: [] });
  const [state, setState] = useState<Shared["state"]>("loading"),
    [note, setNote] = useState("");

  const say = useCallback((text: string) => setNote(text), []);
  useEffect(() => {
    if (!note) return;
    const n = setTimeout(() => setNote(""), 6000);
    return () => clearTimeout(n);
  }, [note]);
  const attempt = useCallback(
    async (what: () => Promise<unknown>, done = "") => {
      try {
        await what();
        if (done) say(done);
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setMe(null);
        say(t(e instanceof Error ? e.message : "Something went wrong. Try again."));
        return false;
      }
    },
    [t, say, setMe],
  );

  // the list of photos lives on this device (library.ts); this asks Dropbox what changed, which is nearly always little or nothing
  const account = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    await attempt(async () => {
      if (account.current === null) {
        const d = await api.dropbox();
        if (!d.connected) return setState("no-dropbox");
        account.current = d.account ?? "";
        await library.start(account.current, signKey);
        setList(library.list());
      }
      setState("ready");
      const c = await library.sync(() => setList(library.list()));
      if (c.any) setList(library.list());
      if (c.gone.size || c.renewed.size) healing = healing.then(() => heal(c));
    });
  }, [attempt]);
  useEffect(() => {
    void refresh();
  }, []);
  // photos that moved to a gallery's folder, perhaps started before this page was opened
  useEffect(
    () =>
      onFiled(({ moved: n, error }) => {
        setList(library.list());
        void attempt(
          async () => {
            if (error) throw error;
          },
          n ? t(n === 1 ? "1 photo moved." : "{n} photos moved.", { n }) : t("All photos are already in the folder of this gallery."),
        );
      }),
    [attempt, t],
  );
  // paintings saved without internet wait on this device; they go as soon as there is a connection
  useEffect(() => {
    const go = () =>
      void sendWaiting(async (o) => {
        try {
          const { photo } = await api.savePainting(o.title, o.picture);
          if (o.room) await api.paintRoom(o.room, photo.id);
        } catch (e) {
          // offline, logged out or Dropbox busy: try again later; anything else will not get better
          if (!(e instanceof ApiError) || e.status === 0 || e.status === 401 || e.status >= 500) throw e;
          say(t("A painting that waited on this device could not be saved: {why}", { why: t(e.message) }));
        }
      }).then((n) => {
        if (!n) return;
        say(t(n === 1 ? "A painting that waited on this device is now in Dropbox." : "{n} paintings that waited on this device are now in Dropbox.", { n }));
        void refresh();
      });
    go();
    addEventListener("online", go);
    return () => removeEventListener("online", go);
  }, []);
  useEffect(() => {
    setNote("");
  }, [path]);

  const shared = useMemo<Shared>(
    () => ({ t, me, isAdmin, setMe, ...list, refresh, adjust: setList, state, attempt, say }),
    [t, me, isAdmin, setMe, list, refresh, state, attempt, say],
  );
  const pages = PAGES.filter((p) => isAdmin || !p.admin),
    here = pages.find((p) => p.path === path) ?? pages[0],
    Page = here.page;
  useEffect(() => {
    document.title = `${t(here.name)}, Jan Mors`;
  }, [here, t]);
  // the painting table fills the screen
  if (here.page === Paint && (query.has("photo") || query.has("room")))
    return (
      <Context value={shared}>
        <Suspense fallback={null}>
          <Paint />
        </Suspense>
      </Context>
    );
  return (
    <Context value={shared}>
      <div className="admin">
        <nav aria-label={t("Menu")}>
          <div className="admin-name">jan mors</div>
          {pages.map((p) => (
            <Link key={p.path} to={p.path} aria-current={p === here ? "page" : undefined}>
              {t(p.name)}
            </Link>
          ))}
          <div className="admin-foot">
            <span>{state === "no-dropbox" ? t("Dropbox not connected") : ""}</span>
            <Link to="/">{t("Open Loodsloper")}</Link>
            <button
              onClick={() =>
                void attempt(async () => {
                  await api.logout();
                  setMe(null);
                  go("/login");
                })
              }
            >
              {t("Log out")}
            </button>
          </div>
        </nav>
        <main>
          <Page />
        </main>
        <div role="status" className={note ? "toast on" : "toast"}>
          {note}
        </div>
      </div>
    </Context>
  );
}

let healing: Promise<void> = Promise.resolve();
/** Resolves when the saved galleries are up to date with the last refresh; their versions may have changed */
export const healed = () => healing;
/**
 * Galleries and painted rooms keep the version and name of their photos. When a photo changes or goes in Dropbox,
 * the device that notices brings them up to date, so visitors see the photo as it is now, and nothing that is gone.
 */
async function heal(c: Changed) {
  try {
    const { galleries } = await api.galleries();
    for (const g of galleries) {
      let touched = false;
      const works = await Promise.all(
        g.works.map(async (w) => {
          if (c.gone.has(w.photo)) {
            touched ||= !w.gone;
            return { ...w, gone: true };
          }
          const n = c.renewed.get(w.photo);
          if (!n || (n.rev === w.rev && n.title === w.name)) return w;
          touched = true;
          return { ...w, rev: n.rev, name: n.title, ar: await shapeOf(photoSrc(n, "s")), gone: undefined };
        }),
      );
      const own = ownBg(g.bg),
        n = own && c.renewed.get(own.id),
        bg = own && c.gone.has(own.id) ? "drawn" : n && n.rev !== own.rev ? bgOf(n) : g.bg;
      if (touched || bg !== g.bg) await api.saveGallery({ ...g, works, bg }).catch(() => {});
    }
    const r = await api.rooms();
    for (const [key, p] of Object.entries(r.painted)) {
      const n = c.renewed.get(p.photo);
      if (c.gone.has(p.photo) && p.show) await api.showRoom(key, false).catch(() => {});
      else if (n && n.rev !== p.rev) await api.paintRoom(key, p.photo).catch(() => {});
    }
  } catch {
    // no connection: the next device that notices does it
  }
}

/** A red question with a yes and a no */
export function Sure({ question, yes, no, onYes, onNo }: { question: string; yes: string; no: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="sure">
      <p>{question}</p>
      <button className="b red" onClick={onYes}>
        {yes}
      </button>
      <button className="b line" onClick={onNo}>
        {no}
      </button>
    </div>
  );
}

/** Small photos to choose from, with a folder choice and a search box. Photos in `chosen` have a border and cannot be picked again. */
export function PhotoPicker({ label, chosen, onPick }: { label: (title: string) => string; chosen?: Set<string>; onPick: (p: Photo) => void }) {
  const { t, photos, folders, state } = useAdmin(),
    [folder, setFolder] = useState("*"),
    [find, setFind] = useState(""),
    [max, setMax] = useState(60);
  const words = find.trim().toLowerCase(),
    list = photos.filter((p) => (folder === "*" || p.folder === folder) && (!words || p.title.toLowerCase().includes(words)));
  return (
    <div className="picker">
      <div className="row">
        <select aria-label={t("Folder")} value={folder} onChange={(e) => setFolder(e.target.value)}>
          <option value="*">{t("All photos")}</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.path.slice(1)}
            </option>
          ))}
        </select>
        <input type="search" aria-label={t("Search")} placeholder={t("Search")} value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      {!list.length && <p>{state === "loading" ? t("One moment…") : t("No photos found.")}</p>}
      <div className="picker-grid">
        {list.slice(0, max).map((p) => (
          <button
            key={p.id}
            aria-label={label(p.title)}
            title={p.title}
            aria-pressed={chosen?.has(p.id)}
            onClick={() => {
              if (!chosen?.has(p.id)) onPick(p);
            }}
          >
            <Thumb src={photoSrc(p, "s")} />
          </button>
        ))}
      </div>
      {list.length > max && (
        <button className="b line" onClick={() => setMax(max + 120)}>
          {t("Show more")}
        </button>
      )}
    </div>
  );
}
