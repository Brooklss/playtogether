/**
 * Hero movement: a cylinder that runs, jumps, double-jumps, dashes and rides
 * moving platforms. Rook can ground-pound; Wren can glide and ride vents.
 * Each player simulates their own hero (instant controls); the host decides
 * what that does to the world.
 */
import { BOSS_ARM, BOSS_H, BOSS_R, type BodyRT, type World } from './world';
import type { HeroId, Vec3 } from './types';

export interface HeroSpec {
  name: string;
  radius: number;
  height: number;
  speed: number;
  gravity: number;
  jump: number;
  airJump: number;
}

export const SPECS: Record<HeroId, HeroSpec> = {
  0: { name: 'Rook', radius: 0.5, height: 1.8, speed: 7.2, gravity: 32, jump: 11.4, airJump: 9.4 },
  1: { name: 'Wren', radius: 0.4, height: 1.55, speed: 8, gravity: 30, jump: 11.4, airJump: 9.8 },
};

export interface HeroInput {
  /** Wanted direction in world space (length 0..1). */
  mx: number;
  mz: number;
  jump: boolean;
  jumpPressed: boolean;
  dashPressed: boolean;
  abilityPressed: boolean;
}

export const NO_INPUT: HeroInput = { mx: 0, mz: 0, jump: false, jumpPressed: false, dashPressed: false, abilityPressed: false };

export type HeroEvent =
  | { type: 'jump' | 'airjump' | 'dash' | 'land' | 'glide' | 'death' | 'respawn' | 'bounce' | 'poundStart' }
  | { type: 'pound'; x: number; y: number; z: number; ground: number }
  | { type: 'freeze'; x: number; y: number; z: number }
  | { type: 'lever'; id: string };

const ACCEL_GROUND = 70;
const ACCEL_AIR = 28;
const COYOTE = 0.11;
const BUFFER = 0.13;
const DASH_SPEED = 15;
const DASH_TIME = 0.17;
const GLIDE_FALL = 2.1;
const POUND_SPEED = 30;

export class Hero {
  readonly spec: HeroSpec;
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  /** Facing (radians, 0 = looking towards -z). */
  yaw = 0;
  grounded = false;
  ground: BodyRT | null = null;
  airJumps = 1;
  canDash = true;
  dashT = 0;
  gliding = false;
  pounding = 0; // >0 while pounding (time)
  stun = 0;
  deadT = 0;
  coyote = 0;
  buffer = 0;
  /** Rising from a bounce/launch: don't cut the jump short. */
  boosted = false;
  /** Keep the hero on this z plane (2D sections). */
  plane: number | null = null;
  freezeCd = 0;
  /** Animation helpers (also synced). */
  landT = 0;
  events: HeroEvent[] = [];

  constructor(readonly id: HeroId) {
    this.spec = SPECS[id];
  }

  get alive() {
    return this.deadT <= 0;
  }

  place(p: Vec3, yaw: number) {
    [this.x, this.y, this.z] = p;
    this.vx = this.vy = this.vz = 0;
    this.yaw = yaw;
    this.grounded = false;
    this.ground = null;
    this.pounding = 0;
    this.gliding = false;
    this.dashT = 0;
  }

  kill() {
    if (this.deadT > 0) return;
    this.deadT = 1.3;
    this.events.push({ type: 'death' });
  }

  knock(fromX: number, fromZ: number, power = 11) {
    if (this.stun > 0 || this.deadT > 0) return;
    const dx = this.x - fromX, dz = this.z - fromZ;
    const d = Math.hypot(dx, dz) || 1;
    this.vx = (dx / d) * power;
    this.vz = (dz / d) * power;
    this.vy = 9;
    this.stun = 0.45;
    this.grounded = false;
    this.ground = null;
    this.boosted = true;
    this.pounding = 0;
    this.events.push({ type: 'bounce' });
  }

  launch(power: number) {
    this.vy = power;
    this.grounded = false;
    this.ground = null;
    this.boosted = true;
    this.airJumps = 1;
    this.canDash = true;
    this.events.push({ type: 'bounce' });
  }

