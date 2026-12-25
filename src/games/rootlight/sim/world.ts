/**
 * The rules of Rootlight. `step(burrKeys, filoKeys)` advances everything by
 * 1/60 s and gives the same result on every computer, so two players only
 * exchange key presses. `save()`/`load()` copy the whole state, which lets a
 * computer go back a few frames when a friend's key press arrives late.
 */
import { BURST_R, HP, PERCH, hurt, mend, stepFoes, stepShots } from './combat';
import { BURR, DT, FILO, G, JUMP, T, TEMPO, type Ev, type HeroId, type SimEvent } from './defs';
import { buildLevel, type Level } from './level';
import type { LevelDef } from './defs';
import { GRAB_RANGE, Hero, LEAVES, REACH } from './hero';
import { Room, type Bud, type Crate, type Solid, type Water } from './room';
import { StateIO } from './state';

export const FILO_LIGHT = 5.2;
export const COIL_LIGHT = 5.2;
const PUSH_V = 3.7;
/** How far away the power key still finds a cable (a dash has to touch it). */
const CABLE_REACH = 1.7;
const GROW = 2.6;
export const FIST = { w: 3.4, h: 2.2, up: 8 } as const;

/** Tiles that stop everybody. */
export const firm = (t: number) => t === T.ROCK || t === T.METAL || t === T.BARK;

export interface Focus { kind: 'bud' | 'coil' | 'lever' | 'cable' | 'fist'; i: number; x: number; y: number; ok: boolean }

export class World {
  readonly level: Level;
  readonly rooms: Room[];
  readonly heroes: [Hero, Hero] = [new Hero(BURR), new Hero(FILO)];
  events: Ev[] = [];
  tick = 0;
  ci = 0;
  /** Frames since the level was finished (0 = still playing). */
  done = 0;
  seeds = 0;
  order = 1;
  wantReset = false;
  /** Fills with every hit; full and side by side, a call sets it free. */
  bond = 0;
  /** Frames the light of the bond still stands, and where. */
  burst = 0; bx = 0; by = 0;
  /** One player moves both heroes in turn: the dark wave then waits for the one left behind. */
  solo = false;
  active: HeroId = BURR;
  solids: Solid[] = [];
  private pool: Solid[] = [];
  private io = new StateIO();

  constructor(def: LevelDef, chamber = 0) {
    this.level = buildLevel(def);
    this.rooms = this.level.chambers.map((c) => new Room(c));
    this.start(chamber);
  }

  get room() { return this.rooms[this.ci]; }
  get burr() { return this.heroes[0]; }
  get filo() { return this.heroes[1]; }

  start(chamber: number) {
    this.ci = chamber; this.done = 0; this.tick = 0; this.bond = 0; this.burst = 0;
    for (const r of this.rooms) r.reset();
    this.toEntry();
  }

  private spawnOf(h: Hero) {
    const e = this.room.ch.entry;
    return { x: e.x + (h.id === BURR ? 2.6 : 1.3), y: e.y };
  }

  private toEntry() {
    for (const h of this.heroes) {
      const s = this.spawnOf(h);
      h.place(s.x, s.y);
      h.face = 1; h.spark = 0; h.sx = -1;
    }
    this.buildSolids();
  }

  save(): Float64Array {
    const io = this.io;
    io.startWrite();
    this.sync(io);
    return io.take();
  }

  load(b: Float64Array) {
    const io = this.io, own = io.buf;
    io.startRead(b);
    this.sync(io);
    io.buf = own; io.reading = false;
    this.buildSolids();
  }

  private sync(io: StateIO) {
    this.tick = io.n(this.tick); this.ci = io.n(this.ci); this.done = io.n(this.done); this.seeds = io.n(this.seeds); this.order = io.n(this.order);
    this.active = io.n(this.active) as HeroId; this.solo = io.b(this.solo);
    this.bond = io.n(this.bond); this.burst = io.n(this.burst); this.bx = io.n(this.bx); this.by = io.n(this.by);
    for (const h of this.heroes) h.sync(io);
    this.room.sync(io);
  }

  emit(type: SimEvent, x: number, y: number, id = 0, a = 0) {
    this.events.push({ type, x, y, id, a });
  }

  // ================================================================ one frame

  step(a: number, b: number) {
    this.events.length = 0;
    this.tick++;
    if (this.done > 0) this.done++;
    const r = this.room;
    r.t++;
    r.signals();
    this.machines();
    this.buildSolids();
    this.crates();
    this.burr.step(this, a);
    this.filo.step(this, b);
    stepShots(this);
    stepFoes(this);
    this.husks();
    mend(this);
    this.touch();
    if (this.wantReset) { this.wantReset = false; this.resetRoom(); return; }
    this.gate();
  }

