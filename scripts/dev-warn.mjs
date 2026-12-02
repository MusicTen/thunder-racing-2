import { chromium } from 'playwright-core';
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20', '--window-size=1100,700'],
});
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
page.setDefaultTimeout(20000);
let warnCount = 0;
let firstWarn = null;
page.on('console', (m) => {
  if (m.type() === 'warning') {
    warnCount++;
    if (!firstWarn) firstWarn = m.text();
  }
});
await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1500);
console.log('menu warnings', warnCount, firstWarn);
warnCount = 0; firstWarn = null;
await page.evaluate(() => document.querySelector('[data-nav="setup"]').click());
await page.waitForTimeout(800);
console.log('setup warnings', warnCount, firstWarn);
warnCount = 0; firstWarn = null;
await page.evaluate(() => document.getElementById('startBtn').click());
await page.waitForTimeout(1500);
console.log('race warnings', warnCount, firstWarn);
console.log('meshes', await page.evaluate(() => {
  const out = [];
  window.__game.raceScene?.traverse((o) => {
    if (o.isInstancedMesh) out.push({ name: o.name, count: o.count, max: o.instanceMatrix.count, geom: o.geometry.type, index: o.geometry.index?.count, pos: o.geometry.attributes.position?.count });
  });
  return out;
}));
console.log('render', await page.evaluate(() => window.__game.renderer.info.render));
await browser.close();
