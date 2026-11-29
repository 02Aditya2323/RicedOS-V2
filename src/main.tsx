import React from "react";
import ReactDOM from "react-dom/client";

import { LocalAuthGate } from "./components/LocalAuthGate";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./index.css";
import "./styles/shell.css";

// Cache the content-addressed Debian files so later boots and file opens are local.
if ("serviceWorker" in navigator && import.meta.env.PROD)
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((error) => console.warn("Offline cache unavailable", error));
if (import.meta.env.DEV) void import("./LinuxRuntime").then(({ LinuxRuntime }) => {
  (window as unknown as { rice: unknown }).rice = LinuxRuntime.getInstance();
});
ReactDOM.createRoot(document.getElementById("root")!).render(<LocalAuthGate />);