  private machines() {
    const r = this.room;
    for (const l of r.latches) if (!l.on && r.test(l.when)) l.on = true;
    for (const c of r.coils) {
      if (c.spark) c.left = Math.round((c.def.hold ?? 0) * 60);
      else if (c.left > 0) c.left--;
    }
    for (const d of r.doors) {
      const want = r.test(d.when) ? 1 : 0;
      if (want === d.open) continue;
      if (!want && this.bodyIn(d.box)) continue; // never shut on someone
      if (d.open === 0 || d.open === 1) this.emit('door', d.box.x + d.box.w / 2, d.box.y, r.doors.indexOf(d), want);
      d.open = want ? Math.min(1, d.open + DT * 3.4) : Math.max(0, d.open - DT * 4.5);
    }
    for (const b of r.buds) this.growth(b);
    for (const l of r.lifts) {
      const on = r.test(l.when), loop = l.def.loop, dist = Math.sqrt((l.def.dx ?? 0) * (l.def.dx ?? 0) + (l.def.dy ?? 0) * (l.def.dy ?? 0)) || 1;
      const v = ((l.def.speed ?? 3.2) * DT) / dist;
      const u0 = l.u, x0 = l.x, y0 = l.y;
      if (loop) {
        if (on) {
          if (l.rest > 0) l.rest--;
          else {
            l.u = Math.max(0, Math.min(1, l.u + l.dir * v));
            if (l.u === 0 || l.u === 1) { l.dir = l.u === 0 ? 1 : -1; l.rest = Math.round((l.def.wait ?? 1) * 60); }
          }
        }
      } else l.u = on ? Math.min(1, l.u + v) : Math.max(0, l.u - v);
      if (l.u === u0) { l.dx = l.dy = 0; continue; }
      r.placeLift(l);
      l.dx = l.x - x0; l.dy = l.y - y0;
      this.carry(x0, x0 + l.box.w, y0, l.dx, l.dy);
    }
    for (const w of r.waters) {
      if (w.when) {
        const goal = w.base + (r.test(w.when) ? w.alt : 0);
        w.surf = w.surf < goal ? Math.min(goal, w.surf + w.speed * DT) : Math.max(goal, w.surf - w.speed * DT);
      }
      const was = w.live;
      w.live = r.coils.some((c) => (c.spark || c.left > 0) && this.inside(w, c.x, c.y));
      if (w.live && !was) this.emit('fizz', w.box.x + w.box.w / 2, w.surf);
    }
    for (const c of r.crumbles) {
      if (c.gone > 0) { if (--c.gone === 0 && this.bodyIn(c.box)) c.gone = 1; }
      else if (c.left > 0) { if (--c.left === 0) { c.gone = 170; this.emit('crumble', c.box.x + c.box.w / 2, c.box.y + 1, 0, 1); } }
    }
    for (const t of r.tides) {
      if (!t.going) {
        if (!r.test(t.when)) continue;
        if (t.wait < Math.round((t.def.delay ?? 0) * 60)) { t.wait++; continue; }
        t.going = true;
        this.emit('tide', this.burr.x, this.burr.y);
      }
      const s = t.def.dir === 'l' ? -1 : 1;
      // The further you get ahead the faster it comes, so it is always close but rarely unfair.
      const last = t.def.dir === 'u' ? Math.min(this.burr.y, this.filo.y) : t.def.dir === 'r' ? Math.min(this.burr.x, this.filo.x) : Math.max(this.burr.x, this.filo.x);
      const lead = (last - t.pos) * s - (t.def.dir === 'u' ? 9 : 15);
      let next = t.pos + s * t.def.speed * (lead > 0 ? Math.min(2, 1 + lead * 0.12) : 1) * DT;
      if (this.solo) {
        // Alone you can only move one of them: the wave stops short of the other.
        const o = this.heroes[this.active === 0 ? 1 : 0], edge = t.def.dir === 'u' ? o.y - 1.5 : o.x - s * 2;
        if (o.dead === 0 && (next - edge) * s > 0) next = (t.pos - edge) * s > 0 ? t.pos : edge;
      }
      t.pos = next;
    }
    this.warden();
  }

  private growth(b: Bud) {
    const r = this.room;
    if (b.squash > 0) b.squash--;
    if (b.def.sun && b.order) {
      b.dark = this.isLit(b.x, b.y) ? 0 : b.dark + 1;
      if (b.dark > 75) { b.order = 0; b.dark = 0; this.emit('wither', b.x, b.y, r.buds.indexOf(b)); }
    }
    const len = b.def.kind === 'bloom' ? 2 : b.def.kind === 'nerve' ? 7 : b.def.len ?? 4;
    if (b.order) b.p = Math.min(1, b.p + (DT * GROW * 6) / len);
    else b.p = Math.max(0, b.p - DT * 3.2);
  }

  /** Everything standing on a moving floor goes along. */
  private carry(x0: number, x1: number, top: number, dx: number, dy: number) {
    for (const c of this.room.crates) if (Math.abs(c.y - top) < 0.12 && c.vy <= 0.1 && c.x + c.hw > x0 && c.x - c.hw < x1) { c.x += dx; c.y = top + dy; this.carry(c.x - dx - c.hw, c.x - dx + c.hw, c.y - dy + c.h, dx, dy); }
    for (const h of this.heroes) {
      if (h.dead || h.zip >= 0 || Math.abs(h.y - top) > 0.12 || h.vy > 0.1 || h.x + h.hw <= x0 || h.x - h.hw >= x1) continue;
      if (dx) this.moveX(h, dx, 0);
      h.y = Math.max(h.y, top + dy);
      if (dy < 0) h.y = top + dy;
    }
  }

  private bodyIn(b: { x: number; y: number; w: number; h: number }) {
    for (const h of this.heroes) if (!h.dead && h.x + h.hw > b.x && h.x - h.hw < b.x + b.w && h.y + h.h > b.y && h.y < b.y + b.h) return true;
    for (const c of this.room.crates) if (c.x + c.hw > b.x && c.x - c.hw < b.x + b.w && c.y + c.h > b.y && c.y < b.y + b.h) return true;
    return false;
  }

  // ================================================================ solid things

  private put(x0: number, x1: number, y0: number, y1: number, one: boolean, kind: Solid['kind'], i: number) {
    const n = this.solids.length;
    const s = this.pool[n] ?? (this.pool[n] = { x0: 0, x1: 0, y0: 0, y1: 0, one: false, kind: 'door', i: 0 });
    s.x0 = x0; s.x1 = x1; s.y0 = y0; s.y1 = y1; s.one = one; s.kind = kind; s.i = i;
    this.solids.push(s);
  }

