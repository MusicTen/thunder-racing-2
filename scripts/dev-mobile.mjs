import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20'],
});

const errors = [];
const ctx = await browser.newContext({
  viewport: { width: 844, height: 390 },
  screen: { width: 844, height: 390 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
});
const page = await ctx.newPage();
page.setDefaultTimeout(30000);
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
const click = async (sel) => {
  await page.evaluate((s) => document.querySelector(s).click(), sel);
  await page.waitForTimeout(150);
};
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim(), sel);
const rect = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) };
}, sel);

await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1400);
console.log('mobile title screen', await rect('.screen-title'), 'menu', await rect('.menu-list'));
console.log('menu buttons', await page.evaluate(() => [...document.querySelectorAll('.menu-btn')].map((b) => {
  const r = b.getBoundingClientRect();
  return { text: b.querySelector('strong').textContent, y: Math.round(r.y), h: Math.round(r.height), inView: r.bottom <= window.innerHeight };
})));
await page.screenshot({ path: '/tmp/tr-mobile-title.png' });

await click('[data-nav="setup"][data-mode="championship"]');
console.log('champ setup', await text('#setupTitle'), 'track cards', await page.evaluate(() => [...document.querySelectorAll('.track-card strong')].map((e) => e.textContent)));
await page.evaluate(() => document.getElementById('startBtn').scrollIntoView({ block: 'center' }));
await page.waitForTimeout(200);
console.log('start btn rect', await rect('#startBtn'));
await click('#startBtn');
await page.waitForTimeout(400);

const hudRects = await page.evaluate(() => {
  const get = (s) => {
    const el = document.querySelector(s);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom, display: getComputedStyle(el).display };
  };
  return {
    speedo: get('.speedo'),
    nitro: get('.nitro-wrap'),
    lap: get('.hud-lap'),
    minimap: get('.minimap-wrap'),
    left: get('.tc-left'),
    right: get('.tc-right'),
    brake: get('.tc-brake'),
    nitroBtn: get('.tc-nitro'),
    touchDisplay: getComputedStyle(document.getElementById('touchControls')).display,
  };
});
const overlap = (a, b) => a && b && a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
console.log('mobile hud', hudRects);
console.log('overlaps', {
  speedoLeft: overlap(hudRects.speedo, hudRects.left),
  speedoRight: overlap(hudRects.speedo, hudRects.right),
  nitroBrake: overlap(hudRects.nitro, hudRects.brake),
  minimapTop: overlap(hudRects.minimap, hudRects.lap),
});
await page.waitForTimeout(500);
await page.screenshot({ path: '/tmp/tr-mobile-race.png' });

// finish 3 championship rounds using AI
for (let round = 0; round < 3; round++) {
  const info = await page.evaluate(async () => {
    const game = window.__game;
    const { AIDriver } = await import('./src/ai.js');
    game.state = 'racing';
    game.raceTime = 0;
    game.countdown = 0;
    for (const c of game.cars) c.lapStart = 0;
    const ai = new AIDriver(game.player, 100 + game.raceConfig.champRound, { skill: 0.95, speedScale: 0.96, rubber: 0, lane: 0 });
    game.input.update = () => ai.update(1 / 60, game.player.raceDist, game.raceTime);
    for (let i = 0; i < 30000; i++) {
      game.update(1 / 60);
      if (game.state === 'results') break;
    }
    await new Promise((r) => setTimeout(r, 50));
    return {
      round: game.raceConfig.champRound,
      state: game.state,
      title: document.getElementById('resultTitle').textContent,
      order: [...document.querySelectorAll('#resultOrder .order-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      actions: [...document.querySelectorAll('#resultActions button')].map((b) => b.textContent),
      track: game.track.name,
    };
  });
  console.log('CHAMP RESULT', JSON.stringify(info));
  if (round < 2) {
    await click('#resultActions button:first-child');
    await page.waitForTimeout(300);
  }
}
await click('#resultActions button:first-child');
await page.waitForTimeout(400);
console.log('final', {
  title: await text('#resultTitle'),
  sub: await text('#resultSub'),
  rows: await page.evaluate(() => [...document.querySelectorAll('#resultOrder .order-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim())),
  actions: await page.evaluate(() => [...document.querySelectorAll('#resultActions button')].map((b) => b.textContent)),
});
await page.screenshot({ path: '/tmp/tr-mobile-final.png' });
console.log('ERRORS', errors);
await browser.close();
