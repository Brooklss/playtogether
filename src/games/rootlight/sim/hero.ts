/**
 * How Burr and Filo move. All the numbers that make the game feel good are here.
 *
 * Shared: quick starts and stops, jumps you can cut short, a moment of float at
 * the top, forgiveness (jump a little late, press jump or skill a little early,
 * bump a corner). Who falls is back at the last safe spot in a moment.
 * Burr: clings to and jumps off rock, glides on his leaves, swims, swings on a
 * vine, pushes and pulls crates, grows plants (two at a time).
 * Filo: dashes in eight directions, rides cables, walks through lightning,
 * gives light, and can leave his spark in a machine.
 */
import { ATTACK, BURR, D, DT, FILO, HERO_G as G, JUMP, L, POWER, R, RESET, SKILL, T, TEMPO as Q, U, CALL, type HeroId } from './defs';
import { HP, bow, sword, unite } from './combat';
import type { StateIO } from './state';
import type { World } from './world';

/** Accelerations per frame: "n" units per second, faster every second. */
const A = Q * Q * DT;
export const MAX_FALL = 19 * Q;
export const SPEED = [7.4 * Q, 8.2 * Q] as const;
export const JUMP_V = [17.3 * Q, 17.5 * Q] as const;
const DASH_V = 24.75, DASH_T = 8, DASH_WAIT = 2;
/** Frames: jump this late, press jump this early, press the skill this early. */
const COYOTE = 7, BUFFER = 9, EARLY = 8;
const GLIDE_FALL = 3.9 * Q;
const ROPE_MAX = 6.4, ROPE_MIN = 1.3;
export const GRAB_RANGE = 6.4;
export const REACH = 2.7;
export const LEAVES = 2;
const RESPAWN = 34;
const DIAG = 0.70710678;

const toward = (v: number, goal: number, step: number) => (v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step));

export class Hero {
  readonly hw: number;
  readonly h: number;
  x = 0; y = 0; vx = 0; vy = 0;
  face = 1;
  ground = false; swim = false; climb = false; glide = false;
  /** Rock being held: -1 left, 1 right, 0 none. */
  wall = 0; wallT = 0; wallSide = 0;
  coyote = 0; buf = 0; rising = false; lock = 0; lockDir = 0; drop = 0;
  dash = 0; dvx = 0; dvy = 0; dashReady = true; freeze = 0;
  zip = -1; zs = 0; zdir = 1; zv = 0; zcd = 0;
  hook = -1; rope = 0;
  dead = 0; dread = 0; falls = 0; hold = 0;
  /** Filo: 0 = the spark is with him, n = in coil n-1. Flying back takes `sparkT` frames. */
  spark = 0;
  push = 0;
  /** Hearts, frames nothing can hurt, quiet frames since the last wound, wounds so far. */
  hp = HP; inv = 0; calm = 0; hurts = 0;
  /** Filo's sword: which cut (see CUTS), how long already, what it has hit, the row of cuts, how long the key is held. */
  act = 0; actT = 0; struck = 0; chain = 0; chainT = 0; charge = 0; atk = 0;
  /** Burr's bow: how far it is drawn, where it points, pause after a shot, frames of hovering. */
  draw = 0; ax = 1; ay = 0; aimT = 0; cool = 0; hover = 0;
  /** Aimed by mouse, stick or finger, not by the direction keys. */
  free = false;
  /** Skill pressed a moment too early: try again for this many frames. */
  sbuf = 0;
  /** Last spot with firm ground all around (sx < 0 = none yet), and frames since coming back to it. */
  sx = -1; sy = 0; fresh = 0;
  prev = 0; inp = 0;
  /** This frame only, for the pictures: speed of a landing, and how far a ledge or corner nudged us along. */
  impact = 0; popX = 0; popY = 0;

  constructor(readonly id: HeroId) {
    this.hw = id === BURR ? 0.38 : 0.32;
    this.h = id === BURR ? 1.15 : 1.45;
  }

