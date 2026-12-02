import * as THREE from '../vendor/three.module.min.js';
import { angleDiff, clamp, damp } from './util.js';
import { makeCarModel } from './car-model.js';


// Road speed at the upshift point in each gear, relative to the car's rated top speed.
const GEAR_SPEED = [.22, .36, .52, .69, .86, 1.12];
const IDLE_RPM = 1050;
export const REDLINE_RPM = 7900;
const SHIFT_SECONDS = .16;

export class Car {
  constructor({ track, def, number, isPlayer = false, totalLaps = 3, assist = 1 }) {
    this.track = track;
    this.def = def;
    this.number = number;
    this.isPlayer = isPlayer;
    this.totalLaps = totalLaps;
    this.assist = assist;

    const st = def.stats;
    this.maxSpeed = st.speed * assist;
    this.accel = st.accel;
    this.grip = st.grip * 0.72;
    this.nitroPower = st.nitro;
    this.bonusCredits = 0;
    this.gripTime = 0;

    this.model = makeCarModel(def, number, isPlayer);
    this.group = this.model.group;

    this.pos = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.forward = new THREE.Vector3(0, 0, 1);
    this.heading = 0;
    this.speed = 0;
    this.resetTransmission();
    this.lateralSpeed = 0;
    this.y = 0;
    this.groundY = 0;
    this.vy = 0;
    this.airborne = false;
    this.slope = 0;

    this.trackIndex = 0;
    this.prevIndex = 0;
    this.raceDist = 0;
    this.lap = 1;
    this.nextCp = 0;
    this.checkpoints = [0.25, 0.5, 0.75].map((f) => Math.floor(track.N * f));
    this.lapStart = 0;
    this.lapTimes = [];
    this.bestLap = Infinity;
    this.lastLap = 0;
    this.currentLapTime = 0;
    this.finished = false;
    this.finishTime = 0;
    this.finishOrder = 0;

    this.nitro = 55;
    this.boosting = false;
    this.offroad = false;
    this.wallStuckTime = 0;
    this.wrongWay = false;
    this.steerVisual = 0;
    this.roll = 0;
    this.pitch = 0;
    this.jumpCooldown = 0;
    this.wallCooldown = 0;
    this.shake = 0;
    this.events = [];
    this.justHit = false;
    this.lastImpact = 0;
    this.boostingTime = 0;
  }

  resetAt(slot, initialRaceDist = 0) {
    this.trackIndex = slot.index;
    this.prevIndex = slot.index;
    this.pos.copy(slot.pos);
    this.heading = slot.heading;
    this.velocity.set(0, 0, 0);
    this.y = slot.pos.y;
    this.groundY = slot.pos.y;
    this.vy = 0;
    this.airborne = false;
    this.speed = 0;
    this.resetTransmission();
    this.lateralSpeed = 0;
    this.raceDist = initialRaceDist;
    this.progressOffset = 0;
    this.lap = 1;
    this.nextCp = 0;
    this.lapTimes = [];
    this.bestLap = Infinity;
    this.lastLap = 0;
    this.lapStart = 0;
    this.currentLapTime = 0;
    this.finished = false;
    this.finishTime = 0;
    this.finishOrder = 0;
    this.nitro = 55;
    this.boosting = false;
    this.offroad = false;
    this.wallStuckTime = 0;
    this.wrongWay = false;
    this.wrongWayTimer = 0;
    this.jumpCooldown = 0;
    this.wallCooldown = 0;
    this.shake = 0;
    this.events.length = 0;
    this.justHit = false;
    this.boostingTime = 0;
    this.updateTransform(0, 0);
  }

  resetTransmission() {
    this.gear = 1;
    this.rpm = IDLE_RPM;
    this.shiftTime = 0;
    this.engineLoad = 0;
  }

