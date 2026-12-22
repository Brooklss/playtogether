/**
 * AI drivers. Bots follow the racing line a little ahead of themselves, slow
 * down for tight corners, drift through long bends for mini-turbos and use
 * items with simple rules. Runs on the host only.
 */
import { POWERUPS } from '../config/powerups';
import { CAR, forwardSpeed, type CarInput } from './car';
import { clamp, wrapAngle } from './math';
import type { RaceSim, Slot } from './race';

export interface BotState {
  /** Preferred lateral offset on the road (varies slowly). */
  line: number;
  lineTimer: number;
  itemTimer: number;
  stuckTime: number;
  reverseTime: number;
  drifting: boolean;
}

export function newBotState(seed: number): BotState {
  return { line: ((seed % 7) / 7 - 0.5) * 0.6, lineTimer: 0, itemTimer: 1 + (seed % 5), stuckTime: 0, reverseTime: 0, drifting: false };
}

export function botInput(sim: RaceSim, s: Slot, dt: number, skill: number): CarInput {
  const b = s.bot;
  const c = s.car;
  const track = sim.track;
  const input: CarInput = { throttle: 1, brake: 0, steer: 0, drift: false, useItem: false, respawn: false };
  const speed = forwardSpeed(c);
  const half = track.main.width / 2;

  // Wander the preferred line a bit so bots don't drive in single file.
  b.lineTimer -= dt;
  if (b.lineTimer <= 0) {
    b.lineTimer = 2 + sim.rand() * 4;
    b.line = (sim.rand() - 0.5) * 0.9;
  }

  const look = 9 + Math.max(0, speed) * 0.5;
  const pt = track.pointAt(c.along + look);
  // Hug the inside of upcoming corners a little.
  const curveAhead = track.curvature(track.pointAt(c.along + look * 1.5).i, 12);
  const lineOffset = clamp(b.line - curveAhead * 60, -0.8, 0.8) * half * 0.8;
  const tx = pt.x - pt.tz * lineOffset;
  const tz = pt.z + pt.tx * lineOffset;
  const want = Math.atan2(tx - c.x, tz - c.z);
  const angle = wrapAngle(want - c.yaw);
  input.steer = clamp(-angle * 2.6, -1, 1);

  // Corner speed: v² = a / curvature, using the sharpest bend ahead.
  let maxCurv = 0;
  for (let d = 10; d <= 60 + speed; d += 10) maxCurv = Math.max(maxCurv, Math.abs(track.curvature(track.pointAt(c.along + d).i, 8)));
  const cornerSpeed = Math.sqrt((20 + skill * 14) / Math.max(maxCurv, 1e-4));
  if (speed > cornerSpeed * 1.08 && c.boostTime <= 0) {
    input.throttle = 0;
    input.brake = clamp((speed - cornerSpeed) / 10, 0.2, 1);
  } else if (speed > cornerSpeed) {
    input.throttle = 0.3;
  }

  // Drift through long bends when skilled enough.
  const bend = Math.abs(curveAhead);
  if (skill > 0.35 && speed > 20 && bend > 0.012 && Math.abs(angle) > 0.12) b.drifting = true;
  if (b.drifting && (bend < 0.006 || Math.abs(angle) < 0.04 || speed < 14 || c.driftLevel >= (skill > 0.7 ? 2 : 1) && bend < 0.01)) b.drifting = false;
  input.drift = b.drifting;
  if (b.drifting && c.driftDir === 0) input.steer = Math.sign(input.steer || -angle) * Math.max(0.5, Math.abs(input.steer));

  // Unstick: reverse briefly, then respawn if still stuck.
  if (sim.phase === 'racing' && speed < 2 && c.spinTime <= 0 && c.respawnTime <= 0) b.stuckTime += dt;
  else b.stuckTime = Math.max(0, b.stuckTime - dt * 2);
  if (b.stuckTime > 1.5 && b.reverseTime <= 0) b.reverseTime = 1.0;
  if (b.reverseTime > 0) {
    b.reverseTime -= dt;
    input.throttle = 0;
    input.brake = 1;
    input.steer = -input.steer;
    if (b.stuckTime > 4) {
      input.respawn = true;
      b.stuckTime = 0;
    }
  }

  // Patch the car up on a straight before it catches fire.
  input.repair = c.repairTime <= 0 && (c.health < CAR.burning || (c.health < 0.5 && bend < 0.004));

  // Items.
  if (s.item >= 0 && s.itemRoll <= 0) {
    b.itemTimer -= dt;
    if (b.itemTimer <= 0) {
      const kind = POWERUPS[s.item].kind;
      const ahead = sim.slotAtPosition(s.position - 1);
      const behind = sim.slotAtPosition(s.position + 1);
      const dist = (o: Slot | undefined) => (o ? Math.hypot(o.car.x - c.x, o.car.z - c.z) : Infinity);
      let use = false;
      switch (kind) {
        case 'boost':
        case 'surge':
          use = bend < 0.01 && speed > CAR.maxSpeed * 0.45;
          break;
        case 'missile':
          use = dist(ahead) < 150 || s.position === 1;
          break;
        case 'trap':
          use = dist(behind) < 40 || sim.rand() < 0.01;
          break;
        case 'shockwave':
          use = sim.slots.some((o) => o !== s && Math.hypot(o.car.x - c.x, o.car.z - c.z) < 20);
          break;
        case 'shield':
          use = sim.entities.some((e) => e.kind === 'missile' && e.target === s.index) || sim.rand() < 0.005;
          break;
      }
      if (use) {
        input.useItem = true;
        b.itemTimer = 0.6 + sim.rand() * 2;
      }
    }
  }
  return input;
}
