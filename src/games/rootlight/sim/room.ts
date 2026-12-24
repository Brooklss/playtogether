/** One room at play time: its machines and everything about them that can change. */
import { FOE, syncCombat, type Foe, type Perch, type Rope, type Shot, type Target, type Thicket, type Torch } from './combat';
import { DT, HERO_G, type EntDef, type Expr } from './defs';
import type { Box, Chamber, Placed } from './level';
import type { StateIO } from './state';

type Def<K extends EntDef['t']> = Extract<EntDef, { t: K }>;
/** a&!b|c → [[a, !b], [c]] with signal numbers (negative = not). */
type Logic = number[][];

export interface Bud { def: Def<'bud'>; x: number; y: number; cx: number; cy: number; tx: number; ty: number; sig: number; from: Logic | null; high: number; order: number; p: number; dark: number; squash: number }
export interface Coil { def: Def<'coil'>; x: number; y: number; sig: number; spark: boolean; left: number }
export interface Plate { def: Def<'plate'>; box: Box; sig: number; down: boolean }
export interface Lever { x: number; y: number; sig: number; on: boolean; start: boolean }
export interface Door { box: Box; when: Logic; open: number }
export interface Arc { def: Def<'arc'>; box: Box; when: Logic | null; on: boolean }
export interface Lift { def: Def<'lift'>; box: Box; when: Logic | null; u: number; dir: number; rest: number; x: number; y: number; dx: number; dy: number }
export interface Crate { x0: number; y0: number; hw: number; h: number; x: number; y: number; vx: number; vy: number; ground: boolean; hung: boolean }
export interface Cable { pts: { x: number; y: number }[]; at: number[]; len: number; when: Logic | null; on: boolean }
export interface Fan { def: Def<'fan'>; box: Box; when: Logic | null; on: boolean }
export interface Lamp { x: number; y: number; r: number; when: Logic | null; on: boolean }
export interface Crumble { box: Box; left: number; gone: number }
export interface Husk { def: Def<'husk'>; x0: number; y0: number; x: number; y: number; vy: number; dir: number; flip: number }
export interface Water { box: Box; base: number; surf: number; when: Logic | null; alt: number; speed: number; live: boolean }
export interface Tide { def: Def<'tide'>; when: Logic | null; start: number; pos: number; wait: number; going: boolean }
export interface Latch { when: Logic; sig: number; on: boolean }
export interface Warden { x: number; y: number; w: number; sig: number; phase: number; t: number; hx: number; side: number; hits: number; from: number; wave: number }
export interface Solid { x0: number; x1: number; y0: number; y1: number; one: boolean; kind: 'door' | 'crate' | 'bridge' | 'lift' | 'bloom' | 'crumble' | 'gate' | 'thicket' | 'perch'; i: number }

/** Water stands a little below the edge of its basin. */
const LIP = 0.3;

export class Room {
  buds: Bud[] = []; coils: Coil[] = []; plates: Plate[] = []; levers: Lever[] = []; doors: Door[] = []; arcs: Arc[] = []; lifts: Lift[] = [];
  crates: Crate[] = []; cables: Cable[] = []; fans: Fan[] = []; lamps: Lamp[] = []; crumbles: Crumble[] = []; husks: Husk[] = [];
  waters: Water[] = []; tides: Tide[] = []; latches: Latch[] = []; wardens: Warden[] = [];
  foes: Foe[] = []; thickets: Thicket[] = []; targets: Target[] = []; torches: Torch[] = []; ropes: Rope[] = [];
  /** In the air right now, and arrows that can be stood on. */
  shots: Shot[] = []; perches: Perch[] = [];
  dark: boolean; strict: boolean;
  /** Signals, recomputed from the machines every step. */
  sig: Uint8Array;
  names = new Map<string, number>();
  /** Machine behind a letter of the drawing. */
  byKey = new Map<string, { kind: string; i: number }>();
  gate = 0;
  gateOpen = false;
  t = 0;

  constructor(readonly ch: Chamber) {
    this.dark = !!ch.def.dark;
    this.strict = !!ch.def.strict;
    const at = new Map(ch.placed.filter((p) => p.key).map((p) => [p.key, p.box]));
    this.waters = ch.waters.map((box) => ({ box, base: box.y + box.h - LIP, surf: 0, when: null, alt: 0, speed: 2, live: false }));
    for (const p of ch.placed) this.add(p, at);
    for (const p of ch.placed) if (p.def.t === 'rope') { const c = this.byKey.get(p.def.holds); if (c?.kind !== 'crate') throw new Error(`rope holds "${p.def.holds}", which is not a crate`); this.ropes.push({ box: p.box, crate: c.i, cut: false }); }
    this.sig = new Uint8Array(this.names.size + 1);
    this.reset();
  }

