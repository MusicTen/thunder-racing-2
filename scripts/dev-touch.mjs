import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20'],
});
const ctx = await browser.newContext({
  viewport: { width: 844, height: 390 },
  screen: { width: 844, height: 390 },
  hasTouch: true, isMobile: true, deviceScaleFactor: 2,
});
const page = await ctx.newPage();
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const cdp = await ctx.newCDPSession(page);

await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1400);
await page.evaluate(() => document.querySelector('[data-nav="setup"][data-mode="quick"]').click());
await page.waitForTimeout(200);
await page.evaluate(() => document.getElementById('startBtn').click());
await page.waitForTimeout(500);
await page.evaluate(() => {
  const g = window.__game;
  g.state = 'racing';
  g.countdown = 0;
  g.raceTime = 0;
  g.lastCountdown = 0;
  for (const c of g.cars) c.lapStart = 0;
});
await page.waitForTimeout(1200);
const base = await page.evaluate(() => ({
  state: window.__game.state,
  speed: +window.__game.player.speed.toFixed(2),
  steer: +window.__game.player.steerVisual.toFixed(3),
  heading: +window.__game.player.heading.toFixed(3),
  nitro: +window.__game.player.nitro.toFixed(1),
}));
console.log('base', base);

const center = async (sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}, sel);

// Hold right steering via a real touch pointer.
const right = await center('.tc-right');
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: right.x, y: right.y, id: 1 }] });
await page.waitForTimeout(1200);
const steerRight = await page.evaluate(() => ({
  steer: +window.__game.player.steerVisual.toFixed(3),
  heading: +window.__game.player.heading.toFixed(3),
  pressed: document.querySelector('.tc-right').classList.contains('pressed'),
  action: [...window.__game.input.actions],
}));
console.log('steer right', steerRight);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await page.waitForTimeout(250);
console.log('released', await page.evaluate(() => ({ pressed: document.querySelector('.tc-right').classList.contains('pressed'), actions: [...window.__game.input.actions] })));

// Nitro.
const nitroBtn = await center('.tc-nitro');
const nitroBefore = await page.evaluate(() => +window.__game.player.nitro.toFixed(1));
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: nitroBtn.x, y: nitroBtn.y, id: 2 }] });
await page.waitForTimeout(700);
const boost = await page.evaluate(() => ({
  boosting: window.__game.player.boosting,
  nitro: +window.__game.player.nitro.toFixed(1),
  flames: window.__game.player.model.flames.filter((f) => f.visible).length,
  pressed: document.querySelector('.tc-nitro').classList.contains('pressed'),
}));
console.log('nitro', { before: nitroBefore, ...boost });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

// Brake.
const brakeBtn = await center('.tc-brake');
const speedBefore = await page.evaluate(() => +window.__game.player.speed.toFixed(2));
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: brakeBtn.x, y: brakeBtn.y, id: 3 }] });
await page.waitForTimeout(900);
const brake = await page.evaluate(() => ({
  brake: window.__game.input.state.brake,
  speed: +window.__game.player.speed.toFixed(2),
  pressed: document.querySelector('.tc-brake').classList.contains('pressed'),
}));
console.log('brake', { before: speedBefore, ...brake });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

// Pause / resume.
await page.evaluate(() => document.getElementById('pauseBtn').click());
await page.waitForTimeout(250);
console.log('paused', await page.evaluate(() => ({
  state: window.__game.state,
  menu: !document.querySelector('.pause-menu')?.classList.contains('hidden'),
  hud: document.querySelector('.hud')?.classList.contains('active'),
})));
await page.evaluate(() => document.getElementById('resumeBtn')?.click());
await page.waitForTimeout(250);
console.log('resumed', await page.evaluate(() => window.__game.state));
console.log('ERRORS', errors);
await browser.close();
