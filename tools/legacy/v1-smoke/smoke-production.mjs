import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { preview } from 'vite';
const server = await preview({ preview: { host: '127.0.0.1', port: 5187, strictPort: true } });
const brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.BROWSER_EXECUTABLE || (existsSync(brave) ? brave : undefined) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.goto('http://127.0.0.1:5187');
  await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent === 'Linux running', null, { timeout: 135_000 });
  const entries = await page.evaluate(() => performance.getEntriesByType('resource').filter(e => e.name.includes('/debian-9p/base/')).map(e => ({ name: e.name, decoded: e.decodedBodySize, transferred: e.transferSize })));
  const unique = new Map(entries.map(e => [e.name, e.decoded]));
  const loading = { requestsBeforeShell: entries.length, uniqueFilesBeforeShell: unique.size, uniqueFileBytesBeforeShell: [...unique.values()].reduce((a,b) => a+b,0), transferredFileBytesBeforeShell: entries.reduce((sum,e) => sum+e.transferred,0) };
  assert.equal(await page.evaluate(() => typeof window.rise), 'undefined', 'dev handle must not ship in production');
  await page.locator('.xterm-helper-textarea').focus();
  await page.keyboard.type("printf '\\nPRODUCTION_BOOT_OK:%s\\n' \"$(uname -s)\"; python3 --version; gcc -dumpversion");
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('PRODUCTION_BOOT_OK:Linux'), null, { timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('Python 3.7'), null, { timeout: 60_000 });
  await page.waitForFunction(() => /Python 3\.7.*8/.test(document.querySelector('.xterm-rows')?.textContent), null, { timeout: 60_000 });
  assert.deepEqual(errors, []);
  await mkdir('artifacts', { recursive: true });
  await page.screenshot({ path: 'artifacts/debian-boot.png', fullPage: true });
  await writeFile('artifacts/production-smoke.json', JSON.stringify({ loading, console: await page.locator('.xterm-rows').innerText(), errors }, null, 2));
  console.log(JSON.stringify(loading));
  console.log('Production bundle: Debian boot, terminal keyboard input, Linux command and Python verified; no uncaught errors.');
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
