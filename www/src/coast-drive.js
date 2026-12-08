import * as T from '../vendor/three.module.min.js';
import { loadCoastGT, buildExternalCar } from './model-assets.js?coast=1';
import { getCar } from './trackData.js?coast=1';
import { Input } from './input.js';
import { AudioManager } from './audio.js';
import { Storage } from './storage.js';
import { canvasTexture } from './util.js';
import { CoastalRoad, roadPoint, roadY, heading, makeSea } from './coast-road.js';

const byId=id=>document.getElementById(id);
const damp=T.MathUtils.damp;

function daylight(photo) {
  const sky=canvasTexture(2048,1024,(ctx,w,h)=>{
    const skyTone=ctx.createLinearGradient(0,0,0,h);
    for(const [y,c] of [[0,'#528ac1'],[.41,'#b6d4ee'],[.5,'#d4dfe1'],[.54,'#7593a5'],[.70,'#4f5553'],[1,'#40403f']]) skyTone.addColorStop(y,c);
    ctx.fillStyle=skyTone;ctx.fillRect(0,0,w,h);
    // Fade the photographed far shore into the sky above and the sea at the horizon.
    const ridge=document.createElement('canvas');ridge.width=1024;ridge.height=210;
    const r=ridge.getContext('2d');r.drawImage(photo,0,0,photo.width,photo.height*.89,0,0,1024,210);
    r.globalCompositeOperation='destination-in';
    const fade=r.createLinearGradient(0,0,0,210);
    for(const [v,a] of [[0,0],[.26,1],[.85,1],[1,0]])fade.addColorStop(v,'rgba(0,0,0,'+a+')');
    r.fillStyle=fade;r.fillRect(0,0,1024,210);
    for(let i=0;i<4;i++){
      ctx.save();ctx.translate(i*512+(i%2?512:0),0);ctx.scale(i%2?-1:1,1);
      ctx.globalAlpha=.79;ctx.drawImage(ridge,0,408,512,104);ctx.restore();
    }
    const sun=ctx.createRadialGradient(330,327,2,330,327,66);
    sun.addColorStop(0,'#fffcef');sun.addColorStop(.08,'#fff7dd');sun.addColorStop(1,'rgba(255,243,216,0)');
    ctx.fillStyle=sun;ctx.fillRect(260,257,140,140);
  });
  sky.mapping=T.EquirectangularReflectionMapping;
  return sky;
}

async function start(){
  const renderer=new T.WebGLRenderer({canvas:byId('coast'),antialias:true,powerPreference:'high-performance'});
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.03;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const loader=new T.TextureLoader();
  const [tpl,roadTex,rockTex,panorama]=await Promise.all([
    loadCoastGT(),loader.loadAsync('./art/race-asphalt.webp'),loader.loadAsync('./art/coast-limestone.webp'),
    new T.ImageLoader().loadAsync('./art/coast.jpg'),
  ]);
  if(!tpl)throw Error('车模加载失败');
  for(const tex of [roadTex,rockTex]){
    tex.colorSpace=T.SRGBColorSpace;tex.wrapS=tex.wrapT=T.RepeatWrapping;
    tex.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  }
  const scene=new T.Scene(), sky=daylight(panorama);
  scene.background=sky;scene.environment=sky;scene.environmentIntensity=1.25;
  scene.fog=new T.FogExp2('#b2c6ce',.0067);
  scene.add(new T.HemisphereLight('#e6f2ff','#8c7966',1.35));
  const sun=new T.DirectionalLight('#fff2d9',3.1);
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-8,right:8,top:8,bottom:-8,near:1,far:60});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.015;sun.shadow.bias=-.0003;
  scene.add(sun,sun.target);
  const car=buildExternalCar(getCar('coast-gt'),1,true);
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
    local.set(hero?2.65:0,hero?1.22:2.25,hero?3.75:-6.1).multiplyScalar(framing);
    local.applyAxisAngle(up,heading(state.distance));
    eye.copy(car.group.position).add(local);
    target.copy(car.group.position);
    target.y+=hero?.57:.8;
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
    state.speed=damp(state.speed,desired,control.brake?2.1:.72,dt);
    state.steer=damp(state.steer,control.steer,7,dt);
    state.lane=T.MathUtils.clamp(state.lane+state.steer*dt*(2.6+state.speed*.045),-3.35,3.35);
    const s=state.distance;
    const dx=Math.tan(heading(s)),dy=(roadY(s+.25)-roadY(s-.25))/.5;
    state.distance+=state.speed*dt/Math.hypot(1,dx,dy);state.elapsed+=dt;
    const d=state.distance;
    road.update(d);
    car.group.position.copy(roadPoint(d,state.lane));car.group.position.y+=.015;
    car.group.rotation.set(-Math.atan(dy),heading(d)+state.steer*.085,-state.steer*.023,'YXZ');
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
