import { chromium } from 'playwright-core';
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20', '--window-size=1280,800'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(15000);
page.on('console', (m) => console.log('CONSOLE', m.type(), m.text()));
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1200);
console.log('step1');
const t0 = Date.now();
await page.evaluate(() => document.querySelector('[data-nav="setup"]').click());
console.log('clicked via evaluate in', Date.now() - t0, 'ms');
await page.waitForTimeout(500);
console.log('screen', await page.evaluate(() => document.querySelector('.screen.active')?.dataset.screen));
console.log('audio', await page.evaluate(() => ({ state: window.__game.audio.ctx?.state, has: !!window.__game.audio.ctx })));
await page.screenshot({ path: '/tmp/tr-setup.png' });
console.log('shot');
await page.evaluate(() => document.getElementById('startBtn').click());
console.log('start clicked');
await page.waitForTimeout(5000);
console.log('RACE', await page.evaluate(() => ({
  state: window.__game.state,
  screen: document.querySelector('.screen.active')?.dataset.screen,
  cars: window.__game.cars.length,
  speed: window.__game.player?.speed,
  lap: window.__game.player?.lap,
  idx: window.__game.player?.trackIndex,
  countdown: window.__game.countdown,
})));
await page.screenshot({ path: '/tmp/tr-race.png' });
await browser.close();
