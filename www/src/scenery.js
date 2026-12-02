import * as THREE from '../vendor/three.module.min.js';
import { buildHorizon, buildLandmarks, overCoastWater } from './landmarks.js';
import { clamp, mulberry32, hashString, makeCloudTexture, canvasTexture } from './util.js';

function partMesh(geometry, material, items, part, colorFn) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const base = new THREE.Object3D();
  const local = new THREE.Object3D();
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  let hasColor = false;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    base.position.copy(item.pos);
    base.rotation.set(item.tiltX ?? item.tilt ?? 0, item.rot || 0, item.tiltZ ?? 0);
    base.scale.setScalar(item.scale ?? 1);
    base.updateMatrix();
    local.position.set(part.x || 0, part.y || 0, part.z || 0);
    local.rotation.set(part.rx || 0, part.ry || 0, part.rz || 0);
    local.scale.set(part.sx ?? 1, part.sy ?? 1, part.sz ?? 1);
    local.updateMatrix();
    m.multiplyMatrices(base.matrix, local.matrix);
    mesh.setMatrixAt(i, m);
    if (colorFn) {
      colorFn(color, item, i);
      mesh.setColorAt(i, color);
      hasColor = true;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (hasColor && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

function addParts(group, parts) {
  for (const p of parts) if (p) group.add(p);
}

export function buildScenery(track, quality = 'high') {
  const group = new THREE.Group();
  group.name = 'scenery';
  track.group.add(group);

  const rnd = mulberry32(hashString(track.def.id) ^ 0x9e3779b9);
  const theme = track.theme;
  const N = track.N;
  const items = {
    palm: [], pine: [], cactus: [], rock: [], bush: [], building: [], lamp: [], mesa: [],
  };

  const palette = theme.scenery;
  const stepBase = quality === 'low' ? 10 : 7;
  for (let i = 20; i < N - 20; i += stepBase + Math.floor(rnd() * 7)) {
    const s = track.samples[i];
    const count = rnd() < 0.35 ? 2 : 1;
    for (let k = 0; k < count; k++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const d = track.halfWidth + 6 + rnd() * (quality === 'low' ? 22 : 36);
      const pos = new THREE.Vector3(
        s.pos.x + s.right.x * d * side,
        track.terrainHeight(s.pos.y, d),
        s.pos.z + s.right.z * d * side,
      );
      if (track.shortcut && i >= track.shortcut.start-25 && i <= track.shortcut.end+25 &&
          track.shortcut.samples.some(p=>Math.hypot(p.pos.x-pos.x,p.pos.z-pos.z) < track.shortcut.halfWidth+6)) continue;
      let type = palette[Math.floor(rnd() * palette.length)];
      if (type === 'building' && rnd() > 0.28) type = 'bush';
      if (type === 'mesa' && rnd() > 0.35) type = 'rock';
      const scale = 0.75 + rnd() * 0.75;
      const item = {
        pos,
        rot: rnd() * Math.PI * 2,
        tilt: (rnd() - 0.5) * 0.08,
        scale,
        seed: rnd(),
        type,
      };
      if (!overCoastWater(track,s.dist)) items[type]?.push(item);
    }
  }

  // ---- materials ----
  // PBR-ish props read much better against the new PMREM sky environment.
  const flatMat = new THREE.MeshStandardMaterial({
    color: '#ffffff', flatShading: true, roughness: 0.86, metalness: 0.02,
    envMapIntensity: 0.5,
  });
  const smoothMat = new THREE.MeshStandardMaterial({
    color: '#ffffff', roughness: 0.8, metalness: 0.04, envMapIntensity: 0.5,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: '#3d3a35', roughness: 0.46, metalness: 0.55, envMapIntensity: 0.9,
  });
  const trunkMat = new THREE.MeshStandardMaterial({
    color: '#7a5636', roughness: 0.92, metalness: 0.02, envMapIntensity: 0.35,
  });
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffe6a8' });
  const shadowy = (mesh) => {
    if (!mesh) return mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const geoms = {
    trunk: new THREE.CylinderGeometry(0.2, 0.34, 5.4, 6),
    rock: new THREE.IcosahedronGeometry(1, 2),
    bush: new THREE.IcosahedronGeometry(1, 1),
    pineTrunk: new THREE.CylinderGeometry(0.16, 0.28, 2.8, 6),
    cactusTrunk: new THREE.CylinderGeometry(0.34, 0.44, 4.8, 7),
    cactusArm: new THREE.CylinderGeometry(0.2, 0.26, 1.8, 6),
    building: new THREE.BoxGeometry(1, 1, 1),
    pole: new THREE.CylinderGeometry(0.09, 0.12, 4.8, 6),
    lampHead: new THREE.BoxGeometry(0.7, 0.22, 0.7),
    mesa: new THREE.CylinderGeometry(0.72, 1, 1, 7),
    mountain: new THREE.ConeGeometry(1, 1, 7),
    mountainMesa: new THREE.CylinderGeometry(0.62, 1, 1, 7),
  };

  const rockPositions=geoms.rock.attributes.position;
  const rockColors=[];
  for(let i=0;i<rockPositions.count;i++) {
    const x=rockPositions.getX(i),y=rockPositions.getY(i),z=rockPositions.getZ(i);
    const grain=Math.sin(x*7+y*3)*Math.cos(z*5-y*4);
    const radius=1+.14*grain+.12*Math.cos(4*x-3*z);
    rockPositions.setXYZ(i,x*radius,Math.max(-.62,y*radius),z*radius);
    const shade=.69+.14*grain+.09*Math.sin(y*18+2*x);
    rockColors.push(shade,shade*.97,shade*.92);
  }
  geoms.rock.setAttribute('color',new THREE.Float32BufferAttribute(rockColors,3));
  geoms.rock.computeVertexNormals();
  const windowTex = canvasTexture(384,512,(ctx,w,h)=>{
    ctx.fillStyle='#a9aaa3';
    ctx.fillRect(0,0,w,h);
    const night = track.def.id==='harbor';
    for(let floor=0;floor<8;floor++) {
      for(let bay=0;bay<6;bay++) {
        const x=bay*64+4, y=floor*64+7;
        const reflection=ctx.createLinearGradient(0,y,0,y+42);
        const warm=night && (floor*11+bay*7)%8<3;
        reflection.addColorStop(0,warm?'#f9de99':'#9db4bd');
        reflection.addColorStop(.53,warm?'#bea276':'#667b81');
        reflection.addColorStop(1,warm?'#73583c':'#37474a');
        ctx.fillStyle='#34454a';ctx.fillRect(x-2,y-2,59,46);
        ctx.fillStyle=reflection;ctx.fillRect(x,y,55,42);
        ctx.fillStyle='#535d5d';ctx.fillRect(x+26,y,2,42);
        if((floor*3+bay)%4===0) {
          ctx.fillStyle='#9d9b88';ctx.fillRect(x,y,24,13+(bay%3)*4);
        }
      }
      ctx.fillStyle='#717a7b';ctx.fillRect(0,floor*64+52,w,8);
      ctx.fillStyle='#d0cfc4';ctx.fillRect(0,floor*64+51,w,3);
    }
  });
  windowTex.wrapS = THREE.RepeatWrapping;
  windowTex.wrapT = THREE.RepeatWrapping;
  const buildingMat = new THREE.MeshStandardMaterial({
    map: windowTex, color: '#ffffff', roughness: 0.55, metalness: 0.12,
    envMapIntensity: 0.8,
  });

  // ---- palms ----
  if (items.palm.length) {
    const trunk = partMesh(geoms.trunk, trunkMat, items.palm, { y: 2.7, sy: 1 }, null);
    addParts(group, [shadowy(trunk)]);
    // A crown of arching fronds. Each row of leaflets tapers toward the tip.
    const vertices = [];
    for (let frond=0; frond<9; frond++) {
      const angle=frond*2.39996, dx=Math.cos(angle), dz=Math.sin(angle);
      for (let i=0;i<12;i++) {
        const t=i/12, next=(i+1)/12;
        const spine=u=>[dx*u*3.4,5.6+Math.sin(u*2.9)*1.15-u*.65,dz*u*3.4];
        const a=spine(t), b=spine(next);
        for (const side of [-1,1]) {
          const width=(.14+.48*Math.sin(t*Math.PI))*(1-t*.5);
          vertices.push(...a,...b,b[0]-dz*width*side+dx*.24,b[1]-.22,b[2]+dx*width*side+dz*.24);
        }
      }
    }
    const leaves=new THREE.BufferGeometry();
    leaves.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    leaves.computeVertexNormals();
    const leafMat=new THREE.MeshLambertMaterial({color:'#ffffff',side:THREE.DoubleSide});
    addParts(group,[partMesh(leaves,leafMat,items.palm,{},(c,it)=>c.setHSL(.26+it.seed*.055,.45,.24+it.seed*.10))]);
  }

  // ---- pines ----
  if (items.pine.length) {
    const trunk = partMesh(geoms.pineTrunk, trunkMat, items.pine, { y: 1.4 }, null);
    addParts(group, [shadowy(trunk)]);
    // Individual drooping branches leave irregular gaps between whorls.
    const vertices=[], colors=[];
    const snow=track.theme.mountainStyle==='alps';
    const append=(point,color)=>{vertices.push(...point);colors.push(...color);};
    for (let layer=0;layer<10;layer++) {
      const y=1.25+layer*.58, radius=2.35*(1-layer*.087);
      const branches=15-layer;
      for(let j=0;j<branches;j++) {
        const angle=layer*2.4+j*Math.PI*2/branches;
        const dx=Math.cos(angle), dz=Math.sin(angle);
        const len=radius*(.88+.12*Math.sin(j*11+layer));
        const tip=[dx*len,y-.23,dz*len], base=[0,y+.63,0];
        const ridge=[dx*len*.57,y+.26,dz*len*.57];
        for (const side of [-1,1]) {
          const edge=[dx*len*.60-dz*side*len*.25,y-.09,dz*len*.60+dx*side*len*.25];
          const crown=snow && (layer>6 || (j+layer)%4===0) ? [.61,.75,.75]:[.075,.20,.135];
          append(base,crown);append(ridge,crown);append(edge,[.031,.105,.068]);
          append(ridge,crown);append(tip,[.095,.21,.15]);append(edge,[.031,.105,.068]);
        }
      }
    }
    const foliage=new THREE.BufferGeometry();
    foliage.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    foliage.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    foliage.computeVertexNormals();
    const needles=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
    addParts(group,[shadowy(partMesh(foliage,needles,items.pine,{},null))]);
  }

  // ---- cacti ----
  if (items.cactus.length) {
    const trunk = partMesh(geoms.cactusTrunk, flatMat, items.cactus, { y: 2.4 }, (c, it) => {
      c.setHSL(0.28 + it.seed * 0.04, 0.38, 0.28 + it.seed * 0.09);
    });
    const armL = partMesh(geoms.cactusArm, flatMat, items.cactus, {
      x: -0.62, y: 3.0, rz: -0.25,
    }, (c, it) => c.setHSL(0.28 + it.seed * 0.04, 0.36, 0.27 + it.seed * 0.08));
    const armR = partMesh(geoms.cactusArm, flatMat, items.cactus, {
      x: 0.6, y: 3.8, rz: 0.28, sy: 0.82,
    }, (c, it) => c.setHSL(0.28 + it.seed * 0.04, 0.36, 0.27 + it.seed * 0.08));
    addParts(group, [shadowy(trunk), shadowy(armL), shadowy(armR)]);
  }

  // ---- rocks ----
  if (items.rock.length) {
    const rockMat = new THREE.MeshStandardMaterial({vertexColors:true,roughness:.92});
    const rock = partMesh(geoms.rock, rockMat, items.rock, {
      y: 0.55, sx: 1.2, sy: 0.85, sz: 1.2,
    }, (c, it) => {
      const base = new THREE.Color(theme.mountain);
      c.copy(base).offsetHSL(0, 0, (it.seed - 0.5) * 0.12);
    });
    addParts(group, [shadowy(rock)]);
  }

  // ---- bushes ----
  if (items.bush.length) {
    const bush = partMesh(geoms.bush, flatMat, items.bush, {
      y: 0.55, sx: 1.2, sy: 0.75, sz: 1.2,
    }, (c, it) => {
      if (track.def.id === 'alpine') c.setHSL(0.55, 0.15, 0.7 + it.seed * 0.1);
      else c.setHSL(0.25 + it.seed * 0.06, 0.42, 0.25 + it.seed * 0.12);
    });
    addParts(group, [shadowy(bush)]);
  }

  // ---- buildings ----
  if (items.building.length) {
    const buildings = items.building;
    const facade = new THREE.InstancedMesh(geoms.building,buildingMat,buildings.length);
    const roofs = new THREE.InstancedMesh(geoms.building,darkMat,buildings.length*2);
    const part = new THREE.Object3D();
    buildings.forEach((it,i)=>{
      const w=5+it.seed*7, h=7+it.seed*16, d=6+(1-it.seed)*8;
      part.rotation.y=it.rot;
      const place=(mesh,index,width,height,depth,elevation)=>{
        part.position.copy(it.pos);
        part.position.y+=elevation;
        part.scale.set(width,height,depth);
        part.updateMatrix();
        mesh.setMatrixAt(index,part.matrix);
      };
      place(facade,i,w,h,d,h*.5);
      place(roofs,i*2,w+.38,.26,d+.38,h+.10);
      place(roofs,i*2+1,w*.37,.92,d*.38,h+.67);
    });
    group.add(shadowy(facade),shadowy(roofs));
  }

  // ---- lamps ----
  if (items.lamp.length) {
    const pole = partMesh(geoms.pole, darkMat, items.lamp, { y: 2.4 }, null);
    const head = partMesh(geoms.lampHead, lampMat, items.lamp, { y: 4.95 }, null);
    addParts(group, [shadowy(pole), head]);
  }

  // ---- mesas ----
  if (items.mesa.length) {
    const mesa = partMesh(geoms.mesa, flatMat, items.mesa, {
      y: 0.5, sx: 9, sy: 14, sz: 9,
    }, (c, it) => {
      c.setHSL(0.055 + it.seed * 0.02, 0.5, 0.27 + it.seed * 0.12);
    });
    addParts(group, [shadowy(mesa)]);
  }

  const mountainGroup = buildHorizon(track);
  mountainGroup.scale.y = 0.28;
  group.add(mountainGroup);
  buildLandmarks(track);
  const cx = (track.bounds.minX + track.bounds.maxX) / 2;
  const cz = (track.bounds.minZ + track.bounds.maxZ) / 2;

  // ---- clouds ----
  const cloudTexA = makeCloudTexture(7);
  const cloudTexB = makeCloudTexture(21);
  const clouds = [];
  const cloudCount = quality === 'low' ? Math.floor(theme.cloudCount * 0.55) : theme.cloudCount;
  for (let i = 0; i < cloudCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: i % 2 ? cloudTexA : cloudTexB,
      color: '#ffffff', transparent: true, opacity: 0.5 + rnd() * 0.32,
      depthWrite: false, fog: true,
    });
    const sprite = new THREE.Sprite(mat);
    const a = rnd() * Math.PI * 2;
    const rr = 400 + rnd() * 800;
    sprite.position.set(cx + Math.cos(a) * rr, 120 + rnd() * 180, cz + Math.sin(a) * rr);
    const sx = 180 + rnd() * 260;
    sprite.scale.set(sx, sx * 0.45, 1);
    sprite.userData.drift = 1.5 + rnd() * 2.5;
    sprite.userData.minX = cx - 1300;
    sprite.userData.maxX = cx + 1300;
    group.add(sprite);
    clouds.push(sprite);
  }

  return { group, clouds, mountainGroup };
}
