import * as THREE from '../vendor/three.module.min.js';
import {
  clamp, mulberry32, disposeObject, makeCheckerTexture,
  makeAdTexture, makeGlowTexture, canvasTexture, createSky,
  makeTerrainDetailTexture, makeAsphaltBumpTexture,
} from './util.js';
import { buildShortcut } from './shortcut.js';
import { buildCircuitProps, buildStartSignals } from './circuit-props.js';
import { overCoastWater } from './landmarks.js';
import { buildScenery } from './scenery.js';

const UP = new THREE.Vector3(0, 1, 0);

export class Track {
  constructor(def, scene, quality = 'high', isCoarse = false) {
    this.def = def;
    this.scene = scene;
    this.theme = def.theme;
    this.name = def.name;
    this.laps = def.laps;
    this.width = def.width || 16;
    this.halfWidth = this.width / 2;
    this.wallDist = this.halfWidth + 1.75;
    this.baseY = def.baseY ?? (def.id === 'coast' ? -1.45 : -0.35);
    this.quality = quality;
    this.isCoarse = isCoarse;
    this.sunDir = new THREE.Vector3(...(def.theme.sunDirection || [-0.5, 0.4, -1])).normalize();
    this.group = new THREE.Group();
    this.group.name = `track-${def.id}`;
    scene.add(this.group);
    this.pickups = [];
    this.cloudSprites = [];
    this.time = 0;

    const pts = def.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    this.length = this.curve.getLength();
    this.N = Math.round(clamp(this.length / 1.35, 950, 2300));
    this.sampleSpacing = this.length / this.N;

    const raw = this.curve.getSpacedPoints(this.N);
    this.samples = [];
    this.bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (let i = 0; i < this.N; i++) {
      const pos = raw[i].clone();
      this.bounds.minX = Math.min(this.bounds.minX, pos.x);
      this.bounds.maxX = Math.max(this.bounds.maxX, pos.x);
      this.bounds.minZ = Math.min(this.bounds.minZ, pos.z);
      this.bounds.maxZ = Math.max(this.bounds.maxZ, pos.z);
      this.samples.push({
        index: i,
        pos,
        tangent: new THREE.Vector3(),
        right: new THREE.Vector3(),
        dist: i * this.sampleSpacing,
        curvature: 0,
        turn: 0,
      });
    }
    for (let i = 0; i < this.N; i++) {
      const prev = this.samples[(i - 1 + this.N) % this.N].pos;
      const next = this.samples[(i + 1) % this.N].pos;
      const s = this.samples[i];
      s.tangent.subVectors(next, prev).normalize();
      s.right.crossVectors(UP, s.tangent).normalize();
    }
    for (let i = 0; i < this.N; i++) {
      const a = this.samples[i];
      const ahead = this.samples[(i + 14) % this.N];
      const cross = a.tangent.z * ahead.tangent.x - a.tangent.x * ahead.tangent.z;
      const dot = clamp(a.tangent.dot(ahead.tangent), -1, 1);
      a.curvature = Math.acos(dot);
      a.turn = Math.sign(cross);
    }

    this.startHeading = Math.atan2(this.samples[0].tangent.x, this.samples[0].tangent.z);

    this.bridgeCasters = [];
    this._buildLights();
    this._buildSky();
    this._buildGround();
    this._buildRoad();
    this._buildStart();
    this.signals = buildStartSignals(this);
    this.setStartLights(3);
    buildCircuitProps(this);
    this._buildAds();
    this._buildPickups();
    this.scenery = buildScenery(this, quality);
    this.group.traverse((o) => {
      if (!o.isMesh || o.isSprite) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some((m) => m && !m.transparent)) o.receiveShadow = true;
    });
  }

  _buildLights() {
    const t = this.theme;
    const hemi = new THREE.HemisphereLight(
      new THREE.Color(t.hemisphereSky), new THREE.Color(t.hemisphereGround), t.ambient ?? 1,
    );
    this.group.add(hemi);
    const sun = new THREE.DirectionalLight(new THREE.Color(t.sunColor || '#fff4df'), t.sunIntensity ?? 2.2);
    sun.position.copy(this.sunDir).multiplyScalar(220);
    sun.castShadow = this.quality !== 'low';
    const shadowSize = this.isCoarse ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.camera.left = -68;
    sun.shadow.camera.right = 68;
    sun.shadow.camera.top = 68;
    sun.shadow.camera.bottom = -68;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 460;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.035;
    this.sunTarget = new THREE.Object3D();
    this.group.add(this.sunTarget);
    sun.target = this.sunTarget;
    this.group.add(sun);
    this.sun = sun;
    const fill = new THREE.DirectionalLight(new THREE.Color(t.hemisphereSky), 0.45);
    fill.position.set(160, 80, 180);
    this.group.add(fill);
  }

  updateSun(focus) {
    if (!this.sun?.castShadow || !focus) return;
    this.sunTarget.position.set(focus.x, focus.y, focus.z);
    this.sun.position.copy(this.sunTarget.position).addScaledVector(this.sunDir, 220);
    this.sunTarget.updateMatrixWorld();
  }

  _buildSky() {
    const sky = createSky(this.theme);
    this.group.add(sky);
    const family = this.theme.mountainStyle === 'island' ? 'coast' : this.theme.mountainStyle === 'mesa' ? 'canyon' : 'alpine';
    const panorama = new THREE.TextureLoader().load('./art/' + family + '.jpg');
    panorama.colorSpace = THREE.SRGBColorSpace;
    panorama.wrapS = THREE.MirroredRepeatWrapping;

    const horizon = new THREE.Mesh(new THREE.CylinderGeometry(1150,1150,415,96,1,true), new THREE.ShaderMaterial({
      uniforms: { picture:{value:panorama}, sky:{value:new THREE.Color(this.theme.skyMid)}, haze:{value:new THREE.Color(this.theme.fog)}, night:{value:this.def.id === 'harbor' ? .42 : 1} },
      vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D picture;uniform vec3 sky,haze;uniform float night;varying vec2 vUv;
        void main(){vec3 c=texture2D(picture,vec2(vUv.x*4.,vUv.y)).rgb*night;
          c=mix(c,haze,.10+.16*(1.-smoothstep(.12,.4,vUv.y)));c=mix(c,sky,smoothstep(.78,1.,vUv.y));
          gl_FragColor=vec4(c,1.-smoothstep(.75,.995,vUv.y));
          #include <colorspace_fragment>
        }`,
      side:THREE.BackSide, depthWrite:false, transparent:true
    }));
    horizon.position.set((this.bounds.minX+this.bounds.maxX)/2,134,(this.bounds.minZ+this.bounds.maxZ)/2);
    horizon.renderOrder=-95;
    horizon.userData.panorama=panorama;
    this.group.add(horizon);
    // sun sprite
    const sunDir = new THREE.Vector3(...(this.theme.sunDirection || [-0.5, 0.4, -1])).normalize();
    const sunTex = canvasTexture(256, 256, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,245,1)');
      g.addColorStop(0.15, 'rgba(255,240,190,0.95)');
      g.addColorStop(0.38, 'rgba(255,205,120,0.38)');
      g.addColorStop(1, 'rgba(255,180,80,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunTex, color: '#ffffff', blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: false, fog: false,
    }));
    sun.position.copy(sunDir).multiplyScalar(1300);
    sun.scale.setScalar(360);
    sun.renderOrder = -90;
    this.group.add(sun);
  }

  _buildGround() {
    const t = this.theme;
    const isSea = this.def.id === 'coast';
    const geo = new THREE.PlaneGeometry(4200, 4200, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const detail = makeTerrainDetailTexture(isSea ? 'sea' : 'land');
    detail.repeat.set(isSea ? 360 : 420, isSea ? 360 : 420);
    detail.anisotropy = 8;
    const mat = isSea
      ? new THREE.MeshStandardMaterial({
        color: new THREE.Color(t.ground), map: detail,
        bumpMap: detail, bumpScale: 0.16,
        roughness: 0.16, metalness: 0.32,
        envMapIntensity: 1.25, transparent: true, opacity: 0.97,
      })
      : new THREE.MeshStandardMaterial({
        color: new THREE.Color(t.ground), map: detail,
        bumpMap: detail, bumpScale: 0.07,
        roughness: 0.96, metalness: 0.02,
        envMapIntensity: 0.35,
      });
    const ground = new THREE.Mesh(geo, mat);
    ground.position.y = this.baseY - 0.04;
    ground.receiveShadow = true;
    this.group.add(ground);
  }

  terrainHeight(roadY, d) {
    if (d <= this.halfWidth + 1.4) return roadY - 0.22;
    const drop = (d - this.halfWidth - 1.4) * 0.3;
    return Math.max(this.baseY, roadY - 1.1 - drop);
  }

  _ribbon(inner, outer, yFn, material, colors, uvScale = 1) {
    const N = this.N;
    const positions = [];
    const uvs = [];
    const colorArr = [];
    const indices = [];
    for (let i = 0; i < N; i++) {
      const s = this.samples[i];
      for (let side = -1; side <= 1; side += 2) {
        for (let k = 0; k < 2; k++) {
          const d = k === 0 ? inner : outer;
          const off = side * d;
          positions.push(
            s.pos.x + s.right.x * off,
            yFn(s, side, d),
            s.pos.z + s.right.z * off,
          );
          uvs.push(k === 0 ? 0 : 1, s.dist / (12 * uvScale));
          if (colors) {
            const c = colors(side, d, i);
            colorArr.push(c.r, c.g, c.b);
          }
        }
      }
    }
    const stride = 4;
    for (let i = 0; i < N; i++) {
      const ni = (i + 1) % N;
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const a = i * stride + sideIdx * 2;
        const b = a + 1;
        const c = ni * stride + sideIdx * 2;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (colors) geo.setAttribute('color', new THREE.Float32BufferAttribute(colorArr, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  _buildRoad() {
    const t = this.theme;
    const N = this.N;
    const asphalt = new THREE.TextureLoader().load('./art/race-asphalt.webp');
    asphalt.colorSpace = THREE.SRGBColorSpace;
    asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
    asphalt.repeat.set(1, 1);
    asphalt.anisotropy = 8;
    const asphaltBump = makeAsphaltBumpTexture();
    asphaltBump.anisotropy = 8;
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i < N; i++) {
      const s = this.samples[i];
      for (let side = -1; side <= 1; side += 2) {
        positions.push(
          s.pos.x + s.right.x * this.halfWidth * side,
          s.pos.y + 0.035,
          s.pos.z + s.right.z * this.halfWidth * side,
        );
        uvs.push(side < 0 ? 0 : 1, s.dist / 26);
      }
    }
    for (let i = 0; i < N; i++) {
      const ni = (i + 1) % N;
      const a = i * 2;        // left
      const b = a + 1;        // right
      const c = ni * 2;       // left next
      const d = c + 1;        // right next
      indices.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: asphalt, bumpMap: asphaltBump, bumpScale: 0.05,
      color: '#ffffff', roughness: 0.72, metalness: 0.03,
      envMapIntensity: 0.5,
    });
    const road = new THREE.Mesh(geo, mat);
    road.matrixAutoUpdate = false;
    road.receiveShadow = true;
    this.group.add(road);
    this.roadMesh = road;
    this.shortcut = buildShortcut(this,mat);

    // shoulders
    const shoulderMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(t.shoulder), roughness: 0.94, metalness: 0.02, side: THREE.DoubleSide });
    this._ribbon(this.halfWidth, this.halfWidth + 1.8,
      (s) => s.pos.y - 0.02, shoulderMat, null);

    // curbs with alternating colors
    const cA = new THREE.Color(t.curbA);
    const cB = new THREE.Color(t.curbB);
    const curbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.02, side: THREE.DoubleSide });
    this._ribbon(this.halfWidth - 0.28, this.halfWidth + 0.42,
      (s) => s.pos.y + 0.075,
      curbMat,
      (side, d, i) => (Math.floor(i / 7) % 2 === 0 ? cA : cB));

    // terrain skirts
    const near = new THREE.Color(t.terrainNear);
    const far = new THREE.Color(t.terrainFar);
    const dirt = new THREE.Color(t.shoulder);
    const rnd = mulberry32(42 + this.def.id.length * 99);
    const noise = [];
    for (let i = 0; i < N; i++) noise.push(rnd());
    const rings = [1.8, 4.5, 9, 17, 30, 52, 80];
    const terrainDetail = makeTerrainDetailTexture('land');
    terrainDetail.anisotropy = 8;
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true, map: terrainDetail,
      bumpMap: terrainDetail, bumpScale: 0.06,
      roughness: 0.96, metalness: 0.01,
      envMapIntensity: 0.35, side: THREE.DoubleSide,
    });
    const positions2 = [];
    const colors2 = [];
    const uvs2 = [];
    const indices2 = [];
    const ringCount = rings.length;
    for (let i = 0; i < N; i++) {
      const s = this.samples[i];
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        const side = sideIdx === 0 ? -1 : 1;
        for (let r = 0; r < ringCount; r++) {
          const d = this.halfWidth + rings[r];
          const y = r === 0 ? s.pos.y - 0.12 : this.terrainHeight(s.pos.y, d);
          const vx = s.pos.x + s.right.x * d * side;
          const vz = s.pos.z + s.right.z * d * side;
          positions2.push(vx, y, vz);
          uvs2.push(vx / 11, vz / 11);
          let col;
          if (r === 0) col = dirt;
          else if (r === 1) col = near;
          else {
            const mix = clamp((r - 1) / (ringCount - 2), 0, 1);
            col = near.clone().lerp(far, mix);
          }
          const n = 0.9 + noise[(i + r * 7 + sideIdx * 13) % N] * 0.22;
          colors2.push(col.r * n, col.g * n, col.b * n);
        }
      }
    }
    const strideT = ringCount * 2;
    for (let i = 0; i < N; i++) {
      if (overCoastWater(this, this.samples[i].dist)) continue;
      const ni = (i + 1) % N;
      for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
        for (let r = 0; r < ringCount - 1; r++) {
          const a = i * strideT + sideIdx * ringCount + r;
          const b = a + 1;
          const c = ni * strideT + sideIdx * ringCount + r;
          const d = c + 1;
          if (sideIdx === 0) indices2.push(a, b, c, b, d, c);
          else indices2.push(a, c, b, b, c, d);
        }
      }
    }
    const terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions2, 3));
    terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors2, 3));
    terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs2, 2));
    terrainGeo.setIndex(indices2);
    terrainGeo.computeVertexNormals();
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.matrixAutoUpdate = false;
    this.group.add(terrain);

    this._buildRails();
  }

  _buildRails() {
    const N = this.N;
    const positions = [];
    const indices = [];
    // Cross-section of a corrugated steel crash barrier, from bottom to top.
    const profile = [[.39,.02],[.44,-.10],[.57,-.13],[.68,.015],[.79,-.13],[.92,-.10],[.98,.015]];
    for (const side of [-1,1]) {
      const base = positions.length / 3;
      for (const sample of this.samples) {
        for (const [height,offset] of profile) {
          const d = (this.halfWidth + 1.95 + offset) * side;
          positions.push(sample.pos.x + sample.right.x*d, sample.pos.y + height, sample.pos.z + sample.right.z*d);
        }
      }
      for (let i=0;i<N;i++) {
        if (this.shortcut && side === this.shortcut.side && i >= this.shortcut.start && i <= this.shortcut.end) continue;
        const a = base+i*profile.length, b = base+((i+1)%N)*profile.length;
        for (let j=0;j<profile.length-1;j++) {
          if (side<0) indices.push(a+j,b+j,a+j+1,b+j,b+j+1,a+j+1);
          else indices.push(a+j,a+j+1,b+j,b+j,a+j+1,b+j+1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: '#aeb7c4', roughness: 0.3, metalness: 0.72,
      envMapIntensity: 1.1, side: THREE.DoubleSide,
    });
    const rails = new THREE.Mesh(geo, mat);
    rails.matrixAutoUpdate = false;
    rails.castShadow = true;
    rails.receiveShadow = true;
    this.group.add(rails);

    const postGeo = new THREE.BoxGeometry(0.1, 1.05, 0.1);
    const postMat = new THREE.MeshStandardMaterial({ color: '#525a66', roughness: 0.55, metalness: 0.4 });
    const postStep = 7;
    const count = Math.ceil(N / postStep) * 2;
    const posts = new THREE.InstancedMesh(postGeo, postMat, count);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let i = 0; i < N; i += postStep) {
      const s = this.samples[i];
      for (let side = -1; side <= 1; side += 2) {
        if (this.shortcut && side === this.shortcut.side && i >= this.shortcut.start && i <= this.shortcut.end) continue;
        const d = (this.halfWidth + 1.97) * side;
        dummy.position.set(
          s.pos.x + s.right.x * d,
          s.pos.y + 0.5,
          s.pos.z + s.right.z * d,
        );
        dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        posts.setMatrixAt(idx++, dummy.matrix);
      }
    }
    posts.count = idx;
    posts.instanceMatrix.needsUpdate = true;
    posts.frustumCulled = false;
    posts.castShadow = true;
    posts.receiveShadow = true;
    this.group.add(posts);

    // reflective markers on the guardrail
    const markGeo = new THREE.BoxGeometry(0.22, 0.2, 0.22);
    const markMat = new THREE.MeshBasicMaterial({ color: '#ffcf4d' });
    const markStep = 28;
    const markCount = Math.ceil(N / markStep) * 2;
    const marks = new THREE.InstancedMesh(markGeo, markMat, markCount);
    idx = 0;
    for (let i = 0; i < N; i += markStep) {
      const s = this.samples[i];
      for (let side = -1; side <= 1; side += 2) {
        if (this.shortcut && side === this.shortcut.side && i >= this.shortcut.start && i <= this.shortcut.end) continue;
        const d = (this.halfWidth + 1.92) * side;
        dummy.position.set(
          s.pos.x + s.right.x * d,
          s.pos.y + 0.82,
          s.pos.z + s.right.z * d,
        );
        dummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        marks.setMatrixAt(idx++, dummy.matrix);
      }
    }
    marks.count = idx;
    marks.instanceMatrix.needsUpdate = true;
    marks.frustumCulled = false;
    this.group.add(marks);
  }

  _buildStart() {
    const s = this.samples[0];
    const heading = Math.atan2(s.tangent.x, s.tangent.z);

    // checkered line
    const checker = makeCheckerTexture(256, 8);
    checker.repeat.set(Math.max(2, Math.round(this.width/5)), 1);
    checker.wrapS = THREE.RepeatWrapping;
    const lineGeo = new THREE.PlaneGeometry(this.width, 1.35);
    lineGeo.rotateX(-Math.PI / 2);
    const line = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({
      map: checker, polygonOffset: true, polygonOffsetFactor: -2,
    }));
    line.position.set(s.pos.x, s.pos.y + 0.055, s.pos.z);
    line.rotation.y = heading;
    this.group.add(line);

    // pillars
    const gateWidth = this.width + 5;
    // banner backing
    const bannerTex = canvasTexture(1024, 192, (ctx, w, h) => {
      ctx.fillStyle = '#0c1018';
      ctx.fillRect(0, 0, w, h);
      const cell = 24;
      for (let y = 0; y < 2; y++) {
        for (let x = 0; x < w / cell; x++) {
          ctx.fillStyle = (x + y) % 2 ? '#e9eef5' : '#11151d';
          ctx.fillRect(x * cell, y * cell, cell, cell);
          ctx.fillRect(x * cell, h - cell * 2 + y * cell, cell, cell);
        }
      }
      ctx.fillStyle = '#ff8a1a';
      ctx.font = '900 76px Impact, "Arial Black", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RAGING THUNDER 2', w / 2, h / 2);
      ctx.strokeStyle = 'rgba(255,255,255,.35)';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, w - 20, h - 20);
    });
    const bannerGeo = new THREE.PlaneGeometry(gateWidth, 2.05);
    const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex, side: THREE.DoubleSide });
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.set(s.pos.x, s.pos.y + 6.35, s.pos.z);
    banner.rotation.y = heading + Math.PI;
    this.group.add(banner);

    // Pin the inner edge to the mast and animate a travelling wave down the cloth.
    const cloth = new THREE.PlaneGeometry(1.65,.74,9,3);
    cloth.translate(.825,0,0);
    const flagTex = canvasTexture(128,64,(ctx,w,h)=>{
      for(let y=0;y<4;y++) for(let x=0;x<8;x++) {
        ctx.fillStyle=(x+y)%2?'#1d2530':'#e6e5d9';
        ctx.fillRect(x*w/8,y*h/4,w/8,h/4);
      }
    });
    const flagMat = new THREE.MeshStandardMaterial({map:flagTex,side:THREE.DoubleSide,roughness:.85});
    this.flagCloth = cloth;
    this.flagTime = 0;
    for (const side of [-1,1]) {
      const flag = new THREE.Mesh(cloth,flagMat);
      flag.position.copy(s.pos).addScaledVector(s.right,gateWidth/2*side);
      flag.position.y += 7.9;
      flag.rotation.y = heading + .18;
      this.group.add(flag);
    }
  }

  _buildAds() {
    const adDefs = [
      ['NITRO', 'FEEL THE SURGE', '#ff6a00', '#fff3d6'],
      ['APEX', 'RACING TYRES', '#1478ff', '#d9efff'],
      ['TURBO', 'BOOST YOUR LIFE', '#d81b60', '#ffe1ef'],
      ['VOLT', 'FULL THROTTLE', '#00b894', '#d9fff4'],
    ];
    const mats = adDefs.map(([a, b, c, d]) => new THREE.MeshBasicMaterial({
      map: makeAdTexture(a, b, c, d), side: THREE.DoubleSide,
    }));
    const fractions = [0.07, 0.2, 0.34, 0.48, 0.62, 0.78, 0.9];
    const postMat = new THREE.MeshLambertMaterial({ color: '#3a414c' });
    for (let k = 0; k < fractions.length; k++) {
      const i = Math.floor(fractions[k] * this.N) % this.N;
      const s = this.samples[i];
      if (overCoastWater(this,s.dist)) continue;
      const side = k % 2 === 0 ? -1 : 1;
      const d = this.halfWidth + 5.2;
      const baseY = this.terrainHeight(s.pos.y, d);
      const g = new THREE.Group();
      const board = new THREE.Mesh(new THREE.PlaneGeometry(9, 3.4), mats[k % mats.length]);
      board.position.set(s.pos.x + s.right.x * d * side, baseY + 4.2, s.pos.z + s.right.z * d * side);
      board.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + (side < 0 ? Math.PI / 2 : -Math.PI / 2);
      g.add(board);
      const poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 4.3, 6);
      for (const off of [-3.2, 3.2]) {
        const pole = new THREE.Mesh(poleGeo, postMat);
        pole.position.set(
          board.position.x + s.right.x * off,
          baseY + 2.15,
          board.position.z + s.right.z * off,
        );
        g.add(pole);
      }
      this.group.add(g);
    }
  }

  _buildPickups() {
    const glow = makeGlowTexture('#58f4ff');
    const count = 14;
    const symbol = new THREE.Shape();
    symbol.moveTo(0.17,1.08); symbol.lineTo(-.68,-.12); symbol.lineTo(-.12,-.12);
    symbol.lineTo(-.28,-1.05); symbol.lineTo(.67,.25); symbol.lineTo(.12,.25);
    symbol.closePath();
    const torusGeo = new THREE.ExtrudeGeometry(symbol,{depth:.17,bevelThickness:.04,bevelSize:.04,bevelSegments:1,steps:1});
    const mat = new THREE.MeshStandardMaterial({
      color: '#bff9ff', emissive: '#23d7ff', emissiveIntensity: 2.2,
      metalness: 0.6, roughness: 0.2,
    });
    const tokens = { nitro: [torusGeo, mat] };
    for (const [kind, mark, color] of [['cash','CR','#ffcf57'],['grip','◆','#51f7a2'],['hazard','×','#ff624c']]) {
      const icon=canvasTexture(96,96,(ctx,w,h)=>{
        ctx.fillStyle=color;ctx.beginPath();ctx.arc(w/2,h/2,45,0,Math.PI*2);ctx.fill();
        ctx.strokeStyle='#20252e';ctx.lineWidth=4;ctx.stroke();
        ctx.fillStyle='#15202b';ctx.font='bold 43px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(mark,48,49);
      });
      const rim = new THREE.MeshStandardMaterial({color,metalness:.67,roughness:.29});
      const face = new THREE.MeshStandardMaterial({map:icon,metalness:.3,roughness:.34,emissive:color,emissiveIntensity:.13});
      const sides = kind==='hazard' ? 8 : kind==='grip' ? 6 : 40;
      const token = new THREE.CylinderGeometry(.96,.96,.24,sides);
      token.rotateX(Math.PI/2);
      tokens[kind]=[token,[rim,face,face]];
    }
    for (let k = 0; k < count; k++) {
      const idx = Math.floor(this.N * (0.045 + k / count)) % this.N;
      const s = this.samples[idx];
      const lateral = (k % 2 === 0 ? 1 : -1) * (1.4 + (k % 3) * 0.7);
      const group = new THREE.Group();
      const kind = ['nitro','nitro','cash','nitro','grip','nitro','hazard'][k % 7];
      const ring = new THREE.Mesh(...tokens[kind]);
      group.rotation.y = Math.atan2(s.tangent.x,s.tangent.z);
      group.add(ring);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color: {nitro:'#7ff6ff',cash:'#ffc85b',grip:'#65eca5',hazard:'#ff4a39'}[kind], blending: THREE.AdditiveBlending,
        depthWrite: false, transparent: true,
      }));
      sprite.material.opacity = 0.32;
      sprite.scale.setScalar(3.2);
      group.add(sprite);
      group.position.set(
        s.pos.x + s.right.x * lateral,
        s.pos.y + 1.35,
        s.pos.z + s.right.z * lateral,
      );
      this.group.add(group);
      this.pickups.push({
        kind, group, sprite, ring, index: idx, lateral,
        baseY: s.pos.y + 1.35, phase: k * 0.83,
        active: true, respawnAt: 0,
      });
    }
  }

  setStartLights(countdown) {
    const green = countdown <= 0 && countdown > -2.5;
    const lit = countdown > 0 ? Math.min(5, 1 + Math.floor((3 - countdown) * 2)) : 0;
    const state = green ? 6 : lit;
    if (state === this.lightState) return;
    this.lightState = state;
    this.signals.forEach((mat,i) => {
      const color = green ? 0x26ff65 : i < lit ? 0xff2614 : 0x252b30;
      mat.color.setHex(color);
      mat.emissive.setHex(green || i < lit ? color : 0);
      mat.emissiveIntensity = .55;
    });
  }

  resetPickups() {
    for (const p of this.pickups) {
      p.active = true;
      p.respawnAt = 0;
      p.group.visible = true;
    }
  }

  update(dt, time, focus = null, respawnPickups = true) {
    this.time = time;
    this.flagTime += dt;
    const surface = this.flagCloth.attributes.position;
    for (let x=0;x<=9;x++) {
      const t=x/9, z=t*(.18*Math.sin(t*6-this.flagTime*5)+.06*Math.sin(t*13-this.flagTime*8));
      for (let row=0;row<4;row++) surface.setZ(row*10+x,z);
    }
    surface.needsUpdate = true;
    this.updateSun(focus);
    for (const p of this.pickups) {
      if (!p.active) {
        if (respawnPickups && time >= p.respawnAt) {
          p.active = true;
          p.group.visible = true;
          if (this.onPickupRespawn) this.onPickupRespawn(p);
        }
        continue;
      }
      p.group.rotation.y += dt * 1.2;
      p.group.position.y = p.baseY + Math.sin(time * 2.2 + p.phase) * 0.2;
      const pulse = 1 + Math.sin(time * 3.6 + p.phase) * 0.12;
      p.sprite.scale.setScalar(3.2 * pulse);
    }
    if (this.scenery?.clouds) {
      for (const c of this.scenery.clouds) {
        c.position.x += dt * c.userData.drift;
        if (c.position.x > c.userData.maxX) c.position.x = c.userData.minX;
        if (c.position.x < c.userData.minX) c.position.x = c.userData.maxX;
      }
    }
  }

  nearest(pos, hint = null) {
    const N = this.N;
    let best = -1;
    let bestD = Infinity;
    if (hint == null) {
      for (let i = 0; i < N; i += 4) {
        const s = this.samples[i];
        const dx = pos.x - s.pos.x;
        const dz = pos.z - s.pos.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
      const lo = best - 5;
      for (let k = 0; k <= 10; k++) {
        const i = (lo + k + N) % N;
        const s = this.samples[i];
        const dx = pos.x - s.pos.x;
        const dz = pos.z - s.pos.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
    } else {
      for (let k = -55; k <= 55; k++) {
        const i = (hint + k + N) % N;
        const s = this.samples[i];
        const dx = pos.x - s.pos.x;
        const dz = pos.z - s.pos.z;
        const dy = (pos.y - s.pos.y) * 0.15;
        const d = dx * dx + dz * dz + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    let s = this.samples[best];
    let onShortcut=false;
    const branch=this.shortcut;
    if (branch && best >= branch.start-55 && best <= branch.end+55) {
      // The tightest bend may put the main road well ahead of the branch.
      for (const point of branch.samples) {
        const dx=pos.x-point.pos.x, dz=pos.z-point.pos.z;
        const d=dx*dx+dz*dz;
        if (d < bestD) { bestD=d; best=point.index; s=point; onShortcut=true; }
      }
    }
    const lateral = (pos.x - s.pos.x) * s.right.x + (pos.z - s.pos.z) * s.right.z;
    return { index: best, sample: s, lateral, onShortcut, distance: Math.sqrt(bestD) };
  }

  sampleAt(index) {
    return this.samples[((index % this.N) + this.N) % this.N];
  }

  startSlot(offsetSamples, lateral) {
    const idx = ((-offsetSamples % this.N) + this.N) % this.N;
    const s = this.samples[idx];
    return {
      index: idx,
      pos: new THREE.Vector3(
        s.pos.x + s.right.x * lateral,
        s.pos.y,
        s.pos.z + s.right.z * lateral,
      ),
      heading: Math.atan2(s.tangent.x, s.tangent.z),
      sample: s,
    };
  }

  worldPoint(index, lateral = 0, height = 0) {
    const s = this.sampleAt(index);
    return new THREE.Vector3(
      s.pos.x + s.right.x * lateral,
      s.pos.y + height,
      s.pos.z + s.right.z * lateral,
    );
  }

  getMinimapPoints(width, height, pad = 10) {
    const b = this.bounds;
    const w = b.maxX - b.minX || 1;
    const h = b.maxZ - b.minZ || 1;
    const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
    const ox = (width - w * scale) / 2;
    const oy = (height - h * scale) / 2;
    return this.samples.filter((_, i) => i % 4 === 0).map((s) => [
      ox + (s.pos.x - b.minX) * scale,
      oy + (s.pos.z - b.minZ) * scale,
    ]);
  }


  worldToMinimap(x, z, width, height, pad = 10) {
    const b = this.bounds;
    const w = b.maxX - b.minX || 1;
    const h = b.maxZ - b.minZ || 1;
    const scale = Math.min((width - pad * 2) / w, (height - pad * 2) / h);
    const ox = (width - w * scale) / 2;
    const oy = (height - h * scale) / 2;
    return [ox + (x - b.minX) * scale, oy + (z - b.minZ) * scale];
  }

  dispose() {
    disposeObject(this.group);
    this.scene.remove(this.group);
  }
}
