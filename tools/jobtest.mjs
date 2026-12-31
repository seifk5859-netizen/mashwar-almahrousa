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
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('#start-btn:not(.hidden)', { timeout: 120000 });
await page.evaluate(() => document.getElementById('start-btn').click());
await page.waitForTimeout(500);
await page.evaluate(() => document.getElementById('play-btn').click());
await page.waitForTimeout(2500);
await page.evaluate(() => {
  const m = window.__mashwar;
  m.newJob();
  m.player.pos.set(m.job.pickup.x, 0, m.job.pickup.z);
  m.player.speed = 0;
});
await page.waitForTimeout(2500);
console.log('pickup', await page.evaluate(() => ({ state: window.__mashwar.job.state, kind: window.__mashwar.job.kind, pickup: window.__mashwar.job.pickup?.name, dropoff: window.__mashwar.job.dropoff?.name })));
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}30-job-pickup.png` });
await page.evaluate(() => window.__mashwar.doAction());
console.log('boarding start', await page.evaluate(() => ({state:window.__mashwar.job.state, boardT:window.__mashwar.job.boardT, passenger:!!window.__mashwar.job.passenger, mode:window.__mashwar.player.mode})));
await page.waitForFunction(() => window.__mashwar.job.state === 'toDropoff', null, { timeout: 120000 }).catch(async e => { console.log('boarding timeout inspect', await page.evaluate(() => ({state:window.__mashwar.job.state, boardT:window.__mashwar.job.boardT, log:window.__mashwar.logLines.slice(-12)}))); throw e; });
console.log('boarding later', await page.evaluate(() => ({state:window.__mashwar.job.state, boardT:window.__mashwar.job.boardT, log:window.__mashwar.logLines.slice(-8)})));
console.log('after pickup action', await page.evaluate(() => window.__mashwar.job.state));
await page.evaluate(() => {
  const m = window.__mashwar;
  m.player.pos.set(m.job.dropoff.x, 0, m.job.dropoff.z);
  m.player.speed = 0;
});
await page.waitForTimeout(2500);
await page.screenshot({ timeout: 120000, animations: 'disabled', path: `${out}31-job-dropoff.png` });
const before = await page.evaluate(() => ({ money: window.__mashwar.save.money, trips: window.__mashwar.save.trips }));
await page.evaluate(() => window.__mashwar.doAction());
await page.waitForTimeout(2500);
const after = await page.evaluate(() => ({ money: window.__mashwar.save.money, trips: window.__mashwar.save.trips, state: window.__mashwar.job.state }));
console.log('before', before, 'after', after);
console.log('errors', errors.join('\n') || 'none');
await browser.close();
