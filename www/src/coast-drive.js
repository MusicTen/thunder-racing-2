import * as T from '../vendor/three.module.min.js';
import { loadCoastGT, buildExternalCar } from './model-assets.js?coast=2';
import { getCar } from './trackData.js?coast=1';
import { Input } from './input.js';
import { AudioManager } from './audio.js';
import { Storage } from './storage.js';
import { RGBELoader } from '../vendor/RGBELoader.js';
import { canvasTexture } from './util.js';
import { wheelExposure, roadReflections } from './coast-finish.js';
import { CoastalRoad, roadPoint, roadY, heading, makeSea } from './coast-road.js?v=2';

const byId=id=>document.getElementById(id);
const damp=T.MathUtils.damp;

// Keep the detailed mountains on the visible horizon, independent of the HDR
// probe. Mirror the edges to close the panorama without a vertical seam.
function bay(photo){
  const texture=canvasTexture(3072,1536,(c,w,h)=>{
    const sky=c.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,'#3b7fbe');sky.addColorStop(.37,'#81b2df');sky.addColorStop(.50,'#cedcec');sky.addColorStop(1,'#668ea5');
    c.fillStyle=sky;c.fillRect(0,0,w,h);
    const strip=document.createElement('canvas');strip.width=1024;strip.height=253;
    const r=strip.getContext('2d');r.drawImage(photo,0,0,1024,253);
    r.globalCompositeOperation='destination-in';
    const fade=r.createLinearGradient(0,0,0,253);
    for(const [y,a] of [[0,0],[.13,.91],[.75,.87],[.85,.54],[.895,0],[1,0]])fade.addColorStop(y,'rgba(0,0,0,'+a+')');
    r.fillStyle=fade;r.fillRect(0,0,1024,253);
    c.scale(.75,.75);
    for(let i=0;i<4;i++){
      c.save();c.translate(i*1024+(i%2?1024:0),0);c.scale(i%2?-1:1,1);
      c.drawImage(strip,0,852,1024,208);c.restore();
    }
  });
  texture.mapping=T.EquirectangularReflectionMapping;return texture;
}

