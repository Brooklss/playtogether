/**
 * Arcade car physics. A single pure-ish function `stepCar` advances one car by
 * one fixed tick. The host runs it for every car; clients run it for their
 * own car to predict (and re-run it when correcting).
 *
 * Conventions: yaw 0 faces +Z, forward = (sin yaw, cos yaw), right = (-cos yaw, sin yaw).
 * Positive steer = turn right = yaw decreases.
 */
import { approach, clamp, wrapAngle } from './math';
import { emptyHit, type RoadHit, type Track } from './track';

export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1
  drift: boolean;
  /** Edge-triggered buttons (true only on the tick they were pressed). */
  useItem: boolean;
  respawn: boolean;
}

export const NO_INPUT: CarInput = { throttle: 0, brake: 0, steer: 0, drift: false, useItem: false, respawn: false };

export interface CarState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  yawRate: number;
  grounded: boolean;
  airTime: number;
  /** -1 left, 0 none, 1 right */
  driftDir: number;
  driftTime: number;
  /** 0..3 mini-turbo charge level reached. */
  driftLevel: number;
  boostTime: number;
  /** Strength of the current boost (1 = normal). */
  boostPower: number;
  spinTime: number;
  shieldTime: number;
  /** Oil: reduced grip. */
  slipTime: number;
  respawnTime: number;
  /** Track query hints and last safe position. */
  path: number;
  hint: number;
  safeIdx: number;
  offroad: boolean;
  /** Distance along the main loop (progress). */
  along: number;
  /** Lateral offset from the road centre. */
  lateral: number;
  lastGroundY: number;
  hopTime: number;
}

export interface CarEvents {
  miniTurbo?: number;
  landed?: number;
  bumped?: number;
  respawned?: boolean;
  boostPad?: boolean;
}

export const CAR = {
  radius: 1.3,
  maxSpeed: 41,
  reverseSpeed: 12,
  accel: 26,
  brake: 45,
  drag: 0.12,
  offroadMax: 0.55,
  offroadDrag: 1.4,
  steerRate: 2.25,
  steerRateTop: 1.45,
  grip: 9,
  driftGrip: 2.2,
  gravity: 32,
  snap: 0.45,
  boostSpeed: 1.32,
  boostAccel: 40,
  hopSpeed: 4.2,
  driftLevels: [0.75, 1.6, 2.6],
  turboTimes: [0, 0.55, 1.0, 1.5],
  padBoost: 1.2,
  outOfBounds: 70,
};

export function newCar(x: number, y: number, z: number, yaw: number, hint: number): CarState {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw, yawRate: 0, grounded: true, airTime: 0,
    driftDir: 0, driftTime: 0, driftLevel: 0, boostTime: 0, boostPower: 1, spinTime: 0, shieldTime: 0,
    slipTime: 0, respawnTime: 0, path: 0, hint, safeIdx: hint, offroad: false, along: 0, lateral: 0,
    lastGroundY: y, hopTime: 0,
  };
}

export function cloneCar(c: CarState): CarState {
  return { ...c };
}

export function speedOf(c: CarState) {
  return Math.hypot(c.vx, c.vz);
}

/** Forward speed (negative when reversing). */
export function forwardSpeed(c: CarState) {
  return c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
}

const hitTmp = emptyHit();

/** Ground under the car: road if close, otherwise terrain. */
function groundAt(track: Track, c: CarState, x: number, z: number, hit: RoadHit): { y: number; onRoad: boolean; found: boolean } {
  let found = false;
  // Fast path: search near our hint on our current path.
  const p = track.paths[c.path] ?? track.main;
  const d2 = track.projectLocal(p, c.hint, x, z, hit);
  if (d2 < (p.width / 2 + 4) ** 2) found = true;
  else found = track.nearestRoad(x, z, 90, hit);
  if (found) {
    c.path = hit.path;
    c.hint = hit.i;
    const onRoad = Math.abs(hit.lateral) <= hit.halfWidth + 0.5;
    if (onRoad) return { y: hit.y, onRoad: true, found };
  }
  return { y: track.terrainHeight(x, z, hitTmp), onRoad: false, found };
}

