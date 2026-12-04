// End-to-end check of the full desktop in a real browser (headless Chromium/Brave).
//   npm run test:browser            (dev server)
//   PRODUCTION=1 npm run test:browser   (after npm run build; uses vite preview)
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer, preview } from 'vite';

const PORT = 5191;
const production = !!process.env.PRODUCTION;
const server = production
  ? await preview({ preview: { host: '127.0.0.1', port: PORT, strictPort: true } })
  : await createServer({ server: { host: '127.0.0.1', port: PORT, strictPort: true } });
if (!production) await server.listen();
const brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const executablePath = process.env.BROWSER_EXECUTABLE || (existsSync(brave) ? brave : undefined);
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
await mkdir('artifacts', { recursive: true });
const step = async (name, fn) => { const t = Date.now(); await fn(); console.log(`✓ ${name} (${Date.now() - t} ms)`); };
const rt = (fn, arg) => page.evaluate(fn, arg);
const handle = '__ricedosRuntime';

async function signIn(first) {
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.getByPlaceholder(first ? 'Choose a username' : /username/i).first().waitFor({ timeout: 30_000 }).catch(() => {});
  const user = page.getByPlaceholder(/username/i).first();
  await page.waitForFunction(() => document.querySelector('input[type="password"]') && !document.querySelector('input[type="password"]').disabled, null, { timeout: 30_000 });
  if (first) await user.fill('tester');
  const passwords = page.locator('input[type="password"]');
  for (let i = 0; i < await passwords.count(); i++) await passwords.nth(i).fill('rice-test-password');
  await page.locator('form.login-card button[type="submit"], form.login-card button').first().click();
  await page.waitForFunction((h) => globalThis[h]?.getPhase?.() === 'ready' || globalThis[h]?.getPhase?.() === 'failed', handle, { timeout: 240_000 });
  const diagnostics = await rt((h) => globalThis[h].getDiagnostics(), handle);
  assert.equal(diagnostics.phase, 'ready', `${diagnostics.error}\n${diagnostics.bootLogTail.join('\n')}`);
  return diagnostics;
}
async function typeInTerminal(text) {
  const textarea = page.locator('.desktop-window .xterm-helper-textarea').first();
  await textarea.focus();
  await page.keyboard.type(text, { delay: 5 });
  await page.keyboard.press('Enter');
}
const readText = (path) => rt(([h, p]) => globalThis[h].readFile(p).then((f) => f.text).catch(() => null), [handle, path]);
const waitText = async (path, expected, timeout = 60_000) => {
  const started = Date.now();
  for (;;) {
    const text = await readText(path);
    if (text !== null && text.includes(expected)) return text;
    if (Date.now() - started > timeout) throw new Error(`${path} never contained ${expected}; got ${JSON.stringify(text)}`);
    await page.waitForTimeout(250);
  }
};

