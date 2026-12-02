import * as THREE from '../vendor/three.module.min.js';

// A branch shares progress indices with the outside bend. Both routes cross the
// same ordered checkpoints and reconnect without teleporting the car.
export function buildShortcut(track, roadMaterial) {
  const span = Math.round(175 / track.sampleSpacing);
  let start = 0,
    biggestSaving = 0;
  for (let i = Math.floor(track.N * 0.23); i + span < track.N * 0.86; i += 8) {
    const a = track.samples[i].pos,
      b = track.samples[i + span].pos;
    const saving = span * track.sampleSpacing - a.distanceTo(b);
    if (saving > biggestSaving) {
      biggestSaving = saving;
      start = i;
    }
  }
  if (!start || biggestSaving < 2) return null;
  const end = start + span,
    a = track.samples[start].pos,
    b = track.samples[end].pos;
  const samples = [],
    positions = [],
    uv = [],
    indices = [];
  const halfWidth = track.halfWidth * 0.65;
  for (let i = 0; i <= span; i++) {
    const t = i / span,
      main = track.samples[start + i];
    const p = a.clone().lerp(b, t);
    p.lerp(main.pos, 1 - Math.min(1, Math.sin(Math.PI * t) * 4) * 0.95);
    p.y += 0.15 + 0.55 * Math.sin(Math.PI * t);
    samples.push({
      index: start + i,
      pos: p,
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
    });
  }
  const mid = samples[Math.floor(span / 2)],
    main = track.samples[mid.index];
  const side = Math.sign(mid.pos.clone().sub(main.pos).dot(main.right));
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    s.tangent
      .subVectors(samples[Math.min(span, i + 1)].pos, samples[Math.max(0, i - 1)].pos)
      .normalize();
    s.right.set(s.tangent.z, 0, -s.tangent.x).normalize();
    for (const sign of [-1, 1]) {
      const p = s.pos.clone().addScaledVector(s.right, sign * halfWidth);
      positions.push(p.x, p.y + 0.035, p.z);
      uv.push((sign + 1) / 2, (i * track.sampleSpacing) / 26);
    }
    if (i < span) {
      const k = i * 2;
      indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, roadMaterial);
  mesh.receiveShadow = true;
  track.group.add(mesh);
  return { start, end, side, samples, halfWidth };
}
