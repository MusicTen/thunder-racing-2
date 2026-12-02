import * as THREE from '../vendor/three.module.min.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, t) => {
  const x = clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

export function angleDiff(a, b) {
  let d = (a - b + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function formatTime(seconds, withMinutes = true) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  if (withMinutes && m > 0) {
    return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }
  return `${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function ordinal(n) {
  return ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'][n - 1] || `${n}th`;
}

export function ordinalZh(n) {
  return `第 ${n} 名`;
}

export function canvasTexture(width, height, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

export function radialTexture(size = 128, stops = null) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    const s = stops || [
      [0, 'rgba(255,255,255,1)'],
      [0.35, 'rgba(255,255,255,0.65)'],
      [1, 'rgba(255,255,255,0)'],
    ];
    for (const [p, col] of s) g.addColorStop(p, col);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function makeGlowTexture(color = '#7ff3ff') {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, color);
    g.addColorStop(0.55, color.replace(')', ',0.25)').replace('rgb', 'rgba'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function makeAsphaltBumpTexture(size = 256) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const rnd = mulberry32(9001);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14000; i++) {
      const l = 92 + Math.floor(rnd() * 82);
      ctx.fillStyle = `rgba(${l},${l},${l},${0.25 + rnd() * 0.6})`;
      const s = rnd() < 0.85 ? 1 : 2;
      ctx.fillRect(rnd() * w, rnd() * h, s, s);
    }
    ctx.strokeStyle = 'rgba(54,54,54,0.55)';
    for (let i = 0; i < 22; i++) {
      ctx.lineWidth = 0.6 + rnd() * 1.1;
      ctx.beginPath();
      let x = rnd() * w;
      let y = rnd() * h;
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.5) * 28;
        y += (rnd() - 0.5) * 28;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, { repeat: true, linear: true });
}

export function makeCheckerTexture(size = 256, cells = 8) {
  return canvasTexture(size, size, (ctx, w, h) => {
    const c = w / cells;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#f4f6f7' : '#15171b';
        ctx.fillRect(x * c, y * c, c + 0.5, c + 0.5);
      }
    }
  }, { repeat: true });
}

// Neutral, tileable-looking detail map used to break up large flat ground
// planes and terrain skirts without adding extra geometry.
export function makeTerrainDetailTexture(kind = 'land') {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const rnd = mulberry32(kind === 'sea' ? 4242 : 777);
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(0, 0, w, h);

    if (kind === 'sea') {
      // Long, soft wave streaks.
      for (let i = 0; i < 150; i++) {
        const y = rnd() * h;
        const amp = 1.5 + rnd() * 5;
        const light = rnd() > 0.45;
        ctx.strokeStyle = light
          ? `rgba(255,255,255,${0.05 + rnd() * 0.16})`
          : `rgba(36,72,92,${0.04 + rnd() * 0.12})`;
        ctx.lineWidth = 0.8 + rnd() * 2.4;
        ctx.beginPath();
        for (let x = -8; x <= w + 8; x += 8) {
          const yy = y + Math.sin((x / w) * Math.PI * 4 + i) * amp;
          if (x === -8) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      for (let i = 0; i < 900; i++) {
        const a = 0.05 + rnd() * 0.14;
        ctx.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(30,60,80,${a})`;
        ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
      }
      return;
    }

    // Broad organic variation: grass / sand / snow patches.
    for (let i = 0; i < 70; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 20 + rnd() * 90;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const dark = rnd() > 0.5;
      g.addColorStop(0, dark ? 'rgba(70,70,64,0.10)' : 'rgba(255,255,255,0.13)');
      g.addColorStop(1, 'rgba(128,128,128,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fine grain and small stones.
    for (let i = 0; i < 7200; i++) {
      const l = 120 + Math.floor(rnd() * 120);
      ctx.fillStyle = `rgba(${l},${l},${l - 2},${0.05 + rnd() * 0.22})`;
      const s = rnd() < 0.9 ? 1 : 2;
      ctx.fillRect(rnd() * w, rnd() * h, s, s);
    }
    for (let i = 0; i < 130; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const s = 1 + rnd() * 3;
      ctx.fillStyle = rnd() > 0.45
        ? `rgba(255,255,255,${0.12 + rnd() * 0.22})`
        : `rgba(58,56,50,${0.10 + rnd() * 0.22})`;
      ctx.beginPath();
      ctx.ellipse(x, y, s, s * 0.62, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { repeat: true });
}

export function makeAdTexture(title, sub, bg, fg) {
  return canvasTexture(512, 192, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, bg);
    g.addColorStop(1, '#090b10');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 10;
    for (let i = -2; i < 9; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 70, h);
      ctx.lineTo(i * 70 + 140, 0);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = fg;
    ctx.font = '900 66px Impact, "Arial Black", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 30, h * 0.44);
    ctx.font = '700 25px "Arial", sans-serif';
    ctx.globalAlpha = 0.8;
    ctx.fillText(sub, 34, h * 0.78);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = fg;
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 8, w - 16, h - 16);
  });
}