  /** One fixed step. `respawn` gives this hero's checkpoint spot. */
  step(dt: number, inp: HeroInput, world: World, respawn: () => { p: Vec3; yaw: number }) {
    const s = this.spec;
    this.landT = Math.max(0, this.landT - dt);
    this.freezeCd = Math.max(0, this.freezeCd - dt);
    if (this.deadT > 0) {
      this.deadT -= dt;
      if (this.deadT <= 0) {
        const r = respawn();
        this.place(r.p, r.yaw);
        this.events.push({ type: 'respawn' });
      }
      return;
    }

    // Ride whatever we stand on.
    if (this.ground && this.ground.moving) this.carry(this.ground);

    // Interact / ability.
    if (inp.abilityPressed) {
      const lever = world.level.levers.find((l) => Math.hypot(l.pos[0] - this.x, l.pos[2] - this.z) < 1.9 && Math.abs(l.pos[1] - this.y) < 1.3);
      if (lever) {
        this.events.push({ type: 'lever', id: lever.id });
      } else if (this.id === 1) {
        if (this.freezeCd <= 0) {
          this.freezeCd = 0.9;
          this.events.push({ type: 'freeze', x: this.x, y: this.y + 0.8, z: this.z });
        }
      } else if (!this.grounded && !this.pounding && this.stun <= 0) {
        this.pounding = 0.0001;
        this.dashT = 0;
        this.vx = this.vz = 0;
        this.vy = 3;
        this.events.push({ type: 'poundStart' });
      }
    }

    // Steering.
    let mx = inp.mx, mz = inp.mz;
    if (this.plane !== null) mz = 0;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    if (len > 0.1 && this.pounding <= 0) this.yaw = turnTo(this.yaw, Math.atan2(-mx, -mz), dt * (this.grounded ? 14 : 8));
    if (this.stun > 0) {
      this.stun -= dt;
    } else if (this.pounding <= 0 && this.dashT <= 0) {
      const speed = s.speed * (this.gliding ? 1.12 : 1);
      const ax = mx * speed - this.vx, az = mz * speed - this.vz;
      const a = (this.grounded ? ACCEL_GROUND : ACCEL_AIR) * dt;
      const al = Math.hypot(ax, az);
      const f = al > a ? a / al : 1;
      this.vx += ax * f;
      this.vz += az * f;
    }

    // Jumping.
    if (inp.jumpPressed) this.buffer = BUFFER;
    else this.buffer = Math.max(0, this.buffer - dt);
    this.coyote = this.grounded ? COYOTE : Math.max(0, this.coyote - dt);
    if (this.buffer > 0 && this.stun <= 0 && this.pounding <= 0) {
      if (this.grounded || this.coyote > 0) {
        this.vy = s.jump;
        this.leaveGround();
        this.buffer = 0;
        this.coyote = 0;
        this.boosted = false;
        this.events.push({ type: 'jump' });
      } else if (this.airJumps > 0) {
        this.vy = s.airJump;
        this.airJumps--;
        this.buffer = 0;
        this.boosted = false;
        this.dashT = 0;
        this.events.push({ type: 'airjump' });
      }
    }

    // Dash (once per air time).
    if (inp.dashPressed && this.canDash && this.pounding <= 0 && this.stun <= 0) {
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      this.vx = fx * DASH_SPEED;
      this.vz = fz * DASH_SPEED;
      this.vy = Math.max(this.vy, 0.5);
      this.dashT = DASH_TIME;
      if (!this.grounded) this.canDash = false;
      this.events.push({ type: 'dash' });
    }

    // Rising wind?
    let inVent = false;
    for (const v of world.level.vents) {
      if (world.test(v.when) && Math.abs(this.x - v.pos[0]) < v.size[0] / 2 && Math.abs(this.z - v.pos[2]) < v.size[1] / 2 && this.y > v.pos[1] - 0.5 && this.y < v.pos[1] + v.height) inVent = true;
    }

    // Gravity, glide, pound.
    const wasGlide = this.gliding;
    this.gliding = this.id === 1 && !this.grounded && inp.jump && this.pounding <= 0 && this.dashT <= 0 && this.stun <= 0
      && (inVent ? this.vy < 9.5 : this.vy < 0.5 && (this.airJumps === 0 || this.vy < -1 || wasGlide));
    if (this.gliding && !wasGlide) this.events.push({ type: 'glide' });
    if (this.pounding > 0) {
      this.pounding += dt;
      this.vy = this.pounding < 0.16 ? Math.max(0, this.vy - 40 * dt) : -POUND_SPEED;
    } else if (this.dashT > 0) {
      this.dashT -= dt;
      this.vy = Math.max(this.vy - s.gravity * 0.15 * dt, -1);
      if (this.dashT <= 0) {
        this.vx *= 0.55;
        this.vz *= 0.55;
      }
    } else {
      let g = s.gravity;
      if (this.vy > 0 && !inp.jump && !this.boosted) g *= 2.2; // short hop when jump is let go
      if (this.vy < 0) g *= 1.15;
      this.vy -= g * dt;
      if (this.gliding) this.vy = Math.max(this.vy, -GLIDE_FALL);
      this.vy = Math.max(this.vy, -32);
    }
    if (this.vy <= 0) this.boosted = false;

    // Vents: a gliding Wren rides the wind up; anyone else just falls slower.
    if (inVent) {
      if (this.gliding) this.vy = Math.min(9, this.vy + 60 * dt);
      else if (this.vy < 0) this.vy = Math.max(this.vy, -4);
    }

    // Move and collide.
    const prevFeet = this.y;
    const prevHead = this.y + s.height;
    const wasGrounded = this.grounded;
    this.y += this.vy * dt;
    this.grounded = false;
    const groundBefore = this.ground;
    this.ground = null;
    this.collideVertical(world, prevFeet, prevHead);
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    if (this.plane !== null) {
      this.z += (this.plane - this.z) * Math.min(1, dt * 12);
      this.vz = 0;
    }
    for (let i = 0; i < 2; i++) this.collideSides(world);
    // Stick to the ground when walking down steps or onto a platform going down.
    if (!this.grounded && wasGrounded && this.vy <= 0 && groundBefore) {
      const snap = this.findGround(world, this.y, 0.35);
      if (snap) {
        this.y = snap.top;
        this.vy = 0;
        this.grounded = true;
        this.ground = snap;
      }
    }
    if (this.grounded && !wasGrounded) this.landed();

    // Boss arm and shell.
    this.bossTouch(world);

    // Hazards and falling out of the world.
    for (const b of world.bodies) {
      if (!b.def.hazard || !b.solid) continue;
      if (this.touches(b, 0.08)) {
        if (b.def.hazard === 'kill') this.kill();
        else this.knock(b.x, b.z);
      }
    }
    if (this.y < world.level.killY) this.kill();
  }

