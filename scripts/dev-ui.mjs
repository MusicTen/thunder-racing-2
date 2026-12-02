import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20', '--window-size=1280,800'],
});
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.setDefaultTimeout(25000);
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const click = async (sel) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) throw new Error('missing ' + s);
    el.click();
  }, sel);
  await page.waitForTimeout(120);
};
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim(), sel);
const visible = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return false;
  const st = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0;
}, sel);

await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1400);
console.log('title', await text('.title-text h1'), 'boot', await page.evaluate(() => document.getElementById('boot').className));

await click('[data-nav="setup"][data-mode="quick"]');
console.log('setup visible', await visible('#startBtn'), 'tracks', await page.evaluate(() => document.querySelectorAll('[data-track]').length), 'cars', await page.evaluate(() => document.querySelectorAll('[data-car]').length));
await click('[data-track="canyon"]');
await click('[data-car="x"]');
await click('[data-diff="hard"]');
console.log('summary', (await text('#setupSummary')).replace(/\s+/g, ' '));
await click('[data-mode-tab="timetrial"]');
console.log('tt title', await text('#setupTitle'), 'summary', (await text('#setupSummary')).replace(/\s+/g, ' '));

await click('#startBtn');
console.log('countdown', await page.evaluate(() => ({ state: window.__game.state, cars: window.__game.cars.length, mode: window.__game.raceConfig.mode, track: window.__game.track.name })));

const sim = await page.evaluate(async () => {
  const game = window.__game;
  const { AIDriver } = await import('./src/ai.js');
  game.state = 'racing';
  game.raceTime = 0;
  game.countdown = 0;
  for (const c of game.cars) c.lapStart = 0;
  const ai = new AIDriver(game.player, 99, { skill: 0.93, speedScale: 0.94, rubber: 0, lane: 0 });
  game.input.update = () => ai.update(1 / 60, game.player.raceDist, game.raceTime);
  const quick = [];
  for (let i = 0; i < 400; i++) game.update(1 / 60);
  quick.push({ t: +game.raceTime.toFixed(1), speed: Math.round(game.player.speed * 3.6), idx: game.player.trackIndex });
  game.pause();
  const paused = game.state;
  game.resume();
  const resumed = game.state;
  let steps = 0;
  for (; steps < 30000; steps++) {
    game.update(1 / 60);
    if (game.state === 'results') break;
  }
  return {
    quick, paused, resumed, steps,
    finalState: game.state,
    lap: game.player.lap,
    finished: game.player.finished,
    lapTimes: game.player.lapTimes.map((t) => +t.toFixed(2)),
  };
});
console.log('sim', sim);
await page.waitForTimeout(600);
console.log('results visible', await visible('.screen-results.active'), 'title', await text('#resultTitle'), 'order rows', await page.evaluate(() => document.querySelectorAll('#resultOrder .order-row').length));
console.log('records after TT', await page.evaluate(() => JSON.parse(localStorage.getItem('thunderRush2.replica.v1')).best));

const actions = await page.evaluate(() => [...document.querySelectorAll('#resultActions button')].map((b) => b.textContent));
console.log('result actions', actions);
await click('#resultActions button:last-child');
console.log('back to', await page.evaluate(() => document.querySelector('.screen.active')?.dataset.screen));

await click('[data-nav="garage"]');
console.log('garage', await text('#garageName'), await text('#garageIndex'), 'stats', await page.evaluate(() => document.querySelectorAll('#garageStats .stat').length));
const before = await text('#garageName');
await click('#garageNext');
const after = await text('#garageName');
console.log('garage cycle', before, '->', after, 'changed', before !== after);

await click('[data-nav="settings"]');
console.log('settings toggles', await page.evaluate(() => ({
  sfx: document.getElementById('setSfx')?.checked,
  music: document.getElementById('setMusic')?.checked,
  camera: [...document.querySelectorAll('#setCamera button')].map((b) => b.className),
  quality: [...document.querySelectorAll('#setQuality button')].map((b) => [b.textContent, b.className]),
})));
await page.evaluate(() => document.querySelector('#setQuality button:last-child').click());
console.log('quality saved', await page.evaluate(() => JSON.parse(localStorage.getItem('thunderRush2.replica.v1')).settings.quality));
await page.evaluate(() => document.querySelector('#setCamera button:last-child').click());
console.log('camera saved', await page.evaluate(() => JSON.parse(localStorage.getItem('thunderRush2.replica.v1')).settings.camera));

await click('[data-nav="records"]');
console.log('records cards', await page.evaluate(() => document.querySelectorAll('.record-card').length), 'text', (await text('#recordsBody')).replace(/\s+/g, ' ').slice(0, 140));

console.log('ERRORS', errors);
await page.screenshot({ path: '/tmp/tr-records.png' });
await browser.close();
