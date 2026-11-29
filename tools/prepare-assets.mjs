import { readFile, writeFile, mkdir, copyFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const check = process.argv.includes('--check');
const revision = '9457e7a';
const specs = {
  kernel: { url: '/v86/buildroot-bzimage68.bin', source: 'https://i.copy.sh/buildroot-bzimage68.bin', sha256: '507a759c70ab7a490a233be454d0b5b88bc667956a410b531cb4edc091e2eb1c' },
  bios: { url: '/bios/seabios.bin', source: `https://raw.githubusercontent.com/copy/v86/${revision}/bios/seabios.bin`, sha256: '73e3f359102e3a9982c35fce98eb7cd08f18303ac7f1ba6ebfbe6cdc1c244d98' },
  vgaBios: { url: '/bios/vgabios.bin', source: `https://raw.githubusercontent.com/copy/v86/${revision}/bios/vgabios.bin`, sha256: 'a4bc0d80cc3ca028c73dafa8fee396b8d054ce87ebd8abfbd31b06b437607880' },
  wasm: { url: '/v86-build/v86.wasm', source: 'node_modules/v86/build/v86.wasm', sha256: 'ae9cf3f3ce504790b51d784ead8317ce5039b4fd59d6d5e89106ba25e549294a' },
  initrd: { url: '/v86/rise-initrd.img', source: 'tools/guest/init (deterministic newc overlay)' },
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
if (!check) {
  const result = spawnSync('python3', [path.join(root, 'tools/build-initrd.py')], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
}
const previous = check ? JSON.parse(await readFile(path.join(root, 'public/boot-manifest.json'), 'utf8')) : null;
const assets = {};
for (const [name, spec] of Object.entries(specs)) {
  const target = path.join(root, 'public', spec.url);
  await mkdir(path.dirname(target), { recursive: true });
  let bytes = await readFile(target).catch(() => null);
  if (!bytes || (spec.sha256 && hash(bytes) !== spec.sha256)) {
    if (check || name === 'initrd') throw new Error(`Invalid or missing ${name}: ${target}`);
    if (name === 'wasm') {
      await copyFile(path.join(root, spec.source), target);
      bytes = await readFile(target);
    } else {
      const response = await fetch(spec.source, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`${spec.source}: HTTP ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
      if (hash(bytes) !== spec.sha256) throw new Error(`Downloaded ${name} checksum mismatch. Refusing to install.`);
      await writeFile(`${target}.download`, bytes);
      await rename(`${target}.download`, target);
    }
  }
  const sha256 = hash(bytes);
  if (spec.sha256 && sha256 !== spec.sha256) throw new Error(`${name} checksum mismatch`);
  if (check && previous.assets[name].sha256 !== sha256) throw new Error(`${name} differs from boot-manifest.json`);
  assets[name] = { ...spec, size: bytes.length, sha256 };
  console.log(`${name}: ${bytes.length} bytes, SHA-256 ${sha256}`);
}
if (!check) await writeFile(path.join(root, 'public/boot-manifest.json'), JSON.stringify({ v86Version: '0.5.476+g9457e7a', assets }, null, 2) + '\n');
