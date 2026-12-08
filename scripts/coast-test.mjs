// Usage: start the game service, then run npm run test:coast.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base=process.env.THUNDER_URL || 'http://localhost:4173/';
const browser=await chromium.launch({
  executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args:['--enable-unsafe-swiftshader'],
});
try {
  // Returning players can have the previous game's unversioned modules in a cache.
  const returning=await browser.newContext({serviceWorkers:'block'});
  await returning.route(/\/src\/model-assets\.js$/,route=>route.fulfill({
    contentType:'text/javascript',body:'export const previousRelease = true;'
  }));
  const first=await returning.newPage();
  await first.goto(new URL('coast.html',base.endsWith('/')?base:base+'/').href);
  await first.waitForFunction(()=>Number(document.querySelector('#speed')?.textContent)>0,null,{timeout:90000});
  await returning.close();
  const context=await browser.newContext({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  const page=await context.newPage();
  page.setDefaultTimeout(90000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelector('#boot').classList.contains('gone'));
  await page.getByRole('link',{name:/无限海岸线/}).click();
  await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>0);
  await page.tap('#camera');
  assert.match(await page.locator('#camera').textContent(),/追车/);
  await page.keyboard.down('Space');
  await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)<80);
  await page.keyboard.up('Space');
  await page.tap('#pause');
  const stopped=await page.locator('#distance').textContent();
  await page.waitForTimeout(250);
  assert.equal(await page.locator('#distance').textContent(),stopped);
  await page.tap('#pause');
  await page.keyboard.down('Shift');
  await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>130);
  await page.keyboard.up('Shift');
  await page.tap('#pause');

  // Cross 100 km, checking the shared road edge and the number of live sections.
  const result=await page.evaluate(async()=>{
    const T=await import('./vendor/three.module.min.js');
    const {CoastalRoad,SECTION}=await import('./src/coast-road.js?v=2');
    const {getCar}=await import('./src/trackData.js');
    const {buildExternalCar}=await import('./src/model-assets.js?coast=2');
    const car=buildExternalCar(getCar('coast-gt'),1,true);
    const before=car.wheels[0].node.rotation.x;car.spinWheels(.1,35);car.setSteer(.6);car.setBrake(true);
    const bindings=!!(car.bodyMat && car.brakeMat && car.wheels.length===4 && car.frontPivots.length===2
      && car.wheels[0].node.rotation.x!==before && car.frontPivots.every(o=>o.rotation.y>0));
    const {wheelExposure}=await import('./src/coast-finish.js');
    const exposure=wheelExposure(car);
    const spoke=car.wheels[0].node.children.find(n=>n.material.name==='spoke');
    exposure(36);
    const fast=!spoke.visible;
    exposure(0);
    const finishes=!!(fast && spoke.visible && car.bodyMat.roughnessMap &&
      car.materials.some(m=>m.name==='tyre' && m.bumpMap) &&
      car.materials.some(m=>m.name==='woven splitter' && m.map));
    const scene=new T.Scene(),road=new CoastalRoad(scene,null,null);
    let maxGap=0, sections=0;
    for(const distance of [0, SECTION-.01, SECTION+.01, 415,13000,100001]){
      road.update(distance);
      const i=Math.floor(distance/SECTION), current=road.sections.get(i),next=road.sections.get(i+1);
      const end=current.children[0].geometry.attributes.position, start=next.children[0].geometry.attributes.position;
      for(const edge of [0,1]){
        const a=new T.Vector3().fromBufferAttribute(end,end.count-2+edge).add(current.position);
        const b=new T.Vector3().fromBufferAttribute(start,edge).add(next.position);
        maxGap=Math.max(maxGap,a.distanceTo(b));
      }
      sections=Math.max(sections,scene.children.length);
    }
    return {bindings,finishes,maxGap,sections};
  });
  assert.ok(result.bindings);
  assert.ok(result.finishes);
  assert.equal(result.sections,11);
  assert.ok(result.maxGap<.00003,JSON.stringify(result));
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(()=>Number(document.querySelector('#speed').textContent)>0);
  await page.getByRole('link',{name:'返回赛事大厅'}).click();
  await page.waitForFunction(()=>document.querySelector('#boot')?.classList.contains('gone'));
  await page.click('[data-mode="timetrial"]');
  await page.locator('[data-car="coast-gt"]').press('Enter');
  await page.click('#startBtn');
  await page.waitForFunction(()=>window.__game?.player?.def.id==='coast-gt' && window.__game.player.model.external);
  assert.deepEqual(errors,[]);
  console.log('COAST OK',JSON.stringify(result),'touch camera, brake, boost, pause, offline entry and normal race');
} finally {
  await browser.close();
}
