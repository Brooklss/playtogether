/**
 * Arcade car physics. A single pure-ish function `stepCar` advances one car by
 * one fixed tick. The host runs it for every car; clients run it for their
 * own car to predict (and re-run it when correcting).
 *
 * Conventions: yaw 0 faces +Z, forward = (sin yaw, cos yaw), right = (-cos yaw, sin yaw).
 * Positive steer = turn right = yaw decreases.
 */
import { TOP_SPEED, specOf } from '../config/cars';
import { approach, clamp, wrapAngle } from './math';
import { emptyHit, FOOTPRINT, type RoadHit, type Track } from './track';

export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1
  drift: boolean;
  /** Edge-triggered buttons (true only on the tick they were pressed). */
  useItem: boolean;
  respawn: boolean;
  /** Fix the car on the move: costs speed. */
  repair?: boolean;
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
  /** 0..1 how far the tyres have broken loose (eases in and out of drifts). */
  slide: number;
  /** Seconds left of reduced control after a hard hit. */
  stun: number;
  /** 1 = like new, 0 = explodes. */
  health: number;
  /** How crumpled each side is, 0..1. */
  hurtF: number; hurtB: number; hurtL: number; hurtR: number;
  /** Seconds left of a repair. */
  repairTime: number;
  /** In the air off a ramp: 0 no, 1 plain jump, 2 / 3 barrel roll to the left / right. */
  stunt: number;
  /** How long the barrel roll takes. */
  rollTime: number;
  /** Which car it is (index into CAR_SPECS). */
  model: number;
}

/** A solid hit: closing speed (m/s) and where it touched the car. */
export interface Impact { v: number; x: number; y: number; z: number }

export interface CarEvents {
  miniTurbo?: number;
  landed?: number;
  hit?: Impact;
  respawned?: boolean;
  boostPad?: boolean;
  repaired?: boolean;
  /** The car blew up. */
  wrecked?: boolean;
  /** Landed after a ramp: seconds in the air, and whether it rolled. */
  stunt?: { air: number; roll: boolean };
}

export const CAR = {
  /** Body half length / half width, and the two circles used against cars and trees. */
  halfLength: 2.2,
  halfWidth: 0.95,
  probe: 1.25,
  probeRadius: 0.98,
  /** Rotational inertia ÷ mass (m²). Lower = hits spin the car more. */
  inertia: 3.6,
  maxSpeed: TOP_SPEED,
  reverseSpeed: 12,
  accel: 28,
  brake: 36,
  drag: 0.12,
  offroadDrag: 1.4,
  steerRate: 2.25,
  steerRateTop: 1.45,
  grip: 9,
  driftGrip: 2.2,
  gravity: 25,
  snap: 0.45,
  boostSpeed: 1.32,
  boostAccel: 40,
  driftLevels: [0.75, 1.6, 2.6],
  turboTimes: [0, 0.55, 1.0, 1.5],
  padBoost: 1.2,
  outOfBounds: 70,
  /** Hits slower than this (m/s) only scratch the paint. */
  damageFrom: 6,
  /** Health lost per m/s above that, and the most one hit can take. */
  damagePer: 0.0135,
  damageMax: 0.42,
  /** Below this the engine burns and the car gets worse by itself. */
  burning: 0.3,
  repairTime: 1.8,
  /** Fraction of top speed left while repairing. */
  repairSpeed: 0.35,
  wreckTime: 2.6,
};

