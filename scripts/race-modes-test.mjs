// Run against npm start. Both browsers use isolated storage and synthetic touch input.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-swiftshader'],
});
const root = process.env.THUNDER_URL || 'http://localhost:4173/';
try {
  const contexts = await Promise.all(
    [0, 1].map(() =>
      browser.newContext({
        serviceWorkers: 'block',
        viewport: { width: 844, height: 390 },
        hasTouch: true,
        isMobile: true,
      }),
    ),
  );
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  const [host, guest] = pages;
  const errors = [];
  for (const p of pages) {
    p.on('pageerror', (err) => errors.push(err.message));
    p.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
  }
  await Promise.all(
    pages.map(async (p) => {
      await p.addInitScript(() =>
        localStorage.setItem(
          'thunderRush2.replica.v1',
          JSON.stringify({
            settingsVersion: 2,
            settings: { steering: 'buttons', quality: 'low', sfx: false, music: false },
            car: 'gt',
          }),
        ),
      );
      await p.goto(root);
      await p.waitForFunction(
        () => window.__game && document.querySelector('#boot').classList.contains('gone'),
      );
      await p.click('[data-nav="room"]');
    }),
  );
  await host.click('#roomCreate');
  await host.waitForFunction(() => window.__game.room.session?.code);
  const code = await host.locator('#roomNumber').textContent();
  await guest.fill('#roomCode', code);
  await guest.click('#roomJoin');
  await host.waitForFunction(() => !document.querySelector('#roomStart').disabled);
  await host.click('#roomStart');
  await Promise.all(
    pages.map((p) =>
      p.waitForFunction(() => window.__game?.state === 'racing', null, { timeout: 90000 }),
    ),
  );
  const session = await host.evaluate(() => ({
    cars: __game.cars.length,
    drivers: __game.room.inputs.size,
  }));
  assert.equal(session.cars, 2);
  await guest.locator('[data-action="right"]').dispatchEvent('pointerdown', { pointerId: 11 });
  await host.waitForFunction(
    () => [...__game.room.inputs.values()].some((input) => input.steer < -0.8),
    null,
    { timeout: 20000 },
  );
  await guest.locator('[data-action="right"]').dispatchEvent('pointerup', { pointerId: 11 });
  const synced = await guest.evaluate(() => ({
    time: __game.raceTime,
    cars: __game.cars.map((c) => Math.round(c.displaySpeed)),
  }));
  await host.evaluate(() => {
    const pickup = __game.track.pickups[0];
    pickup.active = pickup.group.visible = false;
    pickup.respawnAt = __game.raceTime + 20;
  });
  await guest.waitForFunction(() => !__game.track.pickups[0].active);
  assert.equal(await guest.evaluate(() => {
    __game.room.renderGuest(.05);
    return __game.track.pickups[0].group.visible;
  }), false, '客机应保持房主同步的道具拾取状态');
  await guest.waitForFunction(() => __game.player.rpm > 1200);
  assert.equal(await guest.evaluate(() => {
    const car = __game.player;
    return document.querySelector('#hudGear').textContent === String(car.gear)
      && document.querySelector('#hudRpm').textContent === (car.rpm/1000).toFixed(1);
  }), true, '客机仪表应使用收到的挡位与转速');
  console.log('LAN and touch', session, synced);
  await guest.evaluate(() => {
    __game.ui.showPause();
    document.querySelector('#quitBtn').click();
  });
  await host.evaluate(() => {
    __game.ui.showPause();
    document.querySelector('#quitBtn').click();
  });
  await guest.close();
  const checks = await host.evaluate(async () => {
    const g = __game,
      ui = __ui;
    const { TRACKS } = await import('./src/trackData.js');
    const { AIDriver } = await import('./src/ai.js');
    const checks = [];
    function simulate(limit = 10000) {
      const saved = g.input.update.bind(g.input),
        ai = new AIDriver(g.player, 123, { skill: 0.95, speedScale: 0.95, lane: 0, rubber: 0 });
      g.input.update = () => ai.update(1 / 30, g.player.raceDist, g.raceTime);
      for (let i = 0; i < limit && g.state !== 'results'; i++) g.update(1 / 30);
      g.input.update = saved;
      if (g.state !== 'results')
        throw Error('timeout ' + g.track.name + ' ' + g.player.lap + ' ' + g.player.raceDist);
    }
    for (const [mode, track] of [
      ['survival', 'speedway'],
      ['arcade', 'canyon'],
      ['timetrial', 'glacier'],
    ]) {
      g.quitToMenu();
      ui.trackId = track;
      ui.openSetup(mode);
      ui.startRace();
      simulate();
      checks.push({
        mode,
        track,
        place: g.player.place,
        laps: g.player.lapTimes.length,
        outcome: g.outcome,
        title: document.querySelector('#resultTitle').textContent,
      });
    }
    g.quitToMenu();
    ui.openSetup('career');
    ui.startRace();
    let cups = 0;
    while (ui.champ && cups < 3) {
      simulate();
      cups++;
      document.querySelector('#resultActions button').click();
    }
    checks.push({
      mode: 'career',
      rounds: cups,
      credits: __storage.data.credits,
      title: document.querySelector('#resultTitle').textContent,
    });
    for (const track of TRACKS) {
      g.quitToMenu();
      ui.trackId = track.id;
      ui.openSetup('timetrial');
      ui.startRace();
      const branch = g.track.shortcut;
      if (!branch) throw Error('missing shortcut ' + track.id);
      const middle = branch.samples[Math.floor(branch.samples.length / 2)];
      if (!g.track.nearest(middle.pos, middle.index).onShortcut)
        throw Error('bad shortcut ' + track.id);
      simulate();
      if (g.player.lapTimes.length !== 3) throw Error('lap count ' + track.id);
    }
    const before = __storage.data.credits;
    const bought = __storage.purchase('gt', 'engine');
    if (bought && __storage.data.credits !== before - 250) throw Error('upgrade cost');
    checks.push({ bought });
    return checks;
  });
  console.log(JSON.stringify(checks));
  assert(checks.find((c) => c.mode === 'timetrial').laps === 3);
  assert.equal(checks.find((c) => c.mode === 'career').rounds, 2);
  assert.equal(checks.at(-1).bought, true);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
