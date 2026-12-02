import { CoastLighting } from './coast-lighting.js';
import * as THREE from '../vendor/three.module.min.js';
import { Track } from './track.js';
import { Car } from './car.js';
import { AIDriver } from './ai.js';
import { Input } from './input.js';
import { ParticleManager, TyreMarks } from './particles.js';
import { makeCarModel } from './car-model.js';
import {
  CARS, TRACKS, DIFFICULTIES, CAMERA_MODES, AI_NAMES, CHAMPIONSHIP,
  getCar, getTrack,
} from './trackData.js';
import {
  clamp, damp, disposeObject, makeGlowTexture, mulberry32, angleDiff, canvasTexture,
} from './util.js';

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

function shuffle(array, seed) {
  const rnd = mulberry32(seed);
  const a = array.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Game {
  constructor(canvas, storage, audio) {
    this.canvas = canvas;
    this.storage = storage;
    this.audio = audio;
    this.ui = null;
    this.state = 'menu';
    this.previousState = 'menu';
    this.settings = storage.settings;
    this.raceScene = null;
    this.track = null;
    this.cars = [];
    this.aiDrivers = [];
    this.player = null;
    this.raceTime = 0;
    this.countdown = 0;
    this.lastCountdown = null;
    this.introTime = 0;
    this.finishDelay = 0;
    this.finishPending = false;
    this.finishOrderList = [];
    this.resultsShown = false;
    this.raceConfig = null;
    this.cameraMode = this.settings.camera || 'chase';
    this.hudTimer = 0;
    this.positionTimer = 0;
    this.dustTimer = 0;
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    this.qualityReduced = false;
    this.garageTime = 0;
    this.lastTime = 0;
    this.camLook = new THREE.Vector3(0, 1, 0);
    this.camPos = new THREE.Vector3(0, 3, 8);
    this.shakeTime = 0;
    this.input = new Input(audio);
    this.input.bind();
    this.input.onPause = () => this.togglePause();
    this.input.onCamera = () => this.cycleCamera();
    this.input.onReset = () => this.resetPlayer();
    this.input.onTiltChange = () => {
      if (this.input.tiltPhase === 'unavailable') {
        this.storage.setSettings({ steering: 'buttons' });
        this.settings = this.storage.settings;
        this.ui?.toast(this.input.tiltMessage);
      }
      this.ui?.syncSteerButtons();
    };

    this._setupRenderer();
    this._setupGarage();

    this._resize = this.resize.bind(this);
    window.addEventListener('resize', this._resize);
    window.addEventListener('orientationchange', this._resize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (this.state === 'racing' || this.state === 'countdown' || this.state === 'finishing')) {
        this.pause();
      }
    });
  }

  _setupRenderer() {
    this.isCoarse = (navigator.maxTouchPoints || 0) > 0
      || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isCoarse,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    this.softwareGPU = debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
    this.renderer = renderer;
    this._envCache = new Map();
    this._garageEnvRT = null;
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.15, 2600);
    this.camera.position.set(0, 3, 9);
    this.garageCamera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 120);
    this.garageCamera.position.set(7.2, 3.15, 7.6);
    this.garageCamera.lookAt(0, 0.9, 0);
    this.applyQuality();
  }

  applyQuality() {
    const q = this.settings.quality || 'auto';
    let dpr = window.devicePixelRatio || 1;
    if (q === 'auto' && this.qualityReduced) dpr = Math.min(dpr, this.isCoarse ? .95 : 1);
    if (q === 'low') dpr = Math.min(dpr, 1.1);
    else if (q === 'high') dpr = Math.min(dpr, this.isCoarse ? 1.8 : 2);
    else dpr = Math.min(dpr, this.isCoarse ? 1.35 : 1.65);
    const pixelBudget = this.softwareGPU ? 280000 : q === 'low' ? 550000 : this.qualityReduced ? 680000 : 2300000;
    dpr = Math.min(dpr, Math.sqrt(pixelBudget / (window.innerWidth * window.innerHeight)));
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = q === 'high' || (q === 'auto' && !this.softwareGPU && !this.qualityReduced && !this.isCoarse);
    this.renderer.shadowMap.needsUpdate = true;
  }

  applySettings() {
    this.settings = this.storage.settings;
    this.audio.applySettings(this.settings.sfx, this.settings.music);
    this.input.haptics = !!this.settings.haptics;
    this.input.tiltInvert = !!this.settings.tiltInvert;
    this.input.setSteering(this.settings.steering || 'buttons');
    this.cameraMode = this.settings.camera || this.cameraMode || 'chase';
    this.applyQuality();
    this.resize();
  }

  _environment(theme) {
    const texture = canvasTexture(256, 128, (ctx, w, h) => {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, theme?.skyTop || '#596673');
      sky.addColorStop(0.42, theme?.skyBottom || '#e9eef5');
      sky.addColorStop(0.52, theme?.mountain || '#313840');
      sky.addColorStop(1, '#182128');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      // Long softbox reflections make the curvature of the panels legible.
      ctx.fillStyle = '#fffcdf';
      ctx.fillRect(w * 0.1, h * 0.32, w * 0.32, 5);
      ctx.fillStyle = '#daefff';
      ctx.fillRect(w * 0.62, h * 0.22, w * 0.26, 8);
    });
    texture.mapping = THREE.EquirectangularReflectionMapping;
    return texture;
  }

  _setupGarage() {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#06080f');
    scene.fog = new THREE.Fog('#06080f', 13, 34);
    this.garageScene = scene;
    this.garageTime = 0;

    const hemi = new THREE.HemisphereLight('#9dccff', '#10131b', 0.55);
    scene.add(hemi);
    const key = new THREE.DirectionalLight('#fff6ea', 3.1);
    key.position.set(5, 9, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(this.isCoarse ? 1024 : 2048, this.isCoarse ? 1024 : 2048);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 7;
    key.shadow.camera.bottom = -7;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 32;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.025;
    scene.add(key);
    this._garageEnvRT = this._environment();
    scene.environment = this._garageEnvRT;
    const rimA = new THREE.PointLight('#ff7a1a', 65, 30, 2);
    rimA.position.set(-6, 3.2, -3);
    scene.add(rimA);
    const rimB = new THREE.PointLight('#35c8ff', 55, 30, 2);
    rimB.position.set(6, 2.4, -3.5);
    scene.add(rimB);
    this.garageRimA = rimA;
    this.garageRimB = rimB;

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(8.2, 72),
      new THREE.MeshStandardMaterial({
        color: '#0b1019', metalness: 0.78, roughness: 0.32,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(36, 36, '#173154', '#0f2036');
    grid.position.y = 0.002;
    grid.material.opacity = 0.55;
    grid.material.transparent = true;
    scene.add(grid);

    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(4.7, 4.9, 0.24, 64),
      new THREE.MeshStandardMaterial({ color: '#131a26', metalness: 0.65, roughness: 0.38 }),
    );
    platform.position.y = 0.02;
    platform.receiveShadow = true;
    scene.add(platform);
    this.garagePlatform = platform;

    const ringMat = new THREE.MeshBasicMaterial({ color: '#ff8a1a' });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.72, 0.035, 8, 96), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.151;
    scene.add(ring);
    this.garageRingMat = ringMat;
    const ring2 = new THREE.Mesh(
      new THREE.TorusGeometry(5.55, 0.018, 6, 96),
      new THREE.MeshBasicMaterial({ color: '#28c7ff', transparent: true, opacity: 0.65 }),
    );
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = 0.03;
    scene.add(ring2);
    this.garageRing2 = ring2;

    // floating dust
    const dustGeo = new THREE.BufferGeometry();
    const n = 220;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 1 + Math.random() * 9;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = Math.random() * 7;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: '#7fc7ff', size: 0.035, transparent: true, opacity: 0.55,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    scene.add(dust);
    this.garageDust = dust;

    this.setGarageCar(this.storage.car || 'gt');
  }

  setGarageCar(carId, force = false) {
    if (this.garageCarGroup && this.garageCarId === carId && !force) return;
    if (this.garageCarGroup) {
      this.garageScene.remove(this.garageCarGroup);
      disposeObject(this.garageCarGroup);
    }
    const def = this.storage.tunedCar(getCar(carId));
    this.garageCarId = carId;
    const model = makeCarModel(def, 1, true);
    const g = model.group;
    g.position.y = 0.17;
    g.scale.setScalar(1.12);
    g.rotation.y = -0.25;
    g.traverse((o) => {
      if (!o.isMesh || o.material?.transparent) return;
      o.castShadow = true;
      o.receiveShadow = true;
    });
    this.garageScene.add(g);
    this.garageCarGroup = g;
    this.garageCarModel = model;
    if (this.garageRingMat) this.garageRingMat.color.set(def.color);
    if (this.garageRimA) this.garageRimA.color.set(def.color);
    if (this.garageRimB) this.garageRimB.color.set(def.accent || '#2bd7ff');
    if (this.garagePlatform) this.garagePlatform.material.emissive = new THREE.Color(def.color).multiplyScalar(0.06);
    this.storage.car = carId;
  }

  refreshCarModels(modelKey) {
    if (this.garageCarId && getCar(this.garageCarId).model === modelKey && !this.garageCarModel.external) {
      this.setGarageCar(this.garageCarId, true);
    }
    for (const car of this.cars) {
      if (car.model.external || car.def.model !== modelKey) continue;
      const model = makeCarModel(car.def, car.number, car.isPlayer);
      const parent = car.group.parent;
      parent.remove(car.group);
      disposeObject(car.group);
      car.model = model;
      car.group = model.group;
      parent.add(car.group);
      car.group.visible = !car.eliminated;
      car.updateTransform(0, car.steerVisual);
    }
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.garageCamera.aspect = w / h;
    this.garageCamera.updateProjectionMatrix();
    if (this.ui) this.ui.onResize?.();
  }

  start() {
    this.lastTime = performance.now();
    const loop = (now) => {
      const elapsed = Math.max(0, (now - this.lastTime) / 1000);
      this.lastTime = now;
      if (this.state === 'menu') {
        if (this.ui?.screen === 'garage') {
          this.update(Math.min(elapsed, 0.1));
          this.render();
        } else {
          this.audio.updateMusic();
        }
      } else if (this.raceConfig?.mode === 'network' && this.room.session && !this.room.host && this.state !== 'results') {
        this.room.renderGuest(Math.min(elapsed, .08));
        this.render();
      } else if (!['paused', 'results'].includes(this.state)) {
        this._adaptQuality(elapsed);
        let remaining = Math.min(elapsed, 0.25);
        while (remaining > 0.00001) {
          const step = Math.min(1 / 60, remaining);
          this.update(step);
          remaining -= step;
        }
        this.render();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  update(dt) {
    this.audio.updateMusic();
    if (this.state === 'menu') {
      this.garageTime += dt;
      if (this.garageCarGroup) {
        this.garageCarGroup.rotation.y += dt * 0.17;
        this.garageCarGroup.position.y = 0.17 + Math.sin(this.garageTime * 1.3) * 0.012;
      }
      if (this.garageDust) this.garageDust.rotation.y += dt * 0.03;
      const a = this.garageTime * 0.11;
      this.garageCamera.position.set(
        Math.cos(a + 0.8) * 6.7, 2.0, Math.sin(a + 0.8) * 6.7,
      );
      this.garageCamera.lookAt(0, 0.67, 0);
      const w = window.innerWidth, h = window.innerHeight;
      this.garageCamera.setViewOffset(w, h, w * 0.15, -h * 0.04, w, h);
      return;
    }
    if (this.state === 'paused' || this.state === 'results' || !this.raceScene) return;


    if (this.state === 'countdown') {
      this.introTime += dt;
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n > 0 && n !== this.lastCountdown) {
        this.lastCountdown = n;
        this.ui?.countdown?.(n);
        this.audio.countdown(false);
      }
      const zeroInput = { steer: 0, throttle: 0, brake: 1, nitro: false };
      for (const car of this.cars) {
        car.update(dt, zeroInput, 0);
      }
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.raceTime = 0;
        this.lastCountdown = 0;
        for (const car of this.cars) car.setStartLapTime(0);
        this.ui?.go?.();
        this.audio.countdown(true);
      }
      this.track.setStartLights(this.countdown);
      this.track.update(dt, 0, this.player?.pos);
      this.particles.update(dt);
      this.updateCamera(dt, true);
      this.audio.updateEngine(this.player);
      return;
    }

    if (this.state === 'racing' || this.state === 'finishing') {
      this.raceTime += dt;
      const playerInput = this.player.finished
        ? { steer: 0, throttle: 0, brake: 0.45, nitro: false }
        : this.input.update(dt);
      const zero = { steer: 0, throttle: 0, brake: 0.5, nitro: false };
      for (const car of this.cars) {
        if (car.eliminated) continue;
        let inp;
        if (car === this.player) inp = playerInput;
        else if (car.finished) inp = zero;
        else {
          const ai = this.aiDrivers.find((d) => d.car === car);
          inp = this.room?.inputs.get(car.networkId) || (ai ? ai.update(dt, this.player.raceDist, this.raceTime) : zero);
        }
        car.update(dt, inp, this.raceTime);
        this._handleCarEvents(car);
      }
      this._collideCars(dt);
      this._raceRules(dt);
      this._checkPickups();
      this._spawnEffects(dt);
      this.track.setStartLights(-this.raceTime);
      this.track.update(dt, this.raceTime, this.player?.pos);
      this.particles.update(dt);
      this._updatePositions();
      this.updateCamera(dt, false);

      this.audio.updateEngine(this.player);

      this.hudTimer += dt;
      if (this.hudTimer >= 0.06) {
        this.hudTimer = 0;
        this._pushHud();
      }

      if (this.raceConfig.mode === 'network' && this.player.finished && !this.finishPending) {
        const connected = this.cars.filter(c => this.room.inputs.has(c.networkId));
        if (connected.every(c => c.finished) || this.raceTime-this.player.finishTime>60) {
          this.finishPending=true;
          this.finishDelay=0.7;
        }
      }
      if (this.finishPending) {
        this.finishDelay -= dt;
        if (this.finishDelay <= 0 && !this.resultsShown) {
          this.resultsShown = true;
          this.state = 'results';
          this.audio.stopRace();
          this.audio.setMode('menu');
          this.ui?.showResults?.(this.getResults());
        }
      }
    }
  }

  _handleCarEvents(car) {
    for (const ev of car.events) {
      if (ev.type === 'lap' && car === this.player) {
        this.ui?.toast?.(ev.lap === this.cars[0].totalLaps ? '最后一圈！' : `第 ${ev.lap} 圈`, 'lap');
        this.audio.lap();
      }
      if (ev.type === 'finish') {
        if (!this.finishOrderList.includes(car)) this.finishOrderList.push(car);
        car.finishOrder = this.finishOrderList.length;
        if (car === this.player && !this.finishPending && !['network','survival'].includes(this.raceConfig.mode)) {
          this.finishPending = true;
          this.finishDelay = 1.8;
          this.state = 'finishing';
          this.audio.finish();
          this.particles.confetti(car.pos, [
            new THREE.Color('#ff8a1a'), new THREE.Color('#28d7ff'),
            new THREE.Color('#ffd84d'), new THREE.Color('#ffffff'),
          ]);
        }
      }
      if (ev.type === 'jump') {
        this.particles.burstDust(car.pos, 8, this._dustColor || undefined, 2.5);
      }
      if (ev.type === 'land') {
        this.particles.burstDust(car.pos, 12, this._dustColor || undefined, 3.4);
        if (car === this.player) this.shakeTime = Math.max(this.shakeTime, 0.22);
      }
    }
    car.events.length = 0;
    if (car.justHit) {
      const col = new THREE.Color('#ffcf6a');
      this.particles.burstSparks(car.pos, null, car === this.player ? 16 : 8, col);
      if (car === this.player) {
        this.shakeTime = Math.max(this.shakeTime, 0.3 + car.lastImpact * 0.3);
        this.audio.impact(car.lastImpact);
        this.input.vibrate(18);
      }
    }
  }

  _collideCars(dt) {
    const n = this.cars.length;
    if (!this._collisionCooldown) this._collisionCooldown = new Map();
    for (const [k, v] of this._collisionCooldown) {
      if (v - dt <= 0) this._collisionCooldown.delete(k);
      else this._collisionCooldown.set(k, v - dt);
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = this.cars[i];
        const b = this.cars[j];
        if (a.eliminated || b.eliminated) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        const min = 2.95;
        if (d2 > min * min || d2 < 0.0001) continue;
        if (Math.abs(a.y - b.y) > 1.8) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const overlap = min - d;
        a.pos.x -= nx * overlap * 0.5;
        a.pos.z -= nz * overlap * 0.5;
        b.pos.x += nx * overlap * 0.5;
        b.pos.z += nz * overlap * 0.5;
        const rel = (a.velocity.x - b.velocity.x) * nx + (a.velocity.z - b.velocity.z) * nz;
        if (rel > 0) {
          const imp = rel * 0.32;
          a.velocity.x -= nx * imp;
          a.velocity.z -= nz * imp;
          b.velocity.x += nx * imp;
          b.velocity.z += nz * imp;
        }
        a.velocity.multiplyScalar(0.965);
        b.velocity.multiplyScalar(0.965);
        const key = `${i}-${j}`;
        if (!this._collisionCooldown.has(key) && rel > 2.2) {
          this._collisionCooldown.set(key, 0.5);
          if (a.boosting !== b.boosting && rel > 4) {
            const attacker=a.boosting?a:b, target=attacker===a?b:a;
            const side=attacker===a?1:-1;
            target.velocity.x+=nx*side*5;
            target.velocity.z+=nz*side*5;
            if (attacker === this.player) this.ui?.toast?.('氮气撞击', 'nitro');
          }
          const mid = tmpV.set((a.pos.x + b.pos.x) / 2, (a.y + b.y) / 2 + 0.5, (a.pos.z + b.pos.z) / 2);
          this.particles.burstSparks(mid, null, 9, new THREE.Color('#ffd27a'));
          if (a === this.player || b === this.player) {
            this.audio.impact(clamp(rel / 18, 0.2, 1));
            this.shakeTime = Math.max(this.shakeTime, clamp(rel / 30, 0.15, 0.55));
            this.input.vibrate(15);
          }
        }
      }
    }
  }

  _checkPickups() {
    for (const p of this.track.pickups) {
      if (!p.active) continue;
      for (const car of this.cars) {
        if (car.eliminated || car.finished) continue;
        const dx = car.pos.x - p.group.position.x;
        const dz = car.pos.z - p.group.position.z;
        if (dx * dx + dz * dz < 3.2 * 3.2 && Math.abs(car.y + 0.5 - p.group.position.y) < 3.2) {
          p.active = false;
          p.group.visible = false;
          p.respawnAt = this.raceTime + 9;
          let message;
          if (p.kind === 'cash') { car.bonusCredits += 25; message = '奖金 +25 CR'; }
          else if (p.kind === 'hazard') { car.velocity.multiplyScalar(.73); message = '轮胎打滑'; }
          else if (p.kind === 'grip') { car.gripTime = 5; message = '强化抓地 · 5 秒'; }
          else { car.addNitro(38); message = '氮气 +38'; }
          if (car === this.player) {
            this.audio.pickup();
            this.particles.pickupBurst(p.group.position, p.sprite.material.color);
            this.ui?.toast?.(message, p.kind === 'hazard' ? 'info' : 'nitro');
            this.input.vibrate(12);
          }
          break;
        }
      }
    }
  }

  _spawnEffects(dt) {
    this.tyreMarks.mesh.material.uniforms.time.value = this.raceTime;
    this.dustTimer += dt;
    const interval = 0.055;
    if (this.dustTimer < interval) return;
    this.dustTimer = 0;
    const dustColor = this._dustColor || new THREE.Color('#cdb78c');
    for (const car of this.cars) {
      this.tyreMarks.sample(car, this.raceTime);
      if (car.airborne || car.eliminated) continue;
      if (car.offroad && Math.abs(car.speed) > 5) {
        const back = tmpV.copy(car.pos).addScaledVector(car.forward, -1.8);
        this.particles.burstDust(back, 3, dustColor, 1.1);
      }
      if (Math.abs(car.lateralSpeed) > 5.2 && Math.abs(car.speed) > 12) {
        const back = tmpV.copy(car.pos).addScaledVector(car.forward, -1.5);
        this.particles.burstDust(back, 2, new THREE.Color('#dcdcdc'), 0.8);
      }

    }
  }

  _raceRules(dt) {
    if (this.finishPending) return;
    const p = this.player;
    // Slipstream within the wake of a rival travelling in the same direction.
    p.drafting = p.speed > 12 && this.cars.some(other => {
      if (other === p || other.finished || other.eliminated || p.forward.dot(other.forward) < 0.9) return false;
      const dx = other.pos.x - p.pos.x, dz = other.pos.z - p.pos.z;
      const ahead = dx * p.forward.x + dz * p.forward.z;
      return ahead > 3 && ahead < 23 && Math.abs(dx * p.forward.z - dz * p.forward.x) < 2.2;
    });
    if (p.drafting) p.addNitro(dt * 8);

    if (this.raceConfig.mode === 'arcade') {
      if (p.raceDist >= this.arcadeGate * this.track.length / 4) {
        this.arcadeGate++;
        this.arcadeDeadline += 9;
        this.ui?.toast('检查点 +9 秒', 'nitro');
      }
      if (this.raceTime >= this.arcadeDeadline) this._endEarly('时间耗尽');
    }
    if (this.raceConfig.mode === 'survival') {
      const active = this.cars.filter(c => !c.eliminated).sort((a,b) => this._rank(b) - this._rank(a));
      if (active[0].lap > this.eliminationLap || active[0].finished) {
        this.eliminationLap++;
        const last = active.at(-1);
        last.eliminated = active.length;
        last.group.visible = false;
        if (last === p) this._endEarly('末位淘汰');
        else this.ui?.toast(last.driverName + ' 已淘汰', 'lap');
        if (active.length === 2 && last !== p) this._endEarly('生存冠军');
      }
    }
  }

  _endEarly(outcome) {
    this.outcome = outcome;
    this.player.finishTime = this.raceTime;
    this.finishPending = true;
    this.finishDelay = 0.7;
    this.state = 'finishing';
    this.audio.finish();
  }

  _updatePositions() {
    this.positionTimer += 0.016;
    const sorted = this.cars.slice().sort((a, b) => this._rank(b) - this._rank(a));
    sorted.forEach((c, i) => { c.place = i + 1; });
  }

  _rank(car) {
    if (car.eliminated) return -1e7 - car.eliminated;
    return car.finished ? 1e7 - car.finishOrder * 1000 : car.raceDist;
  }

  _pushHud() {
    if (!this.ui || !this.player) return;
    const p = this.player;
    this.ui.updateHUD({
      rule: this.raceConfig.mode === 'arcade' ? '剩余 ' + Math.max(0, this.arcadeDeadline - this.raceTime).toFixed(1) + ' s'
        : this.raceConfig.mode === 'survival' ? '存活 ' + this.cars.filter(c => !c.eliminated).length + ' 辆' : p.drafting ? '尾流充能' : '',
      speed: p.displaySpeed,
      gear: p.gear,
      rpm: p.rpm,
      nitro: p.nitro,
      lap: Math.min(p.lap, p.totalLaps),
      totalLaps: p.totalLaps,
      place: p.place,
      totalCars: this.cars.length,
      time: p.finished ? p.finishTime : this.raceTime,
      lapTime: p.finished ? (p.lapTimes[p.lapTimes.length - 1] || 0) : p.currentLapTime,
      laps: p.lapTimes,
      bestLap: p.bestLap,
      wrongWay: p.wrongWay,
      quickRecover: this.canQuickRecover(),
      boosting: p.boosting,
      offroad: p.offroad,
      mode: this.raceConfig?.mode || 'quick',
      finished: p.finished,
      countdown: this.state === 'countdown',
    });
    this.ui.drawMinimap(this.track, this.cars, p);
  }

  updateCamera(dt, snap = false) {
    if (!this.player) return;
    const car = this.player;
    const speedRatio = clamp(Math.abs(car.speed) / car.maxSpeed, 0, 1);
    const isIntro = this.state === 'countdown' || this.state === 'finishing' || this.state === 'results';
    let desired = tmpV;
    let look = tmpV2;
    if (isIntro) {
      const t = this.introTime;
      const back = 5.8 + Math.sin(t * 0.7) * 0.8;
      const side = Math.sin(t * 0.55 + 0.8) * 4.2;
      desired.set(
        car.pos.x - car.forward.x * back + Math.cos(car.heading) * side,
        car.y + 2.9 + Math.sin(t * 0.9) * 0.16,
        car.pos.z - car.forward.z * back - Math.sin(car.heading) * side,
      );
      look.set(car.pos.x + car.forward.x * 2.5, car.y + 1.0, car.pos.z + car.forward.z * 2.5);
    } else if (this.cameraMode === 'hood') {
      desired.set(
        car.pos.x + car.forward.x * 0.65,
        car.y + 1.38,
        car.pos.z + car.forward.z * 0.65,
      );
      look.set(
        car.pos.x + car.forward.x * 26,
        car.y + 1.25,
        car.pos.z + car.forward.z * 26,
      );
    } else {
      const far = this.cameraMode === 'far';
      const back = far ? 10 : 5.5 + speedRatio * 0.65;
      const up = far ? 4.2 : 2.3 + speedRatio * 0.46;
      const side = car.lateralSpeed * (far ? 0.07 : 0.045);
      desired.set(
        car.pos.x - car.forward.x * back + Math.cos(car.heading) * side,
        car.y + up,
        car.pos.z - car.forward.z * back - Math.sin(car.heading) * side,
      );
      look.set(
        car.pos.x + car.forward.x * (far ? 14 : 7 + speedRatio * 3),
        car.y + (far ? 1.5 : 1.1),
        car.pos.z + car.forward.z * (far ? 14 : 7 + speedRatio * 3),
      );
    }
    if (desired.y < car.groundY + 0.9 && this.cameraMode !== 'hood') {
      desired.y = car.groundY + 0.9;
    }
    if (snap) {
      this.camPos.copy(desired);
      this.camLook.copy(look);
    } else {
      // Translate with the car immediately. Damp only the camera's orbit.
      const dx = car.pos.x - this.lastCamX;
      const dz = car.pos.z - this.lastCamZ;
      this.camPos.x += dx; this.camLook.x += dx;
      this.camPos.z += dz; this.camLook.z += dz;
      const lerpRate = this.cameraMode === 'hood' ? 22 : 12;
      this.camPos.lerp(desired, 1 - Math.exp(-lerpRate * dt));
      this.camLook.lerp(look, 1 - Math.exp(-8.5 * dt));
    }
    this.lastCamX = car.pos.x;
    this.lastCamZ = car.pos.z;
    this.camera.position.copy(this.camPos);

    let shake = car.shake + this.shakeTime;
    if (car.boosting) shake = Math.max(shake, 0.07);
    if (shake > 0.001) {
      const m = shake * 0.34;
      this.camera.position.x += (Math.random() - 0.5) * m;
      this.camera.position.y += (Math.random() - 0.5) * m;
      this.camera.position.z += (Math.random() - 0.5) * m;
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      car.shake = Math.max(0, car.shake - dt * 1.2);
    }
    this.camera.lookAt(this.camLook);
    const fovTarget = this.cameraMode === 'hood' ? 72 + speedRatio * 10
      : 62 + speedRatio * 15 + (car.boosting ? 7 : 0);
    this.camera.fov = damp(this.camera.fov, fovTarget, 4, dt);
    this.camera.updateProjectionMatrix();
  }

  canQuickRecover() {
    const car = this.player;
    return this.isCoarse && this.state === 'racing' && this.raceConfig?.mode !== 'network'
      && car && !car.finished && !car.airborne && (car.wallStuckTime >= 1.5 || car.wrongWayTimer >= 2);
  }

  resetPlayer() {
    if (!this.player || this.player.finished || this.state !== 'racing' || this.raceConfig?.mode === 'network') return;
    const car = this.player;
    const idx = car.trackIndex;
    const s = this.track.sampleAt(idx);
    car.pos.set(s.pos.x, s.pos.y, s.pos.z);
    car.heading = Math.atan2(s.tangent.x, s.tangent.z);
    car.velocity.set(0, 0, 0);
    car.speed = 0;
    car.resetTransmission();
    car.trackIndex = idx;
    car.prevIndex = idx;
    car.y = s.pos.y;
    car.groundY = s.pos.y;
    car.vy = 0;
    car.airborne = false;
    car.nitro = Math.max(20, car.nitro);
    car.shake = 0;
    car.wallStuckTime = 0;
    car.wrongWay = false;
    car.wrongWayTimer = 0;
    this._pushHud();
    this.camPos.set(
      car.pos.x - Math.sin(car.heading) * 8,
      car.pos.y + 3.4,
      car.pos.z - Math.cos(car.heading) * 8,
    );
    this.ui?.toast?.('已回到赛道', 'info');
  }

  cycleCamera() {
    const keys = Object.keys(CAMERA_MODES);
    const i = keys.indexOf(this.cameraMode);
    this.cameraMode = keys[(i + 1) % keys.length];
    this.settings.camera = this.cameraMode;
    this.storage.setSettings({ camera: this.cameraMode });
    this.ui?.toast?.(`视角：${CAMERA_MODES[this.cameraMode].name}`, 'info');
  }

  startRace(config) {
    this._disposeRace();
    this.raceConfig = { ...config };
    this.finishOrderList = [];
    this.finishPending = false;
    this.resultsShown = false;
    this.finishDelay = 0;
    this.raceTime = 0;
    this.introTime = 0;
    this.lastCountdown = null;
    this.hudTimer = 0;
    this.positionTimer = 0;
    this.dustTimer = 0;
    this._collisionCooldown = new Map();
    this._dustColor = new THREE.Color(getTrack(config.trackId).theme.shoulder);

    const def = getTrack(config.trackId);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(def.theme.fog);
    scene.fog = new THREE.Fog(def.theme.fog, def.theme.fogNear, def.theme.fogFar);
    this.raceScene = scene;

    const quality = this.renderer.shadowMap.enabled ? 'high' : 'low';
    this.track = new Track(def, scene, quality, this.isCoarse);
    if (!this._envCache.has(def.id)) {
      this._envCache.set(def.id, this._environment(def.theme));
    }
    scene.environment = this._envCache.get(def.id);
    this.coastLighting = def.id === 'coast' ? new CoastLighting(this.track,this.renderer) : null;
    this.particles = new ParticleManager(scene);
    this.tyreMarks = new TyreMarks(scene);

    const difficulty = DIFFICULTIES[config.difficulty] || DIFFICULTIES.normal;
    const playerDef = this.storage.tunedCar(getCar(config.carId));
    const isTimeTrial = config.mode === 'timetrial';

    let aiDefs = [];
    if (!isTimeTrial) {
      if (config.aiCarIds && config.aiCarIds.length) {
        aiDefs = config.aiCarIds.map(getCar);
      } else {
        const pool = shuffle(CARS.filter((c) => c.id !== playerDef.id), config.seed || Date.now());
        aiDefs = pool.slice(0, 5);
      }
    }

    this.cars = [];
    this.aiDrivers = [];
    let racers = aiDefs.map((d, i) => ({ def: d, isPlayer: false, driver: AI_NAMES[(i + (config.seed || 0)) % AI_NAMES.length] }));
    racers.push({ def: playerDef, isPlayer: true, driver: '玩家' });
    if (config.roster) {
      racers = config.roster.map((entry,i) => ({
        def:getCar(entry.car), isPlayer:entry.id===config.localId, driver:'车手 '+(i+1), networkId:entry.id,
      }));
    }
    const totalLaps = config.mode === 'survival' ? racers.length - 1 : 3;
    this.eliminationLap = 1;
    this.arcadeGate = 1;
    this.arcadeDeadline = 19;
    this.outcome = '';
    const spacing = this.track.sampleSpacing;
    const gridMeters = 7.2;
    const gridStart = 4;
    let aiIndex = 0;

    for (let i = 0; i < racers.length; i++) {
      const r = racers[i];
      const isPlayer = r.isPlayer;
      const number = isPlayer ? 1 : 2 + aiIndex;
      const car = new Car({
        track: this.track,
        def: r.def,
        number,
        isPlayer,
        totalLaps,
        assist: isPlayer ? difficulty.playerAssist : 1,
      });
      const row = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const offsetMeters = gridStart + row * gridMeters;
      const offsetSamples = Math.max(1, Math.round(offsetMeters / spacing));
      const slot = this.track.startSlot(offsetSamples, side * 2.35);
      car.resetAt(slot, -offsetMeters);
      car.networkId = r.networkId;
      car.driverName = r.driver;
      car.raceCars = this.cars;
      car.group.visible = true;
      scene.add(car.group);
      this.cars.push(car);
      if (!isPlayer) {
        const ai = new AIDriver(car, (config.seed || 1) + i * 997 + 17, {
          skill: difficulty.aiSkill + (i - 2) * 0.006,
          speedScale: difficulty.aiSpeed,
          rubber: difficulty.rubber,
          lane: ((i % 5) - 2) * 1.2,
        });
        this.aiDrivers.push(ai);
        aiIndex++;
      } else {
        this.player = car;
      }
    }
    // later cars see all cars
    for (const car of this.cars) car.raceCars = this.cars;

    this.state = 'countdown';
    this.countdown = 3.0;
    this.input.reset();
    this.input.calibrateTilt();
    this.track.resetPickups();
    this.audio.ensure();
    this.audio.startRace();
    this.audio.setMode('race');
    this.ui?.onRaceStart?.(this.raceConfig, this.track, this.cars);
    this.lastCountdown = 3;
    this.ui?.countdown?.(3);
    this.audio.countdown(false);
    this._updatePositions();
    this._pushHud();
    this.updateCamera(0.016, true);
    this.state = 'countdown';
  }

  retryRace() {
    if (!this.raceConfig) return;
    this.startRace({ ...this.raceConfig });
  }

  quitToMenu() {
    this._disposeRace();
    this.state = 'menu';
    this.player = null;
    this.audio.stopRace();
    this.audio.setMode('menu');
    this.input.reset();
    this.ui?.onQuitToMenu?.();
  }

  _disposeRace() {
    this.coastLighting?.dispose();
    this.coastLighting = null;
    if (this.raceScene) {
      disposeObject(this.raceScene);
      this.raceScene.clear();
    }
    this.raceScene = null;
    this.track = null;
    this.cars = [];
    this.aiDrivers = [];
    this.player = null;
    this.particles = null;
    this.tyreMarks = null;
    this.finishPending = false;
    this.resultsShown = false;
  }

  pause() {
    if (this.raceConfig?.mode === 'network' && this.state !== 'menu') {
      if (!document.hidden) this.ui.showPause();
      this.input.reset();
      return;
    }
    if (this.state === 'paused' || this.state === 'menu' || this.state === 'results') return;
    this.previousState = this.state;
    this.state = 'paused';
    this.input.reset();
    this.audio.pause();
    this.ui?.showPause?.();
  }

  resume() {
    if (this.raceConfig?.mode === 'network') { this.ui.hidePause(); return; }
    if (this.state !== 'paused') return;
    this.state = this.previousState;
    this.audio.resumeRace();
    this.audio.setMode('race');
    if (this.player) this.input.calibrateTilt();
    this.ui?.hidePause?.();
  }

  togglePause() {
    if (this.state === 'paused') this.resume();
    else this.pause();
  }

  getResults() {
    const sorted = this.cars.slice().sort((a, b) => this._rank(b) - this._rank(a));
    const playerPlace = sorted.findIndex((c) => c === this.player) + 1;
    const player = this.player;
    const best = player.lapTimes.length ? Math.min(...player.lapTimes) : player.bestLap;
    return {
      mode: this.raceConfig?.mode || 'quick',
      trackId: this.raceConfig?.trackId,
      trackName: this.track?.name || '',
      outcome: this.outcome, totalLaps: player.totalLaps, bonusCredits: player.bonusCredits,
      difficulty: this.raceConfig?.difficulty || 'normal',
      place: playerPlace,
      totalCars: this.cars.length,
      time: player.finishTime,
      bestLap: best,
      laps: player.lapTimes.slice(),
      order: sorted.map((c, i) => ({
        place: i + 1,
        name: c.isPlayer ? '玩家' : c.driverName,
        car: c.def.name,
        color: c.def.color,
        isPlayer: c.isPlayer,
        time: c.finished ? c.finishTime : null, eliminated: !!c.eliminated,
        carRef: c,
      })),
      config: this.raceConfig,
    };
  }

  _adaptQuality(dt) {
    if (this.settings.quality !== 'auto' || this.qualityReduced) return;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 4) {
      const fps = this.fpsFrames / this.fpsAcc;
      if (fps < 42) {
        this.qualityReduced = true;
        this.applyQuality();
        this.ui?.toast?.('已自动降低画质以保证流畅', 'info');
      }
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
  }

  render() {
    if (this.state === 'menu' || !this.raceScene) {
      this.renderer.render(this.garageScene, this.garageCamera);
    } else {
      const compact = this.isCoarse || this.softwareGPU || this.settings.quality === 'low' || this.qualityReduced;
      for (const car of this.cars) {
        car.model.updateDistance?.(car.group.position.distanceToSquared(this.camera.position),compact);
      }
      this.coastLighting?.update(this.cars);
      this.renderer.render(this.raceScene, this.camera);
    }
  }
}