  buildSolids() {
    const r = this.room, ch = r.ch;
    this.solids.length = 0;
    r.doors.forEach((d, i) => { if (d.open < 0.9) this.put(d.box.x, d.box.x + d.box.w, d.box.y + d.open * d.box.h, d.box.y + d.box.h, false, 'door', i); });
    if (r.gate < 0.9) this.put(ch.gate.x, ch.gate.x + 1, ch.gate.y + r.gate * ch.gate.h, ch.gate.y + ch.gate.h, false, 'gate', 1);
    // The gate we came through is shut behind us.
    if (this.ci > 0) { const g = this.level.chambers[this.ci - 1].gate; this.put(g.x, g.x + 1, g.y, g.y + g.h, false, 'gate', 0); }
    r.buds.forEach((b, i) => {
      if (b.p <= 0.02) return;
      const len = (b.def.len ?? 4) * b.p;
      if (b.def.kind === 'bridge') this.put(b.def.dir === 'l' ? b.cx + 1 - len : b.cx, b.def.dir === 'l' ? b.cx + 1 : b.cx + len, b.cy + 0.6, b.cy + 1, true, 'bridge', i);
      else if (b.def.kind === 'bloom' && b.p > 0.6) this.put(b.x - 0.95, b.x + 0.95, b.cy + 0.3, b.cy + 0.9 * b.p, true, 'bloom', i);
    });
    r.lifts.forEach((l, i) => this.put(l.x, l.x + l.box.w, l.y - 0.45, l.y, true, 'lift', i));
    r.crumbles.forEach((c, i) => { if (!c.gone) this.put(c.box.x, c.box.x + c.box.w, c.box.y + 0.5, c.box.y + 1, true, 'crumble', i); });
    r.thickets.forEach((t, i) => { if (t.hp > 0) this.put(t.box.x, t.box.x + t.box.w, t.box.y, t.box.y + t.box.h, false, 'thicket', i); });
    r.perches.forEach((p, i) => this.put(p.dir > 0 ? p.x - PERCH : p.x, p.dir > 0 ? p.x : p.x + PERCH, p.y - 0.12, p.y + 0.06, true, 'perch', i));
    r.crates.forEach((c, i) => this.put(c.x - c.hw, c.x + c.hw, c.y, c.y + c.h, false, 'crate', i));
    for (const w of r.wardens) if (w.phase === 3 || w.phase === 4) this.put(w.hx - FIST.w / 2, w.hx + FIST.w / 2, w.y, w.y + FIST.h, true, 'crumble', -1);
  }

  tile(cx: number, cy: number) {
    const L = this.level;
    return cx < 0 || cy < 0 || cx >= L.w || cy >= L.h ? T.ROCK : L.tiles[cy * L.w + cx];
  }
  hard(cx: number, cy: number) { return firm(this.tile(cx, cy)); }

  /** Is this box free of walls and solid machines? */
  free(x0: number, x1: number, y0: number, y1: number, ignoreCrate = -1): boolean {
    for (let cy = Math.floor(y0 + 1e-6); cy <= Math.floor(y1 - 1e-6); cy++) for (let cx = Math.floor(x0 + 1e-6); cx <= Math.floor(x1 - 1e-6); cx++) if (this.hard(cx, cy)) return false;
    for (const s of this.solids) {
      if (s.one || (s.kind === 'crate' && s.i === ignoreCrate)) continue;
      if (x1 > s.x0 + 1e-6 && x0 < s.x1 - 1e-6 && y1 > s.y0 + 1e-6 && y0 < s.y1 - 1e-6) return false;
    }
    return true;
  }

  /** Move a hero sideways. `dir` = the way they push (for crates and ledges). */
  moveX(h: Hero, dx: number, dir: number) {
    if (dx === 0) { this.unstick(h); return; }
    const s = dx > 0 ? 1 : -1;
    let nx = h.x + dx, hit = false;
    const col = Math.floor(nx + s * h.hw - s * 1e-6);
    for (let cy = Math.floor(h.y + 1e-6); cy <= Math.floor(h.y + h.h - 1e-6); cy++) if (this.hard(col, cy)) { nx = s > 0 ? col - h.hw : col + 1 + h.hw; hit = true; break; }
    for (const o of this.solids) {
      if (o.one || h.y + h.h <= o.y0 + 1e-6 || h.y >= o.y1 - 1e-6) continue;
      if (nx + h.hw <= o.x0 + 1e-6 || nx - h.hw >= o.x1 - 1e-6) continue;
      if (s > 0 ? h.x + h.hw > o.x0 + 0.3 : h.x - h.hw < o.x1 - 0.3) continue; // already inside: let them out
      if (o.kind === 'crate' && h.id === BURR && dir === s && (h.ground || h.swim)) {
        const c = this.room.crates[o.i], want = Math.min(Math.abs(dx), PUSH_V * DT);
        const went = this.slide(c, o.i, want * s);
        o.x0 = c.x - c.hw; o.x1 = c.x + c.hw;
        h.push = s;
        if (Math.abs(went) > 1e-5) { nx = s > 0 ? o.x0 - h.hw : o.x1 + h.hw; h.vx = s * Math.min(Math.abs(h.vx), PUSH_V); continue; }
      }
      nx = s > 0 ? Math.min(nx, o.x0 - h.hw) : Math.max(nx, o.x1 + h.hw);
      hit = true;
    }
    if (hit) {
      // Barely missed the ledge? Climb those last centimetres.
      const top = Math.floor(h.y) + 1;
      if ((h.dash ? h.dvy === 0 : dir === s && h.vy < 6 * TEMPO) && !h.ground && top - h.y < 0.34 && this.free(nx + s * 0.1 - h.hw, nx + s * 0.1 + h.hw, top + 0.01, top + h.h)) { h.popY += top + 0.01 - h.y; h.y = top + 0.01; h.x = nx + s * 0.06; h.vy = Math.max(h.vy, 0); return; }
      h.vx = 0;
    }
    h.x = nx;
    this.unstick(h);
  }

  /** A crate or a door ended up inside a hero: ease them apart. */
  private unstick(h: Hero) {
    for (const o of this.solids) {
      if (o.one || h.x + h.hw <= o.x0 + 1e-6 || h.x - h.hw >= o.x1 - 1e-6 || h.y + h.h <= o.y0 + 1e-6 || h.y >= o.y1 - 1e-6) continue;
      if (o.y1 - h.y < 0.35) { h.y = o.y1; continue; }
      const s = h.x < (o.x0 + o.x1) / 2 ? -1 : 1;
      const nx = h.x + s * 0.12;
      if (this.free(nx - h.hw, nx + h.hw, h.y + 0.01, h.y + h.h, o.kind === 'crate' ? o.i : -1) || o.kind !== 'crate') h.x = nx;
    }
  }

