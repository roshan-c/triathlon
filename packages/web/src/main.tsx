import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { isDemoMode } from "./lib/demo";
import { applyTheme, readStoredTheme } from "./lib/theme";
import "./index.css";

applyTheme(readStoredTheme());

if ("serviceWorker" in navigator && !isDemoMode()) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

const container = document.getElementById("root");

if (container !== null) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
