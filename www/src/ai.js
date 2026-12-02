import { clamp, angleDiff, mulberry32 } from './util.js';

export class AIDriver {
  constructor(car, seed, options = {}) {
    this.car = car;
    this.rnd = mulberry32(seed);
    this.skill = options.skill ?? 0.92;
    this.speedScale = options.speedScale ?? 0.94;
    this.rubber = options.rubber ?? 0.1;
    this.lane = options.lane ?? 0;
    this.laneTarget = this.lane;
    this.aggression = 0.4 + this.rnd() * 0.5;
    this.nitroTimer = 0;
    this.nitroCooldown = 1 + this.rnd() * 3;
    this.input = { steer: 0, throttle: 1, brake: 0, nitro: false };
    this.reactionOffset = this.rnd() * 0.4;
  }

  update(dt, playerDist, raceTime) {
    const car = this.car;
    const track = car.track;
    if (car.finished) {
      this.input.steer = 0;
      this.input.throttle = 0;
      this.input.brake = 0.55;
      this.input.nitro = false;
      return this.input;
    }

    const idx = car.trackIndex;
    const speed = Math.max(0, car.speed);
    const lookSamples = Math.round((9 + speed * 0.5) / track.sampleSpacing);
    const targetIdx = idx + lookSamples;
    const targetSample = track.sampleAt(targetIdx);

    // find nearby traffic and pick a safe lane
    let avoid = 0;
    let blocked = false;
    const cars = car.raceCars || [];
    for (const other of cars) {
      if (other === car) continue;
      const dx = other.pos.x - car.pos.x;
      const dz = other.pos.z - car.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 17 || dist < 0.1) continue;
      const fwdDot = (dx * car.forward.x + dz * car.forward.z) / dist;
      if (fwdDot < 0.55) continue;
      const rightDot = dx * targetSample.right.x + dz * targetSample.right.z;
      if (Math.abs(rightDot) < 2.6) {
        avoid = rightDot > 0 ? -1.1 : 1.1;
        if (dist < 8.5) blocked = true;
      }
    }

    let lane = this.laneTarget + avoid;
    // gently vary the line for character
    lane += Math.sin(raceTime * 0.33 + this.lane * 2.1) * 0.35;
    lane = clamp(lane, -track.halfWidth + 2.2, track.halfWidth - 2.2);

    const target = targetSample.pos.clone()
      .addScaledVector(targetSample.right, lane);
    const dx = target.x - car.pos.x;
    const dz = target.z - car.pos.z;
    const desired = Math.atan2(dx, dz);
    const diff = angleDiff(desired, car.heading);
    let steer = clamp(diff * 2.15, -1, 1);

    // look at the upcoming curvature
    let maxCurve = 0;
    let curveSign = 0;
    for (let j = 3; j <= 58; j += 5) {
      const s = track.sampleAt(idx + j);
      if (Math.abs(s.tangent.y) < 0.15) {
        if (s.curvature > maxCurve) {
          maxCurve = s.curvature;
          curveSign = s.turn;
        }
      }
    }

    const targetSpeed = car.maxSpeed * this.speedScale * this.skill
      * clamp(1 - maxCurve * 2.25, 0.46, 1.03)
      * (car.offroad ? 0.78 : 1);

    const gap = playerDist - car.raceDist;
    const rubber = clamp(gap / 220, -1, 1) * this.rubber;
    const rubberSpeed = targetSpeed * (1 + rubber) * (1 + clamp((this.skill - 0.9) * 0.14, -0.02, 0.1));

    const err = rubberSpeed - speed;
    let throttle = clamp(err / 6 + 0.55, 0, 1);
    let brake = clamp(-err / 11, 0, 1);
    if (blocked && speed > 12) {
      brake = Math.max(brake, 0.32);
      throttle *= 0.4;
    }

    // harder steering needs a little lift
    if (Math.abs(steer) > 0.72 && speed > car.maxSpeed * 0.62) {
      brake = Math.max(brake, 0.12);
      throttle *= 0.7;
    }

    // nitro on straights
    this.nitroTimer -= dt;
    this.nitroCooldown -= dt;
    let nitro = false;
    if (car.nitro > 15 && maxCurve < 0.055 && speed > car.maxSpeed * 0.35) {
      if (this.nitroTimer > 0) {
        nitro = true;
        this.nitroTimer -= dt;
      } else if (this.nitroCooldown <= 0) {
        this.nitroTimer = 0.8 + this.rnd() * 1.2;
        this.nitroCooldown = 3 + this.rnd() * 4;
        nitro = true;
      }
    }

    // avoid steering into the wall
    const lateral = (car.pos.x - targetSample.pos.x) * targetSample.right.x
      + (car.pos.z - targetSample.pos.z) * targetSample.right.z;
    if (Math.abs(lateral) > track.halfWidth - 2.4) {
      const toward = -Math.sign(lateral);
      steer = clamp(steer + toward * 0.45, -1, 1);
    }

    // personality: occasional small mistakes on easy difficulties
    if (this.skill < 0.9 && this.rnd() < 0.0015) {
      steer = clamp(steer + (this.rnd() - 0.5) * 0.6, -1, 1);
    }

    this.input.steer = steer;
    this.input.throttle = throttle;
    this.input.brake = brake;
    this.input.nitro = nitro;
    return this.input;
  }
}