  /** Move up or down. Returns true when standing on something. */
  moveY(h: Hero, dy: number): boolean {
    const x0 = h.x - h.hw + 0.02, x1 = h.x + h.hw - 0.02;
    let ny = h.y + dy, land = false;
    if (dy > 0) {
      const row = Math.floor(ny + h.h - 1e-6);
      let bump = false;
      for (let cx = Math.floor(x0); cx <= Math.floor(x1); cx++) if (this.hard(cx, row)) bump = true;
      let roof = bump ? row : Infinity;
      for (const o of this.solids) if (!o.one && x1 > o.x0 && x0 < o.x1 && h.y + h.h <= o.y0 + 0.2 && ny + h.h > o.y0) { bump = true; roof = Math.min(roof, o.y0); }
      if (bump) {
        // Clip a corner by a little: slide around it instead of stopping dead.
        for (const k of [0.12, -0.12, 0.24, -0.24, 0.36, -0.36]) {
          if (k * h.vx < 0 && Math.abs(h.vx) > 1) continue;
          if (this.free(x0 + k, x1 + k, h.y, ny + h.h)) { h.x += k; h.popX += k; h.y = ny; return false; }
        }
        h.y = Math.max(h.y, roof - h.h); h.vy = Math.min(h.vy, 0);
        return false;
      }
      h.y = ny;
      return false;
    }
    const row = Math.floor(ny + 1e-9), feet = h.y;
    for (let cx = Math.floor(x0); cx <= Math.floor(x1); cx++) {
      const t = this.tile(cx, row);
      if (firm(t) || (t === T.BRANCH && feet >= row + 1 - 1e-4 && !h.drop)) { ny = Math.max(ny, row + 1); land = true; }
    }
    for (let k = 0; k < this.solids.length; k++) {
      const o = this.solids[k];
      if (x1 <= o.x0 || x0 >= o.x1) continue;
      if (o.one ? h.drop > 0 && o.kind !== 'bloom' : false) continue;
      const give = o.kind === 'lift' ? 0.2 : o.kind === 'crate' ? 0.25 : 0.08;
      if (feet < o.y1 - give || ny > o.y1) continue;
      if (o.kind === 'bloom') {
        const b = this.room.buds[o.i];
        if (h.vy < -1) {
          h.y = o.y1; h.vy = b.high; h.rising = false; h.dashReady = true; h.coyote = 0; h.buf = 0; h.climb = false; h.dash = 0;
          b.squash = 18;
          this.emit('bounce', b.x, o.y1, h.id);
          return false;
        }
      }
      if (o.kind === 'crumble' && o.i >= 0) { const c = this.room.crumbles[o.i]; if (!c.left) { c.left = 34; this.emit('crumble', c.box.x + c.box.w / 2, c.box.y + 1, o.i, 0); } }
      ny = Math.max(ny, o.y1); land = true;
    }
    h.y = ny;
    if (land) h.vy = 0;
    return land;
  }

  onBranch(h: Hero): boolean {
    const row = Math.floor(h.y - 0.05);
    let any = false;
    for (let cx = Math.floor(h.x - h.hw + 0.02); cx <= Math.floor(h.x + h.hw - 0.02); cx++) { const t = this.tile(cx, row); if (firm(t)) return false; if (t === T.BRANCH) any = true; }
    for (const o of this.solids) if (h.x + h.hw > o.x0 && h.x - h.hw < o.x1 && Math.abs(o.y1 - h.y) < 0.1) { if (!o.one) return false; any = true; }
    return any;
  }

  /** Rock (not metal) right beside a hero, for claws. */
  rockBeside(h: Hero, s: number): boolean {
    const cx = Math.floor(h.x + s * (h.hw + 0.14));
    return this.tile(cx, Math.floor(h.y + 0.35)) === T.ROCK || this.tile(cx, Math.floor(h.y + h.h - 0.2)) === T.ROCK;
  }

  // ================================================================ crates

  /** Slide a crate sideways as far as it can go; returns how far it went. */
  private slide(c: Crate, i: number, dx: number): number {
    const s = dx > 0 ? 1 : -1;
    let nx = c.x + dx;
    const col = Math.floor(nx + s * c.hw - s * 1e-6);
    for (let cy = Math.floor(c.y + 0.02); cy <= Math.floor(c.y + c.h - 0.02); cy++) if (this.hard(col, cy)) nx = s > 0 ? Math.min(nx, col - c.hw) : Math.max(nx, col + 1 + c.hw);
    for (const o of this.solids) {
      if (o.one || (o.kind === 'crate' && o.i === i) || c.y + c.h <= o.y0 + 0.02 || c.y >= o.y1 - 0.02) continue;
      if (nx + c.hw <= o.x0 || nx - c.hw >= o.x1) continue;
      nx = s > 0 ? Math.max(c.x, Math.min(nx, o.x0 - c.hw)) : Math.min(c.x, Math.max(nx, o.x1 + c.hw));
    }
    for (const h of this.heroes) {
      if (h.dead || h.y >= c.y + c.h - 0.1 || h.y + h.h <= c.y + 0.05) continue;
      if (nx + c.hw <= h.x - h.hw || nx - c.hw >= h.x + h.hw || (h.x - c.x) * s < 0) continue;
      nx = s > 0 ? Math.max(c.x, Math.min(nx, h.x - h.hw - c.hw)) : Math.min(c.x, Math.max(nx, h.x + h.hw + c.hw));
    }
    const went = nx - c.x;
    // Whoever stands on it goes along.
    if (went) for (const h of this.heroes) if (!h.dead && h.ground && Math.abs(h.y - (c.y + c.h)) < 0.06 && h.x + h.hw > c.x - c.hw && h.x - h.hw < c.x + c.hw) h.x += went;
    c.x = nx;
    return went;
  }