  sync(io: StateIO) {
    this.x = io.n(this.x); this.y = io.n(this.y); this.vx = io.n(this.vx); this.vy = io.n(this.vy); this.face = io.n(this.face);
    this.ground = io.b(this.ground); this.swim = io.b(this.swim); this.climb = io.b(this.climb); this.glide = io.b(this.glide);
    this.wall = io.n(this.wall); this.wallT = io.n(this.wallT); this.wallSide = io.n(this.wallSide);
    this.coyote = io.n(this.coyote); this.buf = io.n(this.buf); this.rising = io.b(this.rising); this.lock = io.n(this.lock); this.lockDir = io.n(this.lockDir); this.drop = io.n(this.drop);
    this.dash = io.n(this.dash); this.dvx = io.n(this.dvx); this.dvy = io.n(this.dvy); this.dashReady = io.b(this.dashReady); this.freeze = io.n(this.freeze);
    this.zip = io.n(this.zip); this.zs = io.n(this.zs); this.zdir = io.n(this.zdir); this.zv = io.n(this.zv); this.zcd = io.n(this.zcd);
    this.hook = io.n(this.hook); this.rope = io.n(this.rope);
    this.dead = io.n(this.dead); this.dread = io.n(this.dread); this.falls = io.n(this.falls); this.hold = io.n(this.hold);
    this.spark = io.n(this.spark); this.push = io.n(this.push); this.prev = io.n(this.prev); this.inp = io.n(this.inp);
    this.hp = io.n(this.hp); this.inv = io.n(this.inv); this.calm = io.n(this.calm); this.hurts = io.n(this.hurts); this.atk = io.n(this.atk);
    this.act = io.n(this.act); this.actT = io.n(this.actT); this.struck = io.n(this.struck); this.chain = io.n(this.chain); this.chainT = io.n(this.chainT); this.charge = io.n(this.charge);
    this.draw = io.n(this.draw); this.ax = io.n(this.ax); this.ay = io.n(this.ay); this.aimT = io.n(this.aimT); this.cool = io.n(this.cool); this.hover = io.n(this.hover);
    this.free = io.b(this.free); this.sbuf = io.n(this.sbuf); this.sx = io.n(this.sx); this.sy = io.n(this.sy); this.fresh = io.n(this.fresh);
  }

  get cy() { return this.y + this.h * 0.55; }
  get lit() { return this.id === FILO && this.spark === 0 && this.dead === 0; }

  place(x: number, y: number) {
    this.x = x; this.y = y; this.vx = this.vy = 0;
    this.ground = false; this.swim = this.climb = this.glide = this.rising = false;
    this.wall = this.wallT = this.coyote = this.buf = this.lock = this.drop = this.dash = this.freeze = this.zcd = this.push = 0;
    this.zip = this.hook = -1;
    this.dashReady = true; this.dread = 0; this.dead = 0; this.hold = 0;
    this.hp = HP; this.inv = 0; this.calm = 0; this.act = this.actT = this.struck = this.chain = this.chainT = this.charge = this.atk = 0; this.draw = this.cool = this.hover = this.sbuf = this.fresh = 0;
  }

