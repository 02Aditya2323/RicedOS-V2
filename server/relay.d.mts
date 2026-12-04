import type { IncomingMessage, ServerResponse, Server } from "node:http";
import type { Duplex } from "node:stream";

export const RELAY_PATH: string;
export const INFO_PATH: string;
export function isPrivateAddress(address: string): boolean;
export interface RelayOptions { allowPrivate?: boolean; allowedHosts?: string[]; log?: (line: string) => void }
export interface Relay {
  stats: { sessions: number; streams: number; bytesUp: number; bytesDown: number };
  allowPrivate: boolean;
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  middleware(req: IncomingMessage, res: ServerResponse, next: () => void): void;
  close(): void;
}
export function createRelay(options?: RelayOptions): Relay;
export function attachRelay(server: Server, options?: RelayOptions): Relay;
