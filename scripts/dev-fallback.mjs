import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: false, args: ['--window-position=20,20'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 660 } });
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.route('**/models/*.glb', route => route.abort());
await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(2500);
console.log('ready', await page.evaluate(async () => (await import('./src/model-assets.js')).modelsReady()));
console.log('garage external', await page.evaluate(() => !!window.__game.garageCarModel?.external));
await page.evaluate(() => document.querySelector('[data-nav="setup"][data-mode="quick"]').click());
await page.waitForTimeout(200);
await page.evaluate(() => document.getElementById('startBtn').click());
await page.waitForTimeout(800);
console.log('race', await page.evaluate(() => ({
  state: window.__game.state,
  external: window.__game.cars.map(c => !!c.model.external),
  meshes: window.__game.cars.map(c => { let n = 0; c.model.group.traverse(o => { if (o.isMesh) n++; }); return n; }),
  calls: window.__game.renderer.info.render.calls,
})));
await page.evaluate(() => { const g = window.__game; g.state='racing'; g.countdown=0; for (let i=0;i<300;i++) g.update(1/60); });
console.log('sim', await page.evaluate(() => ({ state: window.__game.state, speed: Math.round(window.__game.player.speed*3.6) })));
console.log('ERRORS', errors.slice(0,10));
await browser.close();
