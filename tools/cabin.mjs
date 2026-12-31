import { chromium } from 'playwright-core';
const url = process.argv[2] || 'http://127.0.0.1:4173/';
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
await page.keyboard.press('c');
await page.waitForTimeout(2500);
await page.screenshot({ path: 'art/previews/game/32-cabin-hands.png', animations: 'disabled' });
console.log('ERRORS', errors.join('\n') || 'none');
await browser.close();
