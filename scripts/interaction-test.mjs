// Use a separate touch-enabled browser context so testing never changes a player's save.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const key = 'thunderRush2.replica.v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      settingsVersion: 2, settings: { steering: 'tilt', quality: 'low', haptics: false, sfx: false, music: false },
    }));
    window.permissionCalls = 0;
    DeviceOrientationEvent.requestPermission = () => {
      window.permissionCalls++;
      return new Promise(resolve => { window.answerPermission = resolve; });
    };
    window.vibrations = [];
    navigator.vibrate = ms => { window.vibrations.push(ms); return true; };
    window.sendReading = value => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {
      beta: value, gamma: value,
    }));
  });
  await page.goto(process.env.THUNDER_URL || 'http://localhost:4173/');
  await page.waitForSelector('#boot.gone', { state: 'attached' });
  assert.equal(await page.evaluate(() => permissionCalls), 0);
  await page.click('[data-nav="settings"]');
  const tilt = page.locator('#setSteer [data-steer=tilt]');
  const buttons = page.locator('#setSteer [data-steer=buttons]');
  await tilt.tap();
  await tilt.tap();
  assert.equal(await page.evaluate(() => permissionCalls), 1);
  await buttons.tap();
  await page.evaluate(() => answerPermission('granted'));
  assert.equal(await page.evaluate(() => __game.input.tiltPhase), 'idle');
  await tilt.tap();
  await page.evaluate(() => answerPermission('denied'));
  await page.waitForFunction(() => __storage.settings.steering === 'buttons');
  assert.match(await page.locator('.screen-settings [data-tilt-status]').textContent(), /权限/);
  await tilt.tap();
  await page.evaluate(() => answerPermission('granted'));
  await page.evaluate(() => sendReading(null));
  await page.waitForFunction(() => __game.input.tiltPhase === 'unavailable');
  assert.match(await page.locator('.screen-settings [data-tilt-status]').textContent(), /未收到/);
  await tilt.tap();
  await page.evaluate(() => answerPermission('granted'));
  await page.evaluate(() => { sendReading(12); sendReading(24); });
  assert.ok(await page.evaluate(() => Math.abs(__game.input.update(.1).steer) > .4));
  await page.tap('#calibrateBtn');
  assert.equal(await page.evaluate(() => __game.input.tiltPhase), 'sampling');
  await page.evaluate(() => sendReading(0));
  assert.ok(await page.evaluate(() => __game.input.tiltPhase === 'ready' && __game.input.update(.1).steer === 0
    && __game.input.tiltNeutral === 0));
  await page.tap('#calibrateBtn');
  await page.waitForFunction(() => __storage.settings.steering === 'buttons');
  assert.equal(await buttons.getAttribute('aria-pressed'), 'true');
  await page.click('.screen-settings [data-back]');
  await page.click('[data-mode="quick"]');
  assert.equal(await page.locator('#steerSeg [data-steer=buttons]').getAttribute('aria-pressed'), 'true');
  for (const selector of ['[data-mode-tab=timetrial]', '[data-track=canyon]', '[data-car=rs]', '[data-diff=normal]']) {
    await page.locator(selector).press('Enter');
    assert.equal(await page.evaluate(() => __ui.screen), 'setup', selector);
    assert.ok(await page.locator(selector).evaluate(el => el.classList.contains('active')));
  }
  await page.locator('#startBtn').press('Enter');
  assert.equal(await page.evaluate(() => __game.raceConfig.carId), 'rs');
  await page.click('#pauseBtn');
  await page.click('#quitBtn');
  await page.reload();
  await page.waitForSelector('#boot.gone', { state: 'attached' });
  await page.tap('#instantBtn');
  assert.deepEqual(await page.evaluate(() => [__game.raceConfig.mode, __game.raceConfig.carId, __storage.car]),
    ['instant', 'rs', 'rs']);
  await page.tap('[data-action=nitro]');
  assert.deepEqual(await page.evaluate(() => vibrations), []);
  await page.tap('#pauseBtn');
  await page.tap('#quitBtn');
  await page.click('[data-nav="settings"]');
  await page.locator('label:has(#setHaptics)').tap();
  await page.click('.screen-settings [data-back]');
  await page.click('[data-mode="timetrial"]');
  await page.tap('#startBtn');
  await page.tap('[data-action=nitro]');
  assert.ok(await page.evaluate(() => vibrations.includes(8)));
  const recover = page.locator('#quickRecoverBtn');
  assert.equal(await recover.isVisible(), false);

  // Step the same car physics used by the game, holding a pose to reproduce sustained contact.
  const checks = await page.evaluate(() => {
    const g = __game, c = g.player, track = g.track;
    g.update = () => {}; // advance only on demand during these assertions
    g.state = 'racing';
    const idx = Math.floor(track.N / 5), s = track.sampleAt(idx);
    const run = (seconds, lateral, speed, backwards = false, brake = 0) => {
      for (let i = 0; i < seconds * 60; i++) {
        c.trackIndex = c.prevIndex = idx;
        c.pos.copy(s.pos).addScaledVector(s.right, lateral);
        c.heading = Math.atan2(s.tangent.x, s.tangent.z) + (backwards ? Math.PI : 0);
        c.velocity.copy(s.tangent).multiplyScalar(backwards ? -speed : speed);
        c.update(1 / 60, { steer: 0, throttle: 1, brake }, i / 60);
      }
      g._pushHud();
      return !document.querySelector('#quickRecoverBtn').hidden;
    };
    const wall = track.wallDist;
    const results = [
      run(2, 0, 25), run(.3, wall, 2), run(2, wall, 25), run(2, wall, 0, false, 1),
      run(2, wall, 2), run(.1, 0, 25), run(.5, 0, 15, true), run(2, 0, 15, true),
    ];
    c.airborne = true;
    results.push(g.canQuickRecover());
    c.airborne = false;
    const progress = c.raceDist;
    g.raceConfig.mode = 'network';
    g.resetPlayer();
    results.push(g.canQuickRecover(), c.wrongWayTimer >= 2 && c.raceDist === progress);
    g.raceConfig.mode = 'timetrial';
    return results;
  });
  assert.deepEqual(checks, [false, false, false, false, true, false, false, true, false, false, true]);
  await page.tap('#pauseBtn');
  assert.equal(await recover.isVisible(), false);
  await page.tap('#resumeBtn');
  await page.evaluate(() => __game._pushHud());
  await recover.tap();
  assert.equal(await recover.isVisible(), false);
  assert.ok(await page.evaluate(() => {
    const c = __game.player, s = __game.track.sampleAt(c.trackIndex);
    return c.pos.distanceTo(s.pos) < .01 && c.speed === 0 && !c.wrongWay && c.wrongWayTimer === 0;
  }));
  assert.deepEqual(errors, []);
  console.log('通过：键盘选择与发车、选车存档、传感器授权与校准、比赛震动、触屏脱困与联机限制');
} finally {
  await browser.close();
}
