/**
 * What makes the player who joined see the same smooth world as the host.
 *
 *  LateMeter     how much later than usual a packet came. Uneven lines then no longer shake things.
 *  PartnerTrack  my friend's hero, drawn a little in the past: just enough for this line.
 *  Guesses       what I did to the world (froze, pulled, broke, picked up). It counts at once on my
 *                screen and stays until the host has heard of it, so old news cannot undo it.
 */
import type { HeroLook } from '../view/heroes';
import { FREEZE_TIME, onPad, type BodyRT, type BossRT, type HeroPose, type World } from '../sim/world';

const WINDOW = 2500;

/** Compares the sender's clock with ours; the fastest packet of the last seconds is "on time". */
export class LateMeter {
  private seen: { at: number; raw: number }[] = [];
  /** Sender's clock minus ours, for a packet that was on time. */
  best = 0;

  /** ms this packet came later than the fastest ones. */
  late(sent: number, now: number): number {
    const raw = sent - now;
    // Another computer (or a page that was reloaded) has another clock.
    if (this.seen.length && Math.abs(raw - this.best) > 5000) this.seen = [];
    this.seen.push({ at: now, raw });
    while (now - this.seen[0].at > WINDOW) this.seen.shift();
    this.best = -Infinity;
    for (const s of this.seen) this.best = Math.max(this.best, s.raw);
    return this.best - raw;
  }
}

/** A place on a moving platform is told relative to it, because my platform is not exactly where my friend's is. */
export interface Spot { x: number; y: number; z: number }
export function toLocal(b: BodyRT, p: Spot): Spot {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = p.x - b.x, dz = p.z - b.z;
  return { x: c * dx - s * dz, y: p.y - b.y, z: s * dx + c * dz };
}
function toWorld(b: BodyRT, l: Spot): Spot {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  return { x: b.x + c * l.x + s * l.z, y: b.y + l.y, z: b.z - s * l.x + c * l.z };
}

export interface Sample { t: number; look: HeroLook; on: BodyRT | null; local: Spot | null }

const FIRST_DELAY = 100;
const MAX_DELAY = 350;
/** Guess at most this far past the newest news. */
const MAX_GUESS = 120;

export class PartnerTrack {
  last: HeroLook | null = null;
  private buf: Sample[] = [];
  private meter = new LateMeter();
  private gaps: { at: number; ms: number }[] = [];
  private delay = FIRST_DELAY;
  /** Sender time shown now = our clock + base. */
  private base = NaN;
  private lastNow = 0;
  private off = { x: 0, y: 0, z: 0 };

  push(s: Sample, now: number) {
    const newest = this.buf[this.buf.length - 1];
    if (newest && s.t <= newest.t && newest.t - s.t < 5000) return;
    if (newest && Math.abs(s.t - newest.t) >= 5000) { this.buf = []; this.gaps = []; this.base = NaN; }
    const before = this.buf.length && !Number.isNaN(this.base) ? this.raw(now + this.base) : null;
    this.meter.late(s.t, now);
    // How old the newest news had become just before this packet: that much delay hides the wait.
    if (newest && this.buf.length) this.gaps.push({ at: now, ms: now + this.meter.best - newest.t });
    while (this.gaps.length && now - this.gaps[0].at > WINDOW) this.gaps.shift();
    if (this.gaps.length > 8) {
      const sorted = this.gaps.map((g) => g.ms).sort((a, b) => a - b);
      this.delay = Math.max(30, Math.min(MAX_DELAY, sorted[Math.floor((sorted.length - 1) * 0.97)] + 5));
    }
    this.last = s.look;
    this.buf.push(s);
    if (this.buf.length > 40) this.buf.shift();
    if (!before) return;
    // We had to guess and guessed wrong: glide over to the truth.
    const after = this.raw(now + this.base);
    const dx = before.x - after.x, dy = before.y - after.y, dz = before.z - after.z;
    if (Math.hypot(dx, dy, dz) < 3) { this.off.x += dx; this.off.y += dy; this.off.z += dz; }
    else this.off = { x: 0, y: 0, z: 0 };
  }

  /** How my friend's hero looks now. */
  sample(now: number): HeroLook | null {
    if (!this.buf.length) return null;
    const want = this.meter.best - this.delay;
    const ms = Math.max(0, Math.min(100, now - this.lastNow));
    this.lastNow = now;
    // Change the delay by playing a little slower or faster, never by jumping.
    if (Number.isNaN(this.base) || Math.abs(want - this.base) > 600) this.base = want;
    else this.base += Math.max(-0.15 * ms, Math.min(0.08 * ms, want - this.base));
    const k = Math.exp(-ms / 90);
    this.off.x *= k; this.off.y *= k; this.off.z *= k;
    const r = this.raw(now + this.base);
    return { ...r, x: r.x + this.off.x, y: r.y + this.off.y, z: r.z + this.off.z };
  }

  private place(s: Sample): Spot {
    return s.on && s.local ? toWorld(s.on, s.local) : s.look;
  }

  private raw(t: number): HeroLook {
    const buf = this.buf, end = buf[buf.length - 1];
    if (t >= end.t) {
      const e = Math.min(MAX_GUESS, t - end.t) / 1000, p = this.place(end), l = end.look;
      if (l.dead) return { ...l };
      return { ...l, x: p.x + l.vx * e, y: p.y + (l.grounded ? 0 : l.vy * e), z: p.z + l.vz * e };
    }
    let i = buf.length - 1;
    while (i > 0 && buf[i - 1].t > t) i--;
    if (i === 0) return { ...buf[0].look, ...this.place(buf[0]) };
    const a = buf[i - 1], b = buf[i], pa = this.place(a), pb = this.place(b);
    const k = (t - a.t) / (b.t - a.t);
    // Back at the checkpoint: appear there, don't fly there.
    if (a.look.dead !== b.look.dead || Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z) > 3 + 0.045 * (b.t - a.t)) return { ...a.look, ...pa };
    let dy = b.look.yaw - a.look.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    return { ...b.look, x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, z: pa.z + (pb.z - pa.z) * k, yaw: a.look.yaw + dy * k };
  }
}

