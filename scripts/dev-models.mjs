import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20', '--window-size=1280,800'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(30000);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(800);
console.log('model ready', await page.evaluate(async () => {
  const { modelsReady } = await import('./src/model-assets.js');
  return modelsReady();
}));
const loaded = await page.waitForFunction(async () => {
  const { modelsReady } = await import('./src/model-assets.js');
  return modelsReady();
}, null, { timeout: 30000 }).then(() => true).catch(() => false);
console.log('waited ready', loaded);
await page.waitForTimeout(600);

const info = await page.evaluate(() => {
  const g = window.__game;
  const model = g.garageCarModel;
  const meshes = [];
  model?.group.traverse((o) => { if (o.isMesh) meshes.push({ name: o.name, mat: o.material?.type, map: !!o.material?.map, tris: o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position?.count / 3 }); });
  return {
    hasModel: !!model,
    external: !!model?.external,
    wheels: model?.wheels?.length,
    flames: model?.flames?.length,
    meshes,
    box: model ? (() => {
      const THREE = window.__THREE;
      return null;
    })() : null,
    state: g.state,
  };
});
console.log('garage model', JSON.stringify(info, null, 2));

await page.evaluate(() => document.querySelector('[data-nav="setup"][data-mode="quick"]').click());
await page.waitForTimeout(200);
await page.evaluate(() => document.getElementById('startBtn').click());
await page.waitForTimeout(700);
const race = await page.evaluate(() => {
  const g = window.__game;
  const car = g.player;
  const meshes = [];
  car.model.group.traverse((o) => { if (o.isMesh) meshes.push({ name: o.name, map: !!o.material?.map, tris: o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position?.count / 3 }); });
  return {
    state: g.state, cars: g.cars.length,
    external: g.cars.map((c) => !!c.model.external),
    playerMeshes: meshes.length,
    wheels: car.model.wheels.length,
    flames: car.model.flames.length,
    speed: car.speed,
    pos: [car.pos.x, car.pos.y, car.pos.z].map((v) => +v.toFixed(2)),
    render: g.renderer.info.render,
  };
});
console.log('race', JSON.stringify(race, null, 2));
await page.screenshot({ path: '/tmp/tr-models-race.png' });

// Run a few seconds of AI driving to ensure wheels/flames don't throw
await page.evaluate(async () => {
  const game = window.__game;
  const { AIDriver } = await import('./src/ai.js');
  game.state = 'racing';
  game.countdown = 0;
  game.raceTime = 0;
  const ai = new AIDriver(game.player, 7, { skill: 0.9, speedScale: 0.9, rubber: 0, lane: 0 });
  game.input.update = () => ai.update(1 / 60, game.player.raceDist, game.raceTime);
  for (let i = 0; i < 900; i++) game.update(1 / 60);
});
await page.waitForTimeout(300);
console.log('after sim', await page.evaluate(() => ({
  state: window.__game.state,
  speed: Math.round(window.__game.player.speed * 3.6),
  boost: window.__game.player.boosting,
  wheelRot: window.__game.player.model.wheels[0]?.node.rotation.x,
  calls: window.__game.renderer.info.render.calls,
})));
console.log('ERRORS', errors.slice(0, 20));
await page.screenshot({ path: '/tmp/tr-models-sim.png' });
await browser.close();