  step(w: World, inp: number) {
    const hit = inp & ~this.prev;
    this.prev = this.inp = inp;
    this.impact = this.popX = this.popY = 0; this.push = 0;
    if (this.dead > 0) {
      if (--this.dead === 0) w.respawn(this);
      return;
    }
    if (hit & CALL && !unite(w)) w.emit('call', this.x, this.y + this.h, this.id);
    this.hold = inp & RESET ? this.hold + 1 : 0;
    if (this.hold === 50) { w.wantReset = true; return; }
    this.fresh++;
    if (hit & JUMP) this.buf = BUFFER;
    else if (this.buf > 0) this.buf--;
    if (hit & SKILL) this.sbuf = EARLY;
    if (this.freeze > 0) {
      this.freeze--;
      // Fingers are never exactly together: the direction may come a moment after the dash key.
      if (this.dash === DASH_T) this.aimDash((inp & R ? 1 : 0) - (inp & L ? 1 : 0), (inp & U ? 1 : 0) - (inp & D ? 1 : 0));
      return;
    }
    if (this.zcd > 0) this.zcd--;
    if (this.drop > 0) this.drop--;

    let dx = (inp & R ? 1 : 0) - (inp & L ? 1 : 0);
    let dy = (inp & U ? 1 : 0) - (inp & D ? 1 : 0);
    if (dx && !this.lock && !(this.act && this.act !== 5)) this.face = dx;
    if (this.id === FILO) { sword(w, this, inp, (hit & ATTACK) !== 0, (inp & ATTACK) !== 0, dx, dy); if (this.freeze > 0) return; }
    else {
      const aims = bow(w, this, inp, (hit & ATTACK) !== 0, (inp & ATTACK) !== 0, dx, dy);
      if (aims) dy = 0;
      // The same keys walk and aim: feet rest, except for a quick shot on the run.
      if (aims === 1 && this.ground && !(this.draw < 9 && dx * this.vx > 4)) dx = 0;
    }

    if (hit & POWER) w.power(this);
    if (this.zip >= 0) return this.stepZip(w, hit, dx, dy);
    if (this.sbuf > 0) {
      const first = this.sbuf-- === EARLY;
      if (this.id === FILO) { if (this.startDash(w, dx, dy)) this.sbuf = 0; else if (first && this.spark) w.emit('asleep', this.x, this.y + 0.8, this.id); }
      else if (this.hook >= 0) { if (first) this.letGo(w, 1); this.sbuf = 0; }
      else if (w.whip(this, !first)) this.sbuf = 0;
      if (this.freeze > 0) return;
    }
    if (this.hook >= 0) return this.stepSwing(w, dx, dy);
    if (this.dash > 0) return this.stepDash(w);

    const water = w.waterAt(this.x, this.y + 0.5);
    if (this.id === BURR && water) return this.stepSwim(w, water.surf, dx, dy);
    if (this.swim) { this.swim = false; if (this.vy > 0) this.vy = Math.max(this.vy, 6 * Q); }

    const vine = w.vineAt(this.x, this.y + 0.6);
    if (!this.climb && vine > -1 && ((dy > 0 && this.vy < 7 * Q) || (dy < 0 && !this.ground))) { this.climb = true; this.buf = 0; this.vx *= 0.3; }
    if (this.climb) return this.stepClimb(w, vine, inp, dx, dy);

    if (this.lock > 0) { this.lock--; dx = this.lockDir; }
    const wet = !!water; // only Filo without his spark can be here
    const top = (wet ? 4.8 * Q : SPEED[this.id]) * (this.act && this.act !== 6 && this.ground ? 0.7 : this.draw > 8 ? (this.ground ? 0.55 : 0.6) : 1);
    // Everything is measured against the air around you: wind simply moves that air.
    const wind = w.windAt(this);
    let u = this.vx - wind;
    const v = Math.abs(u);
    if (dx) {
      if (u * dx < 0) u = toward(u, 0, (this.ground ? 150 : 76) * A);
      if (v > top && u * dx > 0) u = toward(u, dx * top, (this.ground ? 40 : 11) * A);
      else u = toward(u, dx * top, (this.ground ? 80 : this.lock > 0 ? 20 : 54) * A);
    } else u = toward(u, 0, (this.ground ? 90 : v > top ? 16 : 32) * A);
    this.vx = u + wind;

    // Walls: Burr's claws hold on rock.
    this.wall = 0;
    if (this.id === BURR && !this.ground) {
      const near = w.rockBeside(this, 1) ? 1 : w.rockBeside(this, -1) ? -1 : 0;
      const pick = dx && w.rockBeside(this, dx) ? dx : near;
      if (pick) { this.wallT = 6; this.wallSide = pick; if (dx === pick && this.vy < 0) this.wall = pick; } else if (this.wallT > 0) this.wallT--;
    } else this.wallT = 0;

    // Jumps.
    if (this.ground) this.coyote = COYOTE;
    else if (this.coyote > 0) this.coyote--;
    if (this.buf > 0) {
      if (this.ground && dy < 0 && w.onBranch(this)) { this.buf = 0; this.drop = 9; this.ground = false; this.coyote = 0; }
      else if (this.coyote > 0) {
        this.vy = wet ? 9.2 * Q : JUMP_V[this.id];
        this.vx += dx * 0.9 * Q;
        this.buf = this.coyote = 0; this.rising = true; this.ground = false;
        w.emit('jump', this.x, this.y, this.id);
      } else if (this.wallT > 0) {
        this.vy = 16 * Q; this.vx = -this.wallSide * 8.6 * Q; this.lock = 6; this.lockDir = -this.wallSide; this.face = -this.wallSide;
        this.buf = this.wallT = this.wall = 0; this.rising = true;
        w.emit('walljump', this.x + this.wallSide * -0.4, this.y + 0.4, this.id, this.face);
      }
    }

    // Gravity, with float at the top and a shorter jump when you let go.
    let g = G, max = MAX_FALL;
    const held = (inp & JUMP) !== 0;
    if (wet) { g = 15 * Q * Q; max = 5 * Q; }
    else if (this.vy > 0 && this.rising && !held) g = G * 2.3;
    else if (Math.abs(this.vy) < 2.4 * Q && held) g = G * 0.55;
    else if (this.vy < 0) g = G * 1.12;
    if (this.ground) this.hover = 0;
    // Drawing the bow in the air: hang there for a moment.
    if (this.draw > 0 && !this.ground && this.vy < 1 && this.hover < 46) { this.hover++; max = 1.6; if (this.vy < -max) this.vy = toward(this.vy, -max, 90 * DT); }
    const was = this.glide;
    this.glide = false;
    if (this.vy <= 0) {
      this.rising = false;
      if (this.wall) max = 3.4 * Q;
      else if (this.id === BURR && held && !this.ground) {
        const lift = w.updraftAt(this.x, this.y + 0.6);
        this.glide = true;
        if (lift > 0) { this.vy = toward(this.vy, lift, 60 * A); g = 0; }
        else { max = GLIDE_FALL; if (this.vy < -max) this.vy = toward(this.vy, -max, 75 * A); }
        if (!was) w.emit('glide', this.x, this.y, this.id);
      }
    } else if (this.id === BURR && held && !this.rising) {
      const lift = w.updraftAt(this.x, this.y + 0.6);
      if (lift > 0) { this.glide = true; this.vy = toward(this.vy, lift, 60 * A); g = 0; }
    }
    if (g) this.vy = this.glide && this.vy < -GLIDE_FALL ? this.vy : Math.max(-max, this.vy - g * DT);

    this.move(w, dx);
  }