  private crates() {
    const r = this.room;
    r.crates.forEach((c, i) => {
      if (c.hung) return;
      const w = this.waterAt(c.x, c.y + 0.1);
      if (w) {
        const sink = w.surf - c.y; // how much of it is under water
        const goal = Math.max(-3, Math.min(4, (sink - c.h * 0.62) * 5));
        c.vy += Math.max(-60 * DT, Math.min(60 * DT, goal - c.vy));
        c.vx *= 0.985;
      } else c.vy = Math.max(-18, c.vy - G * DT);
      if (c.vx) {
        const went = this.slide(c, i, c.vx * DT);
        if (Math.abs(went) < Math.abs(c.vx * DT) * 0.5) c.vx = 0;
        const f = (c.ground ? 17 : 5) * DT;
        c.vx = c.vx > 0 ? Math.max(0, c.vx - f) : Math.min(0, c.vx + f);
      }
      // Up and down.
      const was = c.ground, v = c.vy;
      let ny = c.y + c.vy * DT;
      c.ground = false;
      const x0 = c.x - c.hw + 0.03, x1 = c.x + c.hw - 0.03;
      if (c.vy <= 0) {
        const row = Math.floor(ny + 1e-9);
        for (let cx = Math.floor(x0); cx <= Math.floor(x1); cx++) {
          const t = this.tile(cx, row);
          if (firm(t) || (t === T.BRANCH && c.y >= row + 1 - 1e-4)) { ny = Math.max(ny, row + 1); c.ground = true; }
        }
        for (const o of this.solids) {
          if ((o.kind === 'crate' && o.i === i) || x1 <= o.x0 || x0 >= o.x1 || c.y < o.y1 - 0.2 || ny > o.y1) continue;
          ny = Math.max(ny, o.y1); c.ground = true;
        }
        if (c.ground) { if (!was && v < -4) this.emit('thud', c.x, ny, i, -v); c.vy = 0; }
      } else {
        const row = Math.floor(ny + c.h);
        for (let cx = Math.floor(x0); cx <= Math.floor(x1); cx++) if (this.hard(cx, row)) { ny = Math.min(ny, row - c.h); c.vy = 0; }
        for (const o of this.solids) if (!o.one && !(o.kind === 'crate' && o.i === i) && x1 > o.x0 && x0 < o.x1 && c.y + c.h <= o.y0 + 0.1 && ny + c.h > o.y0) { ny = o.y0 - c.h; c.vy = 0; }
      }
      const up = ny - c.y;
      if (up) for (const h of this.heroes) if (!h.dead && h.ground && Math.abs(h.y - (c.y + c.h)) < 0.08 && h.vy <= 0 && h.x + h.hw > c.x - c.hw && h.x - h.hw < c.x + c.hw) h.y += up;
      c.y = ny;
      const s = this.solids.find((o) => o.kind === 'crate' && o.i === i);
      if (s) { s.x0 = c.x - c.hw; s.x1 = c.x + c.hw; s.y0 = c.y; s.y1 = c.y + c.h; }
    });
  }

  // ================================================================ questions the heroes ask

  private inside(w: Water, x: number, y: number) { return x > w.box.x && x < w.box.x + w.box.w && y >= w.box.y - 0.5 && y < w.surf; }

  waterAt(x: number, y: number): Water | null {
    for (const w of this.room.waters) if (this.inside(w, x, y)) return w;
    return null;
  }

  /** Middle of a climbable vine here, or -1. */
  vineAt(x: number, y: number): number {
    for (const b of this.room.buds) {
      if (b.def.kind !== 'ladder' || b.p < 0.05) continue;
      const len = (b.def.len ?? 4) * b.p, y0 = b.def.dir === 'd' ? b.cy + 1 - len : b.cy, y1 = b.def.dir === 'd' ? b.cy + 1 : b.cy + len;
      if (x > b.cx - 0.25 && x < b.cx + 1.25 && y > y0 && y < y1 + 0.25) return b.cx + 0.5;
    }
    const cx = Math.floor(x), cy = Math.floor(y);
    if (this.tile(cx, cy) === T.IVY) return x < cx + 0.5 ? (this.tile(cx - 1, cy) === T.IVY ? x : cx + 0.5) : this.tile(cx + 1, cy) === T.IVY ? x : cx + 0.5;
    return -1;
  }

  updraftAt(x: number, y: number): number {
    for (const f of this.room.fans) if (f.on && (f.def.dir ?? 'u') === 'u' && x > f.box.x && x < f.box.x + f.box.w && y > f.box.y && y < f.box.y + f.box.h) return y > f.box.y + f.box.h - 1.2 ? 0.8 : (f.def.power ?? 8) * TEMPO;
    return 0;
  }

  windAt(h: Hero): number {
    for (const f of this.room.fans) if (f.on && f.def.dir && f.def.dir !== 'u' && h.x > f.box.x && h.x < f.box.x + f.box.w && h.y + 0.6 > f.box.y && h.y + 0.6 < f.box.y + f.box.h) return (f.def.dir === 'l' ? -1 : 1) * (f.def.power ?? 6) * TEMPO * (h.glide ? 1.15 : h.ground ? 0.3 : 1);
    return 0;
  }

  cableNear(x: number, y: number, range: number) {
    let best: { i: number; s: number; tx: number; ty: number; len: number } | null = null, d2 = range * range;
    this.room.cables.forEach((c, i) => {
      if (!c.on) return;
      for (let k = 1; k < c.pts.length; k++) {
        const a = c.pts[k - 1], b = c.pts[k], len = c.at[k] - c.at[k - 1], tx = (b.x - a.x) / len, ty = (b.y - a.y) / len;
        const u = Math.max(0, Math.min(len, (x - a.x) * tx + (y - a.y) * ty)), px = a.x + tx * u - x, py = a.y + ty * u - y, d = px * px + py * py;
        if (d < d2) { d2 = d; best = { i, s: c.at[k - 1] + u, tx, ty, len: c.len }; }
      }
    });
    return best as { i: number; s: number; tx: number; ty: number; len: number } | null;
  }

