import React from "react";
import ReactDOM from "react-dom/client";

import App from "./App";
import "./index.css";
import { V86Runtime } from './V86Runtime';
import { RiseFS } from './RiseFS';

// A stable development console handle, also used by the real-browser smoke test.
declare global {
  interface Window { rise: { runtime: V86Runtime; fs: RiseFS } }
}
if (import.meta.env.DEV) window.rise = { runtime: V86Runtime.getInstance(), fs: RiseFS.getInstance() };

ReactDOM.createRoot(
  document.getElementById("root")!
).render(<App />);
