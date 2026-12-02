import * as THREE from '../vendor/three.module.min.js';
import { radialTexture } from './util.js';

function createSystem(scene, count, size, blending, opacity, gravity) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const maxLife = new Float32Array(count);
  const spin = new Float32Array(count);
  for (let i = 0; i < count; i++) positions[i * 3 + 1] = -9999;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size, sizeAttenuation: true, map: radialTexture(64),
    vertexColors: true, transparent: true, opacity,
    depthWrite: false, blending, alphaTest: 0.01,
  });
  mat.fog = true;
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  return {
    points, geo, positions, colors, vel, life, maxLife, spin,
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
      this.colors[i * 3] = color.r;
      this.colors[i * 3 + 1] = color.g;
      this.colors[i * 3 + 2] = color.b;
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
          col[i * 3] = 0; col[i * 3 + 1] = 0; col[i * 3 + 2] = 0;
          continue;
        }
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        vel[i * 3 + 1] -= this.gravity * dt;
        vel[i * 3] *= 1 - dt * 0.8;
        vel[i * 3 + 2] *= 1 - dt * 0.8;
        const k = life[i] / maxLife[i];
        col[i * 3] *= 0.999;
        // fade in color space; additive particles fade naturally
        const fade = this.gravity > 0 ? Math.max(0, k) : Math.min(1, k * 1.4);
        col[i * 3] = Math.max(0, col[i * 3] - dt * (1 - fade) * 2);
        col[i * 3 + 1] = Math.max(0, col[i * 3 + 1] - dt * (1 - fade) * 2);
        col[i * 3 + 2] = Math.max(0, col[i * 3 + 2] - dt * (1 - fade) * 2);
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    },
  };
}

export class ParticleManager {
  constructor(scene) {
    this.dust = createSystem(scene, 320, 2.2, THREE.NormalBlending, 0.42, -1.5);
    this.spark = createSystem(scene, 340, 0.55, THREE.AdditiveBlending, 1, 16);
    this.glow = createSystem(scene, 220, 1.3, THREE.AdditiveBlending, 0.9, 2);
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