  updateTransmission(dt, speed, throttle, brake) {
    const ratio = Math.max(0,speed)/this.maxSpeed;
    this.shiftTime = Math.max(0,this.shiftTime-dt);
    if (ratio < .025) {
      this.gear = 1;
      this.shiftTime = 0;
    } else if (!this.airborne && this.shiftTime === 0) {
      if (this.gear < GEAR_SPEED.length && ratio >= GEAR_SPEED[this.gear-1] && brake < .02) {
        this.gear++;
        this.shiftTime = SHIFT_SECONDS;
      } else if (this.gear > 1 && ratio < .73*GEAR_SPEED[this.gear-2]) {
        this.gear--;
      }
    }
    const clutch = THREE.MathUtils.smoothstep(1-this.shiftTime/SHIFT_SECONDS,.48,1);
    this.engineLoad = brake > .02 ? 0 : throttle*clutch;
    const target = Math.min(REDLINE_RPM, IDLE_RPM + 6100*ratio/GEAR_SPEED[this.gear-1]);
    this.rpm = damp(this.rpm,target,24,dt);
  }

  setStartLapTime(raceTime) {
    this.lapStart = raceTime;
  }

  addNitro(v) {
    this.nitro = clamp(this.nitro + v, 0, 100);
  }

  update(dt, input, raceTime) {
    dt = clamp(dt, 0, 0.05);
    this.justHit = false;
    this.lastImpact = 0;
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.gripTime = Math.max(0, this.gripTime - dt);
    this.wallCooldown = Math.max(0, this.wallCooldown - dt);

    const track = this.track;
    const ne = track.nearest(this.pos, this.trackIndex);
    this.trackIndex = ne.index;
    const lateral = ne.lateral;
    const roadHalf = (ne.onShortcut ? track.shortcut.halfWidth : track.halfWidth) - 0.15;
    const surfaceOffroad = Math.abs(lateral) > roadHalf;
    this.offroad = surfaceOffroad;

    // velocity decomposition in car frame (before steering)
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);
    let fwd = this.velocity.x * fx + this.velocity.z * fz;
    let lat = this.velocity.x * rx + this.velocity.z * rz;
    if (Math.abs(lat) > 38) lat = Math.sign(lat) * 38;

    const steer = clamp(input.steer || 0, -1, 1);
    const throttle = clamp(input.throttle ?? 1, 0, 1);
    const brake = clamp(input.brake || 0, 0, 1);
    const wantBoost = !!input.nitro && !this.finished;
    this._brakeInput = brake;
    this.updateTransmission(dt,fwd,throttle,brake);

    let boosting = false;
    if (wantBoost && this.nitro > 0.5 && !this.airborne) {
      boosting = true;
      this.nitro = Math.max(0, this.nitro - 24 * dt);
    } else {
      const driftGain = Math.abs(lat) > 2.5 ? 1.9 : 0;
      this.nitro = Math.min(100, this.nitro + (1.25 + driftGain) * dt);
    }
    this.boosting = boosting;
    this.boostingTime = boosting ? this.boostingTime + dt : 0;

    const speedRatio = clamp(Math.abs(fwd) / this.maxSpeed, 0, 1.2);
    let maxEff = this.maxSpeed * (this.offroad ? 0.58 : 1);
    if (boosting) maxEff *= 1.3;

    if (!this.airborne) {
      if (brake > 0.02) {
        fwd = Math.max(0, fwd - 40 * brake * dt);
      } else if (throttle > 0) {
        const ratio = clamp(fwd / maxEff, 0, 1);
        const engine = this.accel * this.engineLoad * (1 - 0.7 * ratio * ratio);
        fwd += engine * dt;
      }
      fwd -= (0.45 + 0.052 * Math.max(0, fwd)) * dt;
      if (this.offroad) fwd -= 6.5 * dt;
      if (boosting) fwd += 17 * this.nitroPower * dt;
      if (fwd > maxEff) fwd = damp(fwd, maxEff, 5.5, dt);
      if (fwd < 0) fwd = 0;
    } else {
      fwd -= 0.15 * dt;
    }
    this._fwd = fwd;

    // On release, follow the road's tangent. Active steering still chooses the line.
    if ((this.isPlayer || this.networkId) && !this.airborne && fwd > 2) {
      const aheadIndex = ne.index + Math.round((6 + fwd * 0.24) / track.sampleSpacing);
      const preview = (ne.onShortcut && track.shortcut.samples[aheadIndex-track.shortcut.start]) || track.sampleAt(aheadIndex);
      const stayOnRoad = clamp(lateral / roadHalf, -1.2, 1.2);
      const desired = Math.atan2(preview.tangent.x, preview.tangent.z) - stayOnRoad * .24;
      const correction = angleDiff(desired, this.heading);
      const assist = Math.abs(steer) < 0.08 ? 3.8 : 0.65;
      this.heading += clamp(correction, -0.8, 0.8) * assist * dt;
    }

