import * as THREE from '../vendor/three.module.min.js';
import { finishGT } from './coast-finish.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { canvasTexture, makeBlobShadowTexture, makeGlowTexture } from './util.js';

// Race-ready derivatives and their attribution are documented in the README.
// Models are loaded lazily; the procedural car model stays as the offline/early fallback.
const MODEL_FILES = {
  coastGT: './models/coast-gt.glb?v=2',
  endurance: './models/endurance.glb',
  rally: './models/rally.glb',
  concept: './models/thunder-gt.glb',
  spectral: './models/spectral-rs.glb',
  italia: './models/italia-v8.glb',
  italiaGrid: './models/italia-grid.glb',
};

const DISTANT_FILES = {
  coastGT: './models/coast-gt-far.glb?v=2',
  endurance: './models/endurance-far.glb',
  rally: './models/rally-far.glb',
  concept: './models/thunder-gt-far.glb',
  spectral: './models/spectral-rs-far.glb',
  italia: './models/italia-grid-far.glb',
};

const templates = new Map();
let loadPromise = null;
let blobShadowTex = null;
let glowTex = null;

const TARGET_LENGTH = 4.25;
const WHEEL_NODE = /^wheel(front|rear)[lr]$/i;

function prepareTemplate(gltf) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const body = scene.getObjectByName('body') || scene;
  const box = new THREE.Box3().setFromObject(body);
  const size = box.getSize(new THREE.Vector3());
  const scale = TARGET_LENGTH / Math.max(0.001, size.z);
  const width = Math.max(1.4, size.x * scale);
  const height = Math.max(0.8, size.y * scale);

  // Center each wheel's geometry on its own node so steering and spinning
  // happen around the wheel centre instead of the inner rim.
  scene.traverse(node => { if (node.geometry) node.geometry.userData.template = true; });
  const wheels = [];
  scene.traverse((o) => {
    if (!WHEEL_NODE.test(o.name)) return;
    if (o.isMesh) {
      o.geometry.computeBoundingBox();
      const c = o.geometry.boundingBox.getCenter(new THREE.Vector3());
      o.geometry.translate(-c.x, -c.y, -c.z);
      o.position.add(c);
    }
    o.rotation.order = 'YXZ';
    wheels.push(o);
  });

  return {
    scene,
    scale,
    width,
    height,
    length: TARGET_LENGTH,
    wheelRadius: wheels.length ? new THREE.Box3().setFromObject(wheels[0]).getSize(new THREE.Vector3()).y * scale / 2 : 0.34,
  };
}

async function loadOne(key, url, loader) {
  if (templates.has(key)) return templates.get(key);
  try {
    const gltf = await loader.loadAsync(url);
    const tpl = prepareTemplate(gltf);
    templates.set(key, tpl);
    return tpl;
  } catch (err) {
    console.warn('[雷霆赛车] 车辆模型加载失败，将使用程序化模型：', key, err?.message || err);
    return null;
  }
}

export function loadCoastGT() {
  return loadOne('coastGT', MODEL_FILES.coastGT, new GLTFLoader());
}

export function preloadCarModels(onReady) {
  if (loadPromise) return loadPromise;
  const loader = new GLTFLoader();
  loadPromise = Promise.allSettled(
    Object.entries(MODEL_FILES).map(async ([key, url]) => {
      if (await loadOne(key, url, loader)) onReady?.(key);
    }),
  ).then(() => {
    for (const [model,url] of Object.entries(DISTANT_FILES)) loadOne(model+'Far',url,loader);
    return templates.size > 0;
  });
  return loadPromise;
}

export function modelsReady() {
  return templates.size > 0;
}

function competitionLivery(def, number) {
  // Both LODs use the same top projection, in the original vehicle coordinates.
  return canvasTexture(256, 512, (ctx, w, h) => {
    ctx.fillStyle = def.color;
    ctx.fillRect(0, 0, w, h);
    const stripe = def.model === 'rally' ? 65 : 166;
    ctx.fillStyle = '#20272c';
    ctx.fillRect(stripe, 0, 19, h);
    ctx.fillStyle = '#ede7d7';
    ctx.fillRect(stripe + 22, 0, 4, h);
    ctx.fillStyle = '#eee9d9';
    ctx.fillRect(99, 48, 54, 44);
    ctx.fillStyle = '#182329';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold italic 36px Arial';
    ctx.fillText(String(number).padStart(2, '0'), 126, 71);
  });
}