  /** Is there light here (for sun buds and against the Hush)? */
  isLit(x: number, y: number): boolean {
    const f = this.filo, r = this.room;
    const near = (px: number, py: number, d: number) => (px - x) * (px - x) + (py - y) * (py - y) < d * d;
    if (f.lit && near(f.x, f.y + 0.8, FILO_LIGHT)) return true;
    for (const c of r.coils) if ((c.spark || c.left > 0) && near(c.x, c.y, COIL_LIGHT)) return true;
    for (const l of r.lamps) if (l.on && near(l.x, l.y, l.r)) return true;
    for (const t of r.torches) if (t.on && near(t.x, t.y, t.r)) return true;
    if (this.burst > 0 && near(this.bx, this.by, BURST_R)) return true;
    return false;
  }

  clear(x0: number, y0: number, x1: number, y1: number) {
    const dx = x1 - x0, dy = y1 - y0, n = Math.ceil(Math.sqrt(dx * dx + dy * dy) * 4);
    for (let i = 1; i < n; i++) if (this.hard(Math.floor(x0 + (dx * i) / n), Math.floor(y0 + (dy * i) / n))) return false;
    return true;
  }

  // ================================================================ powers

  /** What the power key would do for this hero right now. */
  focus(h: Hero): Focus | null {
    const r = this.room, x = h.x, y = h.y + 0.6;
    let best: Focus | null = null, d2 = REACH * REACH;
    const look = (kind: Focus['kind'], i: number, px: number, py: number, ok: boolean, k = 1) => {
      const d = ((px - x) * (px - x) + (py - y) * (py - y)) * k;
      if (d < d2) { d2 = d; best = { kind, i, x: px, y: py, ok }; }
    };
    r.levers.forEach((l, i) => look('lever', i, l.x, l.y, true));
    if (h.id === BURR) r.buds.forEach((b, i) => look('bud', i, b.x, b.y, b.order > 0 || !b.def.sun || this.isLit(b.x, b.y)));
    else r.coils.forEach((c, i) => look('coil', i, c.x, c.y, true));
    for (const w of r.wardens) if ((h.id === BURR && w.phase === 3) || (h.id === FILO && w.phase === 4 && h.spark === 0)) look('fist', 0, w.hx, w.y + 1.2, true, 0.45);
    if (!best && h.id === FILO && h.spark === 0) { const c = this.cableNear(x, h.y + 0.75, CABLE_REACH); if (c) best = { kind: 'cable', i: c.i, x, y, ok: true }; }
    return best;
  }

  power(h: Hero) {
    const r = this.room, f = this.focus(h);
    if (!f) {
      if (h.id === FILO && h.spark) {
        // Calling it back under water would be the end of him.
        if (this.waterAt(h.x, h.y + 0.3)) this.emit('asleep', h.x, h.y + 1, h.id);
        else this.takeSpark(true);
      }
      return;
    }
    switch (f.kind) {
      case 'lever': { const l = r.levers[f.i]; l.on = !l.on; this.emit('lever', l.x, l.y, f.i, l.on ? 1 : 0); break; }
      case 'bud': {
        const b = r.buds[f.i];
        if (b.order) { b.order = 0; this.emit('wither', b.x, b.y, f.i); break; }
        if (!f.ok) { this.emit('asleep', b.x, b.y, h.id); break; }
        const grown = r.buds.filter((o) => o.order).sort((p, q) => p.order - q.order);
        if (grown.length >= LEAVES) { grown[0].order = 0; this.emit('wither', grown[0].x, grown[0].y, r.buds.indexOf(grown[0])); }
        b.order = this.order++; b.dark = 0;
        this.emit('grow', b.x, b.y, f.i);
        break;
      }
      case 'coil': {
        const c = r.coils[f.i];
        if (c.spark) { if (this.waterAt(h.x, h.y + 0.3)) this.emit('asleep', h.x, h.y + 1, h.id); else this.takeSpark(true); break; }
        // Straight from one machine to the next works too.
        if (h.spark) r.coils[h.spark - 1].spark = false;
        c.spark = true; h.spark = f.i + 1; h.dash = 0;
        this.emit('spark', c.x, c.y, f.i, h.spark);
        break;
      }
      case 'cable': h.tryZip(this, CABLE_REACH); break;
      case 'fist': {
        const w = r.wardens[0];
        if (h.id === BURR) { w.phase = 4; w.t = 0; this.emit('bound', w.hx, w.y + 1); }
        else { w.phase = 5; w.t = 0; w.hits++; this.emit('crack', w.hx, w.y + 1.4, 0, w.hits); }
        break;
      }
    }
  }

  takeSpark(tell: boolean) {
    const f = this.filo;
    if (!f.spark) return;
    const c = this.room.coils[f.spark - 1];
    if (c) { c.spark = false; if (tell) this.emit('recall', c.x, c.y, f.spark - 1); }
    f.spark = 0; f.dashReady = true;
  }