    // lateral grip (less when offroad / airborne)
    const grip = this.airborne ? 0.25 : this.grip * (this.offroad ? 0.52 : 1) * (1 - 0.22 * speedRatio);
    lat *= Math.exp(-grip * (this.gripTime ? 1.85 : 1) * dt);

    // recompose velocity in old frame, then steer heading
    this.velocity.set(fx * fwd + rx * lat, 0, fz * fwd + rz * lat);

    const speedAbs = Math.abs(fwd);
    if (!this.airborne && speedAbs > 0.8) {
      const authority = (1.9 - 1.02 * clamp(speedAbs / this.maxSpeed, 0, 1))
        * (0.86 + (this.def.stats.grip - 8.5) * 0.08);
      this.heading += steer * authority * dt * clamp(speedAbs / 7, 0, 1)
        * (this.offroad ? 0.82 : 1);
    }

    this.pos.addScaledVector(this.velocity, dt);

    // re-sample after movement
    const ne2 = track.nearest(this.pos, this.trackIndex);
    let currIndex = ne2.index;
    let right = ne2.sample.right;
    let lateral2 = ne2.lateral;
    const wall = ne2.onShortcut ? track.shortcut.halfWidth + 1 : track.wallDist;

    if (Math.abs(lateral2) > wall) {
      const sign = Math.sign(lateral2);
      const penetration = lateral2 - (wall - 0.12) * sign;
      this.pos.x -= right.x * penetration;
      this.pos.z -= right.z * penetration;
      const roadHeading = Math.atan2(ne2.sample.tangent.x, ne2.sample.tangent.z);
      this.heading += angleDiff(roadHeading, this.heading) * 0.42;
      const outward = this.velocity.x * right.x + this.velocity.z * right.z;
      if (outward * sign > 0) {
        this.velocity.x -= right.x * outward * 1.45;
        this.velocity.z -= right.z * outward * 1.45;
      }
      if (this.wallCooldown <= 0) this.velocity.multiplyScalar(0.8);
      lateral2 = sign * wall;
      const impact = Math.abs(outward) + Math.abs(fwd) * 0.2;
      if (this.wallCooldown <= 0 && impact > 2.5) {
        this.wallCooldown = 0.35;
        this.justHit = true;
        this.lastImpact = clamp(impact / 20, 0.15, 1);
        this.shake = Math.max(this.shake, this.lastImpact * 0.5);
      }
      fwd = this.velocity.x * Math.sin(this.heading) + this.velocity.z * Math.cos(this.heading);
    }

    this.trackIndex = currIndex;
    const sample = ne2.sample;
    this.slope = sample.tangent.y;
    this.groundY = sample.pos.y;
    const ahead = track.sampleAt(currIndex + 12);
    const aheadSlope = ahead.tangent.y;

    if (!this.airborne) {
      if (this.jumpCooldown <= 0 && speedAbs > 26 && this.slope > 0.035
        && aheadSlope < this.slope - 0.028) {
        this.airborne = true;
        this.vy = clamp(this.slope * speedAbs * 1.25, 1.5, 10.5);
        this.jumpCooldown = 1.2;
        this.y = Math.max(this.y, this.groundY);
        this.events.push({ type: 'jump' });
      } else {
        this.y = this.groundY;
        this.vy = 0;
      }
    }
    if (this.airborne) {
      this.vy -= 26 * dt;
      this.y += this.vy * dt;
      if (this.y <= this.groundY) {
        this.y = this.groundY;
        this.airborne = false;
        this.vy = 0;
        this.velocity.multiplyScalar(0.94);
        this.shake = Math.max(this.shake, 0.35);
        this.events.push({ type: 'land' });
      }
    }

    // final speed values
    this.speed = this.velocity.x * Math.sin(this.heading) + this.velocity.z * Math.cos(this.heading);
    this.lateralSpeed = this.velocity.x * Math.cos(this.heading) - this.velocity.z * Math.sin(this.heading);

