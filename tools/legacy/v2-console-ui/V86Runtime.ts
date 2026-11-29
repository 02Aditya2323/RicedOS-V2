import type { Terminal } from '@xterm/xterm';
import type { V86 } from 'v86';
import type { V86Filesystem } from './v86-filesystem';

type Emulator = V86 & { fs9p: V86Filesystem };
type Session = { terminal: Terminal; input: { dispose(): void }; onStatus?: (status: string) => void };
export type BootDiagnostics = {
  phase: 'idle' | 'loading' | 'booting' | 'ready' | 'failed';
  status: string;
  error?: string;
  timeToShellMs?: number;
  bootAssetBytes: number;
  serialTail: string;
};

export class V86Runtime {
  private static instance: V86Runtime | null = null;
  private emulator: Emulator | null = null;
  private bootPromise: Promise<void> | null = null;
  private sessions = new Map<string, Session>();
  private activeSessionId: string | null = null;
  private history = '';
  private output: number[] = [];
  private frame: number | null = null;
  private diagnostics: BootDiagnostics = { phase: 'idle', status: 'Linux idle', bootAssetBytes: 0, serialTail: '' };

  public static getInstance(): V86Runtime {
    return this.instance ??= new V86Runtime();
  }
  public isSystemReady(): boolean { return this.diagnostics.phase === 'ready'; }
  public getDiagnostics(): BootDiagnostics { return { ...this.diagnostics, serialTail: this.history.slice(-8000) }; }

  private setStatus(status: string, phase = this.diagnostics.phase) {
    this.diagnostics.status = status;
    this.diagnostics.phase = phase;
    for (const session of this.sessions.values()) session.onStatus?.(status);
  }

  public initSystem(onStatus?: (status: string) => void): Promise<void> {
    onStatus?.(this.diagnostics.status);
    if (!this.bootPromise) {
      this.bootPromise = this.boot().catch(async (reason: unknown) => {
        const error = reason instanceof Error ? reason : new Error(String(reason));
        this.diagnostics.error = error.message;
        this.setStatus(`Linux failed: ${error.message}`, 'failed');
        this.flush();
        for (const session of this.sessions.values()) session.terminal.writeln(`\r\n\x1b[31m${error.message}\x1b[0m`);
        const emulator = this.emulator;
        this.emulator = null;
        if (emulator) await emulator.destroy();
        throw error;
      });
    }
    return this.bootPromise;
  }

