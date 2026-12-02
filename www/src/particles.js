import * as THREE from '../vendor/three.module.min.js';
import { canvasTexture, mulberry32, radialTexture } from './util.js';

function smokeTexture() {
  return canvasTexture(96, 96, (ctx, w) => {
    const random = mulberry32(127);
    for (let i = 0; i < 42; i++) {
      const angle = random() * Math.PI * 2, distance = Math.sqrt(random()) * w * .245;
      const x = w * .5 + Math.cos(angle) * distance, y = w * .5 + Math.sin(angle) * distance;
      const radius = w * (.13 + random() * .10);
      const puff = ctx.createRadialGradient(x,y,0,x,y,radius);
      puff.addColorStop(0,'rgba(255,255,255,.34)');
      puff.addColorStop(.55,'rgba(247,247,247,.15)');
      puff.addColorStop(1,'rgba(235,235,235,0)');
      ctx.fillStyle = puff;
      ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
    }
  });
}

function createSystem(scene, count, size, blending, opacity, gravity, smoke = false) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 4);
  const vel = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const maxLife = new Float32Array(count);
  for (let i = 0; i < count; i++) positions[i * 3 + 1] = -9999;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 4).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.PointsMaterial({
    size, sizeAttenuation: true, map: smoke ? smokeTexture() : radialTexture(64),
    vertexColors: true, transparent: true, opacity,
    depthWrite: false, blending, alphaTest: 0.01,
  });
  if (smoke) {
    mat.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('gl_PointSize = size;',
        'gl_PointSize = size * mix(1.9, .45, color.a);');
    };
  }
  mat.fog = true;
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  return {
    points, geo, positions, colors, vel, life, maxLife,
    count, cursor: 0, gravity,
    spawn(x, y, z, vx, vy, vz, color, lifeSpan) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.count;
      this.positions[i * 3] = x;
      this.positions[i * 3 + 1] = y;
      this.positions[i * 3 + 2] = z;
      this.vel[i * 3] = vx;
      this.vel[i * 3 + 1] = vy;
      this.vel[i * 3 + 2] = vz;
      this.life[i] = lifeSpan;
      this.maxLife[i] = lifeSpan;
      this.colors[i * 4] = color.r;
      this.colors[i * 4 + 1] = color.g;
      this.colors[i * 4 + 2] = color.b;
      this.colors[i * 4 + 3] = 1;
      return i;
    },
    update(dt) {
      const pos = this.positions;
      const col = this.colors;
      const vel = this.vel;
      const life = this.life;
      const maxLife = this.maxLife;
      for (let i = 0; i < this.count; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          pos[i * 3 + 1] = -9999;
          col[i * 4 + 3] = 0;
          continue;
        }
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        vel[i * 3 + 1] -= this.gravity * dt;
        vel[i * 3] *= 1 - dt * 0.8;
        vel[i * 3 + 2] *= 1 - dt * 0.8;
        col[i * 4 + 3] = life[i] / maxLife[i];
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    },
  };
}

export class ParticleManager {
  constructor(scene) {
    this.dust = createSystem(scene, 320, 2.2, THREE.NormalBlending, 0.52, -1.5, true);
    this.spark = createSystem(scene, 340, 0.55, THREE.AdditiveBlending, 1, 16);
    this.glow = createSystem(scene, 220, 1.3, THREE.AdditiveBlending, 0.9, 2);
    const wave = new THREE.RingGeometry(.84, 1, 48);
    this.waves = Array.from({length: 3}, () => {
      const mesh = new THREE.Mesh(wave, new THREE.MeshBasicMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });
    this.nextWave = 0;
  }

  burstDust(pos, amount = 4, color = new THREE.Color('#c9b38a'), spread = 2.2) {
    for (let i = 0; i < amount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      this.dust.spawn(
        pos.x + Math.cos(a) * r,
        pos.y + 0.15 + Math.random() * 0.4,
        pos.z + Math.sin(a) * r,
        Math.cos(a) * (0.8 + Math.random() * 2.4),
        0.5 + Math.random() * 1.8,
        Math.sin(a) * (0.8 + Math.random() * 2.4),
        color, 0.5 + Math.random() * 0.7,
      );
    }
  }

  burstSparks(pos, normal = null, amount = 8, color = new THREE.Color('#ffb347')) {
    for (let i = 0; i < amount; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = Math.random() * 4 + 1;
      this.spark.spawn(
        pos.x, pos.y + 0.4 + Math.random() * 0.6, pos.z,
        Math.cos(a) * (2 + Math.random() * 6) + (normal?.x || 0) * 3,
        up,
        Math.sin(a) * (2 + Math.random() * 6) + (normal?.z || 0) * 3,
        color, 0.28 + Math.random() * 0.4,
      );
    }
  }

  pickupBurst(pos, color = new THREE.Color('#68f6ff')) {
    const wave = this.waves[this.nextWave];
    this.nextWave = (this.nextWave + 1) % this.waves.length;
    wave.position.copy(pos);
    wave.position.y -= .45;
    wave.material.color.copy(color);
    wave.material.opacity = .78;
    wave.userData.age = 0;
    wave.scale.setScalar(.4);
    wave.visible = true;
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * Math.PI - Math.PI / 2;
      const sp = 4 + Math.random() * 8;
      this.glow.spawn(
        pos.x, pos.y, pos.z,
        Math.cos(a) * Math.cos(b) * sp,
        Math.sin(b) * sp + 2,
        Math.sin(a) * Math.cos(b) * sp,
        color, 0.4 + Math.random() * 0.5,
      );
    }
  }

