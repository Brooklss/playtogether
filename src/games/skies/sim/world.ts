/**
 * The world's moving parts and rules. Every peer runs `advance()` so moving
 * platforms are smooth everywhere; only the host runs `rules()` (switches,
 * checkpoints, shards, the boss) and shares the result in snapshots.
 */
import type { BodyDef, HeroId, LevelDef, Vec3 } from './types';

export const FREEZE_TIME = 6;
export const FREEZE_RADIUS = 11;

export class BodyRT {
  readonly half: Vec3;
  x: number; y: number; z: number; yaw: number;
  px: number; py: number; pz: number; pyaw: number;
  /** Motion clock (stops while frozen). */
  t = 0;
  frozen = 0;
  /** Online: seconds the motion clock still has to catch up (or give back), done smoothly. */
  slew = 0;
  /** Door progress 0..1. */
  k = 0;
  broken = false;
  solid = true;
  readonly moving: boolean;

  constructor(readonly def: BodyDef, readonly index: number) {
    this.half = [def.size[0] / 2, def.size[1] / 2, def.size[2] / 2];
    [this.x, this.y, this.z] = def.pos;
    this.yaw = def.yaw ?? 0;
    this.px = this.x; this.py = this.y; this.pz = this.z; this.pyaw = this.yaw;
    this.moving = !!(def.move || def.spin || def.door);
    this.solid = !def.ghost;
  }

  get radius() {
    return this.half[0];
  }
  get top() {
    return this.y + this.half[1];
  }
  get bottom() {
    return this.y - this.half[1];
  }
}

export interface HeroPose { id: HeroId; x: number; y: number; z: number; alive: boolean }

export type BossPhase = 'idle' | 'sweep' | 'slam' | 'hurt' | 'down';

export class BossRT {
  hp = 3;
  phase: BossPhase = 'idle';
  phaseT = 0;
  angle = 0;
  frozen = 0;
  /** Online: angle still to catch up, done smoothly. */
  slew = 0;
  /** Shockwave ring radius (0 = none). */
  wave = 0;
  started = false;
  constructor(readonly x: number, readonly y: number, readonly z: number, readonly arena: number) {}
  get armSpeed() {
    return [1.0, 1.0, 1.35, 1.7][this.hp] ?? 1;
  }
  /** Core (weak spot) on top of the shell. */
  get top() {
    return this.y + BOSS_H;
  }
}
export const BOSS_R = 3.2;
export const BOSS_H = 3.3;
export const BOSS_ARM = 15;

export interface WorldEvent {
  type: 'signal' | 'break' | 'shard' | 'checkpoint' | 'launch' | 'bossHit' | 'bossDown' | 'freeze' | 'slam';
  index?: number;
  hero?: HeroId;
  power?: number;
  x?: number; y?: number; z?: number;
}

export class World {
  readonly bodies: BodyRT[];
  readonly signalNames: string[];
  signals = new Map<string, boolean>();
  /** Doors that latched open. */
  latched = new Set<number>();
  /** Lever states. */
  levers = new Map<string, boolean>();
  /** Stomp-switch timers (seconds left; Infinity = stays on). */
  stompT = new Map<string, number>();
  shards: boolean[];
  checkpoint = 0;
  time = 0;
  boss: BossRT | null = null;
  finished = false;
  events: WorldEvent[] = [];
  readonly cracks: BodyRT[];
  readonly motion: BodyRT[];

  constructor(readonly level: LevelDef) {
    this.bodies = level.bodies.map((d, i) => new BodyRT(d, i));
    this.cracks = this.bodies.filter((b) => b.def.crack);
    this.motion = this.bodies.filter((b) => b.def.move || b.def.spin || b.def.blink);
    const names = new Set<string>();
    for (const p of level.plates) names.add(p.signal);
    for (const l of level.levers) names.add(l.signal);
    for (const s of level.stomps) names.add(s.signal);
    this.signalNames = [...names].sort();
    for (const n of this.signalNames) this.signals.set(n, false);
    this.shards = level.shards.map(() => false);
    if (level.boss) this.boss = new BossRT(level.boss.pos[0], level.boss.pos[1], level.boss.pos[2], level.boss.arena);
    this.advance(0);
  }