/** A deed the host has not confirmed yet. */
interface Held { n: number; at: number }
/** Something went wrong if the host is silent about it for this long: believe the host again. */
const GIVE_UP = 4000;
/** Clocks further apart than this (s) jump; smaller differences are caught up smoothly. */
const FAR = 0.5;

/** What the joining player tells the host about a freeze: which things, and where they were. */
export interface FreezeNews { b: [number, number][]; a?: number }

export class Guesses {
  /** Number of the last deed we told the host. */
  n = 0;
  private bodies = new Map<BodyRT, Held>();
  private cracks = new Map<BodyRT, Held>();
  private shards = new Map<number, Held>();
  private signals = new Map<string, Held & { on: boolean }>();
  private boss: Held | null = null;
  private plates = new Map<string, number>();
  private hostSignals = new Map<string, boolean>();

  constructor(private world: World) {}

  clear() {
    for (const m of [this.bodies, this.cracks, this.shards, this.signals, this.plates, this.hostSignals]) m.clear();
    this.boss = null;
  }

  // ---- I did something. Each returns the number to send along.

  freeze(x: number, y: number, z: number, now: number): FreezeNews & { n: number } {
    const w = this.world, h = { n: ++this.n, at: now }, news: FreezeNews = { b: [] };
    if (w.boss) w.boss.frozen = Math.min(w.boss.frozen, 4.99);
    const before = w.boss?.frozen;
    w.freezeAt(x, y, z);
    for (const b of w.motion) {
      if (b.frozen !== FREEZE_TIME) continue;
      b.slew = 0;
      this.bodies.set(b, h);
      news.b.push([b.index, b.t]);
    }
    if (w.boss && w.boss.frozen !== before) { this.boss = h; news.a = w.boss.angle; }
    return { ...news, n: h.n };
  }

  lever(id: string, now: number): number {
    const l = this.world.level.levers.find((q) => q.id === id), n = ++this.n;
    const on = !!l && !!this.world.signals.get(l.signal);
    if (l && !(l.once && on)) this.signals.set(l.signal, { n, at: now, on: !on });
    this.showSignals(now);
    return n;
  }

  pound(ground: number, now: number): number {
    const b = this.world.bodies[ground], n = ++this.n;
    if (b?.def.crack && !b.broken) {
      b.broken = true; b.solid = false;
      this.cracks.set(b, { n, at: now });
    }
    return n;
  }

  /** Shards my hero touches now: mine at once. */
  touch(h: HeroPose, now: number): { i: number; n: number }[] {
    const w = this.world;
    return w.shardsAt(h).map((i) => {
      w.shards[i] = true;
      this.shards.set(i, { n: ++this.n, at: now });
      return { i, n: this.n };
    });
  }

  /** Pressure plates under my own hero go down under my own feet. `ping` in ms. */
  stand(h: HeroPose, now: number, ping: number) {
    for (const p of this.world.level.plates) {
      if (h.alive && (!p.heavy || h.id === 0) && onPad(h, p.pos, 1.3)) this.plates.set(p.signal, now + ping + 150);
    }
    this.showSignals(now);
  }

  private showSignals(now: number) {
    const w = this.world;
    for (const name of w.signalNames) {
      const g = this.signals.get(name);
      w.signals.set(name, g ? g.on : !!this.hostSignals.get(name) || (this.plates.get(name) ?? 0) > now);
    }
  }

  // ---- news from the host

  /** The host has seen everything up to deed `n`. */
  confirmed(n: number, now: number) {
    const old = (h: Held) => h.n <= n || now - h.at > GIVE_UP;
    for (const m of [this.bodies, this.cracks, this.shards, this.signals] as Map<unknown, Held>[]) for (const [k, h] of m) if (old(h)) m.delete(k);
    if (this.boss && old(this.boss)) this.boss = null;
  }

  hostSignal(name: string, on: boolean) { this.hostSignals.set(name, on); }
  signalsDone(now: number) { this.showSignals(now); }
  broken(b: BodyRT, host: boolean) { b.broken = host || this.cracks.has(b); }
  shard(i: number, host: boolean) { this.world.shards[i] = host || this.shards.has(i); }

  /** The host's clock of a moving thing, `late` seconds ago. */
  body(b: BodyRT, t: number, frozen: number, late: number) {
    if (this.bodies.has(b)) return;
    if (frozen > late) frozen -= late;
    else { t += late - frozen; frozen = 0; }
    b.frozen = frozen;
    const d = t - b.t;
    if (Math.abs(d) > FAR) { b.t = t; b.slew = 0; } else b.slew = d;
  }

  /** The host's boss, already played forward to now. */
  bossNews(b: BossRT, host: BossRT) {
    const held = !!this.boss, hit = host.hp !== b.hp;
    b.hp = host.hp;
    b.started = host.started;
    if (held && !hit) return;
    b.frozen = host.frozen;
    // Within a blink of each other: my own clock runs smoothly, only nudge it.
    if (b.phase !== host.phase || Math.abs(b.phaseT - host.phaseT) > 0.12) { b.phase = host.phase; b.phaseT = host.phaseT; b.wave = host.wave; }
    else b.phaseT += (host.phaseT - b.phaseT) * 0.1;
    const d = host.angle - b.angle;
    if (Math.abs(d) > 0.6) { b.angle = host.angle; b.slew = 0; } else b.slew = d;
  }
}
