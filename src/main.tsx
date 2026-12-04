import React from "react";
import ReactDOM from "react-dom/client";

import { LocalAuthGate } from "./components/LocalAuthGate";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";
import "./styles/shell.css";
import "./styles/compat.css";

// The service worker caches the content-addressed Debian files and serves previews of
// web servers running in Linux (/__guest/<port>/), so it runs in development too.
if ("serviceWorker" in navigator)
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => console.warn("Service worker unavailable", error));
if (import.meta.env.DEV) void import("./LinuxRuntime").then(({ LinuxRuntime }) => {
  (window as unknown as { rice: unknown }).rice = LinuxRuntime.getInstance();
});
ReactDOM.createRoot(document.getElementById("root")!).render(<LocalAuthGate />);
