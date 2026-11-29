import { safeLocalStorageGet } from "../idbMedia";
import type { NetworkConfig } from "../runtime/machine";

const KEY = "ricedos_network_v2";
export type NetworkSettings = NetworkConfig;
export const DEFAULT_NETWORK: NetworkSettings = { mode: "off", relayUrl: "", corsProxy: "" };

function validate(settings: NetworkSettings): NetworkSettings {
  const mode = settings.mode === "fetch" || settings.mode === "wisp" ? settings.mode : "off";
  const relayUrl = settings.relayUrl.trim();
  const corsProxy = settings.corsProxy.trim();
  if (mode === "wisp") {
    const url = new URL(relayUrl);
    if (url.protocol !== "wss:" && !(url.protocol === "ws:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
      throw new Error("Use a wss:// Wisp relay URL (ws:// only on localhost).");
  }
  if (corsProxy) {
    const url = new URL(corsProxy);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
      throw new Error("Use an HTTPS CORS proxy URL (HTTP only on localhost).");
  }
  return { mode, relayUrl: mode === "wisp" ? relayUrl : relayUrl, corsProxy };
}
export const readNetworkSettings = (): NetworkSettings => {
  try {
    const value = JSON.parse(safeLocalStorageGet(KEY) || "{}");
    return validate({ ...DEFAULT_NETWORK, ...value });
  } catch { return DEFAULT_NETWORK; }
};
export function saveNetworkSettings(settings: NetworkSettings) {
  localStorage.setItem(KEY, JSON.stringify(validate(settings)));
}