  /** Shared end of a step: move, land, touch things. */
  private move(w: World, dx: number) {
    const before = this.vy, was = this.ground;
    w.moveX(this, this.vx * DT, dx);
    this.ground = w.moveY(this, this.vy * DT);
    if (this.ground) {
      this.dashReady = true; this.rising = false; this.wall = 0;
      if (!was && before < -5) { this.impact = -before; w.emit('land', this.x, this.y, this.id, -before); }
    }
  }

  private stepSwim(w: World, surf: number, dx: number, dy: number) {
    if (!this.swim) {
      this.swim = true; this.climb = this.glide = this.rising = false;
      if (this.vy < -7 * Q) w.emit('splash', this.x, surf, this.id, -this.vy);
      this.vy *= 0.45;
    }
    const deep = surf - (this.y + 0.62);
    this.vx = toward(this.vx, dx * 6.4 * Q, 44 * A);
    const goal = dy ? dy * 6.2 * Q : deep > 0.25 ? 1.8 : (deep - 0.05) * 6;
    this.vy = toward(this.vy, goal, 46 * A);
    if (this.buf > 0) {
      this.buf = 0;
      if (deep < 0.9) { this.vy = 16.4 * Q; this.rising = true; this.swim = false; w.emit('splash', this.x, surf, this.id, 8); }
      else { this.vy = Math.max(this.vy, 8.6 * Q); w.emit('stroke', this.x, this.y, this.id); }
    }
    this.coyote = 0; this.wall = 0; this.wallT = 0;
    this.move(w, dx);
  }

