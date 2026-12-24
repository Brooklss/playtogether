/**
 * Plays Rootlight by itself. Every room has a short recipe ("solve") such as
 *
 *   B1 Be F2 Fe w30 G
 *
 *   B1 / F1   Burr / Filo walks, jumps, climbs… to the digit 1 in the drawing
 *   B@k       the same, to the letter k
 *   Be / Fe   press the power key          Bs / Fs   press the skill key
 *   Bj        jump on the spot             w30       wait 30 frames
 *   BR20      hold keys (L R U D J S E) for a number of frames, e.g. BRJ20
 *   B:R / B:  keep holding keys during the steps that follow / let go
 *   BxRU      a full arrow to the upper right (keys L R U D say where)
 *   FcR FxU   three cuts to the right, one cut upwards       FhR   the wave of light
 *   K  Kab    fight until all creatures (or a and b) are gone
 *   P3        wait until the Warden is in its phase 3 (see World.warden)
 *   G         both walk to the gate and through it
 *
 * How to get somewhere is worked out by a search over the real game rules, so
 * a room that passes can really be finished with the keys a player has.
 */
import { CHARGE, DRAW, alive } from '../../src/games/rootlight/sim/combat';
import { ATTACK, BURR, D, FILO, JUMP, L, POWER, R, SKILL, T, U, type HeroId } from '../../src/games/rootlight/sim/defs';
import type { Hero } from '../../src/games/rootlight/sim/hero';
import { World } from '../../src/games/rootlight/sim/world';

export type Keys = [number, number];
interface Node { s: Float64Array; g: number; f: number; up: Node | null; keys: number[]; }

const KEYS: Record<string, number> = { L, R, U, D, J: JUMP, S: SKILL, E: POWER };
const STEP = 5;

class Heap {
  a: Node[] = [];
  get size() { return this.a.length; }
  push(n: Node) {
    const a = this.a;
    let i = a.push(n) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= n.f) break; a[i] = a[p]; i = p; }
    a[i] = n;
  }
  pop(): Node {
    const a = this.a, top = a[0], last = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) { let c = i * 2 + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1].f < a[c].f) c++; if (a[c].f >= last.f) break; a[i] = a[c]; i = c; }
      a[i] = last;
    }
    return top;
  }
}

export class Solver {
  log: Keys[] = [];
  held: Keys = [0, 0];
  stats = { nodes: 0 };
  constructor(readonly w: World, readonly limit = +(process.env.LIMIT ?? 60000)) {}

  tick(a: number, b: number) {
    this.w.step(a | this.held[0], b | this.held[1]);
    this.log.push([a | this.held[0], b | this.held[1]]);
  }
  private one(id: HeroId, k: number) { this.tick(id === BURR ? k : 0, id === FILO ? k : 0); }

  /** Run a room's recipe. Throws with a readable message when a step can't be done. */
  room(recipe: string) {
    const w = this.w, ci = w.ci;
    for (const tok of recipe.trim().split(/\s+/)) {
      if (process.env.TRACE) console.log(`${tok.padEnd(6)} from Burr ${this.where(w.burr)} | Filo ${this.where(w.filo)}${w.room.crates.map((c, i) => ` | crate ${i} ${(c.x - w.room.ch.box.x).toFixed(1)},${(w.room.ch.box.h - (c.y - w.room.ch.box.y) - 1).toFixed(1)}`).join('')}`);
      try { this.token(tok); } catch (e) { throw new Error(`${w.level.def.id} room ${ci + 1}, step "${tok}": ${(e as Error).message}`); }
      if (tok !== 'G' && (w.burr.dead || w.filo.dead)) throw new Error(`${w.level.def.id} room ${ci + 1}, step "${tok}": ${w.burr.dead ? 'Burr' : 'Filo'} died at ${this.where(w.burr.dead ? w.burr : w.filo)}`);
    }
  }
  private where(h: Hero) { const b = this.w.room.ch.box; return `column ${(h.x - b.x).toFixed(1)}, row ${(b.h - (h.y - b.y) - 1).toFixed(1)}`; }

