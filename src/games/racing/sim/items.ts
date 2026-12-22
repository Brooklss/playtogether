/**
 * Power-up behaviours. Runs on the host only (clients just display the
 * resulting state), so item use can't be faked by a client.
 */
import { POWERUPS, type PowerupKind } from '../config/powerups';
import { CAR, damageCar } from './car';
import type { RaceSim, Slot } from './race';
import { clamp, wrapAngle } from './math';

export type EntityKind = 'missile' | 'trap';
export const ENTITY_KINDS: EntityKind[] = ['missile', 'trap'];

export interface Entity {
  id: number;
  kind: EntityKind;
  /** Index into POWERUPS. */
  def: number;
  owner: number;
  target: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  life: number;
  age: number;
  /** Distance along the main loop (missiles follow the track). */
  along: number;
}

type UseHandler = (sim: RaceSim, s: Slot, p: Record<string, number>, def: number) => void;

/** One handler per kind. Add new behaviours here. */
const USE: Record<PowerupKind, UseHandler> = {
  boost(sim, s, p) {
    s.car.boostTime = Math.max(s.car.boostTime, p.duration);
    s.car.boostPower = p.power;
    sim.emit('boost', s.index, s.car);
  },
  surge(sim, s, p) {
    s.car.boostTime = Math.max(s.car.boostTime, p.duration);
    s.car.boostPower = p.power;
    s.car.shieldTime = Math.max(s.car.shieldTime, p.duration);
    s.car.spinTime = 0;
    sim.emit('surge', s.index, s.car);
  },
  shield(sim, s, p) {
    s.car.shieldTime = Math.max(s.car.shieldTime, p.duration);
    sim.emit('shield', s.index, s.car);
  },
  missile(sim, s, _p, def) {
    const c = s.car;
    const ahead = sim.slotAtPosition(s.position - 1);
    sim.spawn({
      kind: 'missile', def, owner: s.index, target: ahead ? ahead.index : -1,
      x: c.x + Math.sin(c.yaw) * 3, y: c.y + 1, z: c.z + Math.cos(c.yaw) * 3, yaw: c.yaw,
      life: POWERUPS[def].params.life, along: c.along,
    });
    sim.emit('missile', s.index, c);
  },
  trap(sim, s, p, def) {
    const c = s.car;
    sim.spawn({
      kind: 'trap', def, owner: s.index, target: -1,
      x: c.x - Math.sin(c.yaw) * 4, y: c.y + 0.05, z: c.z - Math.cos(c.yaw) * 4, yaw: c.yaw,
      life: p.life, along: c.along,
    });
    sim.emit('drop', s.index, c);
  },
  shockwave(sim, s, p) {
    const c = s.car;
    sim.emit('shockwave', s.index, c);
    for (const o of sim.slots) {
      if (o === s || o.car.respawnTime > 0) continue;
      const d = Math.hypot(o.car.x - c.x, o.car.z - c.z);
      if (d < p.radius) hitCar(sim, o, p.spin, s.index);
    }
  },
};

export function useItem(sim: RaceSim, s: Slot) {
  if (s.item < 0 || s.itemRoll > 0 || s.car.respawnTime > 0) return;
  const def = POWERUPS[s.item];
  USE[def.kind](sim, s, def.params, s.item);
  s.itemUses--;
  if (s.itemUses <= 0) {
    s.item = -1;
    s.itemUses = 0;
  }
}

/** Spin a car out (or pop its shield). */
export function hitCar(sim: RaceSim, s: Slot, spin: number, by: number) {
  const c = s.car;
  if (c.shieldTime > 0) {
    c.shieldTime = 0;
    sim.emit('blocked', s.index, c, by);
    return;
  }
  damageCar(c, c.x - Math.sin(c.yaw), c.z - Math.cos(c.yaw), 20);
  c.spinTime = Math.max(c.spinTime, spin);
  c.boostTime = 0;
  c.driftDir = 0;
  c.driftLevel = 0;
  c.vx *= 0.5;
  c.vz *= 0.5;
  c.vy = Math.max(c.vy, 5);
  c.grounded = false;
  sim.emit('hit', s.index, c, by);
}

export function updateEntities(sim: RaceSim, dt: number) {
  const track = sim.track;
  for (const e of sim.entities) {
    e.age += dt;
    e.life -= dt;
    const def = POWERUPS[e.def];
    const p = def.params;
    if (e.kind === 'missile') {
      // Steer toward the target when close, otherwise follow the road.
      const target = e.target >= 0 ? sim.slots[e.target] : null;
      let aimX: number;
      let aimZ: number;
      let aimY: number;
      const tc = target?.car;
      if (tc && Math.hypot(tc.x - e.x, tc.z - e.z) < 45) {
        aimX = tc.x; aimZ = tc.z; aimY = tc.y + 0.8;
      } else {
        const pt = track.pointAt(e.along + 25);
        const lat = tc ? clamp(tc.lateral, -4, 4) : 0;
        aimX = pt.x - pt.tz * lat; aimZ = pt.z + pt.tx * lat; aimY = pt.y + 1.2;
      }
      const want = Math.atan2(aimX - e.x, aimZ - e.z);
      const diff = wrapAngle(want - e.yaw);
      e.yaw = wrapAngle(e.yaw + clamp(diff, -p.turnRate * dt, p.turnRate * dt));
      e.x += Math.sin(e.yaw) * p.speed * dt;
      e.z += Math.cos(e.yaw) * p.speed * dt;
      e.y += (aimY - e.y) * Math.min(1, dt * 6);
      e.along += p.speed * dt * Math.max(0, Math.cos(diff));
      for (const s of sim.slots) {
        if (s.index === e.owner && e.age < 1) continue;
        const c = s.car;
        if (c.respawnTime > 0) continue;
        if ((c.x - e.x) ** 2 + (c.z - e.z) ** 2 + (c.y + 0.6 - e.y) ** 2 < (p.radius + CAR.probeRadius * 0.66) ** 2) {
          hitCar(sim, s, p.spin, e.owner);
          e.life = 0;
          break;
        }
      }
      if (e.life <= 0) sim.emit('explode', e.owner, e);
    } else if (e.kind === 'trap') {
      if (e.age < p.armDelay) continue;
      for (const s of sim.slots) {
        const c = s.car;
        if (c.respawnTime > 0 || !c.grounded) continue;
        if ((c.x - e.x) ** 2 + (c.z - e.z) ** 2 < (p.radius + CAR.probeRadius * 0.8) ** 2 && Math.abs(c.y - e.y) < 2) {
          if (c.shieldTime > 0) {
            c.shieldTime = 0;
            sim.emit('blocked', s.index, c, e.owner);
          } else {
            // Only slippery: the car slides round, but nothing gets broken.
            c.slipTime = Math.max(c.slipTime, 1.2);
            c.spinTime = Math.max(c.spinTime, p.spin);
            c.boostTime = 0;
            c.driftDir = 0;
            c.driftLevel = 0;
            c.vx *= 0.75;
            c.vz *= 0.75;
            sim.emit('slip', s.index, c, e.owner);
          }
          e.life = 0;
          break;
        }
      }
    }
  }
  sim.entities = sim.entities.filter((e) => e.life > 0);
}