  private stepClimb(w: World, vine: number, inp: number, dx: number, dy: number) {
    this.ground = false; this.dashReady = true;
    if (vine < 0) {
      this.climb = false;
      if (dy > 0) { this.vy = 11.5 * Q; this.rising = false; }
      this.vx = dx * 5 * Q;
      return this.move(w, dx);
    }
    if (this.buf > 0 && !(inp & U)) {
      this.buf = 0; this.climb = false; this.vy = 14 * Q; this.vx = dx * SPEED[this.id]; this.rising = true;
      w.emit('jump', this.x, this.y, this.id);
      return this.move(w, dx);
    }
    this.vx = dx ? dx * 3.2 * Q : Math.max(-4, Math.min(4, (vine - this.x) * 9));
    this.vy = dy * 6 * Q;
    const y0 = this.y;
    this.move(w, 0);
    if (this.ground && dy <= 0 && this.y >= y0 - 0.001) this.climb = false;
  }

  // ------------------------------------------------------------------ Filo

  /** Returns false when it can't be done now. */
  private startDash(w: World, dx: number, dy: number): boolean {
    if (!this.dashReady || this.spark !== 0 || w.waterAt(this.x, this.y + 0.5)) return false;
    this.dash = DASH_T; this.freeze = DASH_WAIT; this.dashReady = false; this.sbuf = 0;
    this.aimDash(dx || dy ? dx : this.face, dy);
    this.climb = false; this.act = 0; this.lock = 0; this.rising = false; this.coyote = this.ground ? COYOTE : this.coyote;
    w.emit('dash', this.x, this.y + 0.7, this.id, dx * 3 + dy);
    return true;
  }

  private aimDash(dx: number, dy: number) {
    if (!dx && !dy) return;
    // Down and forward while standing: along the floor, not into it.
    if (this.ground && dy < 0 && dx) dy = 0;
    const k = dx && dy ? DIAG : 1;
    this.dvx = dx * k * DASH_V; this.dvy = dy * k * DASH_V;
    if (dx) this.face = dx;
  }

  private stepDash(w: World) {
    this.dash--;
    this.vx = this.dvx; this.vy = this.dvy;
    if (this.coyote > 0) this.coyote--;
    // Jump out of a dash along the ground: a long, fast leap.
    if (this.buf > 0 && (this.ground || this.coyote > 0) && this.dvy <= 0) {
      this.buf = 0; this.dash = 0; this.coyote = 0;
      this.vx = this.dvx * 0.64; this.vy = JUMP_V[FILO] * 0.92; this.rising = true;
      w.emit('jump', this.x, this.y, this.id);
      return this.move(w, 0);
    }
    this.move(w, 0);
    if (this.tryZip(w)) return;
    if (this.dash === 0) { this.vx = this.dvx * 0.5; this.vy = this.dvy * (this.dvy > 0 ? 0.42 : 0.35); }
    this.dashReady = false;
    if (this.ground && this.dash === 0) this.dashReady = true;
  }

  /** Grab a live cable close by. */
  tryZip(w: World, range = 0.85): boolean {
    if (this.spark !== 0 || this.zcd > 0) return false;
    const c = w.cableNear(this.x, this.y + 0.75, range);
    if (!c) return false;
    const go = this.vx * c.tx + this.vy * c.ty;
    this.zip = c.i; this.zs = c.s;
    this.zdir = go > 0.5 ? 1 : go < -0.5 ? -1 : this.face * c.tx >= 0 ? 1 : -1;
    // At an end there is only one way to go.
    if (c.s < 0.6) this.zdir = 1;
    else if (c.s > c.len - 0.6) this.zdir = -1;
    this.zv = Math.max(8, Math.abs(go)); this.dash = 0; this.climb = false; this.dashReady = true; this.ground = false;
    w.emit('zip', this.x, this.y + 0.75, c.i);
    return true;
  }