  /** Burr's vine: swing from a ring, or pull a crate closer. `again` = still trying: only rings, and no noise. */
  whip(h: Hero, again = false): boolean {
    const r = this.room, x = h.x, y = h.y + 0.7;
    let best = -1, d2 = GRAB_RANGE * GRAB_RANGE;
    r.ch.hooks.forEach((k, i) => {
      if (k.y < y - 0.5) return;
      const dx = k.x - x, dy = k.y - y;
      // Rings in front come first.
      const d = (dx * dx + dy * dy) * (dx * h.face >= -0.5 ? 1 : 1.8);
      if (d < d2 && this.clear(x, y, k.x, k.y)) { d2 = d; best = i; }
    });
    if (best >= 0) { h.grab(this, best, r.ch.hooks[best].x, r.ch.hooks[best].y); return true; }
    if (again) return false;
    let pick = -1, near = 8;
    r.crates.forEach((c, i) => {
      const dx = Math.abs(c.x - x);
      if (!c.hung && dx < near && dx > c.hw + h.hw + 0.05 && Math.abs(c.y + c.h / 2 - y) < 1.4 && this.clear(x, y, c.x, c.y + c.h / 2)) { near = dx; pick = i; }
    });
    if (pick >= 0) { const c = r.crates[pick]; c.vx = c.x > x ? -10.5 : 10.5; h.face = c.x > x ? 1 : -1; this.emit('whip', c.x, c.y + c.h / 2, pick); return true; }
    this.emit('whip', x + h.face * 2.6, y + 0.6, -1);
    return false;
  }

  // ================================================================ creatures, dangers, prizes

  private husks() {
    const r = this.room;
    for (const k of r.husks) {
      if (k.flip > 0) k.flip--;
      k.vy = Math.max(-16, k.vy - G * DT);
      let ny = k.y + k.vy * DT;
      const row = Math.floor(ny + 1e-9), cx = Math.floor(k.x);
      const t = this.tile(cx, row);
      if ((firm(t) || t === T.BRANCH) && k.y >= row + 1 - 1e-4) { ny = row + 1; k.vy = 0; }
      k.y = ny;
      if (!k.flip && k.vy === 0) {
        const nx = k.x + k.dir * (k.def.speed ?? 2.1) * DT, ahead = Math.floor(nx + k.dir * 0.55);
        const wall = this.hard(ahead, Math.floor(k.y + 0.3)) || !this.free(nx - 0.5, nx + 0.5, k.y + 0.05, k.y + 0.8);
        const under = this.tile(ahead, Math.floor(k.y - 0.5));
        if (wall || !(firm(under) || under === T.BRANCH)) k.dir = -k.dir;
        else k.x = nx;
      }
      if (k.flip) continue;
      for (const h of this.heroes) {
        if (h.dead || h.inv > 0 || h.act === 5 || Math.abs(h.x - k.x) > h.hw + 0.5 || h.y > k.y + 0.85 || h.y + h.h < k.y) continue;
        const stomp = h.vy < -2 && h.y > k.y + 0.3;
        if (stomp || h.dash > 0 || h.zip >= 0) {
          k.flip = 330;
          if (stomp) { h.vy = (h.inp & JUMP ? 21 : 13) * TEMPO; h.rising = false; h.dashReady = true; h.dash = 0; h.y = Math.max(h.y, k.y + 0.8); }
          this.emit('flip', k.x, k.y + 0.4, r.husks.indexOf(k));
        } else hurt(this, h, k.x);
      }
    }
  }

  private warden() {
    for (const w of this.room.wardens) {
      w.t++;
      const quick = 1 + w.hits * 0.18;
      if (w.wave >= 0) { // runs along the floor to both sides: jump
        w.wave += 9 * DT;
        for (const h of this.heroes) { const d = h.x - w.hx; if (!h.dead && h.y < w.y + 0.45 && Math.abs((d < 0 ? -d : d) - w.wave) < 0.35 + h.hw) h.die(this); }
        if (w.wave > 13) w.wave = -1;
      }
      if (w.hits >= 3) { if (w.phase !== 9) { w.phase = 9; w.t = 0; } continue; }
      const a = this.heroes[w.side > 0 ? 0 : 1], b = this.heroes[w.side > 0 ? 1 : 0], prey = a.dead ? b : a;
      const lo = w.x - w.w / 2 + FIST.w / 2, hi = w.x + w.w / 2 - FIST.w / 2;
      switch (w.phase) {
        case 0: { // follows someone from above
          const goal = Math.max(lo, Math.min(hi, prey.x)), v = 9 * quick * DT;
          w.hx = w.hx < goal ? Math.min(goal, w.hx + v) : Math.max(goal, w.hx - v);
          if (w.t > 110 / quick) { w.phase = 1; w.t = 0; }
          break;
        }
        case 1: if (w.t > 34 / quick) { w.phase = 2; w.t = 0; } break; // draws back
        case 2: // comes down
          if (w.t >= 9) { w.phase = 3; w.t = 0; this.emit('slam', w.hx, w.y); if (w.hits > 0) w.wave = FIST.w / 2; }
          else if (w.t > 4) for (const h of this.heroes) if (!h.dead && Math.abs(h.x - w.hx) < FIST.w / 2 + h.hw - 0.1 && h.y < w.y + FIST.h + FIST.up * (1 - w.t / 9)) h.die(this);
          break;
        case 3: if (w.t > 150 / quick) { w.phase = 5; w.t = 0; } break; // stuck: Burr can tie it down
        case 4: if (w.t > 330) { w.phase = 5; w.t = 0; this.emit('freed', w.hx, w.y); } break; // tied: Filo can crack it
        case 5: if (w.t > 55) { w.phase = 0; w.t = 0; w.side = -w.side; } break; // lifts off
      }
    }
  }

