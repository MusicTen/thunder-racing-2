import * as THREE from '../vendor/three.module.min.js';
import { makeAdTexture } from './util.js';
import { overCoastWater } from './landmarks.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

// Marshal and spectator equipment follows the local road heading. Batch the
// static parts by finish so repeated seats and tyre stacks use a single draw.
export function buildCircuitProps(track) {
  const batches = new Map();
  const concrete = new THREE.MeshStandardMaterial({color: '#a2a19b', roughness:.94});
  const steel = new THREE.MeshStandardMaterial({color:'#829098',metalness:.66,roughness:.36});
  const enamel = new THREE.MeshStandardMaterial({color: '#164352',metalness:.32,roughness:.37});
  const trim = new THREE.MeshStandardMaterial({color:'#f58537',roughness:.48});
  const tyreFinish = new THREE.MeshStandardMaterial({color:'#ffffff',roughness:.95});
  const tyreColors = [new THREE.Color('#292b2a'),new THREE.Color('#e1e3d8')];
  const white = new THREE.MeshStandardMaterial({color:'#e1e3d8',roughness:.85});
  const frame = new THREE.Object3D();
  const local = new THREE.Object3D();
  const cube = new THREE.BoxGeometry();
  const tyre = new THREE.LatheGeometry([
    [.26,-.16],[.44,-.16],[.52,-.105],[.53,-.06],[.50,-.045],[.53,-.03],
    [.53,.045],[.50,.065],[.53,.085],[.50,.13],[.44,.16],[.26,.16],[.26,-.16],
  ].map(([r,y])=>new THREE.Vector2(r,y)),16);
  function station(index,side,distance) {
    const s = track.sampleAt(index);
    frame.position.copy(s.pos).addScaledVector(s.right,side*distance);
    frame.position.y = track.terrainHeight(s.pos.y,distance);
    frame.rotation.set(0, Math.atan2(s.tangent.x,s.tangent.z) + (side<0?Math.PI:0),0);
    frame.updateMatrix();
  }
  function add(geometry,mat,x,y,z,w=1,h=1,d=1,rz=0) {
    local.position.set(x,y,z);
    local.scale.set(w,h,d);
    local.rotation.set(0,0,rz);
    local.updateMatrix();
    const copy = geometry.clone().applyMatrix4(local.matrix).applyMatrix4(frame.matrix);
    if (!batches.has(mat)) batches.set(mat,[]);
    batches.get(mat).push(copy);
  }
  const start = track.sampleAt(0);
  const halfSpan = track.halfWidth+2.5;
  station(0,1,0);
  frame.position.y = start.pos.y;
  frame.updateMatrix();
  for (const side of [-1,1]) {
    const x = side*halfSpan;
    add(cube,concrete,x,.28,0,.98,.65,.88);
    for (const offset of [-.38,.38]) add(cube,steel,x+offset,3.85,0,.12,7.7,.15);
    for (let level=0;level<7;level++) {
      add(cube,steel,x,.98+level,0,.095,1.28,.095,level%2?.65:-.65);
    }
    add(cube,steel,x,7.72,0,.06,.91,.06);
  }
  for(const height of [5.5,7.18]) add(cube,steel,0,height,.21,halfSpan*2,.11,.12);
  // Paint grid boxes on the actual slope beneath each starting position.
  for (let row=0; row<3; row++) {
    const slot = track.startSlot(Math.round((4+row*7.2)/track.sampleSpacing),0);
    frame.position.copy(slot.pos);
    frame.rotation.set(-Math.asin(slot.sample.tangent.y),slot.heading,0,'YXZ');
    frame.updateMatrix();
    for(const side of [-1,1]) {
      const x = side*2.35;
      add(cube,white,x,.083,1.9,2.52,.015,.11);
      for(const offset of [-1.2,1.2]) add(cube,white,x+offset,.083,1.36,.11,.015,1.15);
    }
  }
  station(start.index,1,track.halfWidth+6);
  for (let row=0;row<4;row++) {
    const x=row*1.25, y=row*.51;
    add(cube,concrete,x,y*.5+.18,0,1.26,y+.36,17);
    for (let seat=0;seat<16;seat++) {
      const z=(seat-7.5)*1.03;
      const mat=(seat%8<2)?trim:enamel;
      add(cube,mat,x,y+.59,z,.65,.14,.76);
      add(cube,mat,x+.31,y+.81,z,.10,.48,.76,-.1);
    }
  }
  for(const z of [-8,-4,0,4,8]) {
    add(cube,steel,4.2,2.67,z,.12,5.34,.13);
    add(cube,steel,3.65,4.56,z,.09,1.85,.10,-.71);
  }
  add(cube,enamel,1.6,5.4,0,7.1,.18,18.6,-.075);
  add(cube,trim,-1.94,5.66,0,.10,.27,18.6);
  if (track.def.id === 'coast') {
    for (const metres of [177,199,221,243]) {
      const index=Math.round(metres/track.sampleSpacing);
      const sample=track.sampleAt(index);
      const turn=sample.turn || -1;
      station(index,-turn,track.halfWidth+3.4);
      frame.rotation.y=Math.atan2(sample.tangent.x,sample.tangent.z);
      frame.updateMatrix();
      const deck=sample.pos.y-frame.position.y;
      add(cube,steel,0,(deck+2.3)/2,0,.11,deck+2.3,.12);
      add(cube,enamel,0,deck+2.0,0,1.65,1.02,.11);
      for (const x of [-.35,.35]) {
        add(cube,white,x,deck+2.18,-.07,.15,.63,.035,turn*.79);
        add(cube,white,x,deck+1.82,-.07,.15,.63,.035,-turn*.79);
      }
    }
  }
  // Separate tyre banks have separate bounds. A distant bank uses one ribbed
  // silhouette per column, so unseen bends no longer submit their tyre rings.
  const stackProfile=[];
  for (let row=0;row<3;row++) {
    const y=row*.32;
    stackProfile.push(new THREE.Vector2(.46,y),new THREE.Vector2(.53,y+.06),
      new THREE.Vector2(.53,y+.25),new THREE.Vector2(.46,y+.32));
  }
  stackProfile.push(new THREE.Vector2(.26,.96));
  const stackGeometry=new THREE.LatheGeometry(stackProfile,8);
  // Offset packs from both the main carriageway and the shortcut.
  let last = -1000;
  for (let i=18;i<track.N;i+=7) {
    const s=track.samples[i];
    if (s.curvature<.10 || i-last<75 || (track.shortcut && i>=track.shortcut.start-15 && i<=track.shortcut.end+15)) continue;
    last=i;
    station(i,-s.turn,track.halfWidth+2.95);
    const bankHeight = Math.max(.1,s.pos.y-frame.position.y-.10);
    add(cube,concrete,0,bankHeight/2,0,1.25,bankHeight,7.4);
    frame.position.y += bankHeight;
    frame.updateMatrix();
    const bank=new THREE.LOD();
    bank.position.copy(frame.position);
    bank.rotation.copy(frame.rotation);
    const full=new THREE.InstancedMesh(tyre,tyreFinish,21);
    const far=new THREE.InstancedMesh(stackGeometry,tyreFinish,7);
    const transform=new THREE.Matrix4();
    for (let col=0;col<7;col++) {
      const color=tyreColors[col%4<2?0:1], z=(col-3)*1.02;
      for (let row=0;row<3;row++) {
        full.setMatrixAt(col*3+row,transform.makeTranslation(.02*Math.sin(col+row),.19+row*.32,z));
        full.setColorAt(col*3+row,color);
      }
      far.setMatrixAt(col,transform.makeTranslation(0,.03,z));
      far.setColorAt(col,color);
    }
    full.castShadow=full.receiveShadow=true;
    far.receiveShadow=true;
    bank.addLevel(full,0);
    bank.addLevel(far,46,.12);
    track.group.add(bank);
  }
  // Mount each sign, its folded frame and its two uprights in one road-facing frame.
  const artwork = [
    ['NITRO', 'FEEL THE SURGE', '#ba5229', '#fff1d9'],
    ['APEX', 'RACING TYRES', '#215588', '#edf5fd'],
    ['TURBO', 'RACE ENGINEERING', '#922e42', '#fff0df'],
    ['VOLT', 'ELECTRIC DRIVE', '#16735d', '#e6f7df'],
  ].map(args => new THREE.MeshStandardMaterial({map: makeAdTexture(...args), roughness: .57}));
  const panel = new THREE.PlaneGeometry();
  for (const [k, fraction] of [.07,.2,.34,.48,.62,.78,.9].entries()) {
    const index = Math.floor(track.N * fraction);
    if (overCoastWater(track, track.samples[index].dist)) continue;
    const side = k % 2 ? 1 : -1;
    station(index, side, track.halfWidth + 6);
    frame.rotateY(-Math.PI / 2 - side * .24);
    frame.updateMatrix();
    for (const x of [-3.25,3.25]) {
      add(cube, concrete, x,.24,-.28, .76,.48,.72);
      add(cube, steel, x,2.63,-.28, .18,4.85,.18);
    }
    add(cube, enamel, 0,4.05,0, 9.2,3.15,.23);
    add(panel, artwork[k % artwork.length], 0,4.05,.124, 8.98,2.96,1);
    for (const y of [2.47,5.63]) add(cube, steel, 0,y,.015, 9.22,.09,.30);
    for (const x of [-3.24,-1.63,0,1.63,3.24]) {
      add(cube, steel, x,4.03,-.18, .07,3.11,.07);
    }
    for (const x of [-2.43,-.81,.81,2.43]) {
      add(cube, steel, x,4.03,-.19, .065,3.46,.065, x<0?.48:-.48);
    }
  }
  panel.dispose();
  for (const [mat, geometries] of batches) {
    const mesh = new THREE.Mesh(mergeGeometries(geometries),mat);
    mesh.castShadow = mesh.receiveShadow = true;
    track.group.add(mesh);
    geometries.forEach(g=>g.dispose());
  }
  cube.dispose();
}

export function buildStartSignals(track) {
  const group = new THREE.Group();
  const sample = track.samples[0];
  group.position.copy(sample.pos);
  group.rotation.y = track.startHeading;
  const housing = new THREE.MeshStandardMaterial({color:'#222931',roughness:.39,metalness:.58});
  const add = (geometry,mat,x,y,z) => {
    const part = new THREE.Mesh(geometry,mat);
    part.position.set(x,y,z);
    group.add(part);
    return part;
  };
  add(new THREE.BoxGeometry(4.9,.76,.34),housing,0,4.88,-.15);
  for(const x of [-1.75,1.75]) add(new THREE.BoxGeometry(.09,.68,.09),housing,x,5.27,-.12);
  const lens = new THREE.SphereGeometry(.235,16,10);
  const signals=[];
  for(let i=0;i<5;i++) {
    const mat=new THREE.MeshStandardMaterial({color:'#242629',roughness:.24,emissive:'#000000'});
    const lamp=add(lens,mat,(i-2)*.88,4.88,-.36);
    lamp.scale.z=.39;
    signals.push(mat);
  }
  track.group.add(group);
  return signals;
}