async function start(){
  const renderer=new T.WebGLRenderer({canvas:byId('coast'),antialias:true,powerPreference:'high-performance'});
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.03;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const loader=new T.TextureLoader();
  const [tpl,roadTex,rockTex,panorama,coast]=await Promise.all([
    loadCoastGT(),loader.loadAsync('./art/race-asphalt.webp'),loader.loadAsync('./art/coast-limestone.webp'),
    new RGBELoader().loadAsync('./art/ocean-view-lookout.hdr'),
    new T.ImageLoader().loadAsync('./art/coast.jpg'),
  ]);
  if(!tpl)throw Error('车模加载失败');
  for(const tex of [roadTex,rockTex]){
    tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  }
  const scene=new T.Scene(), sky=panorama;
  sky.mapping=T.EquirectangularReflectionMapping;
  sky.wrapS=T.RepeatWrapping;
  scene.background=bay(coast);scene.backgroundRotation.y=-.55;
  scene.environment=sky;scene.environmentIntensity=.70;scene.backgroundIntensity=.98;
  scene.fog=new T.FogExp2('#b2c6ce',.0067);
  scene.add(new T.HemisphereLight('#e6f2ff','#8c7966',.55));
  const sun=new T.DirectionalLight('#fff2d9',3.45);
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-8,right:8,top:8,bottom:-8,near:1,far:60});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.015;sun.shadow.bias=-.0003;
  scene.add(sun,sun.target);
  const car=buildExternalCar(getCar('coast-gt'),1,true);
  const reflect=roadReflections(car,sky),exposeWheels=wheelExposure(car);
  // Broad undertray occlusion and four tight patches at the tyre contacts.
  car.shadow.material.map=canvasTexture(256,384,(c,w,h)=>{
    function patch(x,y,w,h,alpha){
      c.save();c.translate(x,y);c.scale(w,h);
      const gradient=c.createRadialGradient(0,0,.16,0,0,1);
      gradient.addColorStop(0,'rgba(0,0,0,'+alpha+')');gradient.addColorStop(1,'rgba(0,0,0,0)');
      c.fillStyle=gradient;c.fillRect(-1,-1,2,2);c.restore();
    }
    for(const y of [.27,.49,.71])patch(w*.5,h*y,w*.39,h*.275,.86);
    for(const x of [.23,.77])for(const y of [.24,.76])patch(x*w,y*h,w*.105,h*.081,.98);
  });
  car.shadow.material.opacity=.94;
  const root=car.wheels[0].node.parent;
  const chassis=new T.Group();
  for(const child of [...root.children])if(child.isMesh && child.material.name!=='caliper')chassis.add(child);
  root.add(chassis);
  let pitch=0,roll=0;
  car.underglow.visible=false;scene.add(car.group);
  const road=new CoastalRoad(scene,roadTex,rockTex),sea=makeSea();scene.add(sea);
  const gl=renderer.getContext(), debug=gl.getExtension('WEBGL_debug_renderer_info');
  const software=debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  const camera=new T.PerspectiveCamera(38,1,.075,1650);
  const prefs=new Storage().settings,audio=new AudioManager();
  audio.applySettings(prefs.sfx,false);audio.setVolume(prefs.volume??.85);
  const input=new Input(audio);input.haptics=!!prefs.haptics;input.bind();
  // Start at a headland so the opening shot looks back along the bend.
  const state={distance:82,speed:29,lane:-.95,steer:0,elapsed:0,paused:false,view:0};
  const engine={speed:0,maxSpeed:61,rpm:3500,engineLoad:.55,boosting:false,offroad:false,lateralSpeed:0};
  const cameraNames=['跟拍','追车'];
  function pause(active){
    state.paused=active;input.reset();
    byId('pause').textContent=active?'继续':'暂停';
    byId('pause').setAttribute('aria-pressed',String(active));
    byId('status').textContent=active?'已暂停':'';
    if(active)audio.stopRace();
  }
  input.onPause=()=>pause(!state.paused);
  input.onCamera=()=>{
    state.view=1-state.view;byId('camera').textContent='镜头 · '+cameraNames[state.view];
    positionCamera(1);renderer.render(scene,camera);
  };
  byId('pause').onclick=input.onPause;byId('camera').onclick=input.onCamera;
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause(true);});
  const target=new T.Vector3(),eye=new T.Vector3(),local=new T.Vector3(),look=new T.Vector3();
  const up=new T.Vector3(0,1,0);
  function positionCamera(blend){
    const portrait=camera.aspect<1;
    const hero=state.view===0;
    const framing=hero?Math.max(1,1.56/camera.aspect):portrait?1.18:1;
    const fov=hero?29:51;
    if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
    local.set(hero?3.36:0,hero?1.35:2.25,hero?4.6:-6.1).multiplyScalar(framing);
    local.applyAxisAngle(up,heading(state.distance));
    eye.copy(car.group.position).add(local);
    target.copy(car.group.position);
    target.y+=hero?.55:.8;
    if(hero)target.addScaledVector(local.set(Math.sin(heading(state.distance)),0,Math.cos(heading(state.distance))),.32);
    if(!hero)target.addScaledVector(local.set(Math.sin(car.group.rotation.y),0,Math.cos(car.group.rotation.y)),4);
    camera.position.lerp(eye,blend);look.lerp(target,blend);camera.lookAt(look);
  }
  function resize(){
    camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.6,Math.sqrt((software?680000:prefs.quality==='low'?650000:1500000)/(innerWidth*innerHeight))));
    renderer.setSize(innerWidth,innerHeight,false);
    positionCamera(1);renderer.render(scene,camera);
  }
  function step(dt){
    const control=input.update(dt);
    const desired=control.brake?9:control.nitro?61:34;
    const previousSpeed=state.speed;
    state.speed=damp(state.speed,desired,control.brake?2.1:.72,dt);
    const accel=dt?(state.speed-previousSpeed)/dt:0;
    pitch=damp(pitch,T.MathUtils.clamp(-accel*.00065,-.012,.014),8,dt);
    roll=damp(roll,control.steer*.018,7,dt);
    chassis.rotation.set(pitch,0,roll);
    chassis.position.y=.0025*Math.sin(state.distance*1.33)+.0016*Math.sin(state.distance*.41);
    road.shutter.value=state.speed/3300;
    state.steer=damp(state.steer,control.steer,7,dt);
    state.lane=T.MathUtils.clamp(state.lane+state.steer*dt*(2.6+state.speed*.045),-3.35,3.35);
    const s=state.distance;
    const dx=Math.tan(heading(s)),dy=(roadY(s+.25)-roadY(s-.25))/.5;
    state.distance+=state.speed*dt/Math.hypot(1,dx,dy);state.elapsed+=dt;
    const d=state.distance;
    road.update(d);
    car.group.position.copy(roadPoint(d,state.lane));car.group.position.y+=.004;
    car.group.rotation.set(-Math.atan(dy),heading(d)+state.steer*.085,0,'YXZ');
    reflect(d,heading(d),state.lane);exposeWheels(state.speed);
    car.spinWheels(dt,state.speed);car.setSteer(state.steer*.6+(heading(d+5)-heading(d))*1.5);
    car.setBrake(!!control.brake);car.setBoost(control.nitro&&!control.brake,dt);
    sun.target.position.copy(car.group.position);sun.position.copy(car.group.position).add(local.set(-11,19,13));
    sea.material.uniforms.travel.value=d%256;sea.material.uniforms.time.value=state.elapsed%(20*Math.PI);
    positionCamera(dt?1-Math.exp(-dt*10):1);
    engine.speed=state.speed;engine.rpm=2300+state.speed*59;engine.boosting=control.nitro&&!control.brake;
    engine.engineLoad=control.brake?.1:control.nitro?.98:.55;audio.updateEngine(engine);
  }
  let mileage=0,previous=performance.now(),hudTime=0;
  function frame(now){
    const dt=Math.min(.08,Math.max(0,(now-previous)/1000));previous=now;
    if(!state.paused){
      step(dt);mileage+=state.speed*dt;hudTime+=dt;
      if(hudTime>=.08){
        byId('speed').textContent=String(Math.round(state.speed*3.6));
        byId('distance').textContent=(mileage/1000).toFixed(2)+' km';
        byId('meter').style.transform='scaleX('+state.speed/61+')';hudTime=0;
      }
      renderer.render(scene,camera);
    }
    requestAnimationFrame(frame);
  }
  step(0);resize();addEventListener('resize',resize);
  byId('status').textContent='';requestAnimationFrame(frame);
}

start().catch(error=>{
  console.error(error);byId('status').textContent='海岸场景加载失败，请重试。';
  const retry=byId('retry');retry.hidden=false;retry.onclick=()=>location.reload();
});
if('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(console.warn);
