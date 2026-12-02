import * as THREE from '../vendor/three.module.min.js';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { mulberry32, hashString } from './util.js';

export const BRIDGE_TOWERS = [42, 120];
export const overCoastWater = (track, metres) =>
  track.def.id === 'coast' && metres >= BRIDGE_TOWERS[0]-16 && metres <= BRIDGE_TOWERS[1]+16;

// Bake stationary pieces by material. A span with forty cables costs one cable draw.
export function buildLandmarks(track) {
  const groups = new Map();
  const steel = new THREE.MeshStandardMaterial({
    color: '#b74726',
    roughness: 0.52,
    metalness: 0.3,
  });
  const concrete = new THREE.MeshStandardMaterial({ color: '#848985', roughness: 0.9 });
  const cable = new THREE.MeshStandardMaterial({ color: '#485665', roughness: 0.55 });
  const light = new THREE.MeshBasicMaterial({ color: '#fff1b5' });
  const insert = (geometry, material) => {
    if (!groups.has(material)) groups.set(material, []);
    groups.get(material).push(geometry);
  };
  const point = (metres, side, up) => {
    const s = track.sampleAt(Math.round(metres / track.sampleSpacing));
    const p = s.pos.clone().addScaledVector(s.right, side);
    p.y += up;
    return p;
  };
  const beam = (a, b, radius, material, square = false) => {
    const d = b.clone().sub(a);
    const geometry = square
      ? new THREE.BoxGeometry(radius, d.length(), radius)
      : new THREE.CylinderGeometry(radius, radius, d.length(), 6);
    geometry.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
    );
    geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    insert(geometry, material);
    if (track.def.id === 'coast' && (material === steel || material === cable)) {
      track.bridgeCasters.push({ a, b, width: square ? radius : radius*2 });
    }
  };
  const span = track.halfWidth + 2.8;
  if (['coast', 'island', 'harbor', 'speedway'].includes(track.def.id)) {
    for (const station of BRIDGE_TOWERS) {
      if (track.def.id === 'coast') {
        for (const side of [-1,1]) {
          beam(point(station,side*span,-4.5),point(station,side*span,.15),2.55,concrete,true);
        }
        beam(point(station,-span,-1.05), point(station,span,-1.05),1.1,concrete,true);
      }
      for (const side of [-1, 1]) {
        beam(
          point(station, side * span, -3),
          point(station, side * (span - 1.5), 24),
          1.3,
          steel,
          true,
        );
        for (let k = 1; k <= 5; k++) {
          for (const dir of [-1, 1])
            beam(
              point(station, side * (span - 1.5), 22 - k * 0.9),
              point(station + dir * k * 5.3, side * span, 1),
              0.095,
              cable,
            );
        }
      }
      for (const h of [15, 22])
        beam(point(station, -span + 1, h), point(station, span - 1, h), 1.15, steel, true);
      beam(point(station, -span + 1, 15), point(station, span - 1, 22), 0.55, steel, true);
      beam(point(station, span - 1, 15), point(station, -span + 1, 22), 0.55, steel, true);
    }
  } else {
    const tunnel = ['glacier', 'alpine', 'volcano', 'canyon'].includes(track.def.id);
    const start = tunnel ? 65 : 30;
    const count = tunnel ? 10 : 5;
    for (let i = 0; i < count; i++) {
      const d = start + i * (tunnel ? 7 : 23);
      for (const side of [-1, 1]) {
        beam(point(d, side * span, -2), point(d, side * span, 6.4), 1.5, concrete, true);
        beam(point(d, side * span, 6.4), point(d, side * (span - 2), 8.2), 1.3, concrete, true);
        if (tunnel && i < count - 1)
          beam(
            point(d, side * (span - 0.4), 5.8),
            point(d + 7, side * (span - 0.4), 5.8),
            0.14,
            light,
          );
      }
      beam(point(d, -span + 2, 8.2), point(d, span - 2, 8.2), 1.3, concrete, true);
      if (tunnel && i < count - 1) {
        const corners = [
          point(d, -span, 8.9),
          point(d, span, 8.9),
          point(d + 7, -span, 8.9),
          point(d + 7, span, 8.9),
        ];
        for (const order of [
          [0, 1, 2],
          [1, 3, 2],
        ]) {
          const geo = new THREE.BufferGeometry().setFromPoints(order.map((n) => corners[n]));
          geo.computeVertexNormals();
          geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
          geo.setIndex([0, 1, 2]);
          insert(geo, concrete);
        }
      }
    }
    concrete.side = THREE.DoubleSide;
  }
  for (const [material, pieces] of groups) {
    const mesh = new THREE.Mesh(mergeGeometries(pieces), material);
    mesh.castShadow = mesh.receiveShadow = true;
    track.group.add(mesh);
    for (const piece of pieces) piece.dispose();
  }
}

export function buildHorizon(track) {
  const rnd = mulberry32(hashString(track.def.id)),
    { minX, maxX, minZ, maxZ } = track.bounds;
  const cx = (minX + maxX) / 2,
    cz = (minZ + maxZ) / 2,
    radius = Math.max(maxX - minX, maxZ - minZ) * 0.65 + 150;
  const alpine = track.theme.mountainStyle === 'alps',
    desert = track.theme.mountainStyle === 'mesa';
  const angles = 150,
    rings = 7,
    heights = Array.from({ length: angles }, (_, i) => {
      const a = (i / angles) * Math.PI * 2;
      return (
        (alpine ? 220 : desert ? 120 : 80) *
        (0.66 +
          0.23 * Math.sin(5 * a + 1) +
          0.19 * Math.cos(9 * a) +
          0.12 * Math.sin(17 * a) +
          rnd() * 0.1)
      );
    });
  const positions = [],
    colors = [],
    indices = [],
    base = new THREE.Color(track.theme.mountain),
    top = new THREE.Color(track.theme.mountainSnow);
  for (let j = 0; j < rings; j++) {
    const t = j / (rings - 1);
    for (let i = 0; i < angles; i++) {
      const a = (i / angles) * Math.PI * 2,
        radiusAt = radius * (0.91 + 0.55 * t + 0.04 * Math.sin(a * 7 + t));
      const profile = desert ? Math.min(1, t * 1.75) * 0.88 : Math.pow(t, 1.12);
      const y = track.baseY - 10 + profile * heights[i] + (j ? rnd() * 7 : 0);
      positions.push(cx + Math.cos(a) * radiusAt, y, cz + Math.sin(a) * radiusAt);
      const snow = alpine
        ? Math.max(0, Math.min(1, (y / heights[i] - 0.6) * 4.3))
        : t * (desert ? 0.33 : 0.23);
      const col = base
        .clone()
        .lerp(top, snow)
        .multiplyScalar(0.8 + rnd() * 0.3);
      colors.push(col.r, col.g, col.b);
      if (j > 0) {
        const b = j * angles + i,
          n = j * angles + ((i + 1) % angles);
        indices.push(b - angles, n - angles, b, n - angles, n, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
}
