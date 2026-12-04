import { safeLocalStorageGet } from "../idbMedia";
import type { NetworkConfig } from "../runtime/machine";

const KEY = "ricedos_network_v2";
export type NetworkSettings = NetworkConfig;
/** By default Linux uses the relay built into the RicedOS server, when there is one. */
export const DEFAULT_NETWORK: NetworkSettings = { mode: "auto", relayUrl: "", corsProxy: "" };

const local = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

function validate(settings: Omit<NetworkSettings, "mode"> & { mode: string }): NetworkSettings {
  // "wisp" was the name of the relay mode before the built-in relay existed.
  const requested = settings.mode === "wisp" ? "relay" : settings.mode;
  const mode = (["auto", "relay", "fetch", "off"] as const).find((m) => m === requested) ?? "auto";
  const relayUrl = settings.relayUrl.trim();
  const corsProxy = settings.corsProxy.trim();
  if (mode === "relay") {
    const url = new URL(relayUrl);
    const secure = url.protocol === "wss:" || url.protocol === "wisps:";
    const plain = url.protocol === "ws:" || url.protocol === "wisp:";
    if (!secure && !(plain && local(url.hostname)))
      throw new Error("Use a wss:// relay URL (ws:// only on localhost).");
  }
  if (corsProxy) {
    const url = new URL(corsProxy);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local(url.hostname)))
      throw new Error("Use an HTTPS CORS proxy URL (HTTP only on localhost).");
  }
  return { mode, relayUrl, corsProxy };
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
