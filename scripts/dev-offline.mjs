import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--window-position=20,20'],
});
const ctx = await browser.newContext({ viewport: { width: 1000, height: 660 } });
const page = await ctx.newPage();
page.setDefaultTimeout(40000);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1200);
console.log('sw supported', await page.evaluate(() => 'serviceWorker' in navigator));
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForTimeout(2500);
const cacheInfo = await page.evaluate(async () => {
  const keys = await caches.keys();
  const out = {};
  for (const k of keys) {
    const c = await caches.open(k);
    const reqs = await c.keys();
    out[k] = reqs.map((r) => new URL(r.url).pathname).sort();
  }
  return { controller: !!navigator.serviceWorker.controller, keys, out };
});
console.log('caches', JSON.stringify(cacheInfo, null, 2).slice(0, 1800));

// Reload once so the page is controlled by the service worker.
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(1500);
console.log('controlled', await page.evaluate(() => !!navigator.serviceWorker.controller));

await ctx.setOffline(true);
await page.reload({ waitUntil: 'load', timeout: 30000 }).catch((e) => console.log('offline reload error', e.message));
await page.waitForTimeout(1800);
const offline = await page.evaluate(() => ({
  title: document.querySelector('.title-text h1')?.textContent?.trim(),
  boot: document.getElementById('boot')?.className,
  game: !!window.__game,
  state: window.__game?.state,
  screen: document.querySelector('.screen.active')?.dataset.screen,
}));
console.log('offline', offline);
console.log('offline models', await page.evaluate(async () => {
  const { modelsReady } = await import('./src/model-assets.js');
  return modelsReady();
}));
console.log('ERRORS', errors.slice(0, 10));
await ctx.setOffline(false);
await browser.close();
