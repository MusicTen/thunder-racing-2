import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-position=20,20', '--window-size=1100,700'],
});

const viewports = [
  { name: 'iphone-se', width: 667, height: 375, scale: 2 },
  { name: 'android-compact', width: 740, height: 360, scale: 2.5 },
  { name: 'portrait', width: 390, height: 844, scale: 3 },
];

for (const vp of viewports) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    screen: { width: vp.width, height: vp.height },
    hasTouch: true, isMobile: true, deviceScaleFactor: vp.scale,
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForTimeout(1200);

  const info = await page.evaluate(() => {
    const rect = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: +r.x.toFixed(0), y: +r.y.toFixed(0), w: +r.width.toFixed(0), h: +r.height.toFixed(0), right: +r.right.toFixed(0), bottom: +r.bottom.toFixed(0), display: getComputedStyle(el).display };
    };
    const menu = rect('.menu-list');
    return {
      vw: innerWidth, vh: innerHeight,
      screenTouch: getComputedStyle(document.querySelector('.screen')).touchAction,
      bodyTouch: getComputedStyle(document.body).touchAction,
      menu, menuBottom: menu ? menu.bottom : null,
      titleWrap: rect('.title-wrap'),
      scrollH: document.querySelector('.screen-title').scrollHeight,
      clientH: document.querySelector('.screen-title').clientHeight,
      installVisible: getComputedStyle(document.getElementById('installBtn')).display,
    };
  });
  console.log('\n###', vp.name, `${vp.width}x${vp.height}`, JSON.stringify(info));

  await page.evaluate(() => document.querySelector('[data-nav="setup"][data-mode="quick"]').click());
  await page.waitForTimeout(300);
  const setup = await page.evaluate(() => {
    const sc = document.querySelector('.screen-setup');
    const r = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: +b.x.toFixed(0), y: +b.y.toFixed(0), w: +b.width.toFixed(0), h: +b.height.toFixed(0), right: +b.right.toFixed(0), bottom: +b.bottom.toFixed(0) };
    };
    return {
      scrollH: sc.scrollHeight, clientH: sc.clientHeight, scrollable: sc.scrollHeight > sc.clientHeight + 2,
      start: r('#startBtn'), track: r('.track-list'), cars: r('.car-list'),
      grid: r('.setup-grid'), side: r('.setup-side'),
      overlapStartTrack: (() => {
        const a = r('#startBtn'), b = r('.car-list');
        return a && b && a.y < b.bottom && b.y < a.bottom && a.x < b.right && b.x < a.right;
      })(),
    };
  });
  console.log('setup', JSON.stringify(setup));
  if (setup.scrollable) {
    const cdp = await ctx.newCDPSession(page);
    const before = await page.evaluate(() => document.querySelector('.screen-setup').scrollTop);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vp.width * 0.5, y: vp.height * 0.72 }] });
    for (let k = 1; k <= 8; k++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: vp.width * 0.5, y: vp.height * 0.72 - k * 14 }] });
      await page.waitForTimeout(20);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);
    const after = await page.evaluate(() => document.querySelector('.screen-setup').scrollTop);
    console.log('swipe scroll', before, '->', after, 'moved', after > before + 20);
    await page.evaluate(() => { document.querySelector('.screen-setup').scrollTop = 400; });
    await page.waitForTimeout(150);
    console.log('scrolled', await page.evaluate(() => document.querySelector('.screen-setup').scrollTop), 'start', await page.evaluate(() => {
      const r = document.getElementById('startBtn').getBoundingClientRect();
      return { y: +r.y.toFixed(0), bottom: +r.bottom.toFixed(0), vh: innerHeight };
    }));
  }
  await page.screenshot({ path: `/tmp/tr-layout-${vp.name}-setup.png` });

  await page.evaluate(() => document.getElementById('startBtn').click());
  await page.waitForTimeout(500);
  const hud = await page.evaluate(() => {
    const r = (s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: +b.x.toFixed(0), y: +b.y.toFixed(0), w: +b.width.toFixed(0), h: +b.height.toFixed(0), right: +b.right.toFixed(0), bottom: +b.bottom.toFixed(0), display: getComputedStyle(el).display };
    };
    const overlap = (a, b) => a && b && a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
    const o = { speedo: r('.speedo'), nitro: r('.nitro-wrap'), lap: r('.hud-lap'), time: r('.hud-time'), minimap: r('.minimap-wrap'), left: r('.tc-left'), right: r('.tc-right'), brake: r('.tc-brake'), btnNitro: r('.tc-nitro'), pause: r('#pauseBtn') };
    return {
      o,
      overlaps: {
        speedoLeft: overlap(o.speedo, o.left), speedoRight: overlap(o.speedo, o.right),
        nitroBrake: overlap(o.nitro, o.brake), nitroNitro: overlap(o.nitro, o.btnNitro),
        minimapTime: overlap(o.minimap, o.time), minimapPause: overlap(o.minimap, o.pause),
        lapMinimap: overlap(o.lap, o.minimap),
      },
      state: window.__game.state,
    };
  });
  console.log('hud', JSON.stringify(hud));
  await page.screenshot({ path: `/tmp/tr-layout-${vp.name}-hud.png` });
  console.log('errors', errors);
  await ctx.close();
}

await browser.close();
