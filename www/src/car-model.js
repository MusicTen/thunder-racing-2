import * as THREE from '../vendor/three.module.min.js';
import { canvasTexture, makeBlobShadowTexture, makeGlowTexture } from './util.js';
import { buildExternalCar } from './model-assets.js';

function numberTexture(number, color) {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w * 0.44, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(244,248,255,.94)';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.fillStyle = '#11151d';
    ctx.font = '900 74px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), w / 2, h / 2 + 4);
  });
}

export function makeCarModel(def, number = 7, isPlayer = false) {
  const external = buildExternalCar(def, number, isPlayer);
  if (external) return external;

  const group = new THREE.Group();
  const shadowTex = makeBlobShadowTexture();
  const glowTex = makeGlowTexture('#ff8a1a');
  const bodyColor = new THREE.Color(def.color);
  const accentColor = new THREE.Color(def.accent || '#ffffff');

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: bodyColor, metalness: 0.58, roughness: 0.26,
    clearcoat: 0.85, clearcoatRoughness: 0.12, envMapIntensity: 1.3,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: '#12161d', metalness: 0.35, roughness: 0.6,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0d1a29', metalness: 0.55, roughness: 0.04,
    clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor, metalness: 0.5, roughness: 0.3, emissive: accentColor, emissiveIntensity: 0.18,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#0c0e12', roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#b9c3cf', metalness: 0.95, roughness: 0.22,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: '#fffbe8', emissive: '#fff3c0', emissiveIntensity: 1.5,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: '#5a0b08', emissive: '#ff1a0a', emissiveIntensity: 0.8,
  });

  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    group.add(m);
    return m;
  };

  // lower chassis
  add(new THREE.BoxGeometry(1.82, 0.3, 4.25), darkMat, 0, 0.34, 0);
  // main body
  add(new THREE.BoxGeometry(1.9, 0.42, 3.9), bodyMat, 0, 0.53, -0.03);
  // nose
  add(new THREE.BoxGeometry(1.78, 0.3, 0.95), bodyMat, 0, 0.57, 1.86);
  add(new THREE.BoxGeometry(1.9, 0.09, 0.62), darkMat, 0, 0.29, 2.18);
  // hood
  const hood = add(new THREE.BoxGeometry(1.62, 0.14, 1.2), bodyMat, 0, 0.75, 1.3, -0.075);
  hood.material = bodyMat;
  // cabin
  add(new THREE.BoxGeometry(1.48, 0.5, 1.9), glassMat, 0, 0.94, -0.22);
  add(new THREE.BoxGeometry(1.36, 0.09, 1.56), bodyMat, 0, 1.2, -0.28);
  // rear deck
  add(new THREE.BoxGeometry(1.76, 0.16, 1.0), bodyMat, 0, 0.74, -1.55);
  // side skirts
  add(new THREE.BoxGeometry(0.12, 0.16, 2.7), darkMat, 0.95, 0.31, 0.05);
  add(new THREE.BoxGeometry(0.12, 0.16, 2.7), darkMat, -0.95, 0.31, 0.05);
  // spoiler
  add(new THREE.BoxGeometry(1.95, 0.09, 0.45), accentMat, 0, 1.12, -2.02, -0.08);
  add(new THREE.BoxGeometry(0.08, 0.3, 0.3), darkMat, 0.62, 0.95, -1.98);
  add(new THREE.BoxGeometry(0.08, 0.3, 0.3), darkMat, -0.62, 0.95, -1.98);
  // headlights
  add(new THREE.BoxGeometry(0.46, 0.13, 0.1), headMat, 0.58, 0.64, 2.33);
  add(new THREE.BoxGeometry(0.46, 0.13, 0.1), headMat, -0.58, 0.64, 2.33);
  // tail lights
  const tailL = add(new THREE.BoxGeometry(0.5, 0.12, 0.08), brakeMat, 0.58, 0.66, -2.07);
  const tailR = add(new THREE.BoxGeometry(0.5, 0.12, 0.08), brakeMat, -0.58, 0.66, -2.07);
  // exhaust
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8), rimMat, 0.42, 0.36, -2.13, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8), rimMat, -0.42, 0.36, -2.13, Math.PI / 2);
  // mirrors
  add(new THREE.BoxGeometry(0.18, 0.12, 0.3), bodyMat, 0.83, 0.93, 0.62);
  add(new THREE.BoxGeometry(0.18, 0.12, 0.3), bodyMat, -0.83, 0.93, 0.62);

  // door number decals
  const numTex = numberTexture(number, def.color);
  const decalGeo = new THREE.PlaneGeometry(0.72, 0.72);
  const decalMat = new THREE.MeshBasicMaterial({ map: numTex, transparent: true, depthWrite: false });
  const decalR = new THREE.Mesh(decalGeo, decalMat);
  decalR.position.set(0.961, 0.62, -0.32);
  decalR.rotation.y = Math.PI / 2;
  group.add(decalR);
  const decalL = new THREE.Mesh(decalGeo, decalMat);
  decalL.position.set(-0.961, 0.62, -0.32);
  decalL.rotation.y = -Math.PI / 2;
  group.add(decalL);

  // wheels
  const wheels = [];
  const frontPivots = [];
  const wheelPositions = [
    [0.93, 0.44, 1.36, true],
    [-0.93, 0.44, 1.36, true],
    [0.93, 0.44, -1.38, false],
    [-0.93, 0.44, -1.38, false],
  ];
  for (const [x, y, z, front] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    group.add(pivot);
    const spin = new THREE.Group();
    pivot.add(spin);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.34, 14), tireMat);
    tire.rotation.z = Math.PI / 2;
    spin.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.36, 12), rimMat);
    rim.rotation.z = Math.PI / 2;
    spin.add(rim);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.38, 8), accentMat);
    cap.rotation.z = Math.PI / 2;
    spin.add(cap);
    wheels.push({ pivot, spin, front, radius: 0.44 });
    if (front) frontPivots.push(pivot);
  }

  // nitro flames
  const flames = [];
  const flameMatOuter = new THREE.MeshBasicMaterial({
    color: '#ff7a18', transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const flameMatInner = new THREE.MeshBasicMaterial({
    color: '#c8f6ff', transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  for (const x of [0.42, -0.42]) {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.18, 1.1, 7), flameMatOuter);
    outer.position.set(x, 0.36, -2.42);
    outer.rotation.x = -Math.PI / 2;
    outer.visible = false;
    group.add(outer);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.72, 6), flameMatInner);
    inner.position.set(x, 0.36, -2.2);
    inner.rotation.x = -Math.PI / 2;
    inner.visible = false;
    group.add(inner);
    flames.push(outer, inner);
  }

  // blob shadow
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 5.6),
    new THREE.MeshBasicMaterial({
      map: shadowTex, transparent: true, depthWrite: false,
      opacity: 0.52, color: '#000000',
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  group.add(shadow);

  // underglow
  const underglow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 5.2),
    new THREE.MeshBasicMaterial({
      map: glowTex, color: def.color, transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }),
  );
  underglow.rotation.x = -Math.PI / 2;
  underglow.position.y = 0.045;
  group.add(underglow);

  group.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some((m) => m && !m.transparent)) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  let flameTime = 0;
  return {
    group,
    wheels,
    frontPivots,
    flames,
    shadow,
    underglow,
    tailL,
    tailR,
    brakeMat,
    bodyMat,
    materials: [bodyMat, darkMat, glassMat, accentMat, tireMat, rimMat, headMat, brakeMat, decalMat, flameMatOuter, flameMatInner],
    setSteer(steer) {
      for (const p of frontPivots) p.rotation.y = steer * 0.42;
    },
    setBrake(on) {
      brakeMat.emissiveIntensity = on ? 2.6 : 0.8;
    },
    setBoost(on, dt = 0) {
      flameTime += dt;
      for (let i = 0; i < flames.length; i += 2) {
        const outer = flames[i];
        const inner = flames[i + 1];
        outer.visible = on;
        inner.visible = on;
        if (on) {
          const flick = 0.8 + Math.sin(flameTime * 43 + i * 2.7) * 0.18 + Math.random() * 0.16;
          outer.scale.set(flick, flick * (1.2 + Math.random() * 0.3), flick);
          inner.scale.set(flick, flick * (1.1 + Math.random() * 0.3), flick);
        }
      }
    },
    spinWheels(dt, speed) {
      const rot = (speed / 0.44) * dt;
      for (const w of wheels) w.spin.rotation.x += rot;
    },
  };
}