export function createSky(theme) {
  const geo = new THREE.SphereGeometry(1800, 28, 14);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      topColor: { value: new THREE.Color(theme.skyTop) },
      midColor: { value: new THREE.Color(theme.skyMid || theme.skyBottom) },
      bottomColor: { value: new THREE.Color(theme.skyBottom) },
      sunDir: { value: new THREE.Vector3(...(theme.sunDirection || [-0.5, 0.4, -1])).normalize() },
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDir;
      varying vec3 vWorld;
      void main() {
        vec3 dir = normalize(vWorld);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(bottomColor, midColor, smoothstep(0.0, 0.18, h));
        col = mix(col, topColor, smoothstep(0.16, 0.75, h));
        float sun = pow(max(dot(dir, sunDir), 0.0), 180.0);
        float halo = pow(max(dot(dir, sunDir), 0.0), 10.0);
        col += vec3(1.0, 0.82, 0.55) * sun * 1.4;
        col += vec3(1.0, 0.68, 0.4) * halo * 0.18;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return mesh;
}

export function makeCloudTexture(seed = 1) {
  const rnd = mulberry32(seed);
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 18; i++) {
      const x = w * (0.15 + rnd() * 0.7);
      const y = h * (0.35 + rnd() * 0.35);
      const r = 14 + rnd() * 30;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

export function makeBlobShadowTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.72)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function disposeObject(root) {
  if (!root) return;
  root.traverse((o) => {
    o.userData?.panorama?.dispose();
    if (o.geometry && !o.geometry.userData.template) o.geometry.dispose?.();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        for (const key of Object.keys(m)) {
          const v = m[key];
          if (v && v.isTexture && !v.userData?.keep) v.dispose?.();
        }
        m.dispose?.();
      }
    }
  });
}

export function carSilhouette(color, accent = '#ffffff') {
  return `<svg viewBox="0 0 220 90" aria-hidden="true">
    <defs>
      <linearGradient id="g${color.replace('#', '')}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${accent}" stop-opacity="0.95"/>
        <stop offset="0.35" stop-color="${color}"/>
        <stop offset="1" stop-color="#090b10"/>
      </linearGradient>
    </defs>
    <path d="M18 62 L34 47 Q52 28 84 24 L142 22 Q168 24 186 43 L204 50 L202 65 Q198 72 188 72 L34 72 Q22 72 18 62 Z"
      fill="url(#g${color.replace('#', '')})" stroke="rgba(255,255,255,.28)" stroke-width="2"/>
    <path d="M70 29 L98 26 L98 48 L54 49 Z" fill="rgba(10,22,38,.85)"/>
    <path d="M107 26 L135 26 Q152 30 163 47 L107 48 Z" fill="rgba(10,22,38,.85)"/>
    <rect x="34" y="60" width="22" height="7" rx="3" fill="${accent}" opacity=".9"/>
    <rect x="170" y="60" width="20" height="6" rx="3" fill="#ff3b30" opacity=".9"/>
    <circle cx="62" cy="72" r="16" fill="#090b10" stroke="#454b57" stroke-width="4"/>
    <circle cx="62" cy="72" r="7" fill="#8b93a2"/>
    <circle cx="166" cy="72" r="16" fill="#090b10" stroke="#454b57" stroke-width="4"/>
    <circle cx="166" cy="72" r="7" fill="#8b93a2"/>
  </svg>`;
}
