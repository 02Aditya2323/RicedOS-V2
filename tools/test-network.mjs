// Guest networking through the RicedOS relay, end to end in Node:
// DNS, HTTPS, throughput, connections into the guest, and apt.
//   node tools/test-network.mjs            quick checks (needs internet)
//   APT=1 node tools/test-network.mjs      also apt-get update + install
import http from 'node:http';
import path from 'node:path';
import { bootVM, ROOT } from './lib/node-vm.mjs';
import { attachRelay } from '../server/relay.mjs';

const { GuestNetwork } = await import(path.join(ROOT, 'src/runtime/net.ts'));
const MB = 1024 * 1024;
const blob = Buffer.alloc(16 * MB, 7);
const server = http.createServer((req, res) => relay.middleware(req, res, () => {
  if (req.url === '/blob') { res.setHeader('Content-Length', blob.length); res.end(blob); return; }
  if (req.method === 'POST') { let n = 0; req.on('data', (c) => { n += c.length; }); req.on('end', () => res.end(`got ${n}`)); return; }
  res.end('hello from the host\n');
}));
const relay = attachRelay(server, { allowPrivate: true });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const info = await (await fetch(`http://127.0.0.1:${port}/__ricedos/relay`)).json();

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };

const vm = await bootVM({ net: true, memoryMB: 512, log: !!process.env.LOG, mtu: Number(process.env.MTU) || undefined });
const network = new GuestNetwork(vm.emulator.network_adapter, {
  mode: 'relay', relayUrl: `ws://127.0.0.1:${port}/wisp/`, extended: info.extensions?.includes('connect-ack'),
  resolver: info.resolver, hostLoopback: true,
});
console.log(`booted in ${vm.bootMs} ms; relay resolver ${info.resolver}`);
const sh = async (command, timeout) => {
  const t = Date.now();
  const r = await vm.run(command, timeout);
  r.ms = Date.now() - t;
  r.output = r.output.split('\n').filter((line) => !line.includes('__DONE_')).join('\n');
  return r;
};
try {
  let r = await sh('cat /sys/class/net/eth0/mtu; ip -4 addr show eth0 | grep -o "inet [0-9./]*"; ip route | head -1; cat /etc/resolv.conf | head -1');
  check('eth0 configured by the agent', r.output.includes('inet 192.168.86.100/24') && r.output.includes('default via 192.168.86.1'), r.output.trim().replace(/\n/g, ' | '));
  r = await sh('ip -4 addr show lo | grep -o "inet [0-9./]*"');
  check('loopback up', r.output.includes('127.0.0.1'), r.output.trim());

  r = await sh('getent ahostsv4 example.com | head -1', 30_000);
  check('DNS through the relay', /\d+\.\d+\.\d+\.\d+/.test(r.output), `${r.output.trim()} (${r.ms} ms)`);

  r = await sh('curl -sS -o /dev/null -w "%{http_code} dns=%{time_namelookup} tcp=%{time_connect} tls=%{time_appconnect} total=%{time_total}" https://example.com/', 60_000);
  check('HTTPS (TLS inside the guest)', r.output.trim().startsWith('200'), `${r.output.trim()} (${r.ms} ms)`);

  r = await sh('curl -sS -o /dev/null -w "%{http_code}" --max-time 10 http://192.168.86.1:9/ ; echo " exit=$?"', 30_000);
  check('refused port reports quickly', /exit=7/.test(r.output) && r.ms < 8000, `${r.output.trim()} (${r.ms} ms)`);

  r = await sh(`curl -sS -o /dev/null -w "%{size_download} %{speed_download}" http://192.168.86.1:${port}/blob`, 300_000);
  const [size, speed] = r.output.trim().split(' ').map(Number);
  check('16 MiB download from the host', size === blob.length, `${(speed / MB).toFixed(2)} MiB/s (${r.ms} ms)`);

  r = await sh(`head -c 4000000 /dev/zero | curl -sS --data-binary @- http://192.168.86.1:${port}/upload`, 300_000);
  check('4 MB upload', r.output.includes('got 4000000'), `${r.output.trim()} (${r.ms} ms)`);

  await sh('cd /tmp && (python3 -m http.server 8000 >/dev/null 2>&1 &) ; for i in $(seq 1 60); do (echo > /dev/tcp/127.0.0.1/8000) 2>/dev/null && break; sleep 0.5; done; echo up', 60_000);
  const body = await new Promise((resolve, reject) => {
    const chunks = [];
    network.connect(8000, { data: (d) => chunks.push(d), end: () => resolve(Buffer.concat(chunks).toString()) })
      .then((c) => c.write(new TextEncoder().encode('GET / HTTP/1.0\r\nHost: localhost\r\n\r\n')), reject);
    setTimeout(() => reject(new Error('timeout')), 30_000);
  }).catch((e) => String(e));
  check('desktop → guest web server (inbound TCP)', body.startsWith('HTTP/1.0 200') && body.includes('Directory listing'), body.split('\r\n')[0]);
  const refused = await network.connect(8001, { data() {}, end() {} }).then(() => 'connected', (e) => e.message);
  check('closed guest port is refused', /Nothing is listening/.test(refused), refused);

  if (process.env.APT) {
    r = await sh('apt-get install -y tree 2>&1 | tail -2; tree --version', 600_000);
    check('apt install from the shipped lists', /tree v/.test(r.output), `${(r.ms / 1000).toFixed(1)} s`);
    r = await sh('apt-get update 2>&1 | tail -3', 900_000);
    check('apt-get update (archive.debian.org)', r.status === 0 && !/Err:|W: Failed/.test(r.output), `${(r.ms / 1000).toFixed(1)} s: ${r.output.trim().split('\n').pop()}`);
    r = await sh('apt-get install -y git 2>&1 | tail -2; git --version', 900_000);
    check('apt-get install git', /git version/.test(r.output), `${(r.ms / 1000).toFixed(1)} s`);
    r = await sh('cd /tmp && rm -rf hello && git clone --depth 1 https://github.com/octocat/Hello-World.git hello 2>&1 | tail -1; cat hello/README', 300_000);
    check('git clone over HTTPS', /Hello World/.test(r.output), `${(r.ms / 1000).toFixed(1)} s`);
  }
  console.log(`relay: ${JSON.stringify(relay.stats)}; guest status: ${JSON.stringify(network.status)}`);
} finally {
  network.destroy();
  vm.stop();
  relay.close();
  server.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