  /** Back to the start (keeps the same objects so views stay valid). */
  reset() {
    for (const b of this.bodies) {
      b.t = 0; b.frozen = 0; b.slew = 0; b.k = 0; b.broken = false;
    }
    for (const n of this.signalNames) this.signals.set(n, false);
    this.latched.clear();
    this.levers.clear();
    this.stompT.clear();
    this.shards.fill(false);
    this.checkpoint = 0;
    this.time = 0;
    this.finished = false;
    this.events = [];
    const lb = this.level.boss;
    if (lb) this.boss = new BossRT(lb.pos[0], lb.pos[1], lb.pos[2], lb.arena);
    this.advance(0);
    this.time = 0;
  }

  /** Evaluate `a&b` / `a|b` / `a`. */
  test(expr: string | undefined) {
    if (!expr) return true;
    if (expr.includes('|')) return expr.split('|').some((s) => this.signals.get(s.trim()));
    return expr.split('&').every((s) => this.signals.get(s.trim()));
  }

  /** Move everything forward by dt. Runs on every peer. */
  advance(dt: number) {
    this.time += dt;
    for (const b of this.bodies) {
      b.px = b.x; b.py = b.y; b.pz = b.z; b.pyaw = b.yaw;
      const d = b.def;
      if (b.frozen > 0) b.frozen = Math.max(0, b.frozen - dt);
      else b.t += dt;
      if (b.slew) {
        // A frozen thing eases to where it was frozen; a running one runs up to a quarter faster or slower.
        const most = b.frozen > 0 ? dt : dt * 0.25;
        const d = Math.max(-most, Math.min(most, Math.abs(b.slew) < 1e-4 ? b.slew : b.slew * Math.min(1, dt * 8)));
        b.t += d;
        b.slew -= d;
      }
      let [x, y, z] = d.pos;
      let yaw = d.yaw ?? 0;
      if (d.move) {
        const f = 0.5 - 0.5 * Math.cos(((b.t / d.move.period) + (d.move.phase ?? 0)) * Math.PI * 2);
        x += d.move.to[0] * f; y += d.move.to[1] * f; z += d.move.to[2] * f;
      }
      if (d.spin) {
        const a = b.t * d.spin.speed;
        yaw += a;
        if (d.spin.pivot) {
          const [px, , pz] = d.spin.pivot;
          const ox = x - px, oz = z - pz;
          const c = Math.cos(a), s = Math.sin(a);
          x = px + ox * c + oz * s;
          z = pz - ox * s + oz * c;
        }
      }
      if (d.door) {
        const want = this.latched.has(b.index) || this.test(d.door.when) ? 1 : 0;
        if (want && d.door.latch) this.latched.add(b.index);
        const sp = (d.door.speed ?? 3) / Math.max(0.01, Math.hypot(...d.door.offset));
        if (want > b.k) b.k = Math.min(1, b.k + sp * dt);
        else if (want < b.k) b.k = Math.max(0, b.k - sp * dt);
        const e = b.k * b.k * (3 - 2 * b.k);
        x += d.door.offset[0] * e; y += d.door.offset[1] * e; z += d.door.offset[2] * e;
      }
      if (d.blink) {
        const ph = ((b.t / d.blink.period) + (d.blink.phase ?? 0)) % 1;
        b.solid = !d.ghost && !b.broken && ph < d.blink.on / d.blink.period;
      } else {
        b.solid = !d.ghost && !b.broken;
      }
      b.x = x; b.y = y; b.z = z; b.yaw = yaw;
    }
    for (const [k, t] of this.stompT) {
      if (t !== Infinity) this.stompT.set(k, t - dt);
    }
  }