  private token(tok: string) {
    const w = this.w, ch = w.room.ch;
    if (tok === 'G') return this.leave();
    if (/^w\d+$/.test(tok)) { for (let i = 0; i < +tok.slice(1); i++) this.tick(0, 0); return; }
    if (/^P\d$/.test(tok)) { for (let i = 0; i < 900 && w.room.wardens[0].phase !== +tok[1]; i++) this.tick(0, 0); return; }
    if (tok[0] === 'K') return this.fight([...tok.slice(1)]);
    const id: HeroId = tok[0] === 'B' ? BURR : FILO, rest = tok.slice(1);
    // Weapons: BxRU a full arrow to the upper right, FcR three cuts to the right, FxU one cut upwards, FhR the wave of light.
    const arm = /^([xch])([LRUD]*)$/.exec(rest);
    if (arm) {
      const k = [...arm[2]].reduce((m, c) => m | KEYS[c], 0), side = k & (L | R), aim = (n: number, key: number) => { for (let i = 0; i < n; i++) this.one(id, key); };
      if (id === BURR) { aim(DRAW + 4, k | ATTACK); aim(1, 0); aim(26, 0); }
      else if (arm[1] === 'h') { aim(2, side); aim(CHARGE + 3, ATTACK); aim(40, 0); }
      else for (let i = 0; i < (arm[1] === 'c' ? 3 : 1); i++) { aim(2, k | ATTACK); aim(arm[1] === 'c' && i < 2 ? 11 : 26, 0); }
      return;
    }
    if (rest === 'e') {
      const h = w.heroes[id];
      if (!w.focus(h) && !(id === FILO && h.spark)) throw new Error(`nothing to use at ${this.where(h)}`);
      this.one(id, POWER);
      for (let i = 0; i < 20; i++) this.one(id, 0); // doors need a moment
      return;
    }
    if (rest === 's') { this.one(id, SKILL); this.one(id, 0); return; }
    if (rest === 'j') { for (let i = 0; i < 14; i++) this.one(id, JUMP); this.one(id, 0); return; }
    if (rest[0] === ':') { this.held[id] = [...rest.slice(1)].reduce((k, c) => k | KEYS[c], 0); this.tick(0, 0); return; }
    const hold = /^([LRUDJSE]+)(\d+)$/.exec(rest);
    if (hold) { const k = [...hold[1]].reduce((m, c) => m | KEYS[c], 0); for (let i = 0; i < +hold[2]; i++) this.one(id, k); return; }
    const air = rest.endsWith('!'), name = rest.replace('!', '').replace('@', '');
    let goal = ch.marks.get(name);
    const thing = w.room.byKey.get(name);
    if (thing?.kind === 'crate') { const c = w.room.crates[thing.i]; goal = { x: c.x, y: c.y + c.h }; }
    if (thing?.kind === 'lift') { const l = w.room.lifts[thing.i]; goal = { x: l.x + l.box.w / 2, y: l.y }; }
    if (thing?.kind === 'warden') goal = { x: w.room.wardens[0].hx, y: w.room.wardens[0].y };
    if (!goal) { const p = ch.placed.find((q) => q.key === name); if (p) goal = { x: p.box.x + p.box.w / 2, y: p.box.y }; }
    if (!goal) throw new Error(`nothing called "${name}" here`);
    this.go(id, goal.x, goal.y, air);
  }

