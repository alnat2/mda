import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { ErrorBoundary } from "./components/error-boundary";
import "./index.css";
import { cleanupLegacyPwa } from "./lib/pwa-cleanup";

// TODO: Remove cleanupLegacyPwa() and public/sw.js once legacy PWA clients have rotated across deployments.
void cleanupLegacyPwa();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
