import { chromium } from 'playwright-core';
import fs from 'node:fs';
const url = process.argv[2] || 'http://127.0.0.1:4173/';
const out = new URL('../art/previews/game/', import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome`,
  headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', msg => { if (['error', 'warning'].includes(msg.type())) errors.push(`${msg.type()}: ${msg.text()}`); });
page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 120000 });
console.log('loaded_ms', Date.now() - t0);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}01-loading-ready.png` });
await page.evaluate(() => document.getElementById('start-btn').click());
await page.waitForTimeout(1200);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}02-menu.png` });
await page.evaluate(() => document.getElementById('play-btn').click());
await page.waitForTimeout(1800);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}03-start.png` });
await page.keyboard.down('w');
await page.waitForTimeout(5000);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}04-driving.png` });
await page.keyboard.down('a');
await page.waitForTimeout(900);
await page.keyboard.up('a');
await page.waitForTimeout(2200);
await page.keyboard.up('w');
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}05-turn.png` });
await page.keyboard.press('c');
await page.waitForTimeout(900);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}06-cabin.png` });
await page.keyboard.press('c');
await page.keyboard.down('s');
await page.waitForTimeout(2600);
await page.keyboard.up('s');
await page.keyboard.press('f');
await page.waitForTimeout(900);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}07-walking.png` });
await page.keyboard.press('p');
await page.waitForTimeout(700);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}08-phone.png` });
await page.keyboard.press('Escape');
await page.evaluate(() => document.getElementById('log-btn').click());
await page.waitForTimeout(700);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}09-log.png` });
const logText = await page.locator('pre.log').innerText().catch(() => '');
console.log('LOG\n' + logText);
const metrics = await page.evaluate(() => {
  const m = window.__mashwar;
  return m ? { calls: m.renderer.info.render.calls, tris: m.renderer.info.render.triangles,
    pos: [m.player.pos.x, m.player.pos.z], speed: m.player.speed, mode: m.player.mode,
    objects: (() => { let n = 0; m.scene.traverse(() => n++); return n; })() } : null;
}).catch(e => String(e));
console.log('METRICS', JSON.stringify(metrics));
console.log('ERRORS\n' + errors.join('\n'));
await browser.close();