  /** Wren's freeze pulse. Returns how many things froze. */
  freezeAt(x: number, y: number, z: number) {
    let n = 0;
    for (const b of this.bodies) {
      if (!b.def.freezable) continue;
      const reach = Math.max(b.half[0], b.half[2]) + FREEZE_RADIUS;
      if ((b.x - x) ** 2 + (b.y - y) ** 2 * 0.5 + (b.z - z) ** 2 < reach * reach && Math.hypot(b.x - x, b.z - z) - Math.min(b.half[0], b.half[2]) < FREEZE_RADIUS) {
        b.frozen = FREEZE_TIME;
        n++;
      }
    }
    const boss = this.boss;
    if (boss && boss.phase !== 'down' && boss.phase !== 'hurt' && Math.hypot(boss.x - x, boss.z - z) < BOSS_R + 9) {
      boss.frozen = 5;
      n++;
    }
    return n;
  }

  /** Host: Wren's player froze these things on their own screen, where they saw them. */
  freezeSeen(list: unknown, angle: unknown) {
    for (const e of Array.isArray(list) ? list : []) {
      const b = this.bodies[Number(e?.[0])], t = Number(e?.[1]);
      if (!b?.def.freezable || !Number.isFinite(t)) continue;
      b.frozen = FREEZE_TIME;
      b.slew = Math.abs(t - b.t) < 1 ? t - b.t : 0;
    }
    const boss = this.boss;
    if (boss && typeof angle === 'number' && Number.isFinite(angle) && boss.phase !== 'down' && boss.phase !== 'hurt') {
      boss.frozen = 5;
      if (Math.abs(angle - boss.angle) < 1.5) boss.slew = angle - boss.angle;
    }
  }

  /** Shards not taken yet that this hero touches. */
  shardsAt(h: HeroPose): number[] {
    if (!h.alive) return [];
    return this.level.shards.flatMap((s, i) => (!this.shards[i] && (h.x - s[0]) ** 2 + (h.y + 0.8 - s[1]) ** 2 + (h.z - s[2]) ** 2 < 1.6 ? [i] : []));
  }

  /** Host: Rook's ground pound landed here (on body `ground`, -1 = none). */
  pound(x: number, y: number, z: number, ground: number) {
    const g = this.bodies[ground];
    if (g && g.def.crack && !g.broken) {
      g.broken = true;
      g.solid = false;
      this.events.push({ type: 'break', index: g.index });
    }
    for (const s of this.level.stomps) {
      if (Math.hypot(s.pos[0] - x, s.pos[2] - z) < 1.9 && Math.abs(s.pos[1] - y) < 1) {
        this.stompT.set(s.id, s.hold > 0 ? s.hold : Infinity);
        this.events.push({ type: 'signal' });
      }
    }
    const boss = this.boss;
    if (boss && boss.frozen > 0 && boss.phase !== 'down' && Math.hypot(boss.x - x, boss.z - z) < BOSS_R + 0.3 && y > boss.top - 0.6) {
      boss.hp--;
      boss.frozen = 0;
      boss.phase = boss.hp <= 0 ? 'down' : 'hurt';
      boss.phaseT = 0;
      this.events.push({ type: boss.hp <= 0 ? 'bossDown' : 'bossHit', x: boss.x, y: boss.top, z: boss.z });
    }
    return this.level.launches.filter((l) => Math.hypot(l.stomp[0] - x, l.stomp[2] - z) < 1.9 && Math.abs(l.stomp[1] - y) < 1);
  }

  toggleLever(id: string) {
    const def = this.level.levers.find((l) => l.id === id);
    if (!def) return;
    const on = this.levers.get(id) ?? false;
    if (def.once && on) return;
    this.levers.set(id, !on);
    this.events.push({ type: 'signal' });
  }

