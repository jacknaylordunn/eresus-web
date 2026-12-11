import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { IS_BETA } from "./lib/releaseChannel";
import { initTelemetry } from "./lib/telemetry";

// Tester builds install as "eResus Beta", with their own name and colour, and report errors and timings.
if (IS_BETA) {
  document.title = "eResus Beta";
  document.querySelector('link[rel="manifest"]')?.setAttribute("href", "/manifest-beta.json");
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", "eResus Beta");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#7C3AED");
  initTelemetry();
}

createRoot(document.getElementById("root")!).render(<App />);

// Register service worker for offline support (only in production / standalone PWA)
if ("serviceWorker" in navigator) {
  const isInIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const isPreviewHost =
    window.location.hostname.includes("id-preview--") ||
    window.location.hostname.includes("lovableproject.com");

  if (!isPreviewHost && !isInIframe) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => console.log("SW registered:", reg.scope))
        .catch((err) => console.warn("SW registration failed:", err));
    });
  } else {
    // Unregister any stale SWs in preview/iframe
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    });
  }
}