  private touch() {
    const r = this.room;
    for (const h of this.heroes) {
      if (h.dead) continue;
      const x0 = h.x - h.hw, x1 = h.x + h.hw, y0 = h.y, y1 = h.y + h.h;
      const in4 = (a: number, b: number, c: number, d: number) => x1 > a && x0 < b && y1 > c && y0 < d;
      let dead = false;
      for (let cy = Math.floor(y0); cy <= Math.floor(y1) && !dead; cy++) for (let cx = Math.floor(x0); cx <= Math.floor(x1); cx++) {
        const t = this.tile(cx, cy);
        if (t < T.THORN_UP || t > T.THORN_LEFT) continue;
        if (t === T.THORN_UP ? in4(cx + 0.16, cx + 0.84, cy, cy + 0.42) : t === T.THORN_DOWN ? in4(cx + 0.16, cx + 0.84, cy + 0.58, cy + 1)
          : t === T.THORN_RIGHT ? in4(cx, cx + 0.42, cy + 0.16, cy + 0.84) : in4(cx + 0.58, cx + 1, cy + 0.16, cy + 0.84)) dead = true;
      }
      for (const w of r.waters) {
        if (!(h.x > w.box.x && h.x < w.box.x + w.box.w && y0 < w.surf - 0.28 && y1 > w.box.y)) continue;
        if (h.id === FILO && h.spark === 0) { this.emit('fizz', h.x, w.surf, 1); dead = true; }
        if (h.id === BURR && w.live) dead = true;
      }
      for (const a of r.arcs) {
        if (!a.on) continue;
        const b = a.box, tall = b.h >= b.w;
        if (tall ? !in4(b.x + 0.3, b.x + b.w - 0.3, b.y, b.y + b.h) : !in4(b.x, b.x + b.w, b.y + 0.3, b.y + b.h - 0.3)) continue;
        if (h.id === BURR || h.spark) dead = true;
        else if (!h.dashReady && h.dash === 0) { h.dashReady = true; this.emit('arc', h.x, h.y + 0.7); }
      }
      for (const t of r.tides) {
        if (!t.going) continue;
        if (t.def.dir === 'r' ? h.x < t.pos - 0.4 : t.def.dir === 'l' ? h.x > t.pos + 0.4 : h.y < t.pos - 0.4) dead = true;
      }
      if (r.dark) {
        if (this.isLit(h.x, h.y + 0.6)) h.dread = Math.max(0, h.dread - 2.4 * DT);
        else if ((h.dread += DT / 1.7) >= 1) dead = true;
      }
      if (dead) { h.die(this); continue; }
      if (h.ground && this.firmGround(h)) { h.sx = h.x; h.sy = h.y; }
      r.ch.seeds.forEach((s, i) => {
        const bit = 1 << (this.seedBase(this.ci) + i);
        if (!(this.seeds & bit) && in4(s.x - 0.5, s.x + 0.5, s.y - 0.5, s.y + 0.5)) { this.seeds |= bit; this.emit('seed', s.x, s.y, this.seedBase(this.ci) + i); }
      });
    }
    r.plates.forEach((p, i) => {
      const b = p.box;
      let on = false;
      for (const h of this.heroes) if (!h.dead && !(p.def.heavy && h.id === FILO) && h.x + h.hw > b.x + 0.1 && h.x - h.hw < b.x + b.w - 0.1 && h.y < b.y + 0.35 && h.y > b.y - 0.3) on = true;
      for (const c of r.crates) if (c.x + c.hw > b.x + 0.15 && c.x - c.hw < b.x + b.w - 0.15 && c.y < b.y + 0.35 && c.y > b.y - 0.3) on = true;
      if (on !== p.down) { p.down = on; this.emit('plate', b.x + b.w / 2, b.y, i, on ? 1 : 0); }
    });
  }

  /** Number of the first glowseed of a room, counting through the level. */
  seedBase(ci: number) { let n = 0; for (let i = 0; i < ci; i++) n += this.level.chambers[i].seeds.length; return n; }

  private gate() {
    const r = this.room, e = r.ch.exit, last = this.ci === this.rooms.length - 1;
    const there = (h: Hero) => !h.dead && h.x > e.x && h.x < e.x + e.w + 0.5 && h.y > e.y && h.y < e.y + e.h;
    if (!r.gateOpen && there(this.burr) && there(this.filo)) {
      r.gateOpen = true;
      this.takeSpark(true);
      this.emit('gate', r.ch.gate.x, r.ch.gate.y, this.ci);
    }
    if (r.gateOpen && r.gate < 1) r.gate = Math.min(1, r.gate + DT * 1.7);
    if (last) { if (r.gate >= 1 && !this.done) { this.done = 1; this.emit('done', r.ch.gate.x, r.ch.gate.y); } return; }
    const x = r.ch.gate.x + 1.45;
    if (r.gate >= 1 && !this.burr.dead && !this.filo.dead && this.burr.x > x && this.filo.x > x) {
      this.ci++;
      this.room.reset();
      this.filo.spark = 0; this.burst = 0;
      for (const h of this.heroes) h.hp = HP;
      for (const h of this.heroes) h.sx = -1;
      this.emit('chamber', this.burr.x, this.burr.y, this.ci);
    }
  }

  /** Real ground, not something that moves or grows, with a step of room to both sides. */
  private firmGround(h: Hero): boolean {
    const cx = Math.floor(h.x), row = Math.floor(h.y - 0.5);
    if (Math.abs(h.y - row - 1) > 0.02) return false;
    for (let x = cx - 1; x <= cx + 1; x++) { const t = this.tile(x, row), on = this.tile(x, row + 1); if (!(firm(t) || t === T.BRANCH) || (on >= T.THORN_UP && on <= T.THORN_LEFT)) return false; }
    return true;
  }

  /** Back to the last safe spot, or to the entrance when that spot is no longer safe. */
  respawn(h: Hero) {
    if (this.room.strict) { this.resetRoom(); return; }
    let s = this.spawnOf(h);
    const b = this.room.ch.box, x = h.sx, y = h.sy;
    if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h && this.free(x - h.hw, x + h.hw, y + 0.02, y + h.h) && !this.waterAt(x, y + 0.5)
      && !(this.room.dark && !this.isLit(x, y + 0.6)) && !this.room.tides.some((t) => t.going) && !this.room.arcs.some((a) => x + 1 > a.box.x && x - 1 < a.box.x + a.box.w && y + 2 > a.box.y && y < a.box.y + a.box.h)) s = { x, y };
    h.place(s.x, s.y);
    h.inv = 50;
    if (h.id === FILO) h.spark = 0;
    this.emit('respawn', h.x, h.y + 0.6, h.id);
  }

  resetRoom() {
    this.room.reset();
    this.toEntry();
    this.emit('reset', this.burr.x, this.burr.y);
  }
}