  /** Host-only rules: switches, shards, checkpoints, boss. */
  rules(dt: number, heroes: HeroPose[]) {
    const level = this.level;
    // Signals from plates, levers and stomp switches.
    const next = new Map<string, boolean>();
    for (const n of this.signalNames) next.set(n, false);
    for (const p of level.plates) {
      const on = heroes.some((h) => h.alive && (!p.heavy || h.id === 0) && onPad(h, p.pos, 1.3));
      if (on) next.set(p.signal, true);
    }
    for (const l of level.levers) if (this.levers.get(l.id)) next.set(l.signal, true);
    for (const s of level.stomps) if ((this.stompT.get(s.id) ?? 0) > 0) next.set(s.signal, true);
    for (const [k, v] of next) {
      if (this.signals.get(k) !== v) this.events.push({ type: 'signal' });
      this.signals.set(k, v);
    }
    // Shards.
    for (const h of heroes) {
      for (const i of this.shardsAt(h)) {
        this.shards[i] = true;
        this.events.push({ type: 'shard', index: i, hero: h.id });
      }
    }
    // Checkpoints (only forward).
    level.checkpoints.forEach((c, i) => {
      if (i <= this.checkpoint) return;
      if (heroes.some((h) => h.alive && inBox(h, c.pos, c.size))) {
        this.checkpoint = i;
        this.events.push({ type: 'checkpoint', index: i });
      }
    });
    this.bossRules(dt, heroes);
  }

  /** The host decides; the player who joined runs the same clockwork in between (without heroes nothing new starts). */
  bossRules(dt: number, heroes: HeroPose[], b = this.boss) {
    if (!b) return;
    if (b.slew) {
      const d = b.slew * Math.min(1, dt * 6);
      b.angle += d;
      b.slew -= d;
    }
    if (!b.started) {
      if (heroes.some((h) => h.alive && Math.hypot(h.x - b.x, h.z - b.z) < b.arena - 2 && h.y > b.y - 1)) {
        b.started = true;
        b.phase = 'sweep';
        b.phaseT = 0;
      }
      return;
    }
    b.phaseT += dt;
    if (b.phase === 'down') {
      b.frozen = 0;
      if (b.phaseT > 3 && !this.finished) this.finished = true;
      return;
    }
    if (b.frozen > 0) {
      b.frozen = Math.max(0, b.frozen - dt);
      return;
    }
    if (b.phase === 'hurt') {
      b.angle += dt * 4.5; // angry spin
      if (b.phaseT > 1.6) { b.phase = 'sweep'; b.phaseT = 0; }
      return;
    }
    if (b.phase === 'sweep') {
      b.angle += dt * b.armSpeed;
      if (b.phaseT > 7 - (3 - b.hp)) { b.phase = 'slam'; b.phaseT = 0; }
    } else if (b.phase === 'slam') {
      // Rear up for 0.9 s, then a shockwave ring rolls out.
      if (b.phaseT > 0.9) {
        if (b.wave === 0) this.events.push({ type: 'slam', x: b.x, y: b.y, z: b.z });
        b.wave = (b.phaseT - 0.9) * 16 + BOSS_R;
      }
      if (b.wave > b.arena + 2) { b.wave = 0; b.phase = 'sweep'; b.phaseT = 0; }
    }
  }
}

export function onPad(h: { x: number; y: number; z: number }, pos: Vec3, r: number) {
  return Math.abs(h.x - pos[0]) < r && Math.abs(h.z - pos[2]) < r && Math.abs(h.y - pos[1]) < 0.45;
}

export function inBox(h: { x: number; y: number; z: number }, pos: Vec3, size: Vec3) {
  return Math.abs(h.x - pos[0]) < size[0] / 2 && Math.abs(h.y + 0.5 - pos[1]) < size[1] / 2 && Math.abs(h.z - pos[2]) < size[2] / 2;
}
