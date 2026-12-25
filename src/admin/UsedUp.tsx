import { useEffect, useState } from "react";
import type { T } from "../i18n";

/** A red box in the corner once Cloudflare's free database limit for today is used up (api.ts hears it from the server) */
export function UsedUp({ t }: { t: T }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const show = () => setOn(true);
    addEventListener("database-used-up", show);
    return () => removeEventListener("database-used-up", show);
  }, []);
  // reading may still work when writing does not, so an answer that went well says nothing: it stays until the limit starts again, at midnight UTC
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setOn(false), 86_400_000 - (Date.now() % 86_400_000));
    return () => clearTimeout(timer);
  }, [on]);
  return (
    <div role="alert" className="used-up">
      {on && (
        <div>
          <p>{t("The database is used up for today. Continue tomorrow.")}</p>
          <button aria-label={t("Close")} onClick={() => setOn(false)}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