    if (!this.finished) {
      const advance = (currIndex - this.prevIndex + track.N * 1.5) % track.N - track.N / 2;
      const offset = (this.pos.x - sample.pos.x) * sample.tangent.x
        + (this.pos.z - sample.pos.z) * sample.tangent.z;
      this.raceDist += advance * track.sampleSpacing + offset - this.progressOffset;
      this.progressOffset = offset;
      this.currentLapTime = raceTime - this.lapStart;
      this._updateProgress(currIndex, raceTime);
    }

    const dot = Math.sin(this.heading) * sample.tangent.x + Math.cos(this.heading) * sample.tangent.z;
    this.wrongWay = !this.finished && dot < -0.25 && Math.abs(this.speed) > 4;
    if (this.wrongWay) this.wrongWayTimer = (this.wrongWayTimer || 0) + dt;
    else this.wrongWayTimer = 0;

    const stuckAtWall = this.isPlayer && !this.airborne && !this.finished && throttle > 0 && !brake
      && Math.abs(lateral2) >= wall - 0.4 && this.velocity.lengthSq() < 36;
    this.wallStuckTime = stuckAtWall ? this.wallStuckTime + dt : 0;

    this.pos.y = this.y;
    this.steerVisual = damp(this.steerVisual, steer, 10, dt);
    this.updateTransform(dt, steer);
  }

  _updateProgress(currIndex, raceTime) {
    const N = this.track.N;
    const prev = this.prevIndex;
    const cp = this.checkpoints[this.nextCp];
    if (cp != null && prev < cp && currIndex >= cp) {
      this.nextCp++;
    }
    const crossed = prev > N * 0.82 && currIndex < N * 0.18;
    if (crossed) {
      if (this.nextCp >= this.checkpoints.length) {
        this.nextCp = 0;
        this.lastLap = Math.max(0.001, raceTime - this.lapStart);
        this.lapTimes.push(this.lastLap);
        this.bestLap = Math.min(this.bestLap, this.lastLap);
        this.lapStart = raceTime;
        if (this.lap >= this.totalLaps) {
          this.finished = true;
          this.finishTime = raceTime;
          this.events.push({ type: 'finish', raceTime });
        } else {
          this.lap++;
          this.events.push({ type: 'lap', lap: this.lap, lapTime: this.lastLap });
        }
      } else {
        this.nextCp = 0;
      }
    }
    this.prevIndex = currIndex;
  }

  updateTransform(dt, steer) {
    const speedRatio = clamp(Math.abs(this.speed) / this.maxSpeed, 0, 1.2);
    let pitchTarget;
    if (this.airborne) {
      pitchTarget = clamp(-this.vy * 0.025, -0.22, 0.18);
    } else {
      pitchTarget = -Math.asin(clamp(this.slope, -0.5, 0.5)) * 0.9;
    }
    const brake = this._brakeInput || 0;
    pitchTarget += brake * 0.025 + .018 * (this.shiftTime / SHIFT_SECONDS);
    const rollTarget = this.steerVisual * speedRatio * 0.1;
    this.pitch = damp(this.pitch, pitchTarget, 9, dt);
    this.roll = damp(this.roll, rollTarget, 8, dt);
    this.group.position.set(this.pos.x, this.y, this.pos.z);
    this.group.rotation.set(this.pitch, this.heading, this.roll, 'YXZ');
    this.group.rotation.order = 'YXZ';

    const groundOffset = this.groundY - this.y;
    if (this.model.shadow) {
      this.model.shadow.position.y = groundOffset + 0.03;
      this.model.shadow.material.opacity = this.airborne ? 0.22 : 0.5;
    }
    if (this.model.underglow) {
      this.model.underglow.position.y = groundOffset + 0.045;
    }

    this.model.setSteer(this.steerVisual);
    this.model.setBrake(!!this._brakeInput || this.finished);
    this.model.setBoost(this.boosting, dt);
    if (dt > 0) this.model.spinWheels(dt, this.speed);

    this.forward.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    this.shake = Math.max(0, this.shake - dt * 1.8);
  }

  get displaySpeed() {
    return Math.abs(this.speed) * 3.6;
  }

  setInputVisuals(input) {
    this._brakeInput = input?.brake || 0;
  }
}
