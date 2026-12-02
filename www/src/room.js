import { TRACKS, getTrack } from './trackData.js';
import { angleDiff } from './util.js';

const byId = (id) => document.getElementById(id);
const fields = [
  'heading',
  'speed',
  'gear',
  'rpm',
  'engineLoad',
  'shiftTime',
  'y',
  'groundY',
  'trackIndex',
  'raceDist',
  'lap',
  'place',
  'nitro',
  'boosting',
  'finished',
  'finishOrder',
  'finishTime',
  'currentLapTime',
  'offroad',
  'slope',
  'airborne',
  'lateralSpeed',
  '_brakeInput',
  'steerVisual',
  'bestLap',
  'lapTimes',
  'bonusCredits',
];
export class RaceRoom {
  constructor(game, ui) {
    this.game = game;
    this.ui = ui;
    this.session = null;
    this.generation = 0;
    this.pending = false;
    this.inputs = new Map();
    for (const t of TRACKS) byId('roomTrack').add(new Option(t.name, t.id));
    for (const [id, action] of [
      ['roomCreate', 'create'],
      ['roomJoin', 'join'],
      ['roomStart', 'start'],
    ]) {
      byId(id).onclick = () => {
        this.game.input.enableTilt();
        this.exchange(action);
      };
    }
    window.addEventListener('ui-screen', (event) => {
      if (event.detail === 'title') this.leave();
      if (event.detail === 'room' && !this.session) this.lobby();
    });
  }

  get host() {
    return this.session && this.session.host === this.session.id;
  }
  lobby(message = '') {
    const s = this.session;
    byId('roomEntry').hidden = !!s;
    byId('roomLobby').hidden = !s;
    byId('roomStatus').textContent = message;
    if (!s) return;
    byId('roomNumber').textContent = s.code;
    byId('roomDrivers').textContent =
      getTrack(s.track).name + ' · ' + s.players.length + ' / 6 位车手';
    byId('roomStart').hidden = !this.host;
    byId('roomStart').disabled = s.players.length < 2;
    if (!message)
      byId('roomStatus').textContent = this.host
        ? '将房间码分享给使用同一游戏地址的车手'
        : '等待房主发车';
  }

  async exchange(action = 'sync') {
    if (this.pending) {
      if (action === 'start') this.queuedStart = true;
      return;
    }
    if (action === 'sync' && !this.session) return;
    clearTimeout(this.timer);
    this.pending = true;
    const generation = this.generation;
    const s = this.session;
    const body = {
      action,
      code: s?.code || byId('roomCode').value.trim().toUpperCase(),
      key: s?.key,
      car: this.game.storage.car,
      track: byId('roomTrack').value,
    };
    if (s?.started && this.game.raceConfig?.mode === 'network' && this.game.player) {
      if (this.host) body.frame = this.snapshot();
      else body.input = this.game.input.update(0.085);
    }
    try {
      const response = await fetch('./race-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.headers.get('content-type')?.includes('application/json'))
        throw Error('联机需要使用 npm start 启动的游戏地址');
      const next = await response.json();
      if (generation !== this.generation) return;
      if (!response.ok) {
        if (s) this.close(next.error);
        else this.lobby(next.error);
        return;
      }
      this.session = next;
      this.failures = 0;
      if (next.started && !s?.started) {
        this.ui.mode = 'network';
        this.ui.carId = next.players.find((p) => p.id === next.id).car;
        this.game.startRace({
          mode: 'network',
          trackId: next.track,
          carId: this.ui.carId,
          difficulty: 'normal',
          seed: next.seed,
          roster: next.players.map((p) => ({ id: p.id, car: p.car })),
          localId: next.id,
        });
      }
      if (!next.started) this.lobby();
      else {
        this.inputs = new Map(next.players.filter((p) => p.online).map((p) => [p.id, p.input]));
        if (!this.host && next.frame) this.apply(next.frame);
      }
    } catch (error) {
      if (generation !== this.generation) return;
      if (!s) this.lobby(error.message);
      else if ((this.failures = (this.failures || 0) + 1) >= 3) this.close('连接已中断');
    } finally {
      if (generation === this.generation) {
        this.pending = false;
        if (this.session) {
          const nextAction = this.queuedStart ? 'start' : 'sync';
          this.queuedStart = false;
          this.timer = setTimeout(() => this.exchange(nextAction), this.session.started ? 75 : 450);
        }
      }
    }
  }

  snapshot() {
    const g = this.game;
    return {
      state: g.state,
      time: g.raceTime,
      countdown: g.countdown,
      cars: g.cars.map((c) => {
        const state = Object.fromEntries(fields.map((k) => [k, c[k]]));
        return { ...state, x: c.pos.x, z: c.pos.z };
      }),
      pickups: g.track.pickups.map((p) => p.active),
    };
  }

  apply(frame) {
    const g = this.game;
    if (
      !g.player ||
      !Array.isArray(frame.cars) ||
      frame.cars.length !== g.cars.length ||
      g.state === 'results'
    )
      return;
    const previous = g.state;
    g.state = frame.state;
    g.raceTime = frame.time;
    g.countdown = frame.countdown;
    g.cars.forEach((car, index) => {
      const data = frame.cars[index];
      for (const key of fields) {
        if (key in data) car[key] = data[key];
      }
      if (data.gear == null) car.updateTransmission(.075, car.speed, 1, car._brakeInput || 0);
      if (car.bestLap === null) car.bestLap = Infinity;
      car.pos.set(data.x, data.y, data.z);
      car.updateTransform(0.075, car.steerVisual);
    });
    g.track.pickups.forEach((p, i) => {
      p.group.visible = p.active = frame.pickups[i];
    });
    if (g.state === 'countdown' && Math.ceil(frame.countdown) !== this.count) {
      this.count = Math.ceil(frame.countdown);
      this.ui.countdown(this.count);
    } else if (previous === 'countdown' && g.state === 'racing') this.ui.go();
    if (g.state === 'results') {
      g.audio.stopRace();
      this.ui.showResults(g.getResults());
    }
    g._pushHud();
  }

  renderGuest(dt) {
    const g = this.game;
    if (g.state === 'results') return;
    // Extrapolate part of one network tick to soften jitter between snapshots.
    for (const car of g.cars) {
      const k = 1 - Math.exp(-20 * dt);
      const extra = g.state === 'racing' && !car.finished ? car.speed * 0.035 : 0;
      car.group.position.x += (car.pos.x + car.forward.x * extra - car.group.position.x) * k;
      car.group.position.z += (car.pos.z + car.forward.z * extra - car.group.position.z) * k;
      car.group.rotation.y += angleDiff(car.heading, car.group.rotation.y) * k;
    }
    if (g.state === 'racing') {
      g._spawnEffects(dt);
      g.particles.update(dt);
    }
    g.track.update(dt, g.raceTime, g.player.pos, false);
    g.track.setStartLights(g.state === 'countdown' ? g.countdown : -g.raceTime);
    g.updateCamera(dt);
    g.audio.updateMusic();
    g.audio.updateEngine(g.player);
  }

  close(message) {
    this.leave();
    this.game.quitToMenu();
    this.ui.showScreen('room');
    this.lobby(message);
  }

  leave() {
    clearTimeout(this.timer);
    const s = this.session;
    this.session = null;
    this.generation++;
    this.pending = false;
    this.queuedStart = false;
    this.count = null;
    if (s)
      fetch('./race-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'leave', code: s.code, key: s.key }),
        keepalive: true,
      }).catch(() => {});
  }
}