/**
 * Advance one car by dt. Mutates `c`. Returns events for effects/sounds.
 * `speedScale` lets bots be slightly faster/slower (rubber banding).
 */
export function stepCar(c: CarState, input: CarInput, track: Track, dt: number, speedScale = 1): CarEvents {
  const ev: CarEvents = {};

  // --- respawn handling
  if (c.respawnTime > 0) {
    c.respawnTime -= dt;
    if (c.respawnTime <= 0) {
      respawn(c, track);
      ev.respawned = true;
    }
    return ev;
  }

  const sin = Math.sin(c.yaw);
  const cos = Math.cos(c.yaw);
  let vf = c.vx * sin + c.vz * cos; // forward
  let vl = c.vx * -cos + c.vz * sin; // lateral (right)

  const hit = emptyHit();
  const g0 = groundAt(track, c, c.x, c.z, hit);
  c.offroad = !g0.onRoad;
  const spinning = c.spinTime > 0;
  const boosting = c.boostTime > 0;

  // --- timers
  c.boostTime = Math.max(0, c.boostTime - dt);
  c.spinTime = Math.max(0, c.spinTime - dt);
  c.shieldTime = Math.max(0, c.shieldTime - dt);
  c.slipTime = Math.max(0, c.slipTime - dt);
  c.hopTime = Math.max(0, c.hopTime - dt);

  let maxSpeed = CAR.maxSpeed * speedScale;
  if (c.offroad && !boosting) maxSpeed *= CAR.offroadMax;
  if (boosting) maxSpeed *= CAR.boostSpeed * c.boostPower;

  const throttle = spinning ? 0 : clamp(input.throttle, 0, 1);
  const brake = spinning ? 0 : clamp(input.brake, 0, 1);
  const steer = spinning ? 0 : clamp(input.steer, -1, 1);

  if (c.grounded) {
    // --- engine / brakes
    if (boosting) {
      vf += CAR.boostAccel * dt;
    } else if (throttle > 0) {
      // Acceleration tapers off near top speed.
      const taper = 1 - clamp(vf / maxSpeed, 0, 1) ** 2;
      vf += CAR.accel * throttle * (0.35 + 0.65 * taper) * dt;
    }
    if (brake > 0) {
      if (vf > 0.5) vf = Math.max(0, vf - CAR.brake * brake * dt);
      else vf = Math.max(-CAR.reverseSpeed, vf - CAR.accel * 0.6 * brake * dt);
    }
    // Drag + speed limit (soft above max so boosts fade smoothly).
    vf -= vf * (CAR.drag + (c.offroad ? CAR.offroadDrag * (Math.abs(vf) > maxSpeed * 0.8 ? 1 : 0.3) : 0)) * dt;
    if (vf > maxSpeed) vf = approach(vf, maxSpeed, 30 * dt);
    if (throttle === 0 && brake === 0 && !boosting) vf = approach(vf, 0, 3 * dt);

    // --- drifting
    const speed = Math.abs(vf);
    if (input.drift && c.driftDir === 0 && Math.abs(steer) > 0.25 && speed > 12 && c.hopTime === 0) {
      c.driftDir = Math.sign(steer);
      c.driftTime = 0;
      c.driftLevel = 0;
      c.vy = CAR.hopSpeed;
      c.grounded = false;
      c.hopTime = 0.3;
    }
    if (c.driftDir !== 0) {
      if (!input.drift || speed < 8 || spinning) {
        // Release: reward a mini-turbo based on drift length.
        if (c.driftLevel > 0 && !spinning) {
          c.boostTime = Math.max(c.boostTime, CAR.turboTimes[c.driftLevel]);
          c.boostPower = 1;
          ev.miniTurbo = c.driftLevel;
        }
        c.driftDir = 0;
        c.driftTime = 0;
        c.driftLevel = 0;
      } else {
        // Steering into the drift tightens it; charging is faster when tight.
        const tight = 1 + steer * c.driftDir * 0.6;
        c.driftTime += dt * (0.7 + 0.5 * tight);
        const lv = CAR.driftLevels;
        c.driftLevel = c.driftTime > lv[2] ? 3 : c.driftTime > lv[1] ? 2 : c.driftTime > lv[0] ? 1 : 0;
      }
    }

    // --- steering
    const lowSpeedFactor = clamp(Math.abs(vf) / 7, 0, 1);
    const rate = CAR.steerRate + (CAR.steerRateTop - CAR.steerRate) * clamp(Math.abs(vf) / CAR.maxSpeed, 0, 1);
    let targetYawRate: number;
    if (c.driftDir !== 0) {
      const amount = 0.55 + 0.45 * (1 + steer * c.driftDir); // 0.55 .. 1.45
      targetYawRate = -c.driftDir * rate * amount * 0.95;
    } else {
      targetYawRate = -steer * rate * lowSpeedFactor * Math.sign(vf || 1);
    }
    if (spinning) targetYawRate = 9;
    c.yawRate = approach(c.yawRate, targetYawRate, (spinning ? 40 : 14) * dt);

    // --- lateral grip (low while drifting or on oil)
    let grip = c.driftDir !== 0 ? CAR.driftGrip : CAR.grip;
    if (c.slipTime > 0) grip *= 0.15;
    if (c.offroad) grip *= 0.8;
    const k = 1 - Math.exp(-grip * dt);
    if (Math.abs(vf) > 3 && !spinning) {
      // Arcade grip: redirect sideways motion along the heading, keeping most
      // of the speed (a little is scrubbed off by the tyres).
      const speed2 = vf * vf + vl * vl;
      vl *= 1 - k;
      vf = Math.sign(vf) * Math.sqrt(Math.max(0, speed2 - vl * vl)) * (1 - 0.04 * k);
    } else {
      vl *= 1 - k;
    }
    if (spinning) vf = approach(vf, 0, 25 * dt);
  } else {
    // In the air: a little steering, no grip changes.
    c.airTime += dt;
    c.yawRate = approach(c.yawRate, -steer * 1.1, 4 * dt);
    // Drift can be started on the hop and continues while airborne.
    if (c.driftDir !== 0 && !input.drift) {
      c.driftDir = 0;
      c.driftTime = 0;
      c.driftLevel = 0;
    }
  }

  // --- rebuild velocity in the current frame, then turn the car. Next tick
  // the velocity lags the new heading a little; grip pulls it back in line
  // (lots of grip = tight handling, little grip = drift/slide).
  c.vx = sin * vf - cos * vl;
  c.vz = cos * vf + sin * vl;
  c.yaw = wrapAngle(c.yaw + c.yawRate * dt);

  let nx = c.x + c.vx * dt;
  let nz = c.z + c.vz * dt;

  // --- barriers (guard rails on parts of the main road)
  const g1 = groundAt(track, c, nx, nz, hit);
  if (g1.found && hit.path === 0) {
    const p = track.main;
    if (p.barrier[hit.i]) {
      const limit = hit.halfWidth - CAR.radius * 0.6;
      if (Math.abs(hit.lateral) > limit) {
        const side = Math.sign(hit.lateral);
        const push = Math.abs(hit.lateral) - limit;
        const rx = -p.tz[hit.i];
        const rz = p.tx[hit.i];
        nx -= rx * push * side;
        nz -= rz * push * side;
        // Remove the velocity going into the wall and scrub some speed.
        const into = (c.vx * rx + c.vz * rz) * side;
        if (into > 0) {
          // Bounce off a little; only real impacts (not scraping) cost speed.
          c.vx -= rx * into * side * 1.3;
          c.vz -= rz * into * side * 1.3;
          if (into > 3) {
            c.vx *= 0.92;
            c.vz *= 0.92;
          }
          if (into > 6) ev.bumped = into;
        }
      }
    }
  }

  // --- scenery collisions (trees, rocks, lamps…)
  for (const s of track.collidersNear(nx, nz)) {
    const dx = nx - s.x;
    const dz = nz - s.z;
    const min = s.r + CAR.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min && d2 > 1e-6 && Math.abs(c.y - s.y) < 6 * s.scale) {
      const d = Math.sqrt(d2);
      const nxn = dx / d;
      const nzn = dz / d;
      nx = s.x + nxn * min;
      nz = s.z + nzn * min;
      const into = -(c.vx * nxn + c.vz * nzn);
      if (into > 0) {
        c.vx += nxn * into * 1.4;
        c.vz += nzn * into * 1.4;
        c.vx *= 0.8;
        c.vz *= 0.8;
        if (into > 4) ev.bumped = into;
      }
    }
  }

  c.x = nx;
  c.z = nz;

  // --- vertical: follow the ground, fly off ramps
  const g2 = groundAt(track, c, c.x, c.z, hit);
  const groundY = g2.y;
  const wasGrounded = c.grounded;
  if (c.grounded) {
    const slopeV = (groundY - c.lastGroundY) / dt;
    if (groundY >= c.y - CAR.snap) {
      c.y = groundY;
      c.vy = slopeV;
    } else {
      // Ground dropped away faster than we can follow: airborne.
      c.grounded = false;
      c.airTime = 0;
    }
  }
  if (!c.grounded) {
    c.vy -= CAR.gravity * dt;
    c.y += c.vy * dt;
    if (c.y <= groundY) {
      if (!wasGrounded && c.airTime > 0.35) ev.landed = Math.min(1, -c.vy / 20);
      c.y = groundY;
      c.vy = 0;
      c.grounded = true;
      c.airTime = 0;
    }
  }
  c.lastGroundY = groundY;

  // --- progress + safety
  if (g2.found) {
    c.along = track.mainAlong(hit);
    c.lateral = hit.lateral;
    if (hit.path === 0 && Math.abs(hit.lateral) < hit.halfWidth && c.grounded) c.safeIdx = hit.i;
  }

  // --- boost pads
  if (c.grounded) {
    for (const pad of track.boostPads) {
      if ((pad.x - c.x) ** 2 + (pad.z - c.z) ** 2 < 16 && c.boostTime < 0.5) {
        c.boostTime = CAR.padBoost;
        c.boostPower = 1;
        ev.boostPad = true;
      }
    }
  }

  // --- out of bounds → respawn
  const offDist = g2.found ? Math.abs(hit.lateral) - hit.halfWidth : 999;
  if (input.respawn || (c.grounded && c.y < track.waterLevel + 0.2) || offDist > CAR.outOfBounds || c.y < -200) {
    c.respawnTime = 1.0;
    c.vx = c.vy = c.vz = 0;
    c.driftDir = 0;
  }
  return ev;
}

/** Put the car back on the road centre at its last safe position. */
export function respawn(c: CarState, track: Track) {
  const p = track.main;
  const i = c.safeIdx % p.n;
  c.x = p.x[i];
  c.y = p.y[i] + 0.5;
  c.z = p.z[i];
  c.yaw = Math.atan2(p.tx[i], p.tz[i]);
  c.vx = c.vy = c.vz = 0;
  c.yawRate = 0;
  c.path = 0;
  c.hint = i;
  c.grounded = false;
  c.airTime = 0;
  c.lastGroundY = p.y[i];
  c.spinTime = 0;
  c.slipTime = 0;
  c.driftDir = 0;
  c.driftTime = 0;
  c.driftLevel = 0;
  c.respawnTime = 0;
  c.shieldTime = Math.max(c.shieldTime, 1.5); // brief protection after respawn
}
