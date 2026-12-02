import { REDLINE_RPM } from './car.js';
import {
  TRACKS, CARS, CUPS, MODE_NAMES, UPGRADES, DIFFICULTIES, CHAMPIONSHIP, CAMERA_MODES, getCar, getTrack,
} from './trackData.js';
import {
  formatTime, ordinalZh, clamp,
} from './util.js';

const QUALITY_OPTIONS = [
  { id: 'auto', name: '自动' },
  { id: 'low', name: '流畅' },
  { id: 'high', name: '高清' },
];

function fmt(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--.---';
  return formatTime(seconds, true).includes(':')
    ? formatTime(seconds, true)
    : `0:${formatTime(seconds, false)}`;
}

function trackPreview(track) {
  const pts = track.points;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, , z] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  const w = maxX - minX || 1;
  const h = maxZ - minZ || 1;
  const path = pts.map(([x, , z], i) => {
    const px = 8 + ((x - minX) / w) * 84;
    const py = 10 + ((z - minZ) / h) * 60;
    return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`;
  }).join(' ') + ' Z';
  return { path };
}

export class UI {
  constructor(storage, audio) {
    this.storage = storage;
    this.audio = audio;
    this.game = null;
    this.screen = 'title';
    this.mode = 'quick';
    this.trackId = TRACKS[0].id;
    this.carId = storage.car || CARS[0].id;
    this.difficulty = storage.difficulty || 'normal';
    this.garageIndex = Math.max(0, CARS.findIndex((c) => c.id === this.carId));
    this.champ = null;
    this.toastTimer = 0;
    this.lastToast = '';
    this._hudCache = {};
    this._minimapBase = null;
    this._built = false;
    this._bindGlobal();
  }

  _bindGlobal() {
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio?.click();
        const dest = btn.dataset.nav;
        if (dest === 'setup') {
          this.openSetup(btn.dataset.mode || 'quick');
        } else {
          this.showScreen(dest);
          if (dest === 'garage') {
            const saved = this.storage.car || this.carId;
            this.garageIndex = Math.max(0, CARS.findIndex((c) => c.id === saved));
            this.carId = CARS[this.garageIndex].id;
            this.refreshGarage();
          }
          if (dest === 'records') this.renderRecords();
          if (dest === 'settings') this.syncSettings();
        }
      });
    });
    document.querySelectorAll('[data-back]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio?.click();
        const dest = btn.dataset.back;
        if (this.game && (this.game.state === 'racing' || this.game.state === 'countdown')) return;
        this.showScreen(dest);
      });
    });
    document.querySelectorAll('[data-mode-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio?.click();
        this.setMode(btn.dataset.modeTab);
      });
    });
    document.querySelectorAll('[data-steer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.storage.setSettings({ steering: btn.dataset.steer });
        this.game?.applySettings();
        if (btn.dataset.steer === 'tilt') this.game?.input.enableTilt();
        this.syncSteerButtons();
        this.audio?.click();
      });
    });
    document.getElementById('portraitBtn').onclick = () => document.getElementById('rotateGate').classList.add('hidden');
    document.getElementById('instantBtn').addEventListener('click', () => {
      this.mode = 'instant';
      this.trackId = TRACKS[Math.floor(Math.random() * TRACKS.length)].id;
      this.carId = this.storage.car || this.carId;
      this.startRace();
    });
    document.getElementById('quickRecoverBtn').addEventListener('click', () => {
      if (this.game?.canQuickRecover()) this.game.resetPlayer();
    });
    document.getElementById('recoverBtn').addEventListener('click', () => {
      this.game.resume();
      this.game.resetPlayer();
    });
    document.getElementById('tuning').addEventListener('click', (event) => {
      const part = event.target.closest('[data-part]')?.dataset.part;
      if (part && this.storage.purchase(this.carId, part)) {
        this.game.setGarageCar(this.carId, true);
        this.refreshGarage();
      }
    });
    document.getElementById('startBtn')?.addEventListener('click', () => this.startRace());
    document.getElementById('pauseBtn')?.addEventListener('click', () => this.game?.pause());
    document.getElementById('cameraBtn')?.addEventListener('click', () => this.game?.cycleCamera());
    document.getElementById('resumeBtn')?.addEventListener('click', () => this.game?.resume());
    document.getElementById('restartBtn')?.addEventListener('click', () => {
      this.hidePause();
      this.game?.retryRace();
      this.showScreen('hud');
    });
    document.getElementById('quitBtn')?.addEventListener('click', () => {
      this.hidePause();
      this.game?.quitToMenu();
      this.showScreen('title');
    });
    document.getElementById('garagePrev')?.addEventListener('click', () => this.cycleGarage(-1));
    document.getElementById('garageNext')?.addEventListener('click', () => this.cycleGarage(1));
    document.getElementById('garageRace')?.addEventListener('click', () => {
      this.storage.car = this.carId;
      this.openSetup('quick');
    });
    document.getElementById('installBtn')?.addEventListener('click', () => this.promptInstall());
    document.getElementById('fullscreenBtn')?.addEventListener('click', () => this.toggleFullscreen());
    document.getElementById('rotateFullscreenBtn')?.addEventListener('click', async () => {
      this.audio?.click();
      const ok = await this.enterImmersiveLandscape();
      if (!ok) this.toast('请手动把手机旋转为横屏', 'info');
    });
    document.getElementById('recordsReset')?.addEventListener('click', () => {
      this.storage.resetRecords();
      this.renderRecords();
      this.toast('已清除本地记录', 'info');
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.screen === 'setup' && !e.isComposing) {
        if (e.repeat) { e.preventDefault(); return; }
        if (e.target !== document.body && e.target !== document.documentElement) return;
        e.preventDefault();
        this.startRace();
      }
      if (e.code === 'Escape') {
        if (this.screen === 'setup' || this.screen === 'garage' || this.screen === 'settings' || this.screen === 'records') {
          this.showScreen('title');
        }
      }
    });
  }

  setGame(game) {
    this.game = game;
    this.syncSteerButtons();
  }

  showScreen(name) {
    this.screen = name;
    document.querySelectorAll('.screen').forEach((el) => {
      el.classList.toggle('active', el.dataset.screen === name);
    });
    const hud = document.getElementById('hud');
    hud.classList.toggle('active', name === 'hud');
    document.body.classList.toggle('racing', name === 'hud');
    if (name !== 'hud') this.hidePause();
    if (name === 'setup') this.renderSetup();
    if (name === 'title' && this.game) {
      this.game.setGarageCar(this.storage.car || this.carId);
    }
    window.dispatchEvent(new CustomEvent('ui-screen', { detail: name }));
  }

  openSetup(mode) {
    this.setMode(mode, true);
    this.renderSetup();
    this.showScreen('setup');
  }

  setMode(mode, force = false) {
    this.mode = mode;
    if (force && mode === 'championship') {
      this.mode = 'championship';
    }
    document.querySelectorAll('[data-mode-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.modeTab === mode);
    });
    const titles = {
      arcade: ['街机挑战', '穿越每四分之一圈的检查点可增加 9 秒'],
      survival: ['生存淘汰', '领跑者每完成一圈，末位车手淘汰'],
      career: ['生涯杯赛', '总积分进入前三名，即可晋级下一杯赛'],
      quick: ['自选比赛', '选择赛道、赛车与难度'],
      championship: ['雷霆杯锦标赛', '三条赛道 · 三个回合 · 积分定胜负'],
      timetrial: ['计时赛', '没有对手，只有你和计时器'],
    };
    const [t, s] = titles[mode] || titles.quick;
    document.getElementById('setupTitle').textContent = t;
    document.getElementById('setupSubtitle').textContent = s;
    const lapInfo = document.getElementById('lapInfo');
    if (lapInfo) lapInfo.textContent = mode === 'championship' ? '3 回合 × 3 圈' : '3 圈';
    this.renderSetup();
  }

  renderSetup() {
    if (!this._built) {
      this._buildTrackList();
      this._buildCarList();
      this._buildDifficulty();
      this._built = true;
    }
    this._syncSetup();
  }

  _buildTrackList() {
    const list = document.getElementById('trackList');
    list.innerHTML = '';
    for (const track of TRACKS) {
      const { path } = trackPreview(track);
      const card = document.createElement('button');
      card.className = 'track-card';
      card.dataset.track = track.id;
      const th = track.theme;
      const photo = th.mountainStyle === "alps" ? "alpine" : th.mountainStyle === "mesa" ? "canyon" : "coast";
      card.innerHTML = `
        <div class="tc-bg" style="background:
          linear-gradient(0deg,#060b14e8,transparent 90%),url(./art/${photo}.jpg) center / cover"></div>
        <svg viewBox="0 0 100 80" preserveAspectRatio="none" style="position:absolute;right:4px;top:3px;width:38%;height:52%;filter:drop-shadow(0 1px 2px #000)">
          <path d="${path}" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/>
          <path d="${path}" fill="none" stroke="${th.road}" stroke-width="2.6" stroke-linejoin="round" stroke-dasharray="3 2"/>
        </svg>
        <div class="tc-scan"></div>
        <span class="tc-tag">${track.lengthLabel}</span>
        <div class="tc-body"><strong>${track.name}</strong><small>${track.en}</small></div>
      `;
      card.addEventListener('click', () => {
        this.trackId = track.id;
        this.audio?.click();
        this._syncSetup();
      });
      list.appendChild(card);
    }
  }

  _buildCarList() {
    const list = document.getElementById('carList');
    list.innerHTML = '';
    for (const car of CARS) {
      const card = document.createElement('button');
      card.className = 'car-card';
      card.dataset.car = car.id;
      card.innerHTML = `<img src="./art/${car.id}.webp" alt="" class="car-preview"><strong>${car.name}</strong><small>${this._carBadge(car)}</small>`;
      card.addEventListener('click', () => {
        this.carId = car.id;
        this.storage.car = car.id;
        this.audio?.click();
        this._syncSetup();
      });
      list.appendChild(card);
    }
  }

  _carBadge(car) {
    const s = car.stats;
    if (s.speed >= 84) return '极速';
    if (s.accel >= 25) return '爆发';
    if (s.grip >= 10) return '抓地';
    return '均衡';
  }

  _buildDifficulty() {
    const seg = document.getElementById('difficultySeg');
    seg.innerHTML = '';
    for (const d of Object.values(DIFFICULTIES)) {
      const btn = document.createElement('button');
      btn.dataset.diff = d.id;
      btn.textContent = d.name;
      btn.addEventListener('click', () => {
        this.difficulty = d.id;
        this.storage.difficulty = d.id;
        this.audio?.click();
        this._syncSetup();
      });
      seg.appendChild(btn);
    }
  }

  _syncSetup() {
    document.querySelectorAll('[data-track]').forEach((el) => {
      el.classList.toggle('active', el.dataset.track === this.trackId);
    });
    document.querySelectorAll('[data-car]').forEach((el) => {
      el.classList.toggle('active', el.dataset.car === this.carId);
    });
    document.querySelectorAll('[data-diff]').forEach((el) => {
      el.classList.toggle('active', el.dataset.diff === this.difficulty);
    });
    document.querySelectorAll('[data-mode-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.modeTab === this.mode);
    });
    this.syncSteerButtons();
    const cupIndex = Math.min(this.storage.data.cup, CUPS.length - 1);
    const series = this.mode === 'career' ? CUPS[cupIndex].slice(1) : this.mode === 'championship' ? CHAMPIONSHIP.trackIds : null;
    if (series) this.trackId = series[0];
    document.querySelectorAll('[data-track]').forEach(el => {
      el.hidden = !!series && !series.includes(el.dataset.track);
      el.disabled = !!series;
      el.classList.toggle('active', el.dataset.track === this.trackId);
    });
    const laps = series ? series.length + ' 回合 × 3 圈' : this.mode === 'survival' ? '5 圈淘汰制' : '3 圈';
    if (this.mode === 'career') document.getElementById('setupTitle').textContent = CUPS[cupIndex][0] + ' · ' + (cupIndex + 1) + ' / 8';
    const track = getTrack(this.trackId);
    const car = this.storage.tunedCar(getCar(this.carId));
    const diff = DIFFICULTIES[this.difficulty] || DIFFICULTIES.normal;
    const summary = document.getElementById('setupSummary');
    if (summary) {
      summary.innerHTML = `
        <div class="summary-row"><span>赛道</span><b>${track.name}</b></div>
        <div class="summary-row"><span>赛车</span><b>${car.name}</b></div>
        <div class="summary-row"><span>难度</span><b>${diff.name}</b></div>
        <div class="summary-row"><span>对手</span><b>${this.mode === 'timetrial' ? '无（计时）' : '5 名 AI'}</b></div>
        <div class="summary-row"><span>赛制</span><b class="accent">${series ? '积分赛' : MODE_NAMES[this.mode]}</b></div>
      `;
    }
    const startBtn = document.getElementById('startBtn');
    if (startBtn) {
      startBtn.querySelector('span').textContent = this.mode === 'championship' ? '开始锦标赛' : '开始比赛';
    }
    const lapInfo = document.getElementById('lapInfo');
    if (lapInfo) lapInfo.textContent = laps;
  }

  syncSteerButtons() {
    const mode = this.storage.settings.steering || 'buttons';
    document.querySelectorAll('[data-steer]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.steer === mode);
      btn.setAttribute('aria-pressed', String(btn.dataset.steer === mode));
    });
    document.querySelectorAll('[data-tilt-status]').forEach(el => {
      el.textContent = this.game?.input.tiltMessage || '';
    });
    document.getElementById('calibrateBtn').disabled = mode !== 'tilt';
  }

  startRace() {
    if (!this.game) return;
    this.audio?.ensure();
    this.audio?.click();
    this.game.input.enableTilt();
    this.enterImmersiveLandscape();
    const seed = Date.now() & 0xffffff;
    if (['championship','career'].includes(this.mode)) {
      const others = CARS.filter((c) => c.id !== this.carId).map((c) => c.id);
      this.champ = {
        cupIndex: Math.min(this.storage.data.cup, CUPS.length - 1),
        tracks: this.mode === 'career' ? CUPS[Math.min(this.storage.data.cup, CUPS.length - 1)].slice(1) : CHAMPIONSHIP.trackIds,
        round: 0,
        seed,
        aiCarIds: others.slice(0, 5),
        standings: {},
        rounds: [],
      };
      this._startChampRound();
      return;
    }
    this.champ = null;
    this.game.startRace({
      mode: this.mode,
      trackId: this.trackId,
      carId: this.carId,
      difficulty: this.difficulty,
      seed,
    });
    this.showScreen('hud');
  }

  _startChampRound() {
    this.enterImmersiveLandscape();
    const c = this.champ;
    const trackId = c.tracks[c.round];
    this.game.startRace({
      mode: this.mode,
      trackId,
      carId: this.carId,
      difficulty: this.difficulty,
      seed: c.seed,
      aiCarIds: c.aiCarIds,
      champRound: c.round,
    });
    this.showScreen('hud');
  }

  onRaceStart(config, track, cars) {
    this.showScreen('hud');
    this._hudCache = {};
    this._minimapBase = null;
    const laps = cars.find((c) => c.isPlayer)?.totalLaps || 3;
    const lapEl = document.getElementById('hudLaps');
    if (lapEl) lapEl.textContent = laps;
    const totalEl = document.getElementById('hudTotal');
    if (totalEl) totalEl.textContent = cars.length;
    const lapTimes = document.getElementById('hudLaptimes');
    if (lapTimes) lapTimes.innerHTML = '';
    const best = this.storage.getBest(config.trackId);
    const mmBest = document.getElementById('minimapBest');
    if (mmBest) mmBest.textContent = best ? `最佳圈 ${fmt(best.lap)}` : '最佳圈 --:--.---';
    document.getElementById('restartBtn').hidden = config.mode === 'network';
    document.getElementById('recoverBtn').hidden = config.mode === 'network';
    document.getElementById('wrongWay')?.classList.add('hidden');
    this.hidePause();
  }

  countdown(n) {
    const el = document.getElementById('countdown');
    if (!el) return;
    el.classList.remove('hidden', 'pop', 'go');
    void el.offsetWidth;
    el.textContent = String(n);
    el.classList.add('pop');
    clearTimeout(this._countdownTimer);
    this._countdownTimer = setTimeout(() => el.classList.add('hidden'), 850);
  }

  go() {
    const el = document.getElementById('countdown');
    if (!el) return;
    el.classList.remove('hidden', 'pop', 'go');
    void el.offsetWidth;
    el.textContent = 'GO!';
    el.classList.add('pop', 'go');
    clearTimeout(this._countdownTimer);
    this._countdownTimer = setTimeout(() => el.classList.add('hidden'), 900);
  }

  toast(text, type = 'info') {
    const el = document.getElementById('toast');
    if (!el) return;
    this.lastToast = text;
    el.textContent = text;
    el.className = `center-toast show ${type}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 1500);
  }

  lapFlash(lap, time) {
    const el = document.getElementById('lapFlash');
    if (!el) return;
    el.innerHTML = `<strong>第 ${lap} 圈完成</strong><small>${fmt(time)}</small>`;
    el.classList.remove('hidden', 'flash');
    void el.offsetWidth;
    el.classList.add('flash');
    clearTimeout(this._lapFlashTimer);
    this._lapFlashTimer = setTimeout(() => el.classList.add('hidden'), 2000);
  }

  updateHUD(data) {
    document.getElementById('quickRecoverBtn').hidden = !data.quickRecover;
    const c = this._hudCache;
    const set = (id, value) => {
      if (c[id] === value) return;
      c[id] = value;
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };
    set('raceRule', data.rule || '');
    set('hudSpeed', String(Math.round(data.speed)));
    set('hudGear', String(data.gear));
    set('hudRpm', (data.rpm/1000).toFixed(1));
    const rpmFill = document.getElementById('rpmFill');
    rpmFill.style.transform = 'scaleX(' + clamp(data.rpm/REDLINE_RPM,0,1) + ')';
    rpmFill.classList.toggle('redline', data.rpm >= 6800);
    set('hudNitro', String(Math.round(data.nitro)));
    set('hudLap', String(data.lap));
    set('hudPlace', String(data.place));
    set('hudTime', fmt(data.time));
    set('hudLapTime', fmt(data.lapTime));

    const nitroFill = document.getElementById('nitroFill');
    if (nitroFill) nitroFill.style.width = `${clamp(data.nitro, 0, 100)}%`;
    document.querySelector('.nitro-wrap')?.classList.toggle('boosting', !!data.boosting);

    const arc = document.getElementById('speedArc');
    if (arc) {
      const ratio = clamp(data.speed / 340, 0, 1);
      arc.style.strokeDashoffset = String(326.7 - ratio * 200);
    }
    const ww = document.getElementById('wrongWay');
    if (ww) ww.classList.toggle('hidden', !data.wrongWay);

    const lt = document.getElementById('hudLaptimes');
    if (lt && data.laps && this.game?.player) {
      const p = this.game.player;
      const rows = p.lapTimes.slice(-3).map((t, i) => {
        const n = p.lapTimes.length - Math.min(3, p.lapTimes.length) + i + 1;
        return `<div>L${n} <b>${fmt(t)}</b></div>`;
      });
      if (Number.isFinite(p.bestLap)) {
        rows.push(`<div class="best">最佳 <b>${fmt(p.bestLap)}</b></div>`);
      }
      const html = rows.join('');
      if (c._laptimes !== html) {
        c._laptimes = html;
        lt.innerHTML = html;
      }
    }
  }

  drawMinimap(track, cars, player) {
    const canvas = document.getElementById('minimap');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const pad = 16;
    if (!this._minimapBase || this._minimapTrack !== track) {
      this._minimapTrack = track;
      this._minimapBase = track.getMinimapPoints(w, h, pad);
    }
    const pts = this._minimapBase;
    if (!pts || !pts.length) return;
    if (track.shortcut) {
      ctx.beginPath();
      track.shortcut.samples.forEach((p,i)=>{
        const [x,y]=track.worldToMinimap(p.pos.x,p.pos.z,w,h,pad);
        if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      });
      ctx.strokeStyle='#ffb168';ctx.lineWidth=3;ctx.stroke();
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(4, 8, 14, .82)';
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(160, 196, 236, .5)';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    // start line
    const p0 = pts[0];
    const p1 = pts[1] || pts[0];
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    for (const car of cars) {
      if (car.eliminated) continue;
      if (car === player) continue;
      const [x, y] = track.worldToMinimap(car.pos.x, car.pos.z, w, h, pad);
      ctx.beginPath();
      ctx.arc(x, y, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = car.def.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (player) {
      const [x, y] = track.worldToMinimap(player.pos.x, player.pos.z, w, h, pad);
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 138, 26, .3)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ff8a1a';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  showPause() {
    document.getElementById('quickRecoverBtn').hidden = true;
    const network = this.game?.raceConfig?.mode === 'network';
    const menu = document.getElementById('pauseMenu');
    menu.querySelector('h2').textContent = network ? '联机比赛' : '已暂停';
    document.getElementById('pauseSub').textContent = network ? '其他车手仍在比赛中' : '比赛暂停中';
    menu.classList.remove('hidden');
  }

  hidePause() {
    document.getElementById('pauseMenu')?.classList.add('hidden');
  }

  showResults(results) {
    this.showScreen('results');
    const playerPlace = results.place;
    const cupRace = ['career','championship'].includes(results.mode);
    const reward = results.laps.length && (!results.outcome || results.outcome === '生存冠军') ? (7 - playerPlace) * 60 + (results.bonusCredits || 0) : 0;
    if (reward) this.storage.award(reward);
    const medal = playerPlace === 1 ? '🏆' : playerPlace === 2 ? '🥈' : playerPlace === 3 ? '🥉' : '🏁';
    document.getElementById('resultMedal').textContent = medal;
    const titles = {
      1: '冠军！', 2: '亚军', 3: '季军',
    };
    const isTT = results.mode === 'timetrial';
    document.getElementById('resultTitle').textContent = results.outcome || (isTT ? '计时完成' : (titles[playerPlace] || `第 ${playerPlace} 名`));
    document.getElementById('resultSub').textContent = `${results.trackName} · ${DIFFICULTIES[results.difficulty]?.name || '标准'} · ${MODE_NAMES[results.mode]} ${reward ? ' · 奖金 +' + reward : ''}`;

    const bestLap = results.bestLap;
    const total = results.time || (results.laps.reduce((a, b) => a + b, 0));
    document.getElementById('resultStats').innerHTML = `
      <div class="result-stat"><span>名次</span><b class="accent">${isTT ? '—' : `${playerPlace} / ${results.totalCars}`}</b></div>
      <div class="result-stat"><span>总时间</span><b>${fmt(total)}</b></div>
      <div class="result-stat"><span>最佳圈</span><b class="green">${fmt(bestLap)}</b></div>
      <div class="result-stat"><span>圈数</span><b>${results.laps.length} / ${results.totalLaps}</b></div>
    `;

    const orderEl = document.getElementById('resultOrder');
    if (isTT) {
      const record = this.storage.getBest(results.trackId);
      const isNew = bestLap > 0 && (!record || bestLap < record.lap);
      orderEl.innerHTML = `<div class="order-row player">
        <div class="order-place">1</div>
        <div class="order-swatch" style="background:${getCar(this.carId).color}"></div>
        <div class="order-name">玩家 ${isNew ? '<span style="color:var(--green);font-size:10px">新纪录</span>' : ''}</div>
        <div class="order-time">${fmt(bestLap)}</div>
      </div>`;
    } else {
      orderEl.innerHTML = results.order.map((r) => `
        <div class="order-row ${r.isPlayer ? 'player' : ''}">
          <div class="order-place">${r.place}</div>
          <div class="order-swatch" style="background:${r.color}"></div>
          <div class="order-name">${r.isPlayer ? '玩家' : r.name}</div>
          <div class="order-car">${r.car}</div>
          <div class="order-time">${r.eliminated ? '已淘汰' : r.time ? fmt(r.time) : '未完赛'}</div>
        </div>
      `).join('');
    }

    // save records
    if (Number.isFinite(bestLap) && bestLap > 0 && !results.outcome && results.mode !== 'survival') {
      const cur = this.storage.getBest(results.trackId);
      if (!cur || bestLap < cur.lap) {
        this.storage.setBest(results.trackId, {
          lap: bestLap,
          total: total || bestLap,
          car: getCar(this.carId).name,
          mode: results.mode,
          date: Date.now(),
        });
      }
    }

    const actions = document.getElementById('resultActions');
    actions.innerHTML = '';
    if (cupRace) {
      this._updateChampStandings(results);
      const isFinal = this.champ && this.champ.round >= this.champ.tracks.length - 1;
      const nextBtn = document.createElement('button');
      nextBtn.className = 'primary-btn';
      nextBtn.textContent = isFinal ? '查看总成绩' : '下一回合';
      nextBtn.addEventListener('click', () => {
        this.audio?.click();
        if (isFinal) this._showChampFinal();
        else {
          this.champ.round++;
          this._startChampRound();
        }
      });
      actions.appendChild(nextBtn);
      const quit = document.createElement('button');
      quit.className = 'ghost-btn';
      quit.textContent = '退出锦标赛';
      quit.addEventListener('click', () => {
        this.champ = null;
        this.game?.quitToMenu();
        this.showScreen('title');
      });
      actions.appendChild(quit);
    } else {
      const retry = document.createElement('button');
      retry.className = 'primary-btn';
      retry.textContent = '再来一次';
      retry.addEventListener('click', () => {
        this.game?.retryRace();
        this.showScreen('hud');
      });
      const change = document.createElement('button');
      change.className = 'ghost-btn';
      change.textContent = '更换赛道 / 赛车';
      change.addEventListener('click', () => {
        this.game?.quitToMenu();
        this.openSetup(this.mode === 'instant' ? 'quick' : this.mode);
      });
      const menu = document.createElement('button');
      menu.className = 'ghost-btn';
      menu.textContent = '主菜单';
      menu.addEventListener('click', () => {
        this.game?.quitToMenu();
        this.showScreen('title');
      });
      if (results.mode === 'arcade' && !results.outcome) {
        const next = document.createElement('button');
        next.className = 'primary-btn';
        next.textContent = '挑战下一条赛道';
        next.onclick = () => {
          this.game.quitToMenu();
          this.trackId = TRACKS[(TRACKS.findIndex(t=>t.id===results.trackId)+1)%TRACKS.length].id;
          this.startRace();
        };
        actions.appendChild(next);
      }
      if (results.mode !== 'network') actions.append(retry, change);
      actions.append(menu);
    }
  }

  _updateChampStandings(results) {
    if (!this.champ) return;
    const points = CHAMPIONSHIP.points;
    const round = { trackName: results.trackName, order: results.order };
    this.champ.rounds.push(round);
    for (const r of results.order) {
      const key = r.isPlayer ? '玩家' : r.name;
      const st = this.champ.standings[key] || {
        name: key, isPlayer: r.isPlayer, car: r.car, color: r.color, points: 0, best: 99,
      };
      st.points += points[r.place - 1] || 0;
      st.best = Math.min(st.best, r.place);
      this.champ.standings[key] = st;
    }
  }

  _showChampFinal() {
    const list = Object.values(this.champ.standings)
      .sort((a, b) => b.points - a.points || a.best - b.best);
    const playerPlace = list.findIndex((s) => s.isPlayer) + 1;
    if (this.mode === 'career' && playerPlace <= 3) this.storage.advanceCup(this.champ.cupIndex);
    document.getElementById('resultMedal').textContent = playerPlace === 1 ? '🏆' : playerPlace <= 3 ? '🥈' : '🏁';
    document.getElementById('resultTitle').textContent = playerPlace === 1 ? '雷霆杯冠军！' : `锦标赛第 ${playerPlace} 名`;
    document.getElementById('resultSub').textContent = `${this.champ.tracks.length} 回合总积分 · ${list.find((s) => s.isPlayer)?.points || 0} 分`;
    document.getElementById('resultStats').innerHTML = `
      <div class="result-stat"><span>总排名</span><b class="accent">${playerPlace} / ${list.length}</b></div>
      <div class="result-stat"><span>总积分</span><b class="green">${list.find((s) => s.isPlayer)?.points || 0}</b></div>
      <div class="result-stat"><span>回合</span><b>${this.champ.rounds.length} / ${this.champ.tracks.length}</b></div>
    `;
    const orderEl = document.getElementById('resultOrder');
    orderEl.innerHTML = list.map((s, i) => `
      <div class="order-row ${s.isPlayer ? 'player' : ''}">
        <div class="order-place">${i + 1}</div>
        <div class="order-swatch" style="background:${s.color}"></div>
        <div class="order-name">${s.isPlayer ? '玩家' : s.name}</div>
        <div class="order-car">${s.car}</div>
        <div class="order-time">${s.points} 分</div>
      </div>
    `).join('');
    const actions = document.getElementById('resultActions');
    actions.innerHTML = '';
    const again = document.createElement('button');
    again.className = 'primary-btn';
    again.textContent = '再来一届';
    again.addEventListener('click', () => {
      this.champ = null;
      this.game.quitToMenu();
      this.openSetup(this.mode);
    });
    const menu = document.createElement('button');
    menu.className = 'ghost-btn';
    menu.textContent = '主菜单';
    menu.addEventListener('click', () => {
      this.champ = null;
      this.game?.quitToMenu();
      this.showScreen('title');
    });
    actions.append(again, menu);
    this.champ = null;
  }

  refreshGarage() {
    const car = this.storage.tunedCar(CARS[this.garageIndex]);
    this.carId = car.id;
    this.storage.car = car.id;
    this.game?.setGarageCar(car.id);
    document.getElementById('garageIndex').textContent = `${this.garageIndex + 1} / ${CARS.length}`;
    document.getElementById('garageName').textContent = car.name;
    document.getElementById('garageTag').textContent = car.en;
    document.getElementById('garageDesc').textContent = car.desc;
    const tuning = document.getElementById('tuning');
    tuning.innerHTML = '<small>改装预算　' + this.storage.data.credits + ' CR</small>';
    for (const [part, spec] of Object.entries(UPGRADES)) {
      const level = car.levels[part] || 0, cost = (level + 1) * 250;
      const btn = document.createElement('button');
      btn.dataset.part = part;
      btn.disabled = level >= 3 || this.storage.data.credits < cost;
      btn.textContent = spec.name + ' ' + level + '/3 · ' + (level >= 3 ? '满级' : cost + ' CR');
      tuning.appendChild(btn);
    }
    const stats = [
      ['极速', car.stats.speed, 72, 88, `${car.stats.speed * 3.6 | 0}`],
      ['加速', car.stats.accel, 18, 28, car.stats.accel.toFixed(0)],
      ['抓地', car.stats.grip, 8.2, 10.4, car.stats.grip.toFixed(1)],
      ['氮气', car.stats.nitro, 0.9, 1.1, `${Math.round(car.stats.nitro * 100)}%`],
    ];
    document.getElementById('garageStats').innerHTML = stats.map(([label, v, min, max, text]) => {
      const pct = clamp(((v - min) / (max - min)) * 100, 6, 100);
      return `<div class="stat"><span>${label}</span><div class="stat-track"><div class="stat-fill" style="width:${pct}%"></div></div><b>${text}</b></div>`;
    }).join('');
  }

  cycleGarage(dir) {
    this.garageIndex = (this.garageIndex + dir + CARS.length) % CARS.length;
    this.audio?.click();
    this.refreshGarage();
  }

  syncSettings() {
    const s = this.storage.settings;
    this.syncSteerButtons();
    const setToggle = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.checked = !!val;
    };
    setToggle('setTiltInvert', s.tiltInvert);
    setToggle('setHaptics', s.haptics);
    setToggle('setSfx', s.sfx);
    setToggle('setMusic', s.music);
    this._buildSeg('setCamera', Object.values(CAMERA_MODES).map((c) => ({ id: c.id, name: c.name })), s.camera || 'chase', (v) => {
      this.storage.setSettings({ camera: v });
      this.game?.applySettings();
      this.game.cameraMode = v;
    });
    this._buildSeg('setQuality', QUALITY_OPTIONS, s.quality || 'auto', (v) => {
      this.storage.setSettings({ quality: v });
      this.game?.applySettings();
    });
    const volume = document.getElementById('setVolume');
    if (volume) {
      volume.value = String(Math.round((s.volume ?? 0.85) * 100));
      document.getElementById('volumeValue').textContent = volume.value;
    }
    this._bindSettingToggles();
  }

  _buildSeg(id, options, active, onChange) {
    const seg = document.getElementById(id);
    if (!seg) return;
    seg.innerHTML = '';
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.textContent = opt.name;
      btn.classList.toggle('active', opt.id === active);
      btn.addEventListener('click', () => {
        seg.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.audio?.click();
        onChange(opt.id);
      });
      seg.appendChild(btn);
    }
  }

  _bindSettingToggles() {
    if (this._settingsBound) return;
    this._settingsBound = true;
    const bind = (id, key, after) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => {
        this.storage.setSettings({ [key]: el.checked });
        this.audio?.click();
        this.game?.applySettings();
        after?.(el.checked);
      });
    };
    bind('setTiltInvert', 'tiltInvert');
    bind('setHaptics', 'haptics');
    bind('setSfx', 'sfx');
    bind('setMusic', 'music');
    document.getElementById('calibrateBtn')?.addEventListener('click', () => {
      this.game?.input.calibrateTilt();
      this.audio?.click();
    });
    const volume = document.getElementById('setVolume');
    volume?.addEventListener('input', () => {
      document.getElementById('volumeValue').textContent = volume.value;
      this.storage.setSettings({ volume: Number(volume.value) / 100 });
      this.audio?.setVolume?.(Number(volume.value) / 100);
    });
  }

  renderRecords() {
    const body = document.getElementById('recordsBody');
    if (!body) return;
    body.innerHTML = TRACKS.map((track) => {
      const rec = this.storage.getBest(track.id);
      return `
        <div class="record-card">
          <header><h3>${track.name}</h3><span class="badge">${track.lengthLabel}</span></header>
          ${rec ? `
            <div class="record-row"><span>最佳圈速</span><b class="fast">${fmt(rec.lap)}</b></div>
            <div class="record-row"><span>完赛时间</span><b>${fmt(rec.total)}</b></div>
            <div class="record-row"><span>使用赛车</span><b>${rec.car}</b></div>
            <div class="record-row"><span>记录日期</span><b>${new Date(rec.date).toLocaleDateString('zh-CN')}</b></div>
          ` : '<div class="empty-record">还没有记录，去跑一圈吧。</div>'}
        </div>
      `;
    }).join('');
  }

  async enterImmersiveLandscape() {
    if (!this.game?.isCoarse) return false;
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch { /* iOS Safari / unsupported */ }
    try {
      if (screen.orientation?.lock) {
        await screen.orientation.lock('landscape');
        return true;
      }
    } catch { /* requires fullscreen or unsupported */ }
    return !!document.fullscreenElement && (screen.orientation?.type || '').startsWith('landscape');
  }

  toggleFullscreen() {
    const el = document.documentElement;
    try {
      if (!document.fullscreenElement) {
        const p = el.requestFullscreen?.({ navigationUI: 'hide' });
        p?.then(() => {
          screen.orientation?.lock?.('landscape').catch(() => {});
        }).catch(() => this.toast('当前浏览器不支持全屏', 'info'));
      } else {
        document.exitFullscreen?.();
      }
    } catch {
      this.toast('当前浏览器不支持全屏', 'info');
    }
  }

  setInstallPrompt(fn) {
    this._installPrompt = fn;
    document.getElementById('installBtn')?.classList.toggle('hidden', !fn);
  }

  promptInstall() {
    this._installPrompt?.();
  }
}
