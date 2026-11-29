// Measures cold boot in a real headless browser: time to agent, file fetches.
//   node tools/bench-boot.mjs [dev|prod] [runs]
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';
import { existsSync } from 'node:fs';
const mode = process.argv[2] || 'dev', runs = Number(process.argv[3] || 2), PORT = 5193;
const server = mode === 'prod'
  ? await preview({ logLevel: 'error', preview: { host: '127.0.0.1', port: PORT, strictPort: true } })
  : await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: PORT, strictPort: true } });
if (mode !== 'prod') await server.listen();
const brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || (existsSync(brave) ? brave : undefined) });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
for (let run = 1; run <= runs; run++) {
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForFunction(() => { const p = document.querySelector('input[type="password"]'); return p && !p.disabled; });
  if (run === 1) await page.getByPlaceholder(/username/i).first().fill('bench');
  const pw = page.locator('input[type="password"]');
  for (let i = 0; i < await pw.count(); i++) await pw.nth(i).fill('bench-password');
  await page.locator('form.login-card button').first().click();
  await page.waitForFunction(() => ['ready', 'failed'].includes(globalThis.__ricedosRuntime?.getPhase?.()), null, { timeout: 300000 });
  const d = await page.evaluate(() => globalThis.__ricedosRuntime.getDiagnostics());
  console.log(`${mode} run ${run}: phase=${d.phase} agent=${d.timings.timeToAgentMs}ms init=${d.timings.initDoneMs}ms kernelStart=${d.timings['Booting the Linux kernel…']}ms fetches=${d.fetches.beforeReady} (${(d.fetches.bytes/1e6).toFixed(1)} MB, sum ${Math.round(d.fetches.totalMs)} ms, cache hits ${d.fetches.cacheHits}) restored=${d.journal.restored}`);
  if (d.phase === 'failed') console.log('ERROR', d.error, '\n', d.bootLogTail.join('\n'));
  if (process.env.GUEST_BENCH) for (const cmd of ['true', 'python3 -S -E -c pass', 'cat /usr/bin/python3.7 > /dev/null', 'ls -R /usr/lib/python3.7 > /dev/null', 'sed -n 1p /etc/passwd']) {
    const r = await page.evaluate((cmd) => globalThis.__ricedosRuntime.exec(['bash', '-c', `TIMEFORMAT=%R; time (for i in 1 2 3; do ${cmd}; done) 2>&1`], { timeout: 120 }), cmd);
    console.log(cmd.padEnd(45), (Number(r.stdout.trim().split('\n').pop()) / 3).toFixed(3), 's');
  }
  if (process.env.AGENT_LOG) console.log(await page.evaluate(() => globalThis.__ricedosRuntime.readFile('/run/ricedos/agent.log').then((f) => f.text, (e) => String(e))), await page.evaluate(() => globalThis.__ricedosRuntime.getBootLog().slice(-15).join('\n')));
  await page.close();
}
await browser.close();
if (mode === 'prod') server.httpServer.close(); else await server.close();