  confetti(pos, colors) {
    for (let i = 0; i < 90; i++) {
      const c = colors[Math.floor(Math.random() * colors.length)];
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 7;
      this.spark.spawn(
        pos.x, pos.y + 2, pos.z,
        Math.cos(a) * sp,
        4 + Math.random() * 9,
        Math.sin(a) * sp,
        c, 1 + Math.random() * 1.6,
      );
    }
  }

  update(dt) {
    this.dust.update(dt);
    this.spark.update(dt);
    this.glow.update(dt);
    for (const wave of this.waves) {
      if (!wave.visible) continue;
      wave.userData.age += dt;
      const t = Math.min(1, wave.userData.age / .42);
      wave.scale.setScalar(.4 + 3.5 * (1 - (1 - t) ** 2));
      wave.material.opacity = .78 * (1 - t) ** 2;
      wave.visible = t < 1;
    }
  }
}

// Two strips per axle sample share one bounded, reusable vertex buffer.
export class TyreMarks {
  constructor(scene) {
    this.capacity = 768;
    this.cursor = 0;
    this.written = 0;
    this.previous = new WeakMap();
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.Float32BufferAttribute(new Float32Array(this.capacity * 12), 3);
    this.created = new THREE.Float32BufferAttribute(new Float32Array(this.capacity * 4), 1);
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.created.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('created', this.created);
    const index = [], edges = [];
    for (let i = 0; i < this.capacity; i++) {
      const v = i * 4;
      index.push(v, v+1, v+2, v+2, v+1, v+3);
      edges.push(-1, 1, -1, 1);
    }
    geometry.setIndex(index);
    geometry.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 1));
    geometry.setDrawRange(0, 0);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, uniforms: { time: { value: 0 } },
      vertexShader: `attribute float created, edge; varying float side, age; uniform float time;
        void main(){side=edge;age=time-created;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying float side,age;
        void main(){float a=(1.-smoothstep(5.,11.,age))*(1.-smoothstep(.72,1.,abs(side)));
          gl_FragColor=vec4(.036,.034,.032,.48*a);}`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
  }

  sample(car, time) {
    if (car.airborne || car.offroad || car.eliminated || car.speed < 11 ||
        (Math.abs(car.lateralSpeed) < 4.1 && !(car._brakeInput > .65))) {
      this.previous.delete(car);
      return;
    }
    const dx = car.forward.x, dz = car.forward.z;
    const rear = { x: car.pos.x - dx*1.29, y: car.groundY + .084 - 1.29*car.slope,
      z: car.pos.z - dz*1.29, rx: dz, rz: -dx };
    const last = this.previous.get(car);
    this.previous.set(car, rear);
    if (!last || Math.hypot(rear.x-last.x, rear.z-last.z) > 9) return;
    for (const side of [-1,1]) {
      const slot = this.cursor;
      let v = slot*4;
      for (const point of [last,rear]) {
        for (const edge of [-.11,.11]) {
          const offset = side*.77 + edge;
          this.position.setXYZ(v,point.x+point.rx*offset,point.y,point.z+point.rz*offset);
          this.created.setX(v++,time);
        }
      }
      this.cursor = (slot+1)%this.capacity;
      this.written = Math.min(this.capacity,this.written+1);
    }
    this.mesh.geometry.setDrawRange(0,this.written*6);
    this.position.needsUpdate = this.created.needsUpdate = true;
  }
}
