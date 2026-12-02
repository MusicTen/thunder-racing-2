// Measure the same visible six-car grid on every run. Use CHROME_PATH to
// select the browser, THUNDER_URL to select an already-running game server.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({
    viewport: {width: 844, height: 390}, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
  await page.addInitScript(() => localStorage.setItem('thunderRush2.replica.v1',
    JSON.stringify({settingsVersion: 2, settings: {steering:'buttons', quality:'auto', sfx:false, music:false}})));
  await page.goto(process.env.THUNDER_URL || 'http://localhost:4180/');
  await page.waitForFunction(() => window.__game?.garageCarModel.external);
  await page.evaluate(() => {
    const g = window.__game;
    g.startRace({mode:'quick', difficulty:'normal', trackId:'coast', carId:'gt', seed:23});
    // Hold the formation and camera still so traffic or a crash cannot change the workload.
    g.state = 'paused';
    g.cars.forEach((car,i) => {
      const slot = g.track.startSlot(-Math.round((66-Math.floor(i/2)*7.2)/g.track.sampleSpacing), (i%2?1:-1)*2.35);
      car.resetAt(slot);
    });
    const p=g.player;
    g.camera.position.copy(p.pos).addScaledVector(p.forward,-9);
    g.camera.position.y+=4;
    g.camera.lookAt(p.pos.x+p.forward.x*12,p.pos.y+1,p.pos.z+p.forward.z*12);
    g.camera.updateMatrixWorld();
  });
  await page.waitForLoadState('networkidle');
  const report = await page.evaluate(async () => {
    const g = window.__game, r = g.renderer;
    const { Frustum, Matrix4, Box3 } = await import('./vendor/three.module.min.js');
    const frustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(g.camera.projectionMatrix,g.camera.matrixWorldInverse));
    const inView=g.cars.filter(c=>frustum.intersectsBox(new Box3().setFromObject(c.group))).length;
    if (inView !== 6) throw Error('Expected all six cars in frame');
    const samples=[];
    let previous=0;
    for (let i=0;i<85;i++) {
      const t = await new Promise(requestAnimationFrame);
      if (i>=25) samples.push(t-previous);
      g.render();
      previous=t;
    }
    samples.sort((a,b)=>a-b);
    const gl=r.getContext(), debug=gl.getExtension('WEBGL_debug_renderer_info');
    return {gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      cars:inView, buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight], frames:samples.length,
      medianMs:+samples[29].toFixed(1), p95Ms:+samples[56].toFixed(1),
      averageFps:+(samples.length*1000/samples.reduce((a,b)=>a+b)).toFixed(1),
      calls:r.info.render.calls, triangles:r.info.render.triangles};
  });
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