  private id(name: string) {
    let n = this.names.get(name);
    if (n === undefined) this.names.set(name, (n = this.names.size + 1));
    return n;
  }
  private expr(e: Expr): Logic {
    return e.split('|').map((a) => a.split('&').map((s) => (s.trim()[0] === '!' ? -this.id(s.trim().slice(1)) : this.id(s.trim()))));
  }
  private maybe(e?: Expr) { return e ? this.expr(e) : null; }

  private add(p: Placed, at: Map<string, Box>) {
    const d = p.def, b = p.box, x = b.x + b.w / 2, y = b.y + b.h / 2;
    const put = <X>(list: X[], v: X, kind: string) => { if (p.key) this.byKey.set(p.key, { kind, i: list.length }); list.push(v); };
    switch (d.t) {
      case 'bud': {
        const to = d.to ? at.get(d.to) : undefined;
        if (d.to && !to) throw new Error(`nerve goes to "${d.to}", which is not in the drawing`);
        const v2 = 2 * HERO_G * (d.high ?? 5.5);
        put(this.buds, { def: d, x, y, cx: b.x, cy: b.y, tx: to ? to.x + to.w / 2 : x, ty: to ? to.y + to.h / 2 : y, sig: d.sig ? this.id(d.sig) : 0, from: this.maybe(d.from), high: Math.sqrt(v2), order: 0, p: 0, dark: 0, squash: 0 }, 'bud');
        break;
      }
      case 'coil': put(this.coils, { def: d, x, y, sig: this.id(d.sig), spark: false, left: 0 }, 'coil'); break;
      case 'plate': put(this.plates, { def: d, box: b, sig: this.id(d.sig), down: false }, 'plate'); break;
      case 'lever': put(this.levers, { x, y, sig: this.id(d.sig), on: !!d.on, start: !!d.on }, 'lever'); break;
      case 'door': put(this.doors, { box: b, when: this.expr(d.when), open: 0 }, 'door'); break;
      case 'arc': put(this.arcs, { def: d, box: b, when: this.maybe(d.when), on: false }, 'arc'); break;
      case 'lift': put(this.lifts, { def: d, box: b, when: this.maybe(d.when), u: 0, dir: 1, rest: 0, x: b.x, y: b.y + 1, dx: 0, dy: 0 }, 'lift'); break;
      case 'crate': put(this.crates, { x0: x, y0: b.y, hw: (d.w ?? 1.3) / 2, h: d.w ?? 1.3, x, y: b.y, vx: 0, vy: 0, ground: false, hung: false }, 'crate'); break;
      case 'cable': {
        const pts = [{ x, y }, ...[...d.to].map((k) => { const q = at.get(k); if (!q) throw new Error(`cable goes to "${k}", which is not in the drawing`); return { x: q.x + q.w / 2, y: q.y + q.h / 2 }; })];
        const lens = [0];
        for (let i = 1; i < pts.length; i++) { const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y; lens.push(lens[i - 1] + Math.sqrt(dx * dx + dy * dy)); }
        put(this.cables, { pts, at: lens, len: lens[lens.length - 1], when: this.maybe(d.when), on: false }, 'cable');
        break;
      }
      case 'fan': put(this.fans, { def: d, box: b, when: this.maybe(d.when), on: false }, 'fan'); break;
      case 'lamp': put(this.lamps, { x, y, r: d.r ?? 5, when: this.maybe(d.when), on: false }, 'lamp'); break;
      case 'crumble': put(this.crumbles, { box: b, left: 0, gone: 0 }, 'crumble'); break;
      case 'husk': put(this.husks, { def: d, x0: x, y0: b.y, x, y: b.y, vy: 0, dir: d.dir ?? 1, flip: 0 }, 'husk'); break;
      case 'water': {
        const w = this.waters.find((q) => b.x + b.w >= q.box.x && b.x <= q.box.x + q.box.w && b.y + b.h >= q.box.y && b.y <= q.box.y + q.box.h);
        if (!w) throw new Error('"water" letter does not touch any water');
        w.when = this.expr(d.when); w.alt = d.alt; w.speed = d.speed ?? 2;
        break;
      }
      case 'tide': {
        const r = this.ch.box, start = d.dir === 'r' ? r.x - 4 : d.dir === 'l' ? r.x + r.w + 4 : r.y - 2;
        put(this.tides, { def: d, when: this.maybe(d.when), start, pos: start, wait: 0, going: false }, 'tide');
        break;
      }
      case 'latch': this.latches.push({ when: this.expr(d.when), sig: this.id(d.sig), on: false }); break;
      case 'warden': put(this.wardens, { x, y: b.y, w: b.w, sig: this.id(d.sig), phase: 0, t: 0, hx: x, side: 1, hits: 0, from: x, wave: -1 }, 'warden'); break;
      case 'foe': put(this.foes, { def: d, sig: d.sig ? this.id(d.sig) : 0, x0: x, y0: b.y, x, y: b.y, vx: 0, vy: 0, dir: d.dir ?? 1, here: false, when: d.when ? this.expr(d.when) : null, hp: 0, state: 0, t: 0, stun: 0, root: 0, hit: 0, turn: 0, stop: 0 }, 'foe'); break;
      case 'thicket': put(this.thickets, { box: b, hp: 2, hard: !!d.hard, burn: 0 }, 'thicket'); break;
      case 'target': put(this.targets, { x, y, sig: this.id(d.sig), on: false, left: 0, hold: d.hold ?? 0 }, 'target'); break;
      case 'torch': put(this.torches, { x, y, sig: d.sig ? this.id(d.sig) : 0, on: !!d.on, left: 0, hold: d.hold ?? 0, r: d.r ?? 5.2, start: !!d.on }, 'torch'); break;
      case 'rope': case 'point': break;
    }
  }

