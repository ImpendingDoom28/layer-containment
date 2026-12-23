import React from "react";
import ReactDOM from "react-dom/client";
import { i18n } from "./core/i18n/i18n";
import "./styles/index.css";
import { App } from "./App";
import { registerServiceWorker } from "./core/pwa/registerServiceWorker";
import { runUpdateCheck } from "./core/pwa/updateCheck";
import { useUpdateStore } from "./core/pwa/useUpdateStore";
import { AppRouter } from "./core/router";
// Import order matters: the save store migrates the legacy progress keys into
// the save file at module load, and it must run before the settings store
// hydrates (the migration copies the legacy difficulty out of `-settings-v1`).
import "./core/stores/useSaveStore";
import { useSettingsStore } from "./core/stores/useSettingsStore";

// AppRouter picks BrowserRouter (http) or HashRouter (file://) by protocol.
const Game = () => {
  return (
    <React.StrictMode>
      <AppRouter>
        <App />
      </AppRouter>
    </React.StrictMode>
  );
};

// The store hydrates from localStorage; apply the saved language before the first render.
void i18n.changeLanguage(useSettingsStore.getState().language);

// The desktop smoke flow's boot step waits for this marker.
const rootElement = document.getElementById("root")!;
rootElement.dataset["testid"] = "smoke-ready";
ReactDOM.createRoot(rootElement).render(<Game />);

// Cache the app shell for offline loads (production builds only).
registerServiceWorker();

// The SW precaches a newer deploy in the background; "update-ready" reloads into it,
// "update-failed" shows a dismissible banner. No SW (dev / non-secure origin) → no-op.
const { setUpdateStatus } = useUpdateStore.getState();
setUpdateStatus("checking");
void runUpdateCheck(import.meta.env, (result) => {
  if (result.status === "up-to-date") setUpdateStatus("idle");
  else if (result.status === "update-ready") setUpdateStatus("ready");
  else setUpdateStatus("failed");
});
