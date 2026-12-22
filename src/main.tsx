import "@fontsource/caveat-brush/latin-400.css";
import "@fontsource-variable/familjen-grotesk/wght.css";
import "./styles.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import Loodsloper from "./loodsloper/Loodsloper";
import { retryPictures } from "./retry";
import { usePlace } from "./router";

const Admin = lazy(() => import("./admin/Admin"));

function App() {
  const { path } = usePlace();
  if (path === "/login" || path.startsWith("/admin"))
    return (
      <Suspense fallback={null}>
        <Admin />
      </Suspense>
    );
  return <Loodsloper />;
}

// passwords must not travel over plain http; only this computer and addresses in numbers may, for testing
if (location.protocol === "http:" && !/^(localhost|[\d.]+)$/.test(location.hostname)) location.replace(location.href.replace("http:", "https:"));

retryPictures();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