  /**
   * Both heroes fight until these creatures (letters of the room, none = all) are gone. It thinks
   * ahead: many short futures with made-up keys are played, the best one is begun, then again.
   */
  private fight(names: string[]) {
    const w = this.w, r = w.room, foes = names.length ? names.map((n) => { const e = r.byKey.get(n); if (e?.kind !== 'foe') throw new Error(`"${n}" is no creature`); return r.foes[e.i]; }) : r.foes;
    let s = 7; const chance = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296), pick = <X,>(l: X[]) => l[Math.floor(chance() * l.length)];
    const left = () => foes.reduce((n, f) => n + f.hp, 0), hurts = () => w.burr.hurts + w.filo.hurts, falls = () => w.burr.falls + w.filo.falls;
    const START = w.tick, AHEAD = 54, GO = 9;
    const plan = (h: Hero): number[] => {
      const out: number[] = [], near = foes.filter(alive).sort((a, b) => Math.abs(a.x - h.x) + Math.abs(a.y - h.y) - Math.abs(b.x - h.x) - Math.abs(b.y - h.y))[0], to = near ? (near.x > h.x ? R : L) : 0, away = to === R ? L : to ? R : 0;
      while (out.length < AHEAD) {
        const c = chance(), n = 4 + Math.floor(chance() * 14), up = near && near.y > h.y + 1 ? U : 0;
        if (c < 0.2) for (let i = 0; i < n; i++) out.push(to);
        else if (c < 0.34) for (let i = 0; i < n; i++) out.push(away);
        else if (c < 0.46) { const d = pick([to, away, 0]); for (let i = 0; i < 12; i++) out.push(d | JUMP); for (let i = 0; i < n; i++) out.push(d); }
        else if (c < 0.52) for (let i = 0; i < n; i++) out.push(0);
        else if (h.id === FILO) { if (c < 0.62) { out.push(0, pick([to, away, to | U]) | SKILL, 0, 0, 0, 0, 0, 0, 0); } else { const d = pick([to, to, to | up, up, D]); out.push(d | ATTACK, d, ...new Array(9).fill(pick([0, to]))); } }
        else { const d = pick([to, to, to | up, to | up, up || to, to | D]), l = pick([8, 26, 26]); for (let i = 0; i < l; i++) out.push(d | ATTACK); out.push(0, 0); }
      }
      return out.slice(0, AHEAD);
    };
    const run = (a: number[], b: number[], n: number) => { for (let i = 0; i < n; i++) w.step(a[i] ?? 0, b[i] ?? 0); };
    const from = w.save(), n0 = this.log.length;
    let best: [number[], number[]] = [[], []];
    while (left() > 0) {
      if (w.tick - START > 7200) { w.load(from); this.log.length = n0; throw new Error(`the fight never ended (left: ${foes.filter((f) => f.hp > 0).map((f) => `${f.def.kind} ${f.hp}${f.here ? '' : ' (not risen)'}`).join(', ')})`); }
      const now = w.save(), h0 = hurts(), f0 = falls();
      const worth = () => {
        let v = -left() * 10 - (hurts() - h0) * 26 - (falls() - f0) * 900;
        for (const h of w.heroes) { let d = 14; for (const f of foes) if (alive(f)) d = Math.min(d, Math.abs(f.x - h.x) * 0.8 + Math.abs(f.y - h.y)); v -= Math.max(0, d - (h.id === FILO ? 1.4 : 5)) * (h.id === FILO ? 0.7 : 0.4); }
        return v;
      };
      let top = -Infinity, keep = best;
      for (let k = 0; k < 44; k++) {
        const p: [number[], number[]] = k === 0 ? [best[0].slice(GO), best[1].slice(GO)] : [plan(w.burr), plan(w.filo)];
        run(p[0], p[1], AHEAD);
        const v = worth();
        if (v > top) { top = v; keep = p; }
        w.load(now);
      }
      best = keep; this.stats.nodes += 44;
      for (let i = 0; i < GO; i++) this.tick(best[0][i] ?? 0, best[1][i] ?? 0);
      if (falls() > f0) throw new Error('someone lost the fight');
    }
    for (let i = 0; i < 40; i++) this.tick(0, 0);
  }

  private leave() {
    const w = this.w, ci = w.ci, e = w.room.ch.exit, g = w.room.ch.gate, last = ci === w.rooms.length - 1;
    const near = (h: Hero) => h.x > e.x && h.x < e.x + e.w && h.y > e.y && h.y < e.y + e.h;
    const first: HeroId = Math.abs(w.burr.x - g.x) < Math.abs(w.filo.x - g.x) ? BURR : FILO;
    if (!near(w.heroes[first])) this.go(first, g.x - 1.2, g.y, false, 1.6);
    const other: HeroId = first ? 0 : 1;
    if (!w.room.gateOpen) this.go(other, g.x - 2.4, g.y, false, 2);
    for (let i = 0; i < 60 && !w.done && w.room.gate < 1; i++) this.tick(0, 0);
    if (last) { for (let i = 0; i < 5; i++) this.tick(0, 0); if (!w.done) throw new Error('the last gate did not open'); return; }
    for (let i = 0; i < 160 && w.ci === ci; i++) this.tick(w.burr.x < g.x + 3.4 ? R : 0, w.filo.x < g.x + 2.4 ? R : 0);
    if (w.ci === ci) throw new Error('could not walk through the gate');
  }

  /** Steps of the way from every open tile to the goal, walls respected. */
  private field(x: number, y: number): Float32Array {
    const w = this.w, W = w.level.w, H = w.level.h, out = new Float32Array(W * H).fill(1e6);
    const shut = new Set<number>();
    for (const s of w.solids) if (s.kind === 'door' || s.kind === 'gate' || s.kind === 'thicket') for (let cy = Math.floor(s.y0 + 0.1); cy < s.y1 - 0.1; cy++) for (let cx = Math.floor(s.x0); cx < s.x1; cx++) shut.add(cy * W + cx);
    const open = (i: number) => { const t = w.level.tiles[i]; return t !== T.ROCK && t !== T.METAL && !(t >= T.THORN_UP && t <= T.THORN_LEFT) && !shut.has(i); };
    let ring = [Math.floor(y + 0.3) * W + Math.floor(x)];
    out[ring[0]] = 0;
    for (let d = 1; ring.length; d++) {
      const next: number[] = [];
      for (const i of ring) for (const n of [i + 1, i - 1, i + W, i - W]) if (n >= 0 && n < out.length && out[n] > d && open(n)) { out[n] = d; next.push(n); }
      ring = next;
    }
    return out;
  }

  private moves(h: Hero): number[][] {
    const w = this.w, out: number[][] = [], fill = (k: number, first = k) => [first, ...new Array(STEP - 1).fill(k)];
    const vine = w.vineAt(h.x, h.y + 0.6) > -1 || h.climb;
    for (const d of [0, L, R]) {
      out.push(fill(d));
      if (h.vy > 0 || h.id === BURR) out.push(fill(d | JUMP));
      if (h.ground || h.coyote || h.wallT || h.swim || h.climb || h.zip >= 0 || h.hook >= 0) out.push(fill(d | JUMP, d));
      if (vine || h.swim || h.hook >= 0) out.push(fill(d | U), fill(d | D));
    }
    if (h.ground && w.onBranch(h)) out.push([D, D | JUMP, D, D, D]);
    if (h.id === FILO && h.dashReady && h.spark === 0 && h.zip < 0) for (const d of [L, R, U, D, L | U, R | U, L | D, R | D]) out.push([d, d | SKILL, ...new Array(12).fill(d)]);
    if (h.id === FILO && h.zip < 0 && h.spark === 0 && w.cableNear(h.x, h.y + 0.75, 0.85) && w.focus(h)?.kind === 'cable') out.push([0, POWER, 0, 0, 0]);
    if (h.id === BURR && h.hook < 0 && w.room.ch.hooks.length && !h.ground) out.push([0, SKILL, 0, 0, 0]);
    return out;
  }

  private key(h: Hero, busy: boolean): string {
    const q = (v: number, s: number) => Math.round(v / s);
    return `${q(h.x, 0.22)},${q(h.y, 0.22)},${q(h.vx, 2.4)},${q(h.vy, 3)},${h.ground ? 1 : 0}${h.climb ? 1 : 0}${h.swim ? 1 : 0}${h.dashReady ? 1 : 0}${h.wallT ? h.wallSide : 0},${h.zip},${h.zdir},${h.hook},${h.hook >= 0 ? q(h.rope, 0.6) : 0}${busy ? `,${Math.floor(this.w.tick / 15)}` : ''},${this.w.room.crates.map((c) => q(c.x, 0.5)).join('/')}`;
  }

  go(id: HeroId, gx: number, gy: number, air = false, wide = 0.5) {
    const w = this.w, h = w.heroes[id], r = w.room, field = this.field(gx, gy), W = w.level.w;
    const other = id === BURR ? FILO : BURR;
    const falls = () => w.burr.falls + w.filo.falls + w.burr.hurts + w.filo.hurts;
    const start = falls(), ci = w.ci;
    const busy = r.husks.length > 0 || r.foes.some(alive) || r.tides.some((t) => t.going) || r.lifts.some((l) => l.def.loop && l.dx + l.dy !== 0) || r.arcs.some((a) => a.def.off) || r.fans.some((f) => f.def.off);
    const wet = r.waters.some((q) => !!q.when && Math.abs(q.surf - q.base - (r.test(q.when) ? q.alt : 0)) > 0.1);
    const near = () => { const dx = h.x - gx, dy = h.y - gy; return Math.abs(dx) < wide && dy > -0.6 && dy < 0.75 && (air || ((h.ground || h.climb || h.swim) && Math.abs(h.vx) < 4)); };
    const guess = () => {
      const cx = Math.floor(h.x), cy = Math.floor(h.y + 0.5), base = field[cy * W + cx];
      const d = Math.min(base, field[(cy + 1) * W + cx] + 1, field[cy * W + cx + 1] + 1, field[cy * W + cx - 1] + 1);
      return Math.min(d, 1e5) * 6.6 + Math.abs(h.x - gx) * 0.5;
    };
    const root: Node = { s: w.save(), g: 0, f: 0, up: null, keys: [] };
    const heap = new Heap(), seen = new Map<string, number>();
    heap.push(root);
    let best = root, bestD = Infinity, n = 0;
    const run = (keys: number[]) => { for (const k of keys) { const a = [0, 0]; a[id] = k; w.step(a[0] | this.held[0], a[1] | this.held[1]); if (falls() !== start || w.ci !== ci) return false; } return true; };
    while (heap.size && n < this.limit) {
      const node = heap.pop();
      w.load(node.s);
      n++;
      if (near()) {
        // Really there? Let go of the keys for a moment and look again.
        const ok = air || (run([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) && Math.abs(h.x - gx) < wide + 0.45 && Math.abs(h.y - gy) < 1);
        w.load(node.s);
        if (ok) { best = node; bestD = 0; break; }
      }
      const d = guess();
      if (d < bestD) { bestD = d; best = node; }
      for (const keys of this.moves(h)) {
        w.load(node.s);
        if (!run(keys)) continue;
        const k = this.key(h, busy) + (wet ? `~${Math.floor(w.tick / 40)}` : ''), g = node.g + keys.length, old = seen.get(k);
        if (old !== undefined && old <= g) continue;
        seen.set(k, g);
        heap.push({ s: w.save(), g, f: g + guess() * 1.7, up: node, keys });
      }
    }
    this.stats.nodes += n;
    w.load(root.s);
    if (bestD !== 0) {
      w.load(best.s);
      const at = this.where(h);
      w.load(root.s);
      throw new Error(`${id ? 'Filo' : 'Burr'} can't get there from ${this.where(h)} (closest: ${at}, looked at ${n} positions)`);
    }
    const way: number[] = [];
    for (let k: Node | null = best; k; k = k.up) way.unshift(...k.keys);
    for (const k of way) this.one(id, k);
    if (!air) for (let i = 0; i < 6; i++) this.one(id, 0);
    void other;
  }

  /** Every tile a hero can stand on, hang in or fly through alone from here. */
  reach(id: HeroId, limit = 25000): Set<number> {
    const w = this.w, h = w.heroes[id], W = w.level.w, out = new Set<number>(), seen = new Set<string>();
    const falls = w.burr.falls + w.filo.falls, ci = w.ci, root = w.save(), todo = [root];
    for (let i = 0; i < todo.length && i < limit; i++) {
      w.load(todo[i]);
      for (const keys of this.moves(h)) {
        w.load(todo[i]);
        let ok = true;
        for (const k of keys) { w.step(id === BURR ? k : 0, id === FILO ? k : 0); if (w.burr.falls + w.filo.falls !== falls || w.ci !== ci) { ok = false; break; } out.add(Math.floor(h.y + 0.5) * W + Math.floor(h.x)); }
        if (!ok) continue;
        const k = this.key(h, false);
        if (seen.has(k)) continue;
        seen.add(k);
        todo.push(w.save());
      }
    }
    w.load(root);
    return out;
  }
}

/** Key presses as short text: "burr,filo*frames burr,filo*frames …". */
export function pack(log: Keys[]): string {
  const out: string[] = [];
  for (let i = 0; i < log.length;) {
    let n = 1;
    while (i + n < log.length && log[i + n][0] === log[i][0] && log[i + n][1] === log[i][1]) n++;
    out.push(`${log[i][0].toString(36)},${log[i][1].toString(36)}${n > 1 ? `*${n}` : ''}`);
    i += n;
  }
  return out.join(' ');
}
export function unpack(s: string): Keys[] {
  const out: Keys[] = [];
  for (const t of s.split(' ')) {
    const [k, n] = t.split('*'), [a, b] = k.split(',');
    for (let i = 0; i < +(n ?? 1); i++) out.push([parseInt(a, 36), parseInt(b, 36)]);
  }
  return out;
}
