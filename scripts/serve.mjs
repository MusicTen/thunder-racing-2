// LAN race relay and static host. Rooms live in memory for the current session.
import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARS, TRACKS } from '../www/src/trackData.js';

const root = fileURLToPath(new URL('../www/', import.meta.url));
const rooms = new Map();
const valid = (list, id) => list.some((item) => item.id === id);
const fail = (msg) => {
  throw new Error(msg);
};
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.glb': 'model/gltf-binary',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
const cleanInput = (value) => ({
  steer: Math.max(-1, Math.min(1, Number(value?.steer) || 0)),
  brake: value?.brake ? 1 : 0,
  throttle: 1,
  nitro: !!value?.nitro,
});
function member(car) {
  return {
    id: randomUUID(),
    key: randomUUID(),
    car: valid(CARS, car) ? car : 'gt',
    seen: Date.now(),
    input: cleanInput(null),
  };
}
function raceRoom(data) {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (now - r.players[0].seen >= 45000) {
      rooms.delete(code);
      continue;
    }
    if (!r.started) r.players = r.players.filter((p) => now - p.seen < 45000);
  }
  let room = rooms.get(data.code),
    me;
  if (data.action === 'create') {
    if (rooms.size >= 64) fail('房间已满');
    let code;
    do {
      code = randomBytes(3).toString('hex').toUpperCase();
    } while (rooms.has(code));
    me = member(data.car);
    room = {
      code,
      players: [me],
      track: valid(TRACKS, data.track) ? data.track : 'coast',
      started: false,
      seed: Math.floor(Math.random() * 1000000),
      frame: null,
    };
    rooms.set(code, room);
  } else {
    if (!room) fail('房间已关闭或房间码有误');
    if (data.action === 'join') {
      if (room.started || room.players.length >= 6) fail('比赛已开始或房间已满');
      me = member(data.car);
      room.players.push(me);
    } else {
      me = room.players.find((p) => p.key === data.key);
      if (!me) fail('连接已过期');
      me.seen = now;
      if (data.action === 'leave') {
        if (room.players[0] === me) rooms.delete(room.code);
        else if (!room.started) room.players = room.players.filter((p) => p !== me);
        else me.left = true;
        return {};
      }
      if (data.action === 'start' && room.players[0] === me && room.players.length >= 2)
        room.started = true;
      if (room.started) {
        me.input = cleanInput(data.input);
        if (room.players[0] === me && data.frame) room.frame = data.frame;
      }
    }
  }
  return {
    code: room.code,
    id: me.id,
    key: me.key,
    host: room.players[0].id,
    track: room.track,
    seed: room.seed,
    started: room.started,
    players: room.players.map((p) => ({
      id: p.id,
      car: p.car,
      online: !p.left && now - p.seen < 5500,
      input: p.input,
    })),
    frame: room.players[0] === me ? null : room.frame,
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/race-room') {
      if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) {
        res.writeHead(405).end();
        return;
      }
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 32768) fail('请求过大');
      }
      const result = raceRoom(JSON.parse(body));
      res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(result));
      return;
    }
    if (!['HEAD', 'GET'].includes(req.method)) {
      res.writeHead(405).end();
      return;
    }
    const file = resolve(root, '.' + decodeURIComponent(path === '/' ? '/index.html' : path));
    if (!file.startsWith(resolve(root) + sep)) {
      res.writeHead(404).end();
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) throw new Error('missing');
    res.writeHead(200, {
      'content-type': types[extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'content-length': info.size,
    });
    if (req.method === 'HEAD') res.end();
    else
      createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res);
  } catch (e) {
    if (req.url === '/race-room')
      res
        .writeHead(400, { 'content-type': 'application/json' })
        .end(JSON.stringify({ error: e.message }));
    else res.writeHead(404).end();
  }
});
const port = Number(process.env.PORT || 4173);
server.listen(port, process.env.HOST || '0.0.0.0', () =>
  console.log('雷霆赛车 http://localhost:' + port),
);
