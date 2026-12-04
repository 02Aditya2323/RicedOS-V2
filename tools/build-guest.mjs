// Compiles guest-side binaries INSIDE the real i386 Debian guest, so they link
// against its own glibc, then stores them in src/guest for runtime injection.
//   npm run guest:build
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { bootVM, guestFiles, ROOT } from './lib/node-vm.mjs';

const binaries = [
  { name: 'sudo', source: '/usr/local/src/ricedos/sudo.c', flags: '' },
  { name: 'agent', source: '/usr/local/src/ricedos/agent.c', flags: '-lutil' },
  { name: 'ricedos', source: '/usr/local/src/ricedos/ricedos.c', flags: '' },
];
// Boot with the Python agent only, so a stale native build cannot interfere.
const vm = await bootVM({ files: guestFiles().filter((file) => !file.source.endsWith('.b64')) });
console.log(`Guest shell after ${vm.bootMs} ms`);
// The agent mounts tmpfs on /tmp; compiling before that would lose gcc's temp files.
await vm.run("for i in $(seq 300); do grep -q ' /tmp tmpfs' /proc/mounts && break; sleep 0.2; done", 120_000);
for (const binary of binaries) {
  const result = await vm.run(`gcc -O2 -Wall -s -o /tmp/${binary.name} ${binary.source} ${binary.flags} && cp /tmp/${binary.name} /root/${binary.name}.bin && file /root/${binary.name}.bin`, 300_000);
  console.log(result.output.trim());
  if (result.status !== 0) throw new Error(`Compiling ${binary.name} failed.`);
  const bytes = await vm.fs.read_file(`/root/${binary.name}.bin`);
  writeFileSync(path.join(ROOT, `src/guest/${binary.name}.b64`), Buffer.from(bytes).toString('base64').replace(/.{76}/g, '$&\n') + '\n');
  console.log(`Wrote src/guest/${binary.name}.b64 (${bytes.length} bytes)`);
}
await vm.stop();
process.exit(0);
