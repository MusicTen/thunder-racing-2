import { clamp } from './util.js';

export class Input {
  constructor(audio) {
    this.audio = audio;
    this.actions = new Set();
    this.keys = new Set();
    this.pointerActions = new Map();
    this.steering = 'buttons';
    this.haptics = true;
    this.tiltPhase = 'idle';
    this.tiltRequest = 0;
    this.tiltTimer = 0;
    this.tiltMessage = '';
    this.tiltInvert = false;
    this.tiltSensitivity = 1.15;
    this.tiltRaw = 0;
    this.tiltNeutral = null;
    this.tiltValue = 0;
    this.tiltSupported = typeof window.DeviceOrientationEvent !== 'undefined';
    this.state = { steer: 0, throttle: 1, brake: 0, nitro: false };
    this.onPause = null;
    this.onCamera = null;
    this.onReset = null;
    this._bound = false;
  }

  bind() {
    if (this._bound) return;
    this._bound = true;
    const unlock = () => this.audio?.ensure();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    document.querySelectorAll('[data-action]').forEach((btn) => {
      const action = btn.dataset.action;
      const down = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.audio?.ensure();
        btn.classList.add('pressed');
        this.pointerActions.set(e.pointerId, action);
        this.actions.add(action);
        try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        if (action === 'nitro') this.vibrate(8);
      };
      const up = (e) => {
        e.preventDefault();
        this.pointerActions.delete(e.pointerId);
        btn.classList.remove('pressed');
        if (![...this.pointerActions.values()].includes(action)) this.actions.delete(action);
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    window.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('racing')) return;
      if (e.repeat && ['KeyC', 'KeyR', 'KeyP', 'Escape'].includes(e.code)) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        this.onPause?.();
        return;
      }
      if (e.code === 'KeyC') { this.onCamera?.(); return; }
      if (e.code === 'KeyR') { this.onReset?.(); return; }
      if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyS', 'KeyN', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        e.preventDefault();
        this.keys.add(e.code);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.actions.clear();
      this.keys.clear();
      this.pointerActions.clear();
      document.querySelectorAll('[data-action].pressed').forEach((b) => b.classList.remove('pressed'));
    });
    window.addEventListener('deviceorientation', (e) => {
      if (this.tiltPhase !== 'sampling' && this.tiltPhase !== 'ready') return;
      const angle = screen.orientation?.angle ?? window.orientation ?? 0;
      const landscape = Math.abs(angle) % 180 === 90;
      const value = landscape ? e.beta : e.gamma;
      if (!Number.isFinite(value)) return;
      const raw = angle === 90 || angle === 180 ? -value : value;
      if (this.tiltPhase === 'sampling' || this.tiltAngle !== angle) {
        clearTimeout(this.tiltTimer);
        this.tiltNeutral = raw;
        this.tiltValue = 0;
        this.tiltAngle = angle;
        this.setTiltStatus('ready', '已按当前握姿校准');
      }
      this.tiltRaw = raw;
    }, true);
  }

  vibrate(duration) {
    if (this.haptics) navigator.vibrate?.(duration);
  }

  setTiltStatus(phase, message) {
    this.tiltPhase = phase;
    this.tiltMessage = message;
    this.onTiltChange?.();
  }

  setSteering(mode) {
    if (mode === this.steering) return;
    this.steering = mode;
    this.tiltRequest++;
    clearTimeout(this.tiltTimer);
    this.tiltValue = 0;
    this.tiltNeutral = null;
    this.setTiltStatus('idle', mode === 'tilt' ? '发车时检测重力感应' : '');
  }

  fallbackTilt(reason) {
    this.setSteering('buttons');
    this.setTiltStatus('unavailable', reason + '，已切换到按键转向');
  }

  async enableTilt() {
    if (this.steering !== 'tilt' || this.tiltPhase !== 'idle') return;
    if (!this.tiltSupported) {
      this.fallbackTilt('当前设备无法使用重力感应');
      return;
    }
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const request = this.tiltRequest;
      this.setTiltStatus('permission', '请允许使用方向传感器');
      let granted = false;
      try {
        granted = await DeviceOrientationEvent.requestPermission() === 'granted';
      } catch { /* The browser can reject the permission request. */ }
      if (request !== this.tiltRequest) return;
      if (!granted) {
        this.fallbackTilt('未获得传感器权限');
        return;
      }
    }
    this.sampleNeutral();
  }

  sampleNeutral() {
    clearTimeout(this.tiltTimer);
    this.tiltValue = 0;
    this.setTiltStatus('sampling', '请按驾驶姿势握稳手机，等候方向读数');
    this.tiltTimer = setTimeout(() => this.fallbackTilt('未收到方向读数'), 2000);
  }

  calibrateTilt() {
    if (this.tiltPhase === 'ready') this.sampleNeutral();
    else if (this.steering === 'tilt') this.enableTilt();
  }

  update(dt) {
    let steer = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) steer -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) steer += 1;
    if (this.actions.has('left')) steer -= 1;
    if (this.actions.has('right')) steer += 1;

    if (this.tiltPhase === 'ready') {
      const delta = (this.tiltRaw - this.tiltNeutral + 540) % 360 - 180;
      const dead = 1.8;
      let v = 0;
      if (Math.abs(delta) > dead) {
        v = clamp((delta - Math.sign(delta) * dead) / 21 * this.tiltSensitivity, -1, 1);
      }
      if (this.tiltInvert) v = -v;
      this.tiltValue = this.tiltValue + (v - this.tiltValue) * clamp(dt * 14, 0, 1);
      steer = clamp(steer + this.tiltValue, -1, 1);
    } else if (this.tiltValue !== 0) {
      this.tiltValue = 0;
    }

    const brake = (this.keys.has('ArrowDown') || this.keys.has('KeyS') || this.keys.has('Space') || this.actions.has('brake')) ? 1 : 0;
    const nitro = this.keys.has('KeyN') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.actions.has('nitro');

    // The cars face local +Z, so positive yaw turns left on screen.
    this.state.steer = -clamp(steer, -1, 1);
    this.state.throttle = 1;
    this.state.brake = brake;
    this.state.nitro = nitro;
    return this.state;
  }

  reset() {
    this.actions.clear();
    this.keys.clear();
    this.pointerActions.clear();
    this.state.steer = 0;
    this.state.brake = 0;
    this.state.nitro = false;
    document.querySelectorAll('[data-action].pressed').forEach((b) => b.classList.remove('pressed'));
  }
}
