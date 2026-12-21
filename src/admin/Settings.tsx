// Your own name and language; for admins also their password and Dropbox.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { Lang } from "../i18n";
import { usePlace } from "../router";
import { Sure, useAdmin } from "./Admin";

export default function Settings() {
  const { t, me, setMe, isAdmin, attempt, refresh, say } = useAdmin(),
    { query } = usePlace();
  const [name, setName] = useState(me.name),
    [old, setOld] = useState(""),
    [next, setNext] = useState(""),
    [ask, setAsk] = useState(false);
  const [drop, setDrop] = useState<Awaited<ReturnType<typeof api.dropbox>> | null>(null);
  useEffect(() => {
    void attempt(async () => setDrop(await api.dropbox()));
    if (query.get("dropbox") === "no") say(t("Connecting Dropbox did not work. Try again."));
  }, []);
  const lang = (l: Lang) => void attempt(async () => setMe((await api.saveMe({ lang: l })).user));
  const saveName = (e: FormEvent) => {
    e.preventDefault();
    void attempt(async () => setMe((await api.saveMe({ name })).user), t("Saved"));
  };
  const savePassword = (e: FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      await api.myPassword(old, next);
      setOld("");
      setNext("");
    }, t("Your password is changed."));
  };

  return (
    <>
      <h1>{t("Settings for {name}", { name: me.name })}</h1>
      <section>
        <h2>{t("Language")}</h2>
        <p>{t("Applies to everything behind the scenes. Only you see this choice.")}</p>
        <div role="group" aria-label={t("Language")} className="langs">
          <button lang="nl" aria-pressed={me.lang === "nl"} onClick={() => lang("nl")}>
            Nederlands
          </button>
          <button lang="en" aria-pressed={me.lang === "en"} onClick={() => lang("en")}>
            English
          </button>
        </div>
      </section>
      <div className="cols even">
        <form className="narrow" onSubmit={saveName}>
          <h2>{t("About you")}</h2>
          <label>
            {t("Name")}
            <input required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div>
            <strong>{t("Email")}</strong>
            <br />
            {me.email}
            <br />
            <small>{t("You log in with this.")}</small>
          </div>
          <button className="b red" disabled={name.trim() === me.name}>
            {t("Save")}
          </button>
        </form>
        {isAdmin ? (
          <form className="narrow" onSubmit={savePassword}>
            <h2>{t("Change password")}</h2>
            <input type="text" autoComplete="username" value={me.email} readOnly hidden />
            <label>
              {t("Current password")}
              <input required type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} />
            </label>
            <label>
              {t("New password")}
              <input
                required
                type="password"
                autoComplete="new-password"
                minLength={10}
                placeholder={t("At least 10 characters")}
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            </label>
            <button className="b red">{t("Change password")}</button>
          </form>
        ) : (
          <section className="narrow">
            <h2>{t("Password")}</h2>
            <p>{t("Only an admin can change passwords. Ask an admin if you need a new one.")}</p>
          </section>
        )}
      </div>
      {isAdmin && drop && (
        <section>
          <h2>Dropbox</h2>
          {!drop.ready ? (
            <p>{t("The Dropbox key and secret are not set in Cloudflare yet.")}</p>
          ) : drop.connected ? (
            <>
              <p>{t("Connected to the Dropbox of {name}. The website reads photos from it and adds new ones.", { name: drop.account ?? "" })}</p>
              {ask ? (
                <Sure
                  question={t("Disconnect Dropbox? Visitors then see no photos until you connect it again.")}
                  yes={t("Disconnect")}
                  no={t("Keep")}
                  onNo={() => setAsk(false)}
                  onYes={() =>
                    void attempt(async () => {
                      await api.disconnect();
                      setDrop(await api.dropbox());
                      setAsk(false);
                      await refresh();
                    })
                  }
                />
              ) : (
                <button className="b line" onClick={() => setAsk(true)}>
                  {t("Disconnect")}
                </button>
              )}
            </>
          ) : (
            <>
              <p>{t("Connect Dropbox to choose and upload photos.")}</p>
              <a className="b red" href="/api/dropbox/connect">
                {t("Connect Dropbox")}
              </a>
            </>
          )}
          {!drop.connected && (
            <p>
              <small>
                {t("Redirect address for the Dropbox app:")} <code>{drop.callback}</code>
              </small>
            </p>
          )}
        </section>
      )}
    </>
  );
}