  private leaveGround() {
    this.grounded = false;
    this.ground = null;
  }

  private landed() {
    const g = this.ground;
    this.airJumps = 1;
    this.canDash = true;
    this.gliding = false;
    if (this.pounding > 0) {
      this.pounding = 0;
      this.landT = 0.35;
      this.events.push({ type: 'pound', x: this.x, y: this.y, z: this.z, ground: g ? g.index : -1 });
      // Let the floor break under us before bouncing.
      if (g?.def.crack) this.vy = 0;
    } else {
      this.landT = 0.18;
      this.events.push({ type: 'land' });
    }
    if (g?.def.bounce) {
      this.launch(g.def.bounce);
    }
  }

  /** Move with a platform (translation and turning). */
  private carry(b: BodyRT) {
    const c0 = Math.cos(b.pyaw), s0 = Math.sin(b.pyaw);
    const dx = this.x - b.px, dz = this.z - b.pz;
    // Local position on the platform before it moved.
    const lx = c0 * dx - s0 * dz;
    const lz = s0 * dx + c0 * dz;
    const c1 = Math.cos(b.yaw), s1 = Math.sin(b.yaw);
    this.x = b.x + c1 * lx + s1 * lz;
    this.z = b.z - s1 * lx + c1 * lz;
    this.y += b.y - b.py;
    this.yaw += b.yaw - b.pyaw;
  }

  /** Does the hero's xz circle overlap the body's footprint? */
  overlapXZ(b: BodyRT, r: number) {
    if (b.def.shape === 'cyl') return Math.hypot(this.x - b.x, this.z - b.z) < b.radius + r;
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    const dx = this.x - b.x, dz = this.z - b.z;
    const lx = c * dx - s * dz, lz = s * dx + c * dz;
    const qx = Math.max(-b.half[0], Math.min(b.half[0], lx));
    const qz = Math.max(-b.half[2], Math.min(b.half[2], lz));
    return (lx - qx) ** 2 + (lz - qz) ** 2 < r * r;
  }

  touches(b: BodyRT, pad: number) {
    return this.y < b.top + pad && this.y + this.spec.height > b.bottom - pad && this.overlapXZ(b, this.spec.radius + pad);
  }

  private findGround(world: World, feet: number, reach: number): BodyRT | null {
    let best: BodyRT | null = null;
    for (const b of world.bodies) {
      if (!b.solid || b.def.hazard) continue;
      const top = b.top;
      if (top <= feet + 0.05 && top >= feet - reach && this.overlapXZ(b, this.spec.radius * 0.8)) {
        if (!best || top > best.top) best = b;
      }
    }
    return best;
  }

  private collideVertical(world: World, prevFeet: number, prevHead: number) {
    const r = this.spec.radius * 0.8;
    for (const b of world.bodies) {
      if (!b.solid || b.def.hazard === 'kill') continue;
      if (!this.overlapXZ(b, r)) continue;
      const top = b.top, bottom = b.bottom;
      const lift = Math.max(0, b.y - b.py);
      if (this.vy <= 0.01 + lift * 60 && prevFeet >= top - 0.3 - lift && this.y < top) {
        this.y = top;
        this.vy = Math.max(0, this.vy);
        this.grounded = true;
        this.ground = b;
      } else if (this.vy > 0 && prevHead <= bottom + 0.1 && this.y + this.spec.height > bottom) {
        this.y = bottom - this.spec.height;
        this.vy = 0;
      }
    }
  }