  /** Everything back to how the room is when you enter it. */
  reset() {
    this.gate = 0; this.gateOpen = false; this.t = 0;
    for (const b of this.buds) { b.order = 0; b.p = 0; b.dark = 0; b.squash = 0; }
    for (const c of this.coils) { c.spark = false; c.left = 0; }
    for (const p of this.plates) p.down = false;
    for (const l of this.levers) l.on = l.start;
    for (const d of this.doors) d.open = 0;
    for (const l of this.lifts) { l.u = 0; l.dir = 1; l.rest = 0; l.dx = l.dy = 0; this.placeLift(l); }
    for (const c of this.crates) { c.x = c.x0; c.y = c.y0; c.vx = c.vy = 0; c.ground = false; c.hung = false; }
    for (const o of this.ropes) { o.cut = false; this.crates[o.crate].hung = true; }
    this.foes.forEach((f, i) => { f.x = f.x0; f.y = f.y0; f.vx = f.vy = 0; f.dir = f.def.dir ?? 1; f.hp = f.def.hp ?? FOE[f.def.kind].hp; f.here = !f.when; f.state = f.stun = f.root = f.hit = f.turn = f.stop = 0; f.t = (i * 23) % 60; });
    for (const t of this.thickets) { t.hp = 2; t.burn = 0; }
    for (const t of this.targets) { t.on = false; t.left = 0; }
    for (const t of this.torches) { t.on = t.start; t.left = 0; }
    this.shots = []; this.perches = [];
    for (const c of this.crumbles) { c.left = 0; c.gone = 0; }
    for (const h of this.husks) { h.x = h.x0; h.y = h.y0; h.vy = 0; h.dir = h.def.dir ?? 1; h.flip = 0; }
    for (const t of this.tides) { t.pos = t.start; t.wait = 0; t.going = false; }
    for (const l of this.latches) l.on = false;
    for (const w of this.wardens) { w.phase = 0; w.t = 0; w.hx = w.x; w.side = 1; w.hits = 0; w.from = w.x; w.wave = -1; }
    this.signals();
    for (const w of this.waters) { w.surf = w.base + (w.when && this.test(w.when) ? w.alt : 0); w.live = false; }
  }

  placeLift(l: Lift) {
    l.x = l.box.x + l.u * (l.def.dx ?? 0);
    l.y = l.box.y + 1 + l.u * (l.def.dy ?? 0);
  }

