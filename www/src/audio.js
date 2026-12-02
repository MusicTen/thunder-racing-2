import { clamp } from './util.js';

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.sfxOn = true;
    this.musicOn = true;
    this.started = false;
    this.mode = 'off';
    this.engineNodes = null;
    this.noiseBuffer = null;
    this.musicGain = null;
    this.musicStep = 0;
    this.nextNote = 0;
    this.musicTempo = 112;
    this.sfxGain = null;
    this.master = null;
  }

  ensure() {
    if ((!this.sfxOn && !this.musicOn) || this.volume === 0) return null;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = (this.volume ?? 0.85) * 1.0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = 0.8;
    this.sfxGain.connect(this.master);
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.18;
    this.musicGain.connect(this.master);
    this.noiseBuffer = this.makeNoise(2.0);
    this._buildEngine();
    this._buildLoops();
    this.applySettings();
    return ctx;
  }

  makeNoise(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _buildEngine() {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    filter.Q.value = 0.8;
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;
    const osc2 = ctx.createOscillator();
    osc2.type = 'square';
    osc2.frequency.value = 55.6;
    const g1 = ctx.createGain();
    g1.gain.value = 0.5;
    const g2 = ctx.createGain();
    g2.gain.value = 0.16;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 11;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 4;
    lfo.connect(lfoGain);
    lfoGain.connect(osc2.frequency);
    osc1.connect(g1).connect(filter);
    osc2.connect(g2).connect(filter);
    filter.connect(out).connect(this.sfxGain);
    osc1.start();
    osc2.start();
    lfo.start();
    this.engineNodes = { out, filter, osc1, osc2, lfo, g1, g2 };
  }

  _buildLoops() {
    const ctx = this.ctx;
    const makeLoop = (filterType, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.sfxGain);
      src.start();
      return { src, filter: f, gain: g };
    };
    this.skid = makeLoop('bandpass', 1700, 2.5);
    this.wind = makeLoop('highpass', 700, 0.7);
    this.rumble = makeLoop('lowpass', 260, 0.8);
    this.boost = makeLoop('bandpass', 900, 1.2);
  }

  applySettings(sfx = this.sfxOn, music = this.musicOn) {
    this.sfxOn = sfx;
    this.musicOn = music;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : (this.volume ?? 0.85), this.ctx.currentTime, 0.05);
    if (!this.ctx) return;
    this.sfxGain.gain.setTargetAtTime(sfx ? 0.8 : 0, this.ctx.currentTime, 0.05);
    this.musicGain.gain.setTargetAtTime(music ? 0.18 : 0, this.ctx.currentTime, 0.1);
  }

  setMode(mode) {
    this.mode = mode;
    if (!this.ctx) return;
    if (mode === 'off') {
      this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    } else {
      this.musicGain.gain.setTargetAtTime(this.musicOn ? (mode === 'race' ? 0.1 : 0.18) : 0, this.ctx.currentTime, 0.2);
      this.nextNote = Math.max(this.ctx.currentTime + 0.05, this.nextNote);
      this.musicStep = 0;
    }
  }

  startRace() {
    const ctx = this.ensure();
    if (!ctx) return;
    this.setMode('race');
    const t = ctx.currentTime;
    this.engineNodes.out.gain.setTargetAtTime(0.12, t, 0.2);
    this.skid.gain.gain.setTargetAtTime(0.0, t, 0.1);
    this.wind.gain.gain.setTargetAtTime(0.02, t, 0.2);
    this.rumble.gain.gain.setTargetAtTime(0.0, t, 0.1);
    this.boost.gain.gain.setTargetAtTime(0.0, t, 0.1);
  }

  stopRace() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineNodes?.out.gain.setTargetAtTime(0, t, 0.15);
    this.skid.gain.gain.setTargetAtTime(0, t, 0.1);
    this.wind.gain.gain.setTargetAtTime(0, t, 0.1);
    this.rumble.gain.gain.setTargetAtTime(0, t, 0.1);
    this.boost.gain.gain.setTargetAtTime(0, t, 0.1);
  }

  updateEngine(car) {
    if (!this.ctx || !this.sfxOn || !this.engineNodes) return;
    const t = this.ctx.currentTime;
    if (t - (this.lastEngineTime ?? -1) < 1 / 35) return;
    this.lastEngineTime = t;
    const n = this.engineNodes;
    const {rpm, engineLoad, boosting, offroad} = car;
    const base = rpm / 30; // Second engine order, two pulses per revolution.
    const roadSpeed = clamp(Math.abs(car.speed) / car.maxSpeed, 0, 1);
    n.osc1.frequency.setTargetAtTime(base, t, 0.03);
    n.osc2.frequency.setTargetAtTime(base * 1.012, t, 0.03);
    n.filter.frequency.setTargetAtTime(320 + rpm * .18 + engineLoad * 520 + (boosting ? 260 : 0), t, 0.05);
    n.out.gain.setTargetAtTime(.040 + engineLoad * .068, t, .025);
    const skid = clamp(Math.abs(car.lateralSpeed) / 11, 0, 1) * 0.13 + (offroad ? 0.045 : 0);
    this.skid.gain.gain.setTargetAtTime(this.sfxOn ? skid : 0, t, 0.04);
    this.wind.gain.gain.setTargetAtTime(this.sfxOn ? roadSpeed * 0.055 : 0, t, 0.1);
    this.rumble.gain.gain.setTargetAtTime(this.sfxOn && offroad ? 0.12 : 0, t, 0.05);
    this.boost.gain.gain.setTargetAtTime(this.sfxOn && boosting ? 0.1 : 0, t, 0.05);
  }

  beep(freq = 440, dur = 0.12, type = 'sine', vol = 0.11, slide = 0) {
    if (!this.ctx || !this.sfxOn) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  click() {
    this.beep(760, 0.06, 'triangle', 0.07, -260);
  }

  countdown(final = false) {
    if (final) {
      this.beep(880, 0.34, 'square', 0.12, 220);
      this.beep(1320, 0.3, 'triangle', 0.08, 160);
    } else {
      this.beep(440, 0.16, 'square', 0.11);
    }
  }

  lap() {
    this.beep(780, 0.1, 'triangle', 0.1);
    setTimeout(() => this.beep(1040, 0.16, 'triangle', 0.1), 100);
  }

  checkpoint() {
    this.beep(620, 0.08, 'sine', 0.08, 180);
  }

  pickup() {
    this.beep(980, 0.07, 'triangle', 0.09, 400);
    setTimeout(() => this.beep(1420, 0.09, 'sine', 0.07), 60);
  }

  finish() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => setTimeout(() => this.beep(f, 0.22, 'triangle', 0.12), i * 130));
  }

  impact(strength = 0.5) {
    if (!this.ctx || !this.sfxOn) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1800, t);
    f.frequency.exponentialRampToValueAtTime(180, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.12 * strength + 0.02, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(f).connect(g).connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.3);
    this.beep(70, 0.16, 'sine', 0.12 * strength + 0.03);
  }

  _note(freq, start, dur, type, vol, cutoff) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    osc.type = type;
    osc.frequency.value = freq;
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    f.Q.value = 0.8;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(f).connect(g).connect(this.musicGain);
    osc.start(start);
    osc.stop(start + dur + 0.03);
  }

  _hat(start, vol = 0.03) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.04);
    src.connect(f).connect(g).connect(this.musicGain);
    src.start(start);
    src.stop(start + 0.05);
  }

  updateMusic() {
    if (!this.ctx || !this.musicOn || this.mode === 'off') return;
    if (this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const stepDur = 60 / this.musicTempo / 4;
    while (this.nextNote < ctx.currentTime + 0.35) {
      if (this.nextNote < ctx.currentTime - 0.1) this.nextNote = ctx.currentTime + 0.05;
      const step = this.musicStep;
      const bar = Math.floor(step / 16) % 4;
      const chords = [
        [220.0, 261.63, 329.63],
        [174.61, 220.0, 261.63],
        [261.63, 329.63, 392.0],
        [196.0, 246.94, 293.66],
      ];
      const roots = [110.0, 87.31, 130.81, 98.0];
      const chord = chords[bar];
      const arp = [0, 1, 2, 1, 0, 2, 1, 2][step % 8];
      if (step % 2 === 0) {
        this._note(chord[arp], this.nextNote, 0.24, 'triangle', 0.05, 2200);
      }
      if (step % 8 === 0) {
        this._note(roots[bar], this.nextNote, 0.6, 'sawtooth', 0.035, 420);
        this._note(roots[bar] * 2, this.nextNote, 0.5, 'sine', 0.028, 900);
      }
      if (step % 4 === 2) this._hat(this.nextNote, 0.018);
      if (this.mode === 'race' && step % 8 === 4) {
        this._note(roots[bar] * 4, this.nextNote, 0.09, 'square', 0.014, 1800);
      }
      this.nextNote += stepDur;
      this.musicStep = (this.musicStep + 1) % 64;
    }
  }

  pause() {
    this.stopRace();
    this.setMode('off');
  }

  resumeRace() {
    if (!this.ctx) return;
    this.setMode('race');
    this.engineNodes?.out.gain.setTargetAtTime(0.12, this.ctx.currentTime, 0.2);
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  muteAll(muted) {
    this.muted = muted;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(muted ? 0 : (this.volume ?? 0.85), this.ctx.currentTime, 0.05);
  }
}
