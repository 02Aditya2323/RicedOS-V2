import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 5186, strictPort: true } });
await server.listen();
const brave = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const executablePath = process.env.BROWSER_EXECUTABLE || (existsSync(brave) ? brave : undefined);
let browser;
const errors = [];
const report = {};
try {
  browser = await chromium.launch({ headless: true, executablePath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', error => errors.push(String(error)));
  await page.goto('http://127.0.0.1:5186');
  await page.waitForFunction(() => ['ready', 'failed'].includes(window.rise?.runtime.getDiagnostics().phase), null, { timeout: 135_000 });
  report.boot = await page.evaluate(() => window.rise.runtime.getDiagnostics());
  assert.equal(report.boot.phase, 'ready', report.boot.error || report.boot.serialTail);
  report.lazyLoading = await page.evaluate(() => {
    const entries = performance.getEntriesByType('resource').filter(entry => entry.name.includes('/debian-9p/base/'));
    return { filesBeforeShell: entries.length, bytesBeforeShell: entries.reduce((sum, entry) => sum + entry.decodedBodySize, 0) };
  });
  report.bridge = await page.evaluate(async () => {
    const { fs, runtime } = window.rise;
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const root = await fs.listDirectory('/');
    check(root.some(file => file.name === 'proc' && file.isVirtual), 'virtual mount placeholder');
    check((await fs.listDirectory('/etc')).some(file => file.name === 'debian_version'), '/etc listing');
    check((await fs.readFileText('/etc/os-release')).includes('Debian GNU/Linux'), 'symlink read');
    await fs.createDirectory('/home/user/rise-smoke');
    let duplicateRejected = false;
    try { await fs.createDirectory('/home/user/rise-smoke'); } catch { duplicateRejected = true; }
    check(duplicateRejected, 'duplicate mkdir must fail');
    const path = '/home/user/rise-smoke/bridge.txt';
    await fs.writeFileText(path, 'long original content');
    const id = runtime.getFilesystem().SearchPath(path).id;
    await fs.writeFileText(path, 'नमस्ते Linux 🐧');
    check(runtime.getFilesystem().SearchPath(path).id === id, 'overwrite must preserve inode');
    check(await fs.readFileText(path) === 'नमस्ते Linux 🐧', 'UTF-8 overwrite');
    await fs.writeFileText(path, '');
    check((await fs.readFile(path)).length === 0, 'zero-length file');
    await fs.writeFile(path, new Uint8Array([0, 255, 128, 65]));
    check((await fs.readFile(path)).join(',') === '0,255,128,65', 'binary read/write');
    await fs.rename(path, '/home/user/rise-smoke/moved.txt');
    check(!(await fs.exists(path)), 'rename source removed');
    let virtualRejected = false;
    try { await fs.writeFileText('/proc/rise', 'x'); } catch { virtualRejected = true; }
    check(virtualRejected, 'virtual filesystem writes must fail');
    await fs.writeFileText('/home/user/rise-smoke/hello.py', "print('PYTHON_FROM_JS_OK')\n");
    await fs.writeFileText('/home/user/rise-smoke/hello.c', '#include <stdio.h>\nint main(void){puts("GCC_FROM_JS_OK");return 0;}\n');
    return 'list/stat/read/write/overwrite/binary/mkdir/rename and virtual-mount checks passed';
  });
  async function run(script, marker, timeout = 90_000, keyboard = false) {
    await page.evaluate(async script => {
      await window.rise.fs.writeFileText('/home/user/.rise-smoke.sh', script);
    }, script);
    if (keyboard) {
      await page.locator('.xterm-helper-textarea').first().focus();
      await page.keyboard.type('bash /home/user/.rise-smoke.sh');
      await page.keyboard.press('Enter');
    } else await page.evaluate(() => window.rise.runtime.sendConsoleInput('bash /home/user/.rise-smoke.sh\r'));
    await page.waitForFunction(marker => window.rise.runtime.getDiagnostics().serialTail.includes(marker), marker, { timeout });
    const tail = await page.evaluate(() => window.rise.runtime.getDiagnostics().serialTail);
    assert(!tail.includes('SMOKE_FAILURE'), tail);
    return tail;
  }
  report.programs = await run(`set -e
trap 'echo SMOKE_FAILURE' ERR
uname -a
cat /etc/debian_version
mount | grep 'host9p on / type 9p'
python3 /home/user/rise-smoke/hello.py
gcc /home/user/rise-smoke/hello.c -o /home/user/rise-smoke/hello
/home/user/rise-smoke/hello
printf 'guest to desktop' > /home/user/rise-smoke/from-guest.txt
cat /home/user/rise-smoke/from-guest.txt >/dev/null
ln -s /etc/debian_version /home/user/rise-smoke/version-link
printf '\\nPROGRAMS_AND_UI_OK\\n'
`, 'PROGRAMS_AND_UI_OK', 120_000, true);
  assert(report.programs.includes('PYTHON_FROM_JS_OK'), report.programs);
  assert(report.programs.includes('GCC_FROM_JS_OK'), report.programs);
  assert.equal(await page.evaluate(() => window.rise.fs.readFileText('/home/user/rise-smoke/from-guest.txt')), 'guest to desktop');
  await page.evaluate(async () => {
    const { fs } = window.rise;
    await fs.writeFileText('/home/user/rise-smoke/from-guest.txt', 'desktop update after guest cached read');
    await fs.deleteFile('/home/user/rise-smoke/version-link');
    if (!(await fs.exists('/etc/debian_version'))) throw new Error('Deleting symlink removed its target');
  });
  await run(`set -e
trap 'echo SMOKE_FAILURE' ERR
test "$(cat /home/user/rise-smoke/from-guest.txt)" = 'desktop update after guest cached read'
seq 1 2500
printf '\\nLONG_OUTPUT_OK\\n'
`, 'LONG_OUTPUT_OK');
  await page.locator('.spawn-btn').click();
  await page.waitForFunction(() => window.rise.runtime.getPaneCount() === 2);
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.xterm-rows')).every(rows => rows.textContent.includes('LONG_OUTPUT_OK')));
  await page.getByRole('button', { name: 'Grid', exact: true }).click();
  await page.locator('.pane-close-btn').last().click();
  await page.waitForFunction(() => window.rise.runtime.getPaneCount() === 1);
  await page.evaluate(async () => {
    await window.rise.fs.deleteFile('/home/user/rise-smoke');
    if (await window.rise.fs.exists('/home/user/rise-smoke')) throw new Error('Recursive delete failed');
    await window.rise.fs.deleteFile('/home/user/.rise-smoke.sh');
  });
  report.console = 'keyboard input, 2500 lines of output, replay on split, layout switch and close passed';
  assert.deepEqual(errors, []);
  // Corrupt a successful HTTP response: it must fail before entering the kernel loader.
  const failedPage = await browser.newPage();
  await failedPage.route('**/v86/buildroot-bzimage68.bin', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<html>not a kernel</html>' }));
  await failedPage.goto('http://127.0.0.1:5186');
  await failedPage.waitForFunction(() => window.rise?.runtime.getDiagnostics().phase === 'failed');
  const failure = await failedPage.evaluate(() => window.rise.runtime.getDiagnostics());
  assert.match(failure.error, /Invalid kernel asset/);
  assert.equal(failure.timeToShellMs, undefined);
  report.invalidAsset = 'HTML returned as HTTP 200 rejected before v86 initialization';
  await mkdir('artifacts', { recursive: true });
  await writeFile('artifacts/browser-smoke.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  await server.close();
}
