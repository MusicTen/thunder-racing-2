import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: false, args: ['--window-position=20,20'] });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto('http://localhost:4173/', { waitUntil: 'load', timeout: 60000 });
await page.waitForTimeout(500);
await page.waitForFunction(async () => (await import('./src/model-assets.js')).modelsReady(), null, { timeout: 30000 });
await page.waitForTimeout(500);
const out = await page.evaluate(async () => {
  const { CARS } = await import('./src/trackData.js');
  const THREE = await import('./vendor/three.module.min.js');
  const g = window.__game;
  const res = {};
  for (const def of CARS) {
    g.setGarageCar(def.id, true);
    const m = g.garageCarModel;
    const img = m.bodyMat?.map?.image;
    let colors = null;
    if (img) {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const counts = {};
      for (let i = 0; i < d.length; i += 4 * 97) {
        const key = `${d[i]},${d[i+1]},${d[i+2]}`;
        counts[key] = (counts[key] || 0) + 1;
      }
      colors = Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,n])=>[k,n]);
    }
    const box = new THREE.Box3().setFromObject(m.group);
    const size = box.getSize(new THREE.Vector3());
    res[def.id] = { color: def.color, model: def.model, size: [size.x,size.y,size.z].map(v=>+v.toFixed(2)), colors };
  }
  return res;
});
console.log(JSON.stringify(out, null, 2));
await browser.close();
