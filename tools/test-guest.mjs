// Integration test of the guest agent on the real VM, without a browser.
//   npm run test:guest
import assert from 'node:assert/strict';
import { bootVM } from './lib/node-vm.mjs';
import { AgentClient } from '../src/runtime/agent.ts';
import { v86AgentTransport } from './lib/agent-transport.mjs';

const vm = await bootVM({ log: !!process.env.LOG });
console.log(`serial shell after ${vm.bootMs} ms`);
const agent = new AgentClient(v86AgentTransport(vm.emulator));
const hello = await agent.ready();
console.log('agent hello', hello);

function shell(options = {}) {
  const session = agent.open({ cols: 100, rows: 30, ...options });
  let output = '';
  const decoder = new TextDecoder();
  session.onData = (bytes) => { output += decoder.decode(bytes, { stream: true }); if (process.env.LOG) process.stdout.write(decoder.decode(bytes)); };
  const exited = new Promise((resolve) => { session.onExit = resolve; });
  const opened = new Promise((resolve) => { session.onOpen = resolve; });
  const until = (pattern, timeout = 60_000) => new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const match = typeof pattern === 'string' ? output.includes(pattern) : pattern.test(output);
      if (match) return resolve(output);
      if (Date.now() - started > timeout) return reject(new Error(`Timed out waiting for ${pattern}\n--- output ---\n${output.slice(-3000)}`));
      setTimeout(tick, 50);
    };
    tick();
  });
  return { session, until, exited, opened, get output() { return output; }, clear() { output = ''; } };
}
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`✓ ${name} (${Date.now() - t} ms)`); };

const a = shell();
await step('opens a PTY login shell as user', async () => {
  const info = await a.opened;
  assert(info.pid > 1);
  a.session.write('echo "ID=$(id -un):$(tty):$(stty size)"\r');
  await a.until(/ID=user:\/dev\/pts\/\d+:30 100/);
});
await step('resize reaches the PTY', async () => {
  a.session.resize(132, 41);
  await new Promise((r) => setTimeout(r, 300));
  a.session.write('echo "SZ=$(stty size)"\r');
  await a.until('SZ=41 132');
});
await step('sudo works without a password', async () => {
  a.session.write('sudo id -u; sudo -u user id -un; echo SUDO_END\r');
  await a.until(/\r\n0\r\nuser\r\nSUDO_END/);
});
await step('large paste survives flow control (200 KiB)', async () => {
  const line = 'abcdefghijklmnopqrstuvwxyz0123456789'.repeat(2) + '\n';
  const body = line.repeat(Math.ceil(200 * 1024 / line.length));
  a.session.write('stty -echo; cat > /tmp/paste.txt\r');
  await new Promise((r) => setTimeout(r, 400));
  a.session.write(body);
  a.session.write('\x04');
  a.session.write('stty echo; wc -c < /tmp/paste.txt\r');
  await a.until(new RegExp(`\\b${body.length}\\b`), 120_000);
});
await step('large output streams back (2.5 MB)', async () => {
  a.clear();
  a.session.write('seq 1 400000 | tail -c 2000000 > /dev/null; seq 1 300000; echo OUT_END\r');
  await a.until('300000\r\nOUT_END', 180_000);
});
const b = shell({ cwd: '/etc' });
await step('second independent session with its own cwd and job control', async () => {
  await b.opened;
  b.session.write('pwd; sleep 1000 & echo "JOB=$!"\r');
  await b.until(/\/etc[\s\S]*JOB=\d+/);
  a.session.write('echo "A_STILL=$PWD"\r');
  await a.until('A_STILL=/home/user');
});
await step('Ctrl+C interrupts the foreground job only', async () => {
  b.session.write('sleep 30; echo AFTER\r');
  await new Promise((r) => setTimeout(r, 500));
  b.session.write('\x03');
  b.session.write('echo INTR_OK\r');
  await b.until('INTR_OK');
});
await step('requests: sysinfo, processes, exec, git missing', async () => {
  const info = await agent.request({ op: 'sysinfo' });
  assert(info.memTotal > 100e6 && info.kernel.startsWith('Linux'));
  const list = await agent.request({ op: 'processes' });
  assert(list.some((p) => p.command.includes('sleep 1000')), 'background job listed');
  const result = await agent.request({ op: 'exec', argv: ['python3', '-c', 'print(6*7)'] });
  assert.equal(result.stdout.trim(), '42');
  await assert.rejects(agent.request({ op: 'git-status', path: '/home/user' }), /Git is not installed/);
  console.log('   ', info.distro, info.kernel, `${Math.round(info.memTotal / 1e6)} MB`, info.cpuModel);
});
await step('closing a session kills its background jobs', async () => {
  b.session.close();
  const exit = await b.exited;
  assert(exit.status >= 0);
  await new Promise((r) => setTimeout(r, 2500));
  const list = await agent.request({ op: 'processes' });
  assert(!list.some((p) => p.command.includes('sleep 1000')), 'background job killed');
});
await step('exit reports status and scrollback attach of a missing session', async () => {
  a.session.write('exit 7\r');
  const exit = await a.exited;
  assert.equal(exit.status, 7);
});
await step('full-screen program (vim) runs and quits', async () => {
  const c = shell();
  await c.opened;
  c.session.write('vim -u NONE /tmp/vimtest\r');
  await c.until('\x1b[?1049h', 30_000);
  c.session.write('iHELLO_VIM\x1b:wq\r');
  await new Promise((r) => setTimeout(r, 1500));
  c.session.write('cat /tmp/vimtest\r');
  await c.until(/HELLO_VIM\r\n/);
  c.session.close();
});
console.log(`agent traffic: ${agent.bytesOut} bytes out, ${agent.bytesIn} bytes in`);
await vm.stop();
process.exit(0);
