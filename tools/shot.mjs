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
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 120000 });
console.log('loaded_ms', Date.now() - t0);
await page.evaluate(() => document.getElementById('start-btn').click());
await page.waitForTimeout(600);
await page.evaluate(() => document.getElementById('play-btn').click());
await page.waitForTimeout(3500);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}10-start-low.png` });
await page.keyboard.down('w');
await page.waitForTimeout(6000);
await page.keyboard.up('w');
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}11-driving-low.png` });
const metrics = await page.evaluate(() => {
  const m = window.__mashwar;
  let objects = 0, meshes = 0;
  m.scene.traverse(o => { objects++; if (o.isMesh) meshes++; });
  return { calls: m.renderer.info.render.calls, tris: m.renderer.info.render.triangles, objects, meshes,
    pos: [Math.round(m.player.pos.x), Math.round(m.player.pos.z)], speedKmh: Math.round(Math.abs(m.player.speed) * 3.6),
    log: m.logLines.slice(-14) };
});
console.log('METRICS', JSON.stringify(metrics, null, 2));
console.log('ERRORS', errors.join('\n') || 'none');
await browser.close();