export function buildExternalCar(def, number, isPlayer = false) {
  const grid = !isPlayer && def.model === 'italia' ? templates.get('italiaGrid') : null;
  const tpl = grid || templates.get(def.model);
  if (!tpl) return null;

  const root = tpl.scene.clone(true);
  let lodMeshes, distant = false;
  root.scale.setScalar(tpl.scale);
  const group = new THREE.Group();
  group.add(root);

  const clonedMats = new Map();
  const cloneMat = (mat) => {
    if (!mat) return mat;
    if (clonedMats.has(mat.uuid)) return clonedMats.get(mat.uuid);
    const m = mat.name === 'paint'
      ? new THREE.MeshPhysicalMaterial({
          name: 'paint', color: def.color, metalness: .58, roughness: .27,
          clearcoat: 1, clearcoatRoughness: .105, envMapIntensity: 1.45,
          side: mat.side,
        })
      : mat.clone();
    if (mat.name === 'paint' && (def.model === 'endurance' || def.model === 'rally')) {
      m.map = competitionLivery(def, number);
      m.color.setHex(0xffffff);
    }
    if (def.model === 'coastGT') finishGT(m);
    m.userData.own = true;
    clonedMats.set(mat.uuid, m);
    return m;
  };

  let bodyMat = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    // Template geometry is immutable after the wheel pivots have been centered.
    if (o.material) {
      if (Array.isArray(o.material)) o.material = o.material.map(cloneMat);
      else o.material = cloneMat(o.material);
    }
    if (!o.isSprite) {
      o.castShadow = !(def.model==='coastGT' && o.material.transparent);
      o.receiveShadow = true;
    }
    if (o.material.name === 'paint') bodyMat = o.material;
  });

  const wheels = [];
  const frontPivots = [];
  root.traverse((o) => {
    if (!WHEEL_NODE.test(o.name)) return;
    o.rotation.order = 'YXZ';
    const front = /front/i.test(o.name);
    wheels.push({ node: o, front, radius: tpl.wheelRadius });
    if (front) frontPivots.push(o);
  });

  // Drop the model so the tyres touch y=0. The GLB wheels sit slightly above
  // its origin; without this offset the car appears to float.
  root.updateMatrixWorld(true);
  let ride = 0;
  if (wheels.length) {
    const wheelBox = new THREE.Box3();
    for (const w of wheels) wheelBox.expandByObject(w.node);
    if (Number.isFinite(wheelBox.min.y)) ride = wheelBox.min.y;
  }
  root.position.y = -ride;

  blobShadowTex = blobShadowTex || makeBlobShadowTexture();
  glowTex = glowTex || makeGlowTexture('#ff8a1a');
  blobShadowTex.userData.keep = true;
  glowTex.userData.keep = true;

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(tpl.width * 1.42, tpl.length * 1.2),
    new THREE.MeshBasicMaterial({
      map: blobShadowTex, transparent: true, depthWrite: false,
      opacity: 0.52, color: '#000000',
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  group.add(shadow);

  let underglow = null;
  if (isPlayer) {
    underglow = new THREE.Mesh(
      new THREE.PlaneGeometry(tpl.width * 1.25, tpl.length * 1.12),
      new THREE.MeshBasicMaterial({
        map: glowTex, color: def.color, transparent: true, opacity: 0.32,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.y = 0.045;
    group.add(underglow);
  }

  let rearLamp;
  if (def.model === 'concept') {
    // Fit the rear fascia to the actual tail contour of the baked body.
    const piece = (w,h,d,material,x,y,z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
      mesh.position.set(x,y,z);
      group.add(mesh);
      return mesh;
    };
    const carbon = new THREE.MeshStandardMaterial({color:'#191d22',roughness:.45,metalness:.48});
    const metal = new THREE.MeshStandardMaterial({color:'#a5a9b0',roughness:.25,metalness:.81});
    const lamp = new THREE.MeshStandardMaterial({color:'#ff271b',emissive:'#ff2416',emissiveIntensity:1.1});
    rearLamp=lamp;
    const tail = -1.93 * tpl.scale;
    piece(1.75,.13,.10,carbon,0,.65,tail+.025);
    piece(1.67,.033,.034,lamp,0,.675,tail-.041);
    piece(1.75,.16,.22,carbon,0,.26,tail+.04);
    for (const x of [-.66,-.38,0,.38,.66]) piece(.035,.14,.26,carbon,x,.16,tail+.03);
    for (const side of [-1,1]) {
      const tip = new THREE.Mesh(new THREE.TorusGeometry(.09,.018,6,16),metal);
      tip.position.set(side*.69,.30,tail-.083);group.add(tip);
    }
    const plate=canvasTexture(192,60,(ctx,w,h)=>{
      ctx.fillStyle='#d3dbdd';ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#18202a';ctx.font='bold 42px monospace';ctx.textAlign='center';ctx.fillText('RT2 '+String(number).padStart(2,'0'),w/2,44);
    });
    const badge=new THREE.Mesh(new THREE.PlaneGeometry(.44,.14),new THREE.MeshBasicMaterial({map:plate}));
    badge.rotation.y=Math.PI;badge.position.set(0,.47,tail-.049);group.add(badge);
    if (def.id !== 'x' || def.levels?.aero) {
      const up = (def.levels?.aero || 0) * .045;
      for (const side of [-1,1]) {
        piece(.06,.23+up,.18,carbon,side*.62,1+up/2,-1.52);
        piece(.035,.12,.34,carbon,side*1.02,1.14+up,-1.56);
      }
      piece(2.05,.055,.31,carbon,0,1.14+up,-1.55);
    }
  } else {
    rearLamp = root.getObjectByName('taillamp')?.material;
  }

  // The longitudinal UV runs from the nozzle to the tip. A travelling wave
  // breaks the silhouette while the pressure envelope controls the jet length.
  const flames = [];
  const flameMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { clock: { value: 0 }, pressure: { value: 0 } },
    vertexShader: `varying vec2 vUv;
      uniform float clock, pressure;
      void main() {
        vUv = uv;
        vec3 p = position;
        float t = uv.y;
        p.z *= pressure * (1.0 + .07 * sin(clock * 73.0));
        p.x += t*t*.026*sin(t*12.0-clock*38.0);
        p.y += t*t*.019*cos(t*10.0-clock*44.0);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.0);
      }`,
    fragmentShader: `varying vec2 vUv;
      uniform float clock, pressure;
      void main() {
        float t=vUv.y;
        float cells=.5+.5*cos(32.0*t-clock*15.0);
        vec3 col=mix(vec3(.26,.78,1.),vec3(.24,.15,.95),smoothstep(.08,.65,t));
        col=mix(col,vec3(1.,.45,.09),smoothstep(.46,.95,t)*cells);
        gl_FragColor=vec4(col,pressure*(1.-t)*(.55+.38*cells));
        #include <colorspace_fragment>
      }`,
  });
  const profile = [[.067,0],[.105,.13],[.081,.32],[.072,.45],[.047,.67],[.001,1.0]];
  const jetGeo = new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),12);
  jetGeo.rotateX(-Math.PI/2);
  const nozzles = def.model === 'italia' ? [-.105, .105] : def.model==='coastGT' ? [-.57,.57] : [-.67,.67];
  for (const x of nozzles) {
    const jet = new THREE.Mesh(jetGeo,flameMaterial);
    jet.position.set(x, def.model === 'concept' ? .30 : def.model==='coastGT' ? .23 : .36, -tpl.length*.5);
    jet.visible = false;
    group.add(jet);
    flames.push(jet);
  }

  let pressure = 0;
  const materials = [flameMaterial, shadow.material];
  if (underglow) materials.push(underglow.material);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const arr = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of arr) if (m) materials.push(m);
  });

  return {
    group,
    wheels,
    frontPivots,
    flames,
    shadow,
    underglow,
    tailL: null,
    tailR: null,
    brakeMat: rearLamp,
    bodyMat,
    materials,
    external: true,
    updateDistance(distanceSquared, compact) {
      if (isPlayer) return;
      const near = compact ? 13 : 23;
      const useDistant = distanceSquared > (near + (distant ? 0 : 4))**2;
      if (useDistant === distant) return;
      if (!lodMeshes) {
        const far = templates.get(def.model+'Far');
        if (!far) return;
        lodMeshes=[];
        root.traverse(node => {
          if (!node.isMesh) return;
          const alternate=far.scene.getObjectByName(node.name);
          if (alternate?.isMesh) lodMeshes.push({node,near:node.geometry,far:alternate.geometry});
        });
      }
      for (const part of lodMeshes) part.node.geometry = useDistant ? part.far : part.near;
      distant = useDistant;
    },
    setSteer(steer) {
      for (const p of frontPivots) p.rotation.y = steer * 0.44;
    },
    setBrake(on) {
      if (rearLamp) rearLamp.emissiveIntensity = on ? 3.3 : .9;
    },
    setBoost(on, dt = 0) {
      pressure = THREE.MathUtils.damp(pressure, on ? 1 : 0, on ? 18 : 12, dt);
      flameMaterial.uniforms.clock.value += dt;
      flameMaterial.uniforms.pressure.value = pressure;
      for (const jet of flames) jet.visible = pressure > .03;
    },
    spinWheels(dt, speed) {
      const rot = (speed / Math.max(0.05, tpl.wheelRadius)) * dt;
      for (const w of wheels) w.node.rotation.x += rot;
    },
  };
}