  private collideSides(world: World) {
    const r = this.spec.radius;
    const h = this.spec.height;
    for (const b of world.bodies) {
      if (!b.solid || b.def.hazard === 'kill') continue;
      const top = b.top;
      if (!(this.y < top - 0.02 && this.y + h > b.bottom + 0.05)) continue;
      // Small ledge: step up onto it.
      if (top - this.y < 0.32 && this.grounded && this.overlapXZ(b, r * 0.9)) {
        this.y = top;
        this.ground = b;
        continue;
      }
      if (b.def.shape === 'cyl') {
        const dx = this.x - b.x, dz = this.z - b.z;
        const d = Math.hypot(dx, dz);
        const min = b.radius + r;
        if (d < min) {
          const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
          this.x = b.x + nx * min;
          this.z = b.z + nz * min;
          const vn = this.vx * nx + this.vz * nz;
          if (vn < 0) { this.vx -= vn * nx; this.vz -= vn * nz; }
        }
        continue;
      }
      const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
      const dx = this.x - b.x, dz = this.z - b.z;
      const lx = c * dx - s * dz, lz = s * dx + c * dz;
      const hx = b.half[0], hz = b.half[2];
      const qx = Math.max(-hx, Math.min(hx, lx));
      const qz = Math.max(-hz, Math.min(hz, lz));
      let px = lx - qx, pz = lz - qz;
      const d2 = px * px + pz * pz;
      if (d2 >= r * r) continue;
      let nlx: number, nlz: number, push: number;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        nlx = px / d; nlz = pz / d; push = r - d;
      } else {
        // Centre inside the box: leave by the nearest side.
        const ex = hx - Math.abs(lx), ez = hz - Math.abs(lz);
        if (ex < ez) { nlx = Math.sign(lx) || 1; nlz = 0; push = ex + r; }
        else { nlx = 0; nlz = Math.sign(lz) || 1; push = ez + r; }
      }
      px = nlx; pz = nlz;
      // Back to world space.
      const nx = c * px + s * pz;
      const nz = -s * px + c * pz;
      this.x += nx * push;
      this.z += nz * push;
      const vn = this.vx * nx + this.vz * nz;
      if (vn < 0) { this.vx -= vn * nx; this.vz -= vn * nz; }
    }
  }

  private bossTouch(world: World) {
    const b = world.boss;
    if (!b || !b.started || b.phase === 'down') return;
    const dx = this.x - b.x, dz = this.z - b.z;
    const d = Math.hypot(dx, dz);
    const frozen = b.frozen > 0;
    // Shell: solid cylinder; its top is electric unless frozen.
    if (d < BOSS_R + this.spec.radius && this.y < b.y + BOSS_H && this.y + this.spec.height > b.y) {
      if (this.y > b.y + BOSS_H - 0.35 && this.vy <= 0) {
        this.y = b.y + BOSS_H;
        this.vy = 0;
        if (!this.grounded) this.landedOnBoss(world, frozen);
        this.grounded = true;
      } else {
        const n = d || 1;
        this.x = b.x + (dx / n) * (BOSS_R + this.spec.radius);
        this.z = b.z + (dz / n) * (BOSS_R + this.spec.radius);
      }
    }
    if (!frozen && this.grounded && d < BOSS_R + 0.2 && Math.abs(this.y - (b.y + BOSS_H)) < 0.1) this.knock(b.x, b.z, 13);
    // Sweeping arm: a bar from the shell outwards at knee height.
    if (!frozen) {
      const ax = Math.sin(b.angle), az = Math.cos(b.angle);
      const along = dx * ax + dz * az;
      const side = Math.abs(dx * az - dz * ax);
      if (along > BOSS_R - 0.5 && along < BOSS_ARM && side < 0.7 + this.spec.radius && this.y < b.y + 1.3) this.knock(b.x, b.z, 12);
    }
    // Shockwave ring: jump over it.
    if (b.wave > 0 && Math.abs(d - b.wave) < 0.8 && this.y < b.y + 0.7) this.knock(b.x, b.z, 10);
  }

  private landedOnBoss(_world: World, _frozen: boolean) {
    this.airJumps = 1;
    this.canDash = true;
    if (this.pounding > 0) {
      this.pounding = 0;
      this.landT = 0.35;
      this.events.push({ type: 'pound', x: this.x, y: this.y, z: this.z, ground: -1 });
    }
  }
}

function turnTo(a: number, b: number, k: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}
