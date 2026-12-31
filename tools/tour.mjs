import { chromium } from 'playwright-core';
const url = process.argv[2] || 'http://127.0.0.1:4173/';
const out = new URL('../art/previews/game/', import.meta.url).pathname;
const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome`,
  headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.addInitScript(() => localStorage.setItem('mashwar-save', JSON.stringify({ quality: 'low' })));
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 120000 });
await page.evaluate(() => document.getElementById('start-btn').click());
await page.waitForTimeout(500);
await page.evaluate(() => document.getElementById('play-btn').click());
await page.waitForTimeout(2500);
const spots = [
  ['20-corniche', -121, 34, Math.PI],
  ['21-bridge', -150, -39, -Math.PI / 2],
  ['22-downtown', 54, 20, Math.PI],
  ['23-market', 54, 66, Math.PI / 2],
  ['24-old-quarter', 232, 24, Math.PI],
  ['25-west-bank', -228, 20, 0],
];
for (const [name, x, z, heading] of spots) {
  await page.evaluate(([x, z, heading]) => {
    const m = window.__mashwar;
    m.player.pos.set(x, m.city.groundHeight(x, z), z);
    m.player.heading = heading;
    m.player.speed = 0;
  }, [x, z, heading]);
  await page.waitForTimeout(2600);
  await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}${name}.png` });
  console.log(name);
}
await browser.close();