try {
  let diagnostics;
  await step('first visit: create local account and boot Linux', async () => { diagnostics = await signIn(true); });
  console.log(`   time to agent: ${diagnostics.timings.timeToAgentMs} ms · boot assets ${(diagnostics.bootAssetBytes / 1e6).toFixed(1)} MB`);
  await page.waitForSelector('.boot-screen', { state: 'detached', timeout: 30_000 });
  await page.waitForFunction(() => document.querySelector('.terminal-session-state')?.textContent?.includes('PTY'), null, { timeout: 60_000 });
  await page.screenshot({ path: 'artifacts/desktop.png' });

  await step('keyboard input reaches a real bash PTY as user', async () => {
    await page.waitForTimeout(1500);
    await typeInTerminal("echo \"$(id -un)@$(hostname):$(tty) $((6*7))\" > ~/from-terminal.txt");
    const text = await waitText('/home/user/from-terminal.txt', '42');
    assert.match(text, /^user@ricedos:\/dev\/pts\/\d+ 42/);
  });
  await step('desktop writes are visible to Linux immediately (Python)', async () => {
    await rt(([h]) => globalThis[h].createFile('/home/user/hello.py'), [handle]);
    const file = await rt(([h]) => globalThis[h].readFile('/home/user/hello.py'), [handle]);
    await rt(([h, rev]) => globalThis[h].writeFile('/home/user/hello.py', "import sys\nprint('py', sys.version_info[0], 6*7)\n", rev), [handle, file.revision]);
    await typeInTerminal('python3 hello.py > py.out 2>&1');
    await waitText('/home/user/py.out', 'py 3 42');
  });
  await step('editor refuses to overwrite a file changed by Linux', async () => {
    const file = await rt(([h]) => globalThis[h].readFile('/home/user/hello.py'), [handle]);
    await typeInTerminal('echo "# changed in bash" >> hello.py');
    await waitText('/home/user/hello.py', 'changed in bash');
    const outcome = await rt(([h, rev]) => globalThis[h].writeFile('/home/user/hello.py', 'stale', rev).then(() => 'saved', (e) => e.message), [handle, file.revision]);
    assert.match(outcome, /changed outside/);
  });
  await step('Files app lists home and refreshes live from guest changes', async () => {
    await page.locator('.desktop-icon', { hasText: 'Files' }).click();
    await page.waitForSelector('.files-app', { timeout: 20_000 });
    await page.waitForFunction(() => document.querySelector('.files-app')?.textContent?.includes('from-terminal.txt'), null, { timeout: 20_000 });
    await page.locator('.desktop-window').filter({ has: page.locator('.xterm') }).first().locator('.window-titlebar').click();
    await typeInTerminal('mkdir -p live-folder-from-bash');
    await page.waitForFunction(() => document.querySelector('.files-app')?.textContent?.includes('live-folder-from-bash'), null, { timeout: 20_000 });
    await page.screenshot({ path: 'artifacts/files.png' });
  });
  await step('live kernel folders: /proc via the agent', async () => {
    const info = await rt(([h]) => globalThis[h].readFile('/proc/version').then((f) => f.text), [handle]);
    assert.match(info, /Linux version 6\.8/);
    const list = await rt(([h]) => globalThis[h].listDirectory('/proc').then((l) => l.length), [handle]);
    assert(list > 10);
  });
  await step('system monitor shows guest processes', async () => {
    const processes = await rt(([h]) => globalThis[h].processes(), [handle]);
    assert(processes.some((p) => p.command.includes('bash')));
    assert(processes.some((p) => p.command.includes('agent.py')));
  });
  await step('Web Preview: a server in Linux renders through the service worker', async () => {
    await typeInTerminal("mkdir -p /tmp/www && echo '<title>t</title><h1>sw-preview-ok</h1><img src=\"/logo.svg\">' > /tmp/www/index.html && echo '<svg xmlns=\"http://www.w3.org/2000/svg\"/>' > /tmp/www/logo.svg && (cd /tmp/www && python3 -m http.server 8077 --bind 127.0.0.1 >/dev/null 2>&1 &)");
    await page.waitForFunction((h) => globalThis[h].getPorts().some((p) => p.port === 8077), handle, { timeout: 60_000 });
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 30_000 }).catch(() => {});
    const tab = await context.newPage();
    const assets = [];
    tab.on('response', (r) => { if (r.url().includes('logo.svg')) assets.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    await tab.goto(`http://127.0.0.1:${PORT}/__guest/8077/`);
    await tab.waitForSelector('text=sw-preview-ok', { timeout: 30_000 });
    await tab.waitForTimeout(500);
    assert(assets.some((a) => a.startsWith('200')), `absolute asset routed to the guest: ${assets}`);
    await tab.close();
  });
  await step('ricedos CLI in Linux reaches the desktop (notify, xdg-open)', async () => {
    await typeInTerminal('ricedos notify cli-check "from bash" && xdg-open /tmp/www/index.html');
    await page.waitForSelector('.toast:has-text("cli-check")', { timeout: 30_000 });
    await page.waitForSelector('.viewer-app', { timeout: 30_000 });
  });
  await step('backup round trip: tar.gz archive and restore in JS', async () => {
    const folder = await rt(async ([h]) => {
      const r = globalThis[h];
      await r.createDirectory('/home/user/proj');
      await r.createFile('/home/user/proj/a.txt');
      const blob = await r.archiveDirectory('/home/user/proj');
      return r.restoreArchive(blob, 'proj-copy');
    }, [handle]);
    assert.match(folder, /^\/home\/user\/Restored\/proj-copy/);
    await typeInTerminal(`tar tzf /dev/null 2>/dev/null; ls -la ${folder} > restored.ls`);
    await waitText('/home/user/restored.ls', 'a.txt');
  });
  await step('changes persist across a reload (journal in IndexedDB)', async () => {
    await typeInTerminal('echo persisted-by-guest > ~/persist.txt; sync');
    await waitText('/home/user/persist.txt', 'persisted-by-guest');
    await rt(([h]) => globalThis[h].flushJournal(), [handle]);
    const saved = await rt(([h]) => globalThis[h].getJournal(), [handle]);
    assert(saved.lastSavedAt > 0 && !saved.error, JSON.stringify(saved));
    diagnostics = await signIn(false);
    assert.equal(diagnostics.journal.restored, true, 'journal restored');
    assert.equal((await readText('/home/user/persist.txt'))?.trim(), 'persisted-by-guest');
    assert.match(await readText('/home/user/hello.py'), /changed in bash/);
    console.log(`   reboot with restore: ${diagnostics.timings.timeToAgentMs} ms, ${saved.files} changed files, ${(saved.savedBytes / 1024).toFixed(0)} KiB`);
  });
  await step('sudo inside the desktop terminal', async () => {
    await page.waitForFunction(() => document.querySelector('.terminal-session-state')?.textContent?.includes('PTY'), null, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    await typeInTerminal('sudo sh -c "id -u > /root/uid; cp /root/uid /home/user/root-uid.txt; chown user /home/user/root-uid.txt"');
    assert.equal((await waitText('/home/user/root-uid.txt', '0')).trim(), '0');
  });
  await step('machine file: export, import, reload, same Linux', async () => {
    await typeInTerminal('echo machine-roundtrip > ~/machine.txt');
    await waitText('/home/user/machine.txt', 'machine-roundtrip');
    const size = await rt(async ([h]) => {
      const r = globalThis[h];
      const blob = await r.exportMachine();
      await r.importMachine(blob);
      return blob.size;
    }, [handle]);
    assert(size > 1000, `machine file size ${size}`);
    diagnostics = await signIn(false);
    assert.equal((await readText('/home/user/machine.txt'))?.trim(), 'machine-roundtrip');
    assert.equal((await readText('/home/user/persist.txt'))?.trim(), 'persisted-by-guest');
    console.log(`   machine file ${(size / 1024).toFixed(0)} KiB`);
  });
  await page.screenshot({ path: 'artifacts/after-reload.png' });
  const unexpected = errors.filter((e) => !/favicon|ResizeObserver|WebGL|GPU stall/i.test(e));
  assert.deepEqual(unexpected, [], 'no page errors');
  console.log('All browser checks passed.');
} catch (error) {
  await page.screenshot({ path: 'artifacts/failure.png' }).catch(() => {});
  console.error(error);
  console.error('page errors:', errors);
  process.exitCode = 1;
} finally {
  await browser.close();
  if (production) server.httpServer.close(); else await server.close();
}