  sync(io: StateIO) {
    this.gate = io.n(this.gate); this.gateOpen = io.b(this.gateOpen); this.t = io.n(this.t);
    for (const b of this.buds) { b.order = io.n(b.order); b.p = io.n(b.p); b.dark = io.n(b.dark); b.squash = io.n(b.squash); }
    for (const c of this.coils) { c.spark = io.b(c.spark); c.left = io.n(c.left); }
    for (const p of this.plates) p.down = io.b(p.down);
    for (const l of this.levers) l.on = io.b(l.on);
    for (const d of this.doors) d.open = io.n(d.open);
    for (const l of this.lifts) { l.u = io.n(l.u); l.dir = io.n(l.dir); l.rest = io.n(l.rest); if (io.reading) this.placeLift(l); }
    for (const c of this.crates) { c.x = io.n(c.x); c.y = io.n(c.y); c.vx = io.n(c.vx); c.vy = io.n(c.vy); c.ground = io.b(c.ground); c.hung = io.b(c.hung); }
    for (const c of this.crumbles) { c.left = io.n(c.left); c.gone = io.n(c.gone); }
    for (const h of this.husks) { h.x = io.n(h.x); h.y = io.n(h.y); h.vy = io.n(h.vy); h.dir = io.n(h.dir); h.flip = io.n(h.flip); }
    for (const w of this.waters) { w.surf = io.n(w.surf); w.live = io.b(w.live); }
    for (const t of this.tides) { t.pos = io.n(t.pos); t.wait = io.n(t.wait); t.going = io.b(t.going); }
    for (const l of this.latches) l.on = io.b(l.on);
    for (const w of this.wardens) { w.phase = io.n(w.phase); w.t = io.n(w.t); w.hx = io.n(w.hx); w.side = io.n(w.side); w.hits = io.n(w.hits); w.from = io.n(w.from); w.wave = io.n(w.wave); }
    syncCombat(io, this);
    if (io.reading) this.signals();
  }

  test(e: Logic | null): boolean {
    if (!e) return true;
    for (const all of e) {
      let ok = true;
      for (const s of all) if (s > 0 ? !this.sig[s] : this.sig[-s]) { ok = false; break; }
      if (ok) return true;
    }
    return false;
  }

  /** Who is on? Machines first, then vines that carry current (a few hops). */
  signals() {
    const s = this.sig;
    if (!s) return;
    s.fill(0);
    for (const c of this.coils) if (c.spark || c.left > 0) s[c.sig] = 1;
    for (const p of this.plates) if (p.down) s[p.sig] = 1;
    for (const l of this.levers) if (l.on) s[l.sig] = 1;
    for (const l of this.latches) if (l.on) s[l.sig] = 1;
    for (const w of this.wardens) if (w.hits >= 3) s[w.sig] = 1;
    for (const t of this.targets) if (t.on) s[t.sig] = 1;
    for (const t of this.torches) if (t.on && t.sig) s[t.sig] = 1;
    for (const f of this.foes) if (f.sig && !s[f.sig] && !this.foes.some((o) => o.sig === f.sig && o.hp > 0)) s[f.sig] = 1;
    for (let hop = 0; hop < 4; hop++) for (const b of this.buds) if (b.sig && b.p >= 1 && this.test(b.from)) s[b.sig] = 1;
    for (const c of this.cables) c.on = this.test(c.when);
    for (const l of this.lamps) l.on = this.test(l.when);
    for (const a of this.arcs) a.on = this.test(a.when) && this.beat(a.def.on, a.def.off, a.def.phase);
    for (const f of this.fans) f.on = this.test(f.when) && this.beat(f.def.on, f.def.off, f.def.phase);
  }

  /** Machines that switch on and off by themselves. */
  private beat(on?: number, off?: number, phase = 0) {
    if (!on || !off) return true;
    const t = this.t * DT + phase, all = on + off;
    return t - Math.floor(t / all) * all < on;
  }

  /** Point on a cable, `s` along its length, and its direction. */
  cableAt(c: Cable, s: number, out: { x: number; y: number; tx: number; ty: number }) {
    let i = 1;
    while (i < c.at.length - 1 && s > c.at[i]) i++;
    const a = c.pts[i - 1], b = c.pts[i], len = c.at[i] - c.at[i - 1], k = (s - c.at[i - 1]) / len;
    out.x = a.x + (b.x - a.x) * k; out.y = a.y + (b.y - a.y) * k;
    out.tx = (b.x - a.x) / len; out.ty = (b.y - a.y) / len;
    return out;
  }
}
