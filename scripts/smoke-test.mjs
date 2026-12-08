/**
 * 端到端冒烟测试：
 *   标题页 → 快速比赛 → 3 圈完赛 → 结果页
 *
 * 用法：先启动 `npm start`（或脚本会自动拉起本地静态服务器），再运行 `npm test`。
 * 任何 console error / pageerror 都会让测试失败，并输出截图便于排查。
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync, readFileSync } from 'node:fs';

const BASE = process.env.THUNDER_URL || 'http://localhost:4173/';
const CHROME =
  process.env.CHROME_PATH ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOT = process.env.SMOKE_SHOT || '/tmp/thunder-smoke.png';

let server = null;

async function isUp() {
  try {
    const res = await fetch(BASE, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isUp()) return;
  if (!existsSync('www')) throw new Error('找不到 www 目录，请在项目根目录运行 npm test');
  server = spawn(process.execPath, ['scripts/serve.mjs'], {
    env: { ...process.env, PORT: String(new URL(BASE).port || 4173), HOST: '127.0.0.1' },
    stdio: 'ignore',
    detached: false,
  });
  for (let i = 0; i < 40; i++) {
    await delay(250);
    if (await isUp()) return;
  }
  throw new Error('本地服务器启动超时（端口 4173）');
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function checkVehicleMeshes() {
  for (const name of ['thunder-gt', 'spectral-rs', 'italia-v8', 'italia-grid', 'italia-grid-far', 'spectral-rs-far', 'thunder-gt-far',
    'endurance', 'endurance-far', 'rally', 'rally-far', 'coast-gt', 'coast-gt-far']) {
    const binary = readFileSync(new URL('../www/models/' + name + '.glb', import.meta.url));
    assert(binary.readUInt32LE(8) === binary.length, name + ' GLB 文件不完整');
    const end = 20 + binary.readUInt32LE(12);
    const gltf = JSON.parse(binary.toString('utf8', 20, end));
    for (const mesh of gltf.meshes) {
      for (const primitive of mesh.primitives) {
        if (name.startsWith('coast-gt')) {
          assert(primitive.attributes.TEXCOORD_0 !== undefined, name + ' 缺少材质 UV');
        }
        const counts = Object.values(primitive.attributes).map(index => gltf.accessors[index].count);
        assert(counts.every(count => count === counts[0]), name + ' 顶点属性数不匹配');
      }
    }
  }
}

async function main() {
  checkVehicleMeshes();
  await ensureServer();

  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      '--disable-gpu-sandbox',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1000, height: 660 } });
  page.setDefaultTimeout(30000);

  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });

  let failed = false;
  try {
    await page.addInitScript(() => {
      if (localStorage.getItem('thunderRush2.replica.v1')) return;
      localStorage.setItem('thunderRush2.replica.v1', JSON.stringify({
        settingsVersion: 2,
        settings: {
          steering: 'buttons', camera: 'chase', quality: 'low',
          sfx: false, music: false, haptics: false, tiltInvert: false, volume: 0,
        },
        best: {}, car: 'gt', difficulty: 'normal',
      }));
    });
    await page.goto(BASE, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__game?.garageCarModel.external &&
      document.getElementById('boot').classList.contains('gone'));

    // 标题页
    const title = await page.evaluate(() => ({
      screen: document.querySelector('.screen.active')?.dataset.screen,
      heading: document.querySelector('.screen-title h1')?.getAttribute('aria-label') || document.querySelector('.screen-title h1')?.textContent?.trim(),
      game: !!window.__game,
    }));
    assert(title.game, '游戏初始化失败（window.__game 不存在）');
    assert(title.screen === 'title', `启动后应停留在标题页，实际为 ${title.screen}`);
    assert(title.heading && title.heading.includes('雷霆'), '标题页未渲染游戏标题');

    // 快速比赛 → 开始
    await page.evaluate(() => document.querySelector('[data-nav="setup"][data-mode="quick"]').click());
    await page.waitForTimeout(350);
    assert(
      await page.evaluate(() => document.querySelector('.screen.active')?.dataset.screen === 'setup'),
      '未进入比赛设置页',
    );
    await page.evaluate(() => document.getElementById('startBtn').click());
    await page.waitForTimeout(700);
    assert(
      await page.evaluate(() => ['countdown', 'racing'].includes(window.__game.state)),
      '点击开始后未进入倒计时/比赛',
    );

    // Exercise the actual keyboard bindings, before the accelerated race.
    for (const [key, expected] of [['ArrowLeft', 'left'], ['ArrowRight', 'right'], ['Shift', 'boost'], ['Space', 'brake']]) {
      await page.keyboard.down(key);
      const input = await page.evaluate(() => ({ ...window.__game.input.update(1 / 60) }));
      await page.keyboard.up(key);
      const ok = { left: input.steer > 0, right: input.steer < 0, boost: input.nitro, brake: input.brake > 0 };
      assert(ok[expected], key + ' 的驾驶输入不正确');
    }

    // 用 AI 驾驶玩家车辆，快速模拟整场比赛，避免真实等待 3 圈。
    const race = await page.evaluate(async () => {
      const game = window.__game;
      const { AIDriver } = await import('./src/ai.js');
      game.state = 'racing';
      game.raceTime = 0;
      game.countdown = 0;
      for (const c of game.cars) c.lapStart = 0;
      const ai = new AIDriver(game.player, 2024, {
        skill: 0.92, speedScale: 0.92, rubber: 0, lane: 0,
      });
      game.input.update = () => ai.update(1 / 60, game.player.raceDist, game.raceTime);

      const dt = 1 / 60;
      let steps = 0;
      let priorGear = game.player.gear, shiftRpm = 0, torqueCut = false, rpmDrop = false;
      for (; steps < 36000; steps++) {
        game.update(dt);
        const car = game.player;
        if (car.gear > priorGear) {
          shiftRpm = car.rpm;
          torqueCut ||= car.engineLoad === 0 && car.shiftTime > 0;
        }
        if (car.shiftTime > 0 && shiftRpm-car.rpm > 500) rpmDrop = true;
        priorGear = car.gear;
        if (game.state === 'results') break;
      }

      const p = game.player;
      return {
        steps, torqueCut, rpmDrop,
        state: game.state,
        laps: p.lap,
        lapTimes: p.lapTimes.map((t) => +t.toFixed(3)),
        finished: p.finished,
        screen: document.querySelector('.screen.active')?.dataset.screen,
        resultTitle: document.getElementById('resultTitle')?.textContent?.trim(),
        resultSub: document.getElementById('resultSub')?.textContent?.trim(),
        orderRows: [...document.querySelectorAll('#resultOrder .order-row')]
          .slice(0, 6)
          .map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
      };
    });

    assert(race.state === 'results', `模拟比赛未结束，state=${race.state}，steps=${race.steps}`);
    assert(race.torqueCut && race.rpmDrop, '升挡时应短暂卸载扭矩并降低转速');
    assert(race.finished, '玩家未完成 3 圈');
    assert(race.lapTimes.length >= 3, `圈速记录不足 3 圈：${race.lapTimes.length}`);
    assert(race.screen === 'results', `未显示结果页，当前为 ${race.screen}`);
    assert(race.orderRows.length >= 2, '结果页未渲染名次列表');

    await page.waitForTimeout(400);
    await page.screenshot({ path: SHOT, timeout: 90000 });

    console.log('✔ 标题页：' + title.heading);
    console.log(`✔ 完赛：${race.lapTimes.length} 圈，用时 ${race.lapTimes.reduce((a, b) => a + b, 0).toFixed(2)}s`);
    console.log('✔ 结果页：' + (race.resultTitle || '—') + ' / ' + (race.resultSub || '—'));
    console.log('✔ 截图：' + SHOT);
    if (errors.length) throw new Error('运行期间出现错误：\n' + errors.join('\n'));
    console.log('SMOKE OK');
  } catch (err) {
    failed = true;
    await page.screenshot({ path: SHOT, timeout: 90000 }).catch(() => {});
    console.error('SMOKE FAILED:', err.message);
    if (errors.length) console.error(errors.join('\n'));
    console.error('截图：' + SHOT);
  } finally {
    await browser.close().catch(() => {});
    if (server) server.kill();
    process.exit(failed ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(err);
  if (server) server.kill();
  process.exit(1);
});
