import "@fontsource/caveat-brush/latin-400.css";
import "@fontsource-variable/familjen-grotesk/wght.css";
import "./styles.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import Loodsloper from "./loodsloper/Loodsloper";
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
