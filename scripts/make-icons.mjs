#!/usr/bin/env node
// Generates PWA icons without any external image dependency.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'www', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const SIZE = 1024;
const BOLT = [
  [0.575, 0.105], [0.295, 0.555], [0.475, 0.555],
  [0.395, 0.905], [0.735, 0.435], [0.535, 0.435],
];
const BOLT_CENTER = [0.505, 0.5];

function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function lerp(a, b, t) { return a + (b - a) * t; }
function smooth(t) { return t * t * (3 - 2 * t); }

function render(size, maskable = false) {
  const buf = new Uint8ClampedArray(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const ringR = size * (maskable ? 0.37 : 0.405);
  const ringW = size * 0.02;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const ny = y / size;
      const dx = nx - 0.5;
      const dy = ny - 0.5;
      const d = Math.sqrt(dx * dx + dy * dy);

      // background radial gradient
      const t = smooth(Math.min(1, d / 0.72));
      let r = lerp(24, 6, t);
      let g = lerp(44, 9, t);
      let b = lerp(84, 18, t);

      // subtle grid glow
      const grid = (Math.abs(((nx * 18) % 1) - 0.5) > 0.47 || Math.abs(((ny * 18) % 1) - 0.5) > 0.47)
        ? 1.06 : 1;
      r *= grid; g *= grid; b *= grid;

      // orange ring
      const ringDist = Math.abs(d - ringR / size);
      if (ringDist < ringW / size) {
        const a = 1 - ringDist / (ringW / size);
        r = lerp(r, 255, a);
        g = lerp(g, 138, a);
        b = lerp(b, 26, a);
      }

      // soft orange glow in the middle
      const glow = Math.max(0, 1 - d / 0.34);
      r += glow * 50;
      g += glow * 18;
      b += glow * 4;

      // bolt (with a slightly expanded glow)
      const bx = (nx - BOLT_CENTER[0]) * 1 + 0.5;
      const by = (ny - BOLT_CENTER[1]) * 1 + 0.5;
      const isBolt = inPolygon(bx, by, BOLT);
      if (isBolt) {
        const vertical = smooth(Math.min(1, Math.max(0, (ny - 0.1) / 0.8)));
        r = lerp(255, 255, vertical);
        g = lerp(214, 122, vertical);
        b = lerp(90, 12, vertical);
      }

      const i = (y * size + x) * 4;
      buf[i] = Math.min(255, Math.max(0, r));
      buf[i + 1] = Math.min(255, Math.max(0, g));
      buf[i + 2] = Math.min(255, Math.max(0, b));
      buf[i + 3] = 255;
    }
  }
  return buf;
}

function downsample(src, srcSize, dstSize) {
  const dst = new Uint8ClampedArray(dstSize * dstSize * 4);
  const ratio = srcSize / dstSize;
  for (let y = 0; y < dstSize; y++) {
    for (let x = 0; x < dstSize; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      const x0 = Math.floor(x * ratio);
      const y0 = Math.floor(y * ratio);
      const x1 = Math.min(srcSize, Math.ceil((x + 1) * ratio));
      const y1 = Math.min(srcSize, Math.ceil((y + 1) * ratio));
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * srcSize + sx) * 4;
          r += src[i]; g += src[i + 1]; b += src[i + 2]; a += src[i + 3];
          n++;
        }
      }
      const i = (y * dstSize + x) * 4;
      dst[i] = r / n; dst[i + 1] = g / n; dst[i + 2] = b / n; dst[i + 3] = a / n;
    }
  }
  return dst;
}

// ---- minimal PNG encoder ----
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(rgba, size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * size * 4, size * 4)
      .copy(raw, y * (size * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const master = render(SIZE, false);
const masterMaskable = render(SIZE, true);

const targets = [
  ['icon-192.png', 192, master],
  ['icon-512.png', 512, master],
  ['icon-maskable-512.png', 512, masterMaskable],
  ['favicon-64.png', 64, master],
];

for (const [name, size, source] of targets) {
  const data = size === SIZE ? source : downsample(source, SIZE, size);
  fs.writeFileSync(path.join(outDir, name), encodePNG(data, size));
  console.log('wrote', path.join('www/icons', name));
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="50%" cy="46%" r="65%">
      <stop offset="0" stop-color="#1d3766"/>
      <stop offset="1" stop-color="#060a14"/>
    </radialGradient>
    <linearGradient id="bolt" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe08a"/>
      <stop offset="1" stop-color="#ff7a12"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#bg)"/>
  <circle cx="256" cy="256" r="196" fill="none" stroke="#ff8a1a" stroke-width="10" opacity=".9"/>
  <polygon points="294,54 151,284 243,284 202,463 376,223 274,223" fill="url(#bolt)"/>
</svg>`;
fs.writeFileSync(path.join(outDir, 'icon.svg'), svg);
console.log('wrote www/icons/icon.svg');
