// Boots the real RicedOS guest (v86 + Linux + Debian 9p root) in Node, without a
// browser. Used to build guest binaries and for fast agent integration tests.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const pub = (p) => path.join(ROOT, 'public', p);
const buffer = (p) => { const b = readFileSync(pub(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

/** Same injection list the browser runtime applies before boot. */
export function guestFiles() {
  const list = JSON.parse(readFileSync(path.join(ROOT, 'src/guest/files.json'), 'utf8'));
  return list.flatMap((file) => {
    const source = path.join(ROOT, 'src/guest', file.source);
    if (!existsSync(source)) return [];
    const raw = readFileSync(source, 'utf8');
    const bytes = file.encoding === 'base64' ? Buffer.from(raw.replace(/\s+/g, ''), 'base64') : Buffer.from(raw);
    if (!bytes.length) return [];
    return [{ ...file, bytes: new Uint8Array(bytes), mode: parseInt(file.mode, 8) }];
  });
}

function ensureDir(fs, dir) {
  let id = 0;
  for (const part of dir.split('/').filter(Boolean)) {
    const next = fs.Search(id, part);
    id = next >= 0 ? next : fs.CreateDirectory(part, id);
  }
  return id;
}
export async function inject(fs, files) {
  for (const file of files) {
    const dir = file.path.slice(0, file.path.lastIndexOf('/')) || '/';
    const parent = ensureDir(fs, dir);
    const name = file.path.slice(file.path.lastIndexOf('/') + 1);
    let id = fs.Search(parent, name);
    if (id >= 0 && file.once) {
      const current = await fs.Read(id, 0, fs.GetInode(id).size).catch(() => null);
      if (current && Buffer.from(current).toString('utf8').includes('RicedOS')) continue;
    }
    if (id < 0) id = await fs.CreateBinaryFile(name, parent, file.bytes);
    else { await fs.ChangeSize(id, file.bytes.length); await fs.Write(id, 0, file.bytes.length, file.bytes); }
    const inode = fs.GetInode(id);
    inode.mode = 0o100000 | file.mode; inode.uid = 0; inode.gid = 0;
  }
}

export async function bootVM({ net = false, log = false, files = guestFiles(), memoryMB = 256, mtu } = {}) {
  const { V86 } = await import(path.join(ROOT, 'node_modules/v86/build/libv86.mjs'));
  const started = Date.now();
  const emulator = new V86({
    wasm_path: pub('v86-build/v86.wasm'),
    memory_size: memoryMB * 1024 * 1024, vga_memory_size: 2 * 1024 * 1024,
    bios: { buffer: buffer('bios/seabios.bin') }, vga_bios: { buffer: buffer('bios/vgabios.bin') },
    bzimage: { buffer: buffer('v86/buildroot-bzimage68.bin') }, initrd: { buffer: buffer('v86/rise-initrd.img') },
    filesystem: { basefs: pub('debian-9p/fs.json'), baseurl: pub('debian-9p/base/') },
    cmdline: `console=ttyS0,115200 tsc=reliable mitigations=off random.trust_cpu=on panic=0 i8042.noaux i8042.nokbd 8250.nr_uarts=1${net ? ' rise.net=1' : ''}`,
    disable_speaker: true, disable_keyboard: true, disable_mouse: true, autostart: false,
    virtio_console: true,
    ...(net ? { net_device: { type: 'virtio', relay_url: 'fetch', ...(mtu ? { mtu } : {}) } } : {}),
  });
  let serial = '';
  const waiters = [];
  emulator.add_listener('serial0-output-byte', (byte) => {
    const c = String.fromCharCode(byte);
    serial += c;
    if (log) process.stdout.write(c);
    for (const w of [...waiters]) if (serial.includes(w.marker, w.from)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(); }
  });
  await new Promise((resolve) => emulator.add_listener('emulator-loaded', resolve));
  await inject(emulator.fs9p, files);
  await emulator.run();
  const waitFor = (marker, timeout = 120_000, from = 0) => new Promise((resolve, reject) => {
    if (serial.includes(marker, from)) return resolve();
    const w = { marker, from, resolve };
    waiters.push(w);
    setTimeout(() => reject(new Error(`Timed out waiting for ${JSON.stringify(marker)}\n${serial.slice(-2000)}`)), timeout);
  });
  await waitFor('\x1eRISE_SHELL_READY\x1f');
  let seq = 0;
  /** Run a shell command on the root serial console and return its output. */
  const run = async (command, timeout = 120_000) => {
    const id = ++seq, from = serial.length;
    emulator.serial0_send(`${command}; echo "__DONE_$((${id}*7))__ $?"\n`);
    const marker = `__DONE_${id * 7}__ `;
    await waitFor(marker, timeout, from);
    const start = serial.indexOf('\n', from) + 1;
    const end = serial.indexOf(marker, from);
    const status = Number(serial.slice(end + marker.length).match(/^\d+/)?.[0] ?? -1);
    return { output: serial.slice(start, end).replace(/\r/g, ''), status };
  };
  return { emulator, fs: emulator.fs9p, run, waitFor, bootMs: Date.now() - started, serial: () => serial, stop: () => emulator.destroy() };
}
