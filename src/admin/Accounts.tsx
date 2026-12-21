// Who may come behind the door. Admins only.
import { useEffect, useState, type FormEvent } from "react";
import { api, type User } from "../api";
import { Sure, useAdmin } from "./Admin";

const EMPTY = { name: "", email: "", password: "", role: "user" as User["role"] };

export default function Accounts() {
  const { t, me, attempt } = useAdmin();
  const [people, setPeople] = useState<Omit<User, "lang">[]>([]),
    [open, setOpen] = useState(""),
    [pass, setPass] = useState(""),
    [form, setForm] = useState(EMPTY);
  const load = async () => setPeople((await api.users()).users);
  useEffect(() => {
    void attempt(load);
  }, []);
  const role = (u: Omit<User, "lang">, r: User["role"]) => {
    if (u.role !== r)
      void attempt(
        async () => {
          await api.setRole(u.id, r);
          await load();
        },
        t(r === "admin" ? "{name} is now an admin." : "{name} is now a user.", { name: u.name }),
      );
  };
  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (
      await attempt(
        async () => {
          await api.makeUser(form);
          await load();
        },
        t("Account for {name} made.", { name: form.name }),
      )
    )
      setForm(EMPTY);
  };
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <h1>{t("Accounts")}</h1>
      <div className="cols">
        <section aria-label={t("People")} className="people">
          {people.map((u) => (
            <div key={u.id}>
              <div className="row">
                <div className="people-who">
                  <strong>{u.name}</strong>
                  <span>{u.email}</span>
                </div>
                <div role="group" aria-label={t("Role of {name}", { name: u.name })} className="switch">
                  <button aria-pressed={u.role === "admin"} onClick={() => role(u, "admin")}>
                    {t("Admin")}
                  </button>
                  <button aria-pressed={u.role === "user"} onClick={() => role(u, "user")}>
                    {t("User")}
                  </button>
                </div>
                <button
                  className="b line"
                  onClick={() => {
                    setOpen("p" + u.id);
                    setPass("");
                  }}
                >
                  {t("New password")}
                </button>
                {u.id === me.id ? (
                  <span>{t("This is you")}</span>
                ) : (
                  <button className="danger" onClick={() => setOpen("k" + u.id)}>
                    {t("Remove")}
                  </button>
                )}
              </div>
              {open === "p" + u.id && (
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void attempt(
                      async () => {
                        await api.setPassword(u.id, pass);
                        setOpen("");
                      },
                      t("New password set for {name}.", { name: u.name }),
                    );
                  }}
                >
                  <input
                    autoFocus
                    type="password"
                    autoComplete="new-password"
                    minLength={10}
                    required
                    aria-label={t("New password")}
                    placeholder={t("At least 10 characters")}
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                  />
                  <button className="b blue">{t("Set password")}</button>
                  <button type="button" className="b plain" onClick={() => setOpen("")}>
                    {t("Cancel")}
                  </button>
                </form>
              )}
              {open === "k" + u.id && (
                <Sure
                  question={t("Remove {name}? They are logged out at once. Their galleries stay.", { name: u.name })}
                  yes={t("Remove account")}
                  no={t("Keep")}
                  onNo={() => setOpen("")}
                  onYes={() =>
                    void attempt(
                      async () => {
                        await api.deleteUser(u.id);
                        setOpen("");
                        await load();
                      },
                      t("{name} is removed.", { name: u.name }),
                    )
                  }
                />
              )}
            </div>
          ))}
        </section>
        <form className="new-account" onSubmit={make}>
          <h2>{t("New account")}</h2>
          <label>
            {t("Name")}
            <input required maxLength={80} autoComplete="off" value={form.name} onChange={set("name")} />
          </label>
          <label>
            {t("Email")}
            <input required type="email" autoComplete="off" value={form.email} onChange={set("email")} />
          </label>
          <label>
            {t("First password")}
            <input
              required
              type="password"
              autoComplete="new-password"
              minLength={10}
              placeholder={t("At least 10 characters")}
              value={form.password}
              onChange={set("password")}
            />
          </label>
          <div role="group" aria-label={t("Kind of account")} className="cards">
            <button type="button" aria-pressed={form.role === "user"} onClick={() => setForm({ ...form, role: "user" })}>
              <strong>{t("User")}</strong>
              {t("Makes galleries with photos that are already there, places them in Loodsloper, and paints.")}
            </button>
            <button type="button" aria-pressed={form.role === "admin"} onClick={() => setForm({ ...form, role: "admin" })}>
              <strong>{t("Admin")}</strong>
              {t("Can do everything, including Dropbox, painting rooms and accounts.")}
            </button>
          </div>
          <button className="b red">{t("Make account")}</button>
        </form>
      </div>
    </>
  );
}