  private stepZip(w: World, hit: number, dx: number, dy: number) {
    const c = w.room.cables[this.zip];
    const p = w.room.cableAt(c, this.zs, P);
    const off = (vx: number, vy: number) => {
      this.zip = -1; this.zcd = 13; this.vx = vx; this.vy = vy; this.dashReady = true; this.buf = 0;
      w.emit('zipend', this.x, this.y + 0.75, this.id);
    };
    const tx = p.tx * this.zdir, ty = p.ty * this.zdir;
    if (!c.on || this.spark !== 0) return off(tx * 6 * Q, 0);
    if (this.buf > 0) { off(tx * 12 * Q, (Math.max(0, ty) * 8 + 14.5) * Q); this.rising = true; return; }
    if (hit & SKILL) { off(tx * 8 * Q, 0); this.startDash(w, dx, dy); return; }
    this.zv = Math.min(17 * Q, this.zv + 34 * A);
    this.zs += this.zdir * this.zv * DT;
    const end = this.zs <= 0 || this.zs >= c.len;
    this.zs = Math.max(0, Math.min(c.len, this.zs));
    w.room.cableAt(c, this.zs, P);
    this.x = P.x; this.y = P.y - 0.75; this.vx = tx * this.zv; this.vy = ty * this.zv;
    if (tx) this.face = tx > 0 ? 1 : -1;
    if (end) { off(tx * 13.5 * Q, (ty * 13.5 + 5) * Q); this.rising = false; }
  }

  // ------------------------------------------------------------------ Burr's vine

  grab(w: World, i: number, x: number, y: number) {
    const rx = this.x - x, ry = this.y + 0.7 - y, d = Math.sqrt(rx * rx + ry * ry);
    this.hook = i; this.rope = Math.max(ROPE_MIN, Math.min(ROPE_MAX, d));
    this.climb = this.glide = this.rising = false; this.ground = false; this.lock = 0;
    w.emit('hook', x, y, this.id);
  }

  private letGo(w: World, boost: number) {
    this.hook = -1; this.vx *= 1.08 * boost; this.rising = false;
    w.emit('unhook', this.x, this.y + 0.7, this.id);
  }

  private stepSwing(w: World, dx: number, dy: number) {
    const a = w.room.ch.hooks[this.hook];
    if (!a) { this.hook = -1; return; }
    if (this.buf > 0) {
      this.buf = 0;
      this.letGo(w, 1.06);
      this.vy = Math.max(this.vy, 0) * 0.7 + 10.5 * Q;
      this.rising = true;
      return this.move(w, dx);
    }
    this.rope = Math.max(ROPE_MIN, Math.min(ROPE_MAX, this.rope - dy * 5.5 * Q * DT));
    this.vy -= G * 0.82 * DT;
    this.vx += dx * 17 * A;
    // Where would we go? Pull that point back onto the rope.
    const px = this.x - a.x + this.vx * DT, py = this.y + 0.7 - a.y + this.vy * DT;
    const d = Math.sqrt(px * px + py * py);
    if (d > this.rope) {
      const nx = px / d, ny = py / d;
      const out = this.vx * nx + this.vy * ny;
      if (out > 0) { this.vx -= nx * out; this.vy -= ny * out; }
      const fix = Math.min(0.2, d - this.rope) / DT * 0.6;
      this.vx -= nx * fix * 0.1; this.vy -= ny * fix * 0.1;
      // Position goes back onto the circle without gaining speed.
      const mx = (nx * this.rope + a.x) - this.x, my = (ny * this.rope + a.y - 0.7) - this.y;
      w.moveX(this, Math.max(-0.4, Math.min(0.4, mx)), 0);
      this.ground = w.moveY(this, Math.max(-0.4, Math.min(0.4, my)));
    } else {
      w.moveX(this, this.vx * DT, 0);
      this.ground = w.moveY(this, this.vy * DT);
    }
    if (this.ground && py < 0) this.letGo(w, 1);
  }

  die(w: World) {
    if (this.dead > 0) return;
    // Fell again right after coming back: that spot is no good.
    if (this.fresh < 75) this.sx = -1;
    this.dead = RESPAWN; this.falls++;
    this.zip = this.hook = -1; this.dash = 0; this.climb = this.swim = this.glide = false; this.vx = this.vy = 0; this.dread = 0; this.act = 0; this.draw = 0; this.charge = 0;
    if (this.id === FILO) w.takeSpark(false);
    w.emit('death', this.x, this.y + this.h / 2, this.id);
  }
}

const P = { x: 0, y: 0, tx: 0, ty: 0 };
export const CLINGS = T.ROCK;
