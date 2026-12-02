import { chromium } from 'playwright-core';
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20', '--window-size=1000,660'],
});
const page = await browser.newPage({ viewport: { width: 1000, height: 660 } });
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(1200);
await page.evaluate(() => {
  localStorage.setItem('thunderRush2.replica.v1', JSON.stringify({
    settings: { steering: 'buttons', camera: 'chase', quality: 'low', sfx: false, music: false, haptics: false, tiltInvert: false, volume: 0 },
    best: {}, car: 'gt', difficulty: 'normal',
  }));
});
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(1500);
await page.evaluate(() => document.querySelector('[data-nav="setup"][data-mode="quick"]').click());
await page.waitForTimeout(300);
await page.evaluate(() => document.getElementById('startBtn').click());
await page.waitForTimeout(500);

const result = await page.evaluate(async () => {
  const game = window.__game;
  const { AIDriver } = await import('./src/ai.js');
  game.state = 'racing';
  game.raceTime = 0;
  game.countdown = 0;
  for (const c of game.cars) { c.lapStart = 0; c.currentLapTime = 0; c.raceDist = c.raceDist; }
  const ai = new AIDriver(game.player, 12345, { skill: 0.9, speedScale: 0.9, rubber: 0, lane: 0 });
  game.input.update = () => ai.update(1 / 60, game.player.raceDist, game.raceTime);
  const log = [];
  let steps = 0;
  const dt = 1 / 60;
  for (; steps < 30000; steps++) {
    game.update(dt);
    if (steps % 600 === 0) {
      const p = game.player;
      log.push({
        t: +game.raceTime.toFixed(1), state: game.state,
        lap: p.lap, idx: p.trackIndex, speed: Math.round(p.speed * 3.6),
        place: p.place, dist: Math.round(p.raceDist), off: p.offroad,
      });
    }
    if (game.state === 'results') break;
    if (game.player.finished) { game.update(dt); }
  }
  const cars = game.cars.map((c) => ({
    name: c.isPlayer ? 'player' : c.driverName,
    lap: c.lap, idx: c.trackIndex, finished: c.finished,
    speed: Math.round(c.speed * 3.6), place: c.place,
    off: c.offroad, dist: Math.round(c.raceDist),
    lapTimes: c.lapTimes.map((t) => +t.toFixed(2)),
  }));
  return {
    steps, raceTime: +game.raceTime.toFixed(2), state: game.state,
    playerFinished: game.player.finished, playerLaps: game.player.lap,
    finishOrder: game.finishOrderList.map((c) => (c.isPlayer ? 'player' : c.driverName)),
    lapTimes: game.player.lapTimes.map((t) => +t.toFixed(2)),
    cars, log: log.slice(-8),
    best: game.player.bestLap,
  };
});
console.log(JSON.stringify(result, null, 2));
console.log('ERRORS', errors);
await page.screenshot({ path: '/tmp/tr-sim.png' });
await browser.close();
