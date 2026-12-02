import { CUPS, UPGRADES } from './trackData.js';
const KEY = 'thunderRush2.replica.v1';

const isTouchDevice = typeof window !== 'undefined' && (
  (navigator.maxTouchPoints || 0) > 0
  || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
);

const defaults = {
  settingsVersion: 2,
  settings: {
    steering: isTouchDevice ? 'tilt' : 'buttons',
    camera: 'chase',
    quality: 'auto',
    sfx: true,
    music: true,
    autoAccel: true,
    tiltInvert: false,
    haptics: true,
    volume: 0.85,
  },
  credits: 0, cup: 0, upgrades: {},
  best: {},
  car: 'gt',
  difficulty: 'normal',
};

export class Storage {
  constructor() {
    this.data = this._load();
    this.installPrompt = null;
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return structuredClone(defaults);
      const parsed = JSON.parse(raw);
      const savedSettings = parsed.settings || {};
      const settings = { ...defaults.settings, ...savedSettings };
      // One-time migration: older builds defaulted phones to on-screen
      // buttons. Prefer tilt on touch devices unless the player explicitly
      // changes it back in settings.
      if (!savedSettings.version && !parsed.settingsVersion) {
        settings.steering = isTouchDevice ? 'tilt' : (savedSettings.steering || settings.steering);
        settings.version = 2;
      }
      return {
        ...structuredClone(defaults),
        ...parsed,
        settings,
        best: parsed.best || {},
        // backwards compatibility
        car: parsed.car || 'gt',
      };
    } catch {
      return structuredClone(defaults);
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch { /* private mode */ }
  }

  get settings() { return this.data.settings; }
  setSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
  }

  getBest(trackId) {
    return this.data.best[trackId] || null;
  }

  setBest(trackId, entry) {
    const cur = this.data.best[trackId];
    if (!cur || entry.lap < cur.lap) {
      this.data.best[trackId] = entry;
      this.save();
      return true;
    }
    return false;
  }

  get car() { return this.data.car; }
  set car(v) { this.data.car = v; this.save(); }

  get difficulty() { return this.data.difficulty; }
  set difficulty(v) { this.data.difficulty = v; this.save(); }

  tunedCar(def) {
    const levels = this.data.upgrades?.[def.id] || {};
    const stats = { ...def.stats };
    for (const [part, upgrade] of Object.entries(UPGRADES)) {
      stats[upgrade.stat] += (levels[part] || 0) * upgrade.gain;
    }
    return { ...def, stats, levels };
  }

  purchase(carId, part) {
    if (!UPGRADES[part]) return false;
    const levels = this.data.upgrades[carId] || {};
    const level = levels[part] || 0;
    const price = (level + 1) * 250;
    if (level >= 3 || this.data.credits < price) return false;
    this.data.credits -= price;
    this.data.upgrades[carId] = { ...levels, [part]: level + 1 };
    this.save();
    return true;
  }

  award(amount) {
    this.data.credits += amount;
    this.save();
  }

  advanceCup(index) {
    if (index === this.data.cup && index < CUPS.length) {
      this.data.cup++;
      this.save();
    }
  }

  resetRecords() {
    this.data.best = {};
    this.save();
  }
}