export function newCar(x: number, y: number, z: number, yaw: number, hint: number, model = 0): CarState {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw, yawRate: 0, grounded: true, airTime: 0,
    driftDir: 0, driftTime: 0, driftLevel: 0, boostTime: 0, boostPower: 1, spinTime: 0, shieldTime: 0,
    slipTime: 0, respawnTime: 0, path: 0, hint, safeIdx: hint, offroad: false, along: 0, lateral: 0,
    lastGroundY: y, hopTime: 0, slide: 0, stun: 0,
    health: 1, hurtF: 0, hurtB: 0, hurtL: 0, hurtR: 0, repairTime: 0, stunt: 0, rollTime: 0, model,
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

/**
 * Rigid-body hit at contact point (px, pz) with a surface whose normal (nx, nz)
 * points at the car. Changes speed *and* rotation, so clipping something with
 * a corner turns the car. Returns the closing speed (0 = moving apart).
 */
export function strike(c: CarState, px: number, pz: number, nx: number, nz: number, bounce: number, friction: number): number {
  const rx = px - c.x;
  const rz = pz - c.z;
  const cvx = c.vx + c.yawRate * rz;
  const cvz = c.vz - c.yawRate * rx;
  const into = -(cvx * nx + cvz * nz);
  if (into <= 0) return 0;
  const arm = rz * nx - rx * nz;
  const j = ((1 + bounce) * into) / (1 + (arm * arm) / CAR.inertia);
  // Friction along the surface scrubs speed, never reverses it.
  const tx = -nz;
  const tz = nx;
  const vt = c.vx * tx + c.vz * tz;
  const f = -Math.sign(vt) * Math.min(Math.abs(vt), friction * j);
  c.vx += nx * j + tx * f;
  c.vz += nz * j + tz * f;
  spinBy(c, (arm * j) / CAR.inertia, into);
  return into;
}

/** Turn a hit into rotation and, when hard enough, a moment of lost control. */
export function spinBy(c: CarState, dYaw: number, into: number) {
  c.yawRate = clamp(c.yawRate + clamp(dYaw, -3.2, 3.2), -5, 5);
  if (into > 7) c.stun = Math.max(c.stun, Math.min(0.6, (into - 7) * 0.035 + 0.12));
}

/** Bend the car where it was hit. `v` = closing speed in m/s. */
export function damageCar(c: CarState, x: number, z: number, v: number, scale = 1) {
  if (c.shieldTime > 0 || c.respawnTime > 0 || v <= CAR.damageFrom) return;
  const d = Math.min(CAR.damageMax, ((v - CAR.damageFrom) * CAR.damagePer) / specOf(c.model).strength) * scale;
  c.health = Math.max(0, c.health - d);
  const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), dx = x - c.x, dz = z - c.z;
  const f = (dx * sn + dz * cs) / CAR.halfLength, l = (dx * cs - dz * sn) / CAR.halfWidth;
  const sum = Math.abs(f) ** 2 + Math.abs(l) ** 2 || 1, bend = d * 1.7;
  const long = (f * f / sum) * bend, wide = (l * l / sum) * bend;
  if (f > 0) c.hurtF = Math.min(1, c.hurtF + long); else c.hurtB = Math.min(1, c.hurtB + long);
  if (l > 0) c.hurtL = Math.min(1, c.hurtL + wide); else c.hurtR = Math.min(1, c.hurtR + wide);
}

function fix(c: CarState) {
  c.health = 1;
  c.hurtF = c.hurtB = c.hurtL = c.hurtR = 0;
  c.repairTime = 0;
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
    if (onRoad) {
      const r = track.rampAt(hit);
      return { y: hit.y + (r ? track.rampHeight(r, hit.along, hit.lateral) : 0), onRoad: true, found };
    }
  }
  return { y: track.terrainHeight(x, z, hitTmp), onRoad: false, found };
}

/** Direction out of the obstacle, set by the two functions below. */
const N = { x: 0, z: 0 };

/** How deep a car's end at (dx, dz) from a round obstacle is inside it. */
function postOverlap(dx: number, dz: number, r: number): number {
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return 0;
  N.x = dx / d;
  N.z = dz / d;
  return r + CAR.probeRadius - d;
}

