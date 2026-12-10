// Looks at a built chapter the way a reader would: node docs/atlas/pages/_course/shot.js <page.html> <out-prefix>
//   [--steps all|0,3,7] [--size 1440x900] [--dark] [--sandbox]
// Scrolls to each step, waits for its motion, saves <out-prefix>-NN.png and prints the figure's title, the step and
// how many code lines are lit, then every console warning and error (a missing number, code line or figure warns).
// --sandbox loads the page in a sandboxed frame with no origin, as the published set does, and presses ▶ ◀ and play.
// Needs tools/MyAtlas/node_modules (npm install there) and a Chromium from Playwright (npx playwright install chromium).
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require(path.join(__dirname, '../../../../tools/MyAtlas/node_modules/playwright-core'));

function browserPath() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(os.homedir(), '.cache/ms-playwright');
  const found = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse() : [];
  for (const d of found) {
    const p = path.join(base, d, 'chrome-headless-shell-linux64/chrome-headless-shell');
    if (fs.existsSync(p)) return p;
  }
  return undefined;   // Playwright's own choice
}

(async () => {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
  const [file, prefix] = args.filter((a, i) => !a.startsWith('--') && !['--steps', '--size'].includes(args[i - 1]));
  if (!file || !prefix) { console.error('usage: shot.js <page.html> <out-prefix> [--steps all|0,3] [--size WxH] [--dark] [--sandbox]'); process.exit(2); }
  const [w, h] = opt('--size', '1440x900').split('x').map(Number);
  const browser = await chromium.launch({ executablePath: browserPath() });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: args.includes('--dark') ? 'dark' : 'light', deviceScaleFactor: w < 500 ? 2 : 1 });
  const page = await ctx.newPage();
  const msgs = [];
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') msgs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => msgs.push(`pageerror: ${e.message}`));
  const html = fs.readFileSync(file, 'utf8');
  if (args.includes('--sandbox')) {
    await page.setContent(`<iframe id="f" sandbox="allow-scripts allow-popups" style="width:${w - 20}px;height:${h - 20}px;border:0"></iframe>`);
    await page.evaluate((src) => { document.getElementById('f').srcdoc = src; }, html);
    await page.waitForTimeout(900);
    const fr = page.frames().find((f) => f !== page.mainFrame());
    fr.on?.('console', () => {});
    const f = page.frameLocator('#f');
    const state = () => fr.evaluate(() => `${document.getElementById('fig-title').textContent} ${document.getElementById('fig-step').textContent}`);
    console.log('origin', await fr.evaluate(() => origin), '| start', await state());
    for (let i = 0; i < 4; i++) { await f.locator('#fig-next').click(); await page.waitForTimeout(700); }
    console.log('after ▶×4 |', await state());
    await f.locator('#fig-prev').click(); await page.waitForTimeout(700);
    console.log('after ◀ |', await state());
    await f.locator('#fig-play').click(); await page.waitForTimeout(6800);
    console.log('playing 7 s |', await state(), '|', await fr.evaluate(() => document.getElementById('fig-play').textContent));
    await f.locator('#fig-play').click();
    await page.screenshot({ path: `${prefix}-sandbox.png` });
  } else {
    await page.goto(`file://${path.resolve(file)}`);
    await page.waitForTimeout(800);
    const n = await page.evaluate(() => document.querySelectorAll('.sec[data-fig] > .step').length);
    const which = opt('--steps', 'all');
    const list = which === 'all' ? [...Array(n).keys()] : which.split(',').map(Number).filter((i) => i >= 0 && i < n);
    for (const i of list) {
      const dur = await page.evaluate((i) => {
        const e = document.querySelectorAll('.sec[data-fig] > .step')[i];
        const narrow = matchMedia('(max-width: 980px)').matches;
        const line = narrow ? document.getElementById('fig').getBoundingClientRect().bottom + 40 : innerHeight * 0.42;
        scrollTo({ top: scrollY + e.getBoundingClientRect().top - line + 8, behavior: 'instant' });
        return +(e.dataset.dur || 1100);
      }, i);
      await page.waitForTimeout(300);
      const motion = await page.evaluate(() => +(document.getElementById('fig-view').dataset.dur || 1100));
      await page.waitForTimeout(Math.max(1200, Math.max(dur, motion) + 400));
      const info = await page.evaluate(() => [document.getElementById('fig-title').textContent, document.getElementById('fig-step').textContent, document.querySelectorAll('.code .ln.hl').length]);
      await page.screenshot({ path: `${prefix}-${String(i).padStart(2, '0')}.png` });
      console.log(i, info.join(' | '));
    }
    console.log(n, 'steps');
    if (args.includes('--full')) await page.screenshot({ path: `${prefix}-full.png`, fullPage: true });
  }
  console.log(msgs.length ? msgs.join('\n') : 'no warnings or errors');
  await browser.close();
})();
