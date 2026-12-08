/* 雷霆赛车 2 同人复刻 — 离线缓存 Service Worker */
const VERSION = 'thunder-rush-v21';
const CORE = [
  './',
  './index.html',
  './styles.css?v=10',
  './vendor/RGBELoader.js', './art/ocean-view-lookout.hdr', './src/coast-finish.js',
  './coast.html', './coast.css', './src/coast-drive.js?v=3', './src/model-assets.js?coast=2', './src/trackData.js?coast=1', './src/coast-road.js?v=2',
  './models/coast-gt.glb?v=2', './models/coast-gt-far.glb?v=2', './art/coast-limestone.webp',
  ...['gt','rs','x','v8','s','r','lava','ice','coast-gt'].map(id => './art/' + id + '.webp'),
  './art/grid-cover.jpg',
  './art/coast.jpg',
  './art/coast-open.png',
  './art/coast-tower.png',
  './src/coast-lighting.js',
  './art/race-asphalt.webp',
  './art/canyon.jpg',
  './art/alpine.jpg',
  ...['endurance','endurance-far','rally','rally-far'].map(id => './models/' + id + '.glb'),
  './models/thunder-gt.glb',
  './models/spectral-rs.glb',
  './manifest.webmanifest',
  './vendor/three.module.min.js',
  './src/main.js',
  './src/game.js',
  './src/ui.js',
  './src/room.js',
  './src/track.js',
  './src/circuit-props.js',
  './src/shortcut.js',
  './src/trackData.js',
  './src/scenery.js',
  './src/landmarks.js',
  './src/car.js',
  './src/car-model.js',
  './src/model-assets.js',
  './src/ai.js',
  './src/input.js',
  './src/particles.js',
  './src/audio.js',
  './src/storage.js',
  './src/util.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon-64.png',
  './vendor/GLTFLoader.js',
  './vendor/BufferGeometryUtils.js',
  './models/italia-v8.glb',
  './models/italia-grid.glb',
  './models/italia-grid-far.glb',
  './models/spectral-rs-far.glb',
  './models/thunder-gt-far.glb',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE.map(url => new Request(url, { cache: 'reload' })));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('thunder-rush-') && k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const key = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
      const cache = await caches.open(VERSION);
      try {
        const fresh = await fetch(req);
        if (fresh.ok) await cache.put(key, fresh.clone());
        else if (fresh.status >= 500) return (await cache.match(key)) || fresh;
        return fresh;
      } catch {
        return (await cache.match(key)) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const fresh = await fetch(req);
      if (fresh.ok && (url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('.png') || url.pathname.endsWith('.svg') || url.pathname.endsWith('.glb'))) {
        const cache = await caches.open(VERSION);
        cache.put(req, fresh.clone());
      }
      return fresh;
    } catch {
      return cached || Response.error();
    }
  })());
});