/** The same for a building: a turned rectangle with flat walls and corners. */
function wallOverlap(dx: number, dz: number, rot: number, hx: number, hz: number): number {
  const sn = Math.sin(rot);
  const cs = Math.cos(rot);
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;
  let ox = lx - clamp(lx, -hx, hx);
  let oz = lz - clamp(lz, -hz, hz);
  let d = Math.hypot(ox, oz);
  if (d < 1e-3) {
    // Its centre is inside: leave through the nearest wall.
    const ex = hx - Math.abs(lx);
    const ez = hz - Math.abs(lz);
    ox = ex < ez ? Math.sign(lx || 1) : 0;
    oz = ex < ez ? 0 : Math.sign(lz || 1);
    d = -Math.min(ex, ez);
  } else {
    ox /= d;
    oz /= d;
  }
  N.x = ox * cs + oz * sn;
  N.z = -ox * sn + oz * cs;
  return CAR.probeRadius - d;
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
  c.stun = Math.max(0, c.stun - dt);
  c.slide = approach(c.slide, c.driftDir !== 0 ? 1 : 0, (c.driftDir !== 0 ? 6 : 2.8) * dt);

  // --- damage: a bent car is slower, a burning one keeps getting worse
  if (input.repair && c.repairTime <= 0 && c.health < 0.98) c.repairTime = CAR.repairTime;
  const repairing = c.repairTime > 0;
  if (repairing) {
    c.repairTime -= dt;
    c.boostTime = 0;
    if (c.repairTime <= 0) {
      fix(c);
      ev.repaired = true;
    }
  } else if (c.health < CAR.burning && c.shieldTime <= 0) c.health -= (c.health < 0.12 ? 0.03 : 0.014) * dt;
  if (c.health <= 0) {
    c.health = 0;
    c.respawnTime = CAR.wreckTime;
    c.vx = c.vy = c.vz = 0;
    c.driftDir = 0;
    ev.wrecked = true;
    return ev;
  }
  const worn = 1 - c.health;
  const spec = specOf(c.model);

  let maxSpeed = CAR.maxSpeed * spec.top * speedScale * (1 - 0.3 * worn);
  if (c.offroad && !boosting) maxSpeed *= spec.offroad;
  if (boosting) maxSpeed *= CAR.boostSpeed * c.boostPower;
  if (repairing) maxSpeed = CAR.maxSpeed * CAR.repairSpeed;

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
      vf += CAR.accel * spec.accel * (1 - 0.35 * worn) * throttle * (0.35 + 0.65 * taper) * dt;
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
      c.hopTime = 0.3;
      // Weight transfer: the tail steps out as the tyres let go.
      c.yawRate -= c.driftDir * 0.9;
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
    const rate = (CAR.steerRate + (CAR.steerRateTop - CAR.steerRate) * clamp(Math.abs(vf) / CAR.maxSpeed, 0, 1)) * spec.handling;
    let targetYawRate: number;
    if (c.driftDir !== 0) {
      const amount = 0.55 + 0.45 * (1 + steer * c.driftDir); // 0.55 .. 1.45
      targetYawRate = -c.driftDir * rate * amount * 0.95;
    } else {
      targetYawRate = -steer * rate * lowSpeedFactor * Math.sign(vf || 1);
    }
    // Bent steering pulls towards the crumpled side.
    targetYawRate += (c.hurtL - c.hurtR) * 0.14 * lowSpeedFactor;
    if (spinning) targetYawRate = 9;
    // After a hard hit the wheel is ripped out of your hands for a moment.
    const control = c.stun > 0 ? 0.3 : 1;
    if (c.stun > 0) targetYawRate *= 0.5;
    c.yawRate = approach(c.yawRate, targetYawRate, (spinning ? 40 : 12 * control) * dt);

    // --- lateral grip (low while drifting or on oil)
    let grip = CAR.grip + (CAR.driftGrip - CAR.grip) * c.slide;
    grip *= spec.handling;
    if (c.stun > 0) grip *= 0.35;
    if (c.slipTime > 0) grip *= 0.15;
    if (c.offroad) grip *= 0.8;
    const k = 1 - Math.exp(-grip * dt);
    if (Math.abs(vf) > 3 && !spinning) {
      // Arcade grip: redirect sideways motion along the heading, keeping most
      // of the speed (a little is scrubbed off by the tyres).
      // Only sliding costs speed: rolling straight must reach the top speed.
      const speed2 = vf * vf + vl * vl, scrub = 0.04 * k * Math.min(1, Math.abs(vl) / 4);
      vl *= 1 - k;
      vf = Math.sign(vf) * Math.sqrt(Math.max(0, speed2 - vl * vl)) * (1 - scrub);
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
      const side = Math.sign(hit.lateral) || 1;
      const rx = -p.tz[hit.i];
      const rz = p.tx[hit.i];
      // The corner of the car that sticks out furthest touches first.
      const fs = Math.sin(c.yaw);
      const fc = Math.cos(c.yaw);
      const alongN = (fs * rx + fc * rz) * side;
      const acrossN = (-fc * rx + fs * rz) * side;
      const reach = Math.abs(alongN) * CAR.halfLength + Math.abs(acrossN) * CAR.halfWidth;
      const over = Math.abs(hit.lateral) + reach - (hit.halfWidth + 0.1);
      if (over > 0) {
        nx -= rx * over * side;
        nz -= rz * over * side;
        c.x = nx;
        c.z = nz;
        // Nearly parallel: the whole flank touches, so don't lever the car round.
        const flat = Math.min(1, Math.abs(alongN) / 0.12);
        const l = Math.sign(alongN) * CAR.halfLength * flat;
        const w = Math.sign(acrossN) * CAR.halfWidth;
        const px = nx + fs * l - fc * w;
        const pz = nz + fc * l + fs * w;
        const v = strike(c, px, pz, -rx * side, -rz * side, 0.22, 0.28);
        if (v > 2.5) ev.hit = { v, x: px, y: c.y + 0.5, z: pz };
      }
    }
  }

  // --- scenery collisions (trees, rocks, lamps, houses…)
  for (const s of track.collidersNear(nx, nz)) {
    const box = FOOTPRINT[s.kind];
    const reach = box ? Math.hypot(box[0], box[1]) * s.scale : s.r;
    if ((nx - s.x) ** 2 + (nz - s.z) ** 2 > (reach + 4) ** 2 || Math.abs(c.y - s.y) > 6 * s.scale) continue;
    const fs = Math.sin(c.yaw);
    const fc = Math.cos(c.yaw);
    for (const l of [CAR.probe, -CAR.probe]) {
      const dx = nx + fs * l - s.x;
      const dz = nz + fc * l - s.z;
      const over = box ? wallOverlap(dx, dz, s.rot, box[0] * s.scale, box[1] * s.scale) : postOverlap(dx, dz, s.r);
      if (over <= 0) continue;
      nx += N.x * over;
      nz += N.z * over;
      c.x = nx;
      c.z = nz;
      const px = nx + fs * l - N.x * CAR.probeRadius;
      const pz = nz + fc * l - N.z * CAR.probeRadius;
      const v = strike(c, px, pz, N.x, N.z, 0.25, 0.3);
      if (v > 2.5 && v > (ev.hit?.v ?? 0)) ev.hit = { v, x: px, y: c.y + 0.6, z: pz };
    }
  }

  // --- ramps are solid from the sides and from behind
  if (track.ramps.length) {
    const g = groundAt(track, c, nx, nz, hit);
    if (g.found && hit.path === 0) for (const r of track.ramps) {
      const past = hit.along - r.start, off = hit.lateral - r.lat;
      if (past < 0 || past > r.length + 1.6 || Math.abs(off) > r.half + 0.9) continue;
      if (hit.y + track.rampHeight(r, hit.along, hit.lateral) < c.y + 0.5) continue;
      const side = Math.sign(off) || 1, overSide = r.half + 0.9 - Math.abs(off), overBack = r.length + 1.6 - past;
      const tx = track.main.tx[hit.i], tz = track.main.tz[hit.i], back = overBack < overSide;
      const ox = back ? tx : -tz * side, oz = back ? tz : tx * side, over = back ? overBack : overSide;
      nx += ox * over;
      nz += oz * over;
      c.x = nx;
      c.z = nz;
      const px = nx - ox * CAR.probeRadius, pz = nz - oz * CAR.probeRadius;
      const v = strike(c, px, pz, ox, oz, 0.2, 0.25);
      if (v > 2.5 && v > (ev.hit?.v ?? 0)) ev.hit = { v, x: px, y: c.y + 0.6, z: pz };
    }
  }

  c.x = nx;
  c.z = nz;
  if (ev.hit) {
    damageCar(c, ev.hit.x, ev.hit.z, ev.hit.v);
    // A really big one throws the car off its wheels.
    if (ev.hit.v > 20 && c.grounded) {
      c.grounded = false;
      c.airTime = 0;
      c.vy = Math.min(5, (ev.hit.v - 14) * 0.2);
    }
  }

  // --- vertical: follow the ground, fly off ramps
  const g2 = groundAt(track, c, c.x, c.z, hit);
  const groundY = g2.y;
  const wasGrounded = c.grounded;
  const deck = g2.onRoad ? track.rampAt(hit) : null;
  if (deck && c.grounded) c.stunt = -1 - track.ramps.indexOf(deck); // on a ramp: remember which
  else if (c.grounded && c.stunt < 0 && groundY >= c.y - CAR.snap) c.stunt = 0; // rolled off its foot
  if (c.grounded) {
    const slopeV = (groundY - c.lastGroundY) / dt;
    // Over a crest the car is only pulled down as fast as it can fall. The
    // suspension reaches for the road a little; beyond that it takes off.
    const free = c.y + (c.vy - CAR.gravity * dt) * dt;
    if (groundY >= free) {
      c.y = groundY;
      // The road's edge is a kerb, not a ramp: bumping up it must not launch the car.
      c.vy = Math.min(slopeV, Math.max(0, c.vy) + 90 * dt);
      if (c.offroad || !g2.onRoad) c.vy = Math.min(c.vy, 1.5);
    } else if (free - groundY < CAR.snap) {
      c.y = free;
      c.vy -= CAR.gravity * dt;
    } else {
      // Ground dropped away faster than we can follow: airborne.
      c.grounded = false;
      c.airTime = 0;
      if (c.stunt < 0) {
        const r = track.ramps[-1 - c.stunt];
        c.stunt = c.vy > 5 ? 1 : 0;
        if (c.stunt && (r.roll || Math.abs(steer) > 0.6)) {
          // A twisted ramp always tips the car towards its sunken side.
          c.stunt = (r.roll ? r.lat >= 0 : steer < 0) ? 2 : 3;
          // Finish the roll just before the wheels touch down.
          c.rollTime = 0.88 * (c.vy + Math.sqrt(c.vy * c.vy + 2 * CAR.gravity * Math.max(0.5, c.y - groundY))) / CAR.gravity;
        }
      }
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
      if (c.stunt > 0) {
        if (c.airTime > 0.5 && c.repairTime <= 0) {
          ev.stunt = { air: c.airTime, roll: c.stunt > 1 };
          c.boostTime = Math.max(c.boostTime, c.stunt > 1 ? 1.2 : 0.6);
          c.boostPower = 1;
        }
        c.stunt = 0;
      }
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
  c.slide = 0;
  c.stun = 0;
  c.stunt = 0;
  if (c.health <= 0) fix(c); // a new car after an explosion; otherwise the damage stays
  c.repairTime = 0;
  c.shieldTime = Math.max(c.shieldTime, 1.5); // brief protection after respawn
}