  private async boot(): Promise<void> {
    const started = performance.now();
    this.setStatus('Validating boot assets…', 'loading');
    if (typeof WebAssembly === 'undefined') throw new Error('This browser does not support WebAssembly.');
    // HTTP 200 can still be a GitHub HTML page. Verify bytes before v86 parses them.
    const manifestResponse = await fetch('/boot-manifest.json', { signal: AbortSignal.timeout(30_000) });
    if (!manifestResponse.ok) throw new Error('Missing boot manifest. Run npm run assets:prepare.');
    const manifest = await manifestResponse.json() as { assets: Record<string, { url: string; size: number; sha256: string }> };
    const names = ['kernel', 'bios', 'vgaBios', 'wasm', 'initrd'] as const;
    const buffers = await Promise.all(names.map(async name => {
      const asset = manifest.assets[name];
      if (!asset) throw new Error(`Boot manifest is missing ${name}.`);
      const response = await fetch(asset.url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`${asset.url}: HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), byte => byte.toString(16).padStart(2, '0')).join('');
      if (buffer.byteLength !== asset.size || hash !== asset.sha256) {
        throw new Error(`Invalid ${name} asset (${asset.url}). Run npm run assets:prepare; do not use a GitHub HTML download.`);
      }
      this.diagnostics.bootAssetBytes += buffer.byteLength;
      return buffer;
    }));
    const [kernel, bios, vgaBios, wasm, initrd] = buffers;
    const header = new DataView(kernel);
    if (kernel.byteLength < 0x208 || kernel.byteLength % 4 || header.getUint16(0x1fe, true) !== 0xaa55 || header.getUint32(0x202, true) !== 0x53726448) {
      throw new Error('Invalid Linux bzImage boot header.');
    }
    const metadataResponse = await fetch('/debian-9p/fs.json', { signal: AbortSignal.timeout(30_000) });
    if (!metadataResponse.ok) throw new Error('Debian rootfs is missing. Run npm run rootfs:prepare -- /path/to/linux.ext2.');
    const metadataText = await metadataResponse.text();
    let metadata: { version: number; fsroot: unknown[] };
    try { metadata = JSON.parse(metadataText); } catch { throw new Error('Debian fs.json is not JSON (check for an HTML fallback response).'); }
    if (metadata.version !== 3 || !Array.isArray(metadata.fsroot)) throw new Error('Unsupported Debian filesystem manifest.');
    this.diagnostics.bootAssetBytes += new TextEncoder().encode(metadataText).length;
    // Finish both dependencies before constructing v86. JS and WASM are pinned together.
    const [{ V86: V86Constructor }, module] = await Promise.all([import('v86'), WebAssembly.compile(wasm)]);
    const metadataUrl = URL.createObjectURL(new Blob([metadataText], { type: 'application/json' }));
    this.setStatus('Booting Linux and mounting Debian…', 'booting');
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (error) reject(error);
          else {
            this.diagnostics.timeToShellMs = Math.round(performance.now() - started);
            this.setStatus('Linux running', 'ready');
            resolve();
          }
        };
        const timeout = window.setTimeout(() => finish(new Error('No Debian shell after 120 seconds. See runtime.getDiagnostics().serialTail.')), 120_000);
        try {
          const emulator = this.emulator = new V86Constructor({
            wasm_fn: async imports => {
              try { return (await WebAssembly.instantiate(module, imports)).exports; }
              catch (error) { finish(error instanceof Error ? error : new Error(String(error))); throw error; }
            },
            memory_size: 256 * 1024 * 1024, vga_memory_size: 2 * 1024 * 1024,
            bios: { buffer: bios }, vga_bios: { buffer: vgaBios },
            bzimage: { buffer: kernel }, initrd: { buffer: initrd },
            filesystem: { basefs: metadataUrl, baseurl: '/debian-9p/base/' },
            cmdline: 'console=ttyS0,115200 tsc=reliable mitigations=off random.trust_cpu=on panic=0',
            disable_speaker: true, disable_keyboard: true, disable_mouse: true, autostart: false,
          }) as Emulator;
          emulator.add_listener('serial0-output-byte', byte => {
            this.receive(byte);
            if (!settled && /RISE_BOOT_ERROR:|Kernel panic - not syncing/.test(this.history.slice(-2000))) {
              finish(new Error(`Guest boot failed: ${this.history.slice(-1000).trim()}`));
            } else if (!settled && this.history.endsWith('\x1eRISE_SHELL_READY\x1f')) finish();
          });
          emulator.add_listener('download-error', event => finish(new Error(`v86 could not load ${event.file_name}`)));
          emulator.add_listener('emulator-loaded', () => { void emulator.run().catch(error => finish(error)); });
        } catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
      });
    } finally { URL.revokeObjectURL(metadataUrl); }
  }

  private receive(byte: number) {
    this.history = (this.history + String.fromCharCode(byte)).slice(-262144);
    this.output.push(byte);
    // Hidden tabs can throttle animation frames. Keep the pending batch bounded.
    if (this.output.length >= 16384) this.flush();
    if (this.frame === null) this.frame = requestAnimationFrame(() => this.flush());
  }
  private flush() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    if (!this.output.length) return;
    const bytes = Uint8Array.from(this.output);
    this.output = [];
    for (const session of this.sessions.values()) session.terminal.write(bytes);
  }
  public async spawnTerminal(id: string, terminal: Terminal, onStatus?: (status: string) => void): Promise<void> {
    if (this.sessions.has(id)) throw new Error(`Console ${id} already exists.`);
    this.flush();
    terminal.write(Uint8Array.from(this.history, character => character.charCodeAt(0)));
    const input = terminal.onData(data => {
      if (this.isSystemReady()) this.sendConsoleInput(data);
    });
    this.sessions.set(id, { terminal, input, onStatus });
    this.activeSessionId = id;
    onStatus?.(this.diagnostics.status);
    // Register the view before initialization, so no boot output is lost.
    await this.initSystem();
  }
  public focusTerminal(id: string) {
    const session = this.sessions.get(id);
    if (session) { this.activeSessionId = id; session.terminal.focus(); }
  }
  public closeTerminal(id: string) {
    const session = this.sessions.get(id);
    if (!session) return;
    session.input.dispose();
    session.terminal.dispose();
    this.sessions.delete(id);
    if (this.activeSessionId === id) this.activeSessionId = this.sessions.keys().next().value ?? null;
  }
  public getPaneCount(): number { return this.sessions.size; }
  public sendConsoleInput(data: string): void {
    if (!this.isSystemReady() || !this.emulator) throw new Error('Debian is not ready.');
    this.emulator.serial0_send(data);
  }
  public getFilesystem(): V86Filesystem {
    if (!this.isSystemReady() || !this.emulator) throw new Error('Debian is not ready.');
    return this.emulator.fs9p;
  }
  public async saveState(): Promise<ArrayBuffer> {
    if (!this.isSystemReady() || !this.emulator) throw new Error('Debian is not ready.');
    await this.emulator.stop();
    try { return await this.emulator.save_state(); }
    finally { await this.emulator.run(); }
  }
}
