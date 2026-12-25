/**
 * Sword, bow and everything that answers to them.
 *
 * Filo: three cuts in a row, a cut upwards, a stab downwards that bounces off
 * whatever it hits, and (hold the key, spark needed) a wave of light. His sword
 * throws ink balls back and cuts brambles and ropes.
 * Burr: hold to pull the bow, aim (freely with mouse, stick or finger while
 * walking, in eight directions with the keys), let go. Shots that nearly point
 * at something bend towards it. A full pull ties the feet of what it hits. Arrows that fly through a flame burn: they
 * light torches and set brambles on fire. In soft bark they stay stuck and can
 * be stood on.
 * Together: hits fill the bond. Side by side, a call sets it free.
 *
 * Same rule as everywhere in sim/: only + - * / and sqrt, so it is exactly the
 * same on every computer.
 */
import { AIM, AIM_AT, BURR, DIRS, DT, FILO, JUMP, T, TEMPO as Q, type EntDef } from './defs';
import type { Hero } from './hero';
import type { StateIO } from './state';
import type { World } from './world';

type FoeDef = Extract<EntDef, { t: 'foe' }>;
export interface Foe { def: FoeDef; sig: number; /** Risen already? */ here: boolean; when: number[][] | null; x0: number; y0: number; x: number; y: number; vx: number; vy: number; dir: number; hp: number; state: number; t: number; stun: number; root: number; hit: number; turn: number; /** Frames it stands frozen by a blow, before it flies back. */ stop: number }
/** kind 0 arrow, 1 wave of light, 2 ink. `foe` = who spat it, -1 once it belongs to the heroes. */
export interface Shot { kind: number; x: number; y: number; vx: number; vy: number; fire: boolean; full: boolean; life: number; foe: number; struck: number }
export interface Thicket { box: { x: number; y: number; w: number; h: number }; hp: number; hard: boolean; burn: number }
export interface Target { x: number; y: number; sig: number; on: boolean; left: number; hold: number }
export interface Torch { x: number; y: number; sig: number; on: boolean; left: number; hold: number; r: number; start: boolean }
export interface Rope { box: { x: number; y: number; w: number; h: number }; crate: number; cut: boolean }
export interface Perch { x: number; y: number; dir: number; left: number }

export const HP = 3;
export const FOE = {
  blot: { hw: 0.42, h: 0.8, hp: 3 },
  wisp: { hw: 0.36, h: 0.72, hp: 2 },
  shell: { hw: 0.5, h: 1.55, hp: 5 },
  spit: { hw: 0.48, h: 1.0, hp: 4 },
} as const;
/** Frames: whole move, first and last frame that cuts, when the next one may start. */
export const CUTS: [number, number, number, number][] = [[0, 0, 0, 0], [15, 2, 8, 8], [15, 2, 8, 8], [22, 3, 10, 16], [17, 2, 9, 10], [34, 2, 34, 34], [20, 2, 8, 14]];
export const DRAW = 20, CHARGE = 30, PERCH = 1.15, PERCH_TIME = 1200, INVUL = 78;
const DIAG = 0.70710678, MAX_SHOTS = 14;
export const BOND = 100, BURST_R = 8.5;

const sq = (x: number, y: number) => x * x + y * y;
const toward = (v: number, goal: number, step: number) => (v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step));
export const alive = (f: Foe) => f.here && f.hp > 0;
export const foeY = (f: Foe) => f.y + FOE[f.def.kind].h / 2;

// ================================================================ what the heroes do

/** Filo's side of the attack key. */
export function sword(w: World, h: Hero, inp: number, hit: boolean, held: boolean, dx: number, dy: number) {
  if (h.chainT > 0) h.chainT--;
  if (hit) h.atk = 8; else if (h.atk > 0) h.atk--;
  // With the mouse a cut goes to where it points.
  if (inp & AIM) { const i = ((inp >> AIM_AT) & 255) * 2; h.ax = DIRS[i]; h.ay = DIRS[i + 1]; h.free = true; } else if (hit) h.free = false;
  const lit = h.spark === 0;
  if (held && lit) { if (++h.charge === CHARGE) w.emit('drawn', h.x, h.y + 0.9, h.id); } else {
    if (h.charge >= CHARGE && lit && h.zip < 0) { start(w, h, 6, dx); shoot(w, 1, h.x + h.face * 0.9, h.y + 0.75, h.face * 16.5, 0, 38, true, true); w.emit('wave', h.x + h.face, h.y + 0.75, h.id, h.face); }
    h.charge = 0;
  }
  if (h.act) {
    h.actT++;
    const c = CUTS[h.act];
    if (h.act === 5 && h.ground) { h.act = 0; h.chain = 0; }
    else {
      if (h.actT >= c[1] && h.actT <= c[2]) strike(w, h);
      if (h.act && h.actT > c[0]) { h.chain = h.act <= 3 ? h.act % 3 : 0; h.chainT = 13; h.act = 0; }
    }
  }
  if (h.atk > 0 && h.zip < 0 && h.dash === 0 && h.freeze === 0 && (!h.act || h.actT > CUTS[h.act][3])) {
    if (h.free) { dy = h.ay > 0.8 ? 1 : h.ay < -0.8 ? -1 : 0; dx = dy ? 0 : h.ax > 0 ? 1 : -1; }
    const next = dy > 0 ? 4 : dy < 0 && !h.ground && !h.climb ? 5 : ((h.act && h.act <= 3 ? h.act : h.chainT > 0 ? h.chain : 0) % 3) + 1;
    h.atk = 0;
    start(w, h, next, dx);
  }
}
function start(w: World, h: Hero, act: number, dx: number) {
  h.act = act; h.actT = 0; h.struck = 0; h.climb = false;
  if (dx) h.face = dx;
  // A step into every cut; whoever runs already keeps running.
  if (h.ground && act <= 3) h.vx = h.face * Math.max(h.vx * h.face, act === 3 ? 8.5 : 5.5);
  if (act === 5) h.vy = Math.min(h.vy, -11);
  if (act === 3 && !h.ground) h.vy = Math.max(h.vy, 1.5);
  w.emit('slash', h.x + h.face * 0.8, h.y + 0.8, h.id, act);
}

/** Burr's side. Returns 0 = not aiming, 1 = aiming with the direction keys, 2 = aiming freely. */
export function bow(w: World, h: Hero, inp: number, hit: boolean, held: boolean, dx: number, dy: number): 0 | 1 | 2 {
  if (h.cool > 0) h.cool--;
  if (hit) h.atk = 9; else if (h.atk > 0) h.atk--;
  const can = !h.climb && !h.swim && h.hook < 0;
  if (held && can && (h.draw > 0 || (h.atk > 0 && h.cool === 0))) {
    const free = (h.free = (inp & AIM) !== 0), first = h.draw === 0;
    if (first) { h.aimT = 0; h.atk = 0; }
    if (free) { const i = ((inp >> AIM_AT) & 255) * 2; h.ax = DIRS[i]; h.ay = DIRS[i + 1]; }
    else if (first || dx || dy) {
      // Letting go of two keys never happens in the same moment: the diagonal waits a little.
      const less = !first && Math.abs(dx) + Math.abs(dy) < (h.ax ? 1 : 0) + (h.ay ? 1 : 0);
      if (!less || ++h.aimT > 6) { const d = dx && dy ? DIAG : 1; h.ax = (dy ? dx : dx || h.face) * d; h.ay = dy * d; h.aimT = 0; }
    } else h.aimT = 0;
    if (Math.abs(h.ax) > 0.12) h.face = h.ax > 0 ? 1 : -1;
    if (h.draw < DRAW && ++h.draw === DRAW) w.emit('drawn', h.x + h.ax * 0.4, h.y + 0.75, h.id);
    return free ? 2 : 1;
  }
  if (h.draw > 0 || (hit && can && h.cool === 0 && !held)) {
    if (can) {
      if (!h.draw) { h.ax = h.face; h.ay = 0; h.free = false; }
      const k = h.draw / DRAW, a = aimed(w, h);
      shoot(w, 0, h.x + h.ax * 0.45, h.y + BOW_Y + h.ay * 0.45, a.vx, a.vy, 110, false, k >= 1);
      w.emit('shoot', h.x + h.ax * 0.5, h.y + BOW_Y + h.ay * 0.5, h.id, k);
      if (!h.ground) { h.vx -= h.ax * 1.6; if (h.ay < -0.3) h.vy = Math.max(h.vy, 4); }
    }
    h.draw = 0; h.cool = 7;
  }
  return 0;
}

export const BOW_Y = 0.76;
/** How fast an arrow falls. */
export const arrowG = (full: boolean) => (full ? 5 : 15);
/**
 * Where an arrow let go right now would start flying to: the direction of the bow, or straight at
 * something it nearly points at. With eight directions that help reaches further than with the mouse.
 */
export function aimed(w: World, h: Hero): { vx: number; vy: number; at: { x: number; y: number } | null } {
  const k = h.draw / DRAW, v = 15 + 13 * k, g = arrowG(k >= 1), r = w.room, ox = h.x + h.ax * 0.45, oy = h.y + BOW_Y + h.ay * 0.45;
  let best = h.free ? 0.9945 : 0.978, at: { x: number; y: number } | null = null, far = 0;
  const look = (x: number, y: number) => {
    const dx = x - ox, dy = y - oy, d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1.2 || d > 17) return;
    const c = (dx * h.ax + dy * h.ay) / d;
    if (c > best && w.clear(ox, oy, x, y)) { best = c; at = { x, y }; far = d; }
  };
  for (const f of r.foes) if (alive(f)) look(f.x, foeY(f));
  for (const t of r.targets) if (!t.on) look(t.x, t.y);
  for (const t of r.torches) if (!t.on) look(t.x, t.y);
  const p = at as { x: number; y: number } | null;
  if (!p) return { vx: h.ax * v, vy: h.ay * v + (k < 1 && !h.free && !h.ay ? 1.2 : 0), at: null };
  // A little higher, for the way it falls.
  const dx = p.x - ox, dy = p.y - oy + 0.5 * g * (far / v) * (far / v), l = Math.sqrt(dx * dx + dy * dy);
  return { vx: (dx / l) * v, vy: (dy / l) * v, at: p };
}

export function shoot(w: World, kind: number, x: number, y: number, vx: number, vy: number, life: number, fire: boolean, full: boolean, foe = -1) {
  const l = w.room.shots;
  if (l.length >= MAX_SHOTS) l.shift();
  l.push({ kind, x, y, vx, vy, fire, full, life, foe, struck: 0 });
}

/** Playing alone, the hero who waits is left in peace. */
const rests = (w: World, h: Hero) => w.solo && h.id !== w.active;

/** Someone gets hurt by a creature: a heart less, thrown back, a moment of peace afterwards. */
export function hurt(w: World, h: Hero, fromX: number) {
  if (h.dead || h.inv > 0 || h.dash > 0 || h.zip >= 0 || rests(w, h)) return;
  h.hp--; h.hurts++; h.inv = INVUL; h.calm = 0;
  if (h.hp <= 0) { h.die(w); return; }
  const s = h.x < fromX ? -1 : 1;
  h.climb = h.glide = false; h.hook = -1; h.act = 0; h.draw = 0; h.charge = 0;
  h.vx = s * 8.5; h.vy = 7.5; h.lock = 11; h.lockDir = s; h.rising = false; h.ground = false; h.freeze = 4;
  w.emit('hurt', h.x, h.y + 0.7, h.id, h.hp);
}

/** Hearts come back in quiet moments; much quicker side by side. */
export function mend(w: World) {
  const [a, b] = w.heroes, close = !a.dead && !b.dead && sq(a.x - b.x, a.y - b.y) < 9;
  for (const h of w.heroes) {
    if (h.inv > 0) h.inv--;
    if (h.dead || h.hp >= HP) { h.calm = 0; continue; }
    h.calm += close ? 3 : 1;
    if (h.calm > 540) { h.calm = 300; h.hp++; w.emit('heal', h.x, h.y + 0.8, h.id, h.hp); }
  }
  if (w.burst > 0) w.burst--;
}

function charge(w: World, n: number) { w.bond = Math.min(BOND, w.bond + n); }

/** A call when the bond is full and the two are together: light and roots everywhere. */
export function unite(w: World): boolean {
  const [a, b] = w.heroes;
  if (w.bond < BOND || a.dead || b.dead || sq(a.x - b.x, a.y - b.y) > 10.5) return false;
  w.bond = 0; w.burst = 300; w.bx = (a.x + b.x) / 2; w.by = (a.y + b.y) / 2 + 0.7;
  w.emit('burst', w.bx, w.by);
  for (const h of w.heroes) { h.hp = HP; h.inv = Math.max(h.inv, 60); }
  w.room.foes.forEach((f) => { if (alive(f) && sq(f.x - w.bx, foeY(f) - w.by) < BURST_R * BURST_R) { f.root = 150; wound(w, f, 3, w.bx, true); } });
  w.room.torches.forEach((t) => { if (sq(t.x - w.bx, t.y - w.by) < BURST_R * BURST_R) ignite(w, t); });
  for (const s of w.room.shots) if (s.kind === 2 && s.foe >= 0) s.life = 0;
  return true;
}

// ================================================================ what gets hit

/** Returns false when a shield stopped it. */
export function wound(w: World, f: Foe, dmg: number, fromX: number, sure = false): boolean {
  const i = w.room.foes.indexOf(f);
  if (f.def.kind === 'shell' && !sure && f.state !== 3 && (fromX - f.x) * f.dir > 0) { w.emit('block', f.x + f.dir * 0.6, f.y + 0.8, i); f.vx = -f.dir * 2.5; return false; }
  f.hp = Math.max(0, f.hp - dmg); f.hit = 10; f.stop = dmg > 2 || !f.hp ? 5 : 3; f.stun = f.def.kind === 'shell' ? 6 : 15;
  if (f.def.kind !== 'spit') { f.vx = (f.x < fromX ? -1 : 1) * (f.def.kind === 'shell' ? 2 : 5.5); if (f.def.kind === 'blot') f.vy = 4; }
  if (f.state === 1 || f.state === 2) { f.state = 0; f.t = 0; }
  charge(w, 7);
  w.emit('hit', f.x, foeY(f), i, dmg);
  if (!f.hp) { charge(w, 9); w.emit('kill', f.x, foeY(f), i); }
  return true;
}
function ignite(w: World, t: Torch) { if (!t.on) w.emit('light', t.x, t.y, w.room.torches.indexOf(t)); t.on = true; t.left = Math.round(t.hold * 60); }
function slay(w: World, t: Thicket, fire: boolean) {
  if (t.hp <= 0) return;
  if (fire) { t.burn = 34; t.hp = 0; w.emit('burn', t.box.x + t.box.w / 2, t.box.y + t.box.h / 2, w.room.thickets.indexOf(t)); return; }
  if (t.hard) { w.emit('block', t.box.x + t.box.w / 2, t.box.y + 0.8, -1); return; }
  t.hp--; w.emit('cut', t.box.x + t.box.w / 2, t.box.y + t.box.h / 2, w.room.thickets.indexOf(t), t.hp);
}
function sever(w: World, r: Rope) { if (r.cut) return; r.cut = true; const c = w.room.crates[r.crate]; if (c) c.hung = false; w.emit('rope', r.box.x + 0.5, r.box.y, w.room.ropes.indexOf(r)); }

/** Everything inside the sweep of the sword, once per cut. */
function strike(w: World, h: Hero) {
  const r = w.room, a = h.act, s = h.face, lit = h.spark === 0;
  const x0 = a === 4 ? h.x - 1.15 : a === 5 ? h.x - 0.62 : s > 0 ? h.x - 0.35 : h.x - 1.95, x1 = a === 4 ? h.x + 1.15 : a === 5 ? h.x + 0.62 : s > 0 ? h.x + 1.95 : h.x + 0.35;
  const y0 = a === 4 ? h.y + 0.7 : a === 5 ? h.y - 0.95 : h.y - 0.25, y1 = a === 4 ? h.y + 2.75 : a === 5 ? h.y + 0.5 : h.y + 1.95;
  const over = (bx0: number, bx1: number, by0: number, by1: number) => bx1 > x0 && bx0 < x1 && by1 > y0 && by0 < y1;
  let felt = false;
  r.foes.forEach((f, i) => {
    const k = FOE[f.def.kind], bit = 1 << i;
    if (!alive(f) || h.struck & bit || !over(f.x - k.hw, f.x + k.hw, f.y, f.y + k.h) || !w.clear(h.x, h.y + 0.8, f.x, f.y + k.h * 0.6)) return;
    h.struck |= bit;
    const ok = wound(w, f, (lit ? 2 : 1) + (a === 3 ? 1 : 0), a === 5 ? f.x - f.dir : h.x, a === 5);
    if (!ok) h.vx = -s * 7;
    felt = true;
  });
  r.husks.forEach((k, i) => {
    const bit = 1 << (i + 20);
    if (h.struck & bit || !over(k.x - 0.5, k.x + 0.5, k.y, k.y + 0.8)) return;
    h.struck |= bit; if (!k.flip) { k.flip = 330; w.emit('flip', k.x, k.y + 0.4, i); } felt = true;
  });
  if (felt) {
    h.freeze = a === 3 ? 5 : 3;
    if (a === 5) { h.vy = (h.inp & JUMP ? 19 : 15.5) * Q; h.rising = false; h.dashReady = true; h.act = 0; h.chainT = 0; h.freeze = 2; }
  }
  if (!(h.struck & (1 << 28))) for (const t of r.thickets) if (t.hp > 0 && over(t.box.x, t.box.x + t.box.w, t.box.y, t.box.y + t.box.h)) { h.struck |= 1 << 28; slay(w, t, false); h.freeze = Math.max(h.freeze, 2); if (a === 5) h.vy = 13 * Q; }
  for (const o of r.ropes) if (!o.cut && over(o.box.x + 0.4, o.box.x + 0.6, o.box.y, o.box.y + o.box.h)) sever(w, o);
  if (lit) for (const t of r.torches) if (over(t.x - 0.4, t.x + 0.4, t.y - 0.5, t.y + 0.5)) { if (!t.on) ignite(w, t); else t.left = Math.round(t.hold * 60); }
  for (const q of r.shots) if (q.kind === 2 && q.foe >= 0 && over(q.x - 0.35, q.x + 0.35, q.y - 0.35, q.y + 0.35)) {
    // Back to where it came from.
    const f = r.foes[q.foe], dx = f && f.hp > 0 ? f.x - q.x : h.face * 6, dy = f && f.hp > 0 ? foeY(f) - q.y : 0, l = Math.sqrt(sq(dx, dy)) || 1;
    q.vx = (dx / l) * 17; q.vy = (dy / l) * 17; q.foe = -1; q.life = 120; h.freeze = 3; charge(w, 12);
    w.emit('reflect', q.x, q.y, h.id);
  }
  if (lit) for (const x of r.wardens) if (x.phase === 4 && over(x.hx - 1.6, x.hx + 1.6, x.y, x.y + 2.1)) { x.phase = 5; x.t = 0; x.hits++; w.emit('crack', x.hx, x.y + 1.4, 0, x.hits); }
}

// ================================================================ things that fly

export function stepShots(w: World) {
  const r = w.room, l = r.shots;
  for (const p of r.perches) if (p.left > 0) p.left--;
  if (r.perches.length && r.perches[0].left <= 0) { const p = r.perches.shift()!; w.emit('unperch', p.x, p.y); }
  for (const t of r.targets) if (t.on && t.hold && --t.left <= 0) t.on = false;
  for (const t of r.torches) if (t.on && t.hold && --t.left <= 0) { t.on = false; w.emit('fizz', t.x, t.y, 1); }
  for (const t of r.thickets) if (t.burn > 0) t.burn--;
  for (let i = l.length - 1; i >= 0; i--) {
    const s = l[i];
    if (--s.life <= 0) { l.splice(i, 1); continue; }
    if (s.kind === 0) s.vy -= arrowG(s.full) * DT;
    const n = s.kind === 2 ? 2 : 4;
    for (let k = 0; k < n; k++) {
      const px = s.x; s.x += (s.vx * DT) / n; s.y += (s.vy * DT) / n;
      if (touchShot(w, s, px)) { const at = l.indexOf(s); if (at >= 0) l.splice(at, 1); break; }
    }
  }
}

/** What the thing in the air meets; true = it ends here. */
function touchShot(w: World, s: Shot, px: number): boolean {
  const r = w.room, x = s.x, y = s.y, cx = Math.floor(x), cy = Math.floor(y), tile = w.tile(cx, cy);
  if (tile === T.ROCK || tile === T.METAL || tile === T.BARK) {
    if (s.kind === 0) {
      const dir = s.vx > 0 ? 1 : -1;
      if (tile === T.BARK && Math.floor(px) !== cx) {
        if (r.perches.length >= 3) r.perches.shift();
        r.perches.push({ x: dir > 0 ? cx : cx + 1, y, dir, left: PERCH_TIME });
        w.emit('perch', dir > 0 ? cx : cx + 1, y, 0, dir);
      } else w.emit('stick', x, y, s.fire ? 1 : 0, s.vx * s.vx > s.vy * s.vy ? dir : s.vy > 0 ? 2 : -2);
    } else w.emit('splat', x, y, s.kind);
    return true;
  }
  for (const o of w.solids) {
    if (o.one || x < o.x0 || x > o.x1 || y < o.y0 || y > o.y1) continue;
    if (o.kind === 'thicket') { slay(w, r.thickets[o.i], s.fire && !(s.kind === 1 && r.thickets[o.i].hard)); if (s.kind === 1) return r.thickets[o.i].hp > 0; }
    w.emit(s.kind === 0 ? 'stick' : 'splat', x, y, s.kind === 0 ? (s.fire ? 1 : 0) : s.kind, s.vx > 0 ? 1 : -1);
    return true;
  }
  if (s.kind === 2 && s.foe >= 0) {
    for (const h of w.heroes) if (!h.dead && Math.abs(x - h.x) < h.hw + 0.16 && y > h.y - 0.05 && y < h.y + h.h + 0.05) { if (h.inv > 0 || h.dash > 0 || rests(w, h)) continue; hurt(w, h, x - s.vx); w.emit('splat', x, y, 2); return true; }
    return false;
  }
  if (s.kind === 0 && !s.fire) {
    const f = w.filo, near = (a: number, b: number, d: number) => sq(a - x, b - y) < d * d;
    if ((f.lit && near(f.x, f.y + 0.8, 1.0)) || r.coils.some((c) => (c.spark || c.left > 0) && near(c.x, c.y + 0.4, 0.95)) || r.torches.some((t) => t.on && near(t.x, t.y, 0.8))) { s.fire = true; w.emit('fire', x, y); }
  }
  for (let i = 0; i < r.foes.length; i++) {
    const f = r.foes[i], k = FOE[f.def.kind];
    if (!alive(f) || s.struck & (1 << i) || Math.abs(x - f.x) > k.hw + 0.12 || y < f.y - 0.1 || y > f.y + k.h + 0.12) continue;
    s.struck |= 1 << i;
    const ok = wound(w, f, s.kind === 2 ? 3 : s.kind === 1 ? 2 : 1 + (s.full ? 1 : 0) + (s.fire ? 1 : 0), x - s.vx);
    if (ok && s.kind === 0 && s.full && f.hp > 0) { f.root = 110; w.emit('bound', f.x, f.y, 1); }
    if (s.kind !== 1) return true;
    if (!ok) return true;
  }
  for (let i = 0; i < r.husks.length; i++) { const k = r.husks[i]; if (!k.flip && Math.abs(x - k.x) < 0.55 && y > k.y - 0.1 && y < k.y + 0.9) { k.flip = 330; w.emit('flip', k.x, k.y + 0.4, i); if (s.kind === 0) return true; } }
  if (s.kind === 0) for (const t of r.targets) if (sq(t.x - x, t.y - y) < 0.36) { t.on = true; t.left = Math.round(t.hold * 60); w.emit('target', t.x, t.y, r.targets.indexOf(t)); return true; }
  if (s.fire) for (const t of r.torches) if (!t.on && sq(t.x - x, t.y - y) < 0.42) { ignite(w, t); if (s.kind === 0) return true; }
  for (const o of r.ropes) if (!o.cut && Math.abs(x - o.box.x - 0.5) < 0.2 && y > o.box.y && y < o.box.y + o.box.h) sever(w, o);
  if (s.kind < 2) for (const q of r.shots) if (q.kind === 2 && q.foe >= 0 && sq(q.x - x, q.y - y) < 0.25) { q.life = 1; w.emit('splat', q.x, q.y, 2); if (s.kind === 0) return true; }
  if (s.kind === 0) for (const k of r.wardens) if (k.phase === 3 && Math.abs(x - k.hx) < 1.7 && y > k.y && y < k.y + 2.2) { k.phase = 4; k.t = 0; w.emit('bound', k.hx, k.y + 1); return true; }
  return false;
}

// ================================================================ creatures of the Hush

export function stepFoes(w: World) {
  const r = w.room;
  for (let i = 0; i < r.foes.length; i++) {
    const f = r.foes[i], kind = f.def.kind, size = FOE[kind];
    if (f.hit > 0) f.hit--;
    if (!f.here) { if (r.test(f.when!)) { f.here = true; f.t = 0; f.stun = 26; w.emit('rise', f.x, f.y, i); } continue; }
    if (f.hp <= 0) continue;
    if (f.stop > 0) { f.stop--; continue; }
    f.t++;
    let prey: Hero | null = null, d2 = 1e9;
    for (const h of w.heroes) { if (h.dead || rests(w, h)) continue; const d = sq(h.x - f.x, h.y + 0.6 - foeY(f)); if (d < d2 && w.clear(f.x, foeY(f), h.x, h.y + 0.7)) { d2 = d; prey = h; } }
    if (f.stun > 0) f.stun--;
    else if (f.root > 0) { f.root--; f.vx = 0; if (kind === 'wisp') f.vy = 0; if (f.state === 2) f.state = 0; }
    else if (kind === 'blot') blot(w, f, prey, i);
    else if (kind === 'wisp') wisp(f, prey, d2);
    else if (kind === 'shell') shell(w, f, prey, d2, i);
    else spit(w, f, prey, d2, i);
    // Moving.
    if (kind === 'wisp') {
      if (f.stun > 0) { f.vx *= 0.9; f.vy *= 0.9; }
      const nx = f.x + f.vx * DT, ny = f.y + f.vy * DT;
      if (w.hard(Math.floor(nx + (f.vx > 0 ? size.hw : -size.hw)), Math.floor(f.y + 0.36))) f.vx = -f.vx * 0.5; else f.x = nx;
      if (w.hard(Math.floor(f.x), Math.floor(ny + (f.vy > 0 ? size.h : 0)))) f.vy = -f.vy * 0.5; else f.y = ny;
    } else if (kind !== 'spit') ground(w, f, size.hw, size.h);
    // A crate from above ends every discussion.
    for (const c of r.crates) if (c.vy < -5 && Math.abs(c.x - f.x) < c.hw + size.hw && c.y < f.y + size.h && c.y > f.y - 0.2) { wound(w, f, 12, c.x, true); w.emit('thud', c.x, c.y); }
    if (f.hp <= 0) continue;
    // Touching.
    for (const h of w.heroes) {
      if (h.dead || rests(w, h) || Math.abs(h.x - f.x) > h.hw + size.hw - 0.08 || h.y > f.y + size.h - 0.06 || h.y + h.h < f.y + 0.08) continue;
      if (h.act === 5) continue; // the stab gets there first
      if (kind === 'blot' && h.vy < -3 && h.y > f.y + size.h * 0.45) { h.vy = (h.inp & JUMP ? 18 : 12) * Q; h.rising = false; h.dashReady = true; wound(w, f, 1, h.x, true); f.vx = 0; f.vy = 0; continue; }
      if (f.root > 0 || (kind === 'shell' && f.state !== 2)) continue;
      if (kind === 'spit') continue;
      if (h.inv === 0 && h.dash === 0) { hurt(w, h, f.x); if (kind === 'wisp') { f.vx = (f.x < h.x ? -1 : 1) * 5; f.vy = 3; f.stun = 20; } }
    }
  }
}

function ground(w: World, f: Foe, hw: number, h: number) {
  f.vy = Math.max(-16, f.vy - 40 * DT);
  let ny = f.y + f.vy * DT, on = false;
  if (f.vy <= 0) {
    const row = Math.floor(ny + 1e-9);
    for (const cx of [Math.floor(f.x - hw + 0.05), Math.floor(f.x + hw - 0.05)]) { const t = w.tile(cx, row); if ((t === T.ROCK || t === T.METAL || t === T.BRANCH || t === T.BARK) && f.y >= row + 1 - 1e-4) { ny = Math.max(ny, row + 1); on = true; } }
    for (const o of w.solids) if (f.x + hw > o.x0 && f.x - hw < o.x1 && f.y >= o.y1 - 0.12 && ny <= o.y1 && o.kind !== 'bloom') { ny = Math.max(ny, o.y1); on = true; }
  } else if (w.hard(Math.floor(f.x), Math.floor(ny + h))) { ny = f.y; f.vy = 0; }
  f.y = ny; if (on) f.vy = 0;
  if (f.stun > 0 || f.state === 3) f.vx = toward(f.vx, 0, 22 * DT);
  if (!f.vx) return;
  const nx = f.x + f.vx * DT, s = f.vx > 0 ? 1 : -1;
  const wall = !w.free(nx - hw, nx + hw, f.y + 0.05, f.y + h - 0.05), under = w.tile(Math.floor(nx + s * hw), Math.floor(f.y - 0.4)), edge = on && !(under === T.ROCK || under === T.METAL || under === T.BRANCH || under === T.BARK);
  if (wall || edge) { f.vx = 0; if (f.state === 0) f.dir = -s; } else f.x = nx;
}

/** Crawls around; jumps at whoever it sees. */
function blot(w: World, f: Foe, prey: Hero | null, i: number) {
  if (f.state === 0) {
    f.vx = f.dir * 1.7;
    if (prey && f.t > 34 && Math.abs(prey.x - f.x) < 6.2 && Math.abs(prey.y - f.y) < 2.4) { f.state = 1; f.t = 0; f.vx = 0; f.dir = prey.x > f.x ? 1 : -1; w.emit('wary', f.x, f.y + 0.9, i); }
  } else if (f.state === 1) { f.vx = 0; if (f.t > 24) { f.state = 2; f.t = 0; f.vy = 9.8; f.vx = f.dir * 7.2; w.emit('leap', f.x, f.y, i); } }
  else if (f.state === 2) { if (f.vy === 0 && f.t > 6) { f.state = 3; f.t = 0; } }
  else if (f.t > 40) { f.state = 0; f.t = 0; }
}
/** Floats around its place and comes closer in bows. */
function wisp(f: Foe, prey: Hero | null, d2: number) {
  const hunt = prey && d2 < 60, wave = f.t % 120 < 60 ? 1 : -1, gx = hunt ? prey!.x : f.x0, gy = hunt ? prey!.y + 0.4 + (f.t % 150 < 90 ? 1.7 : 0) : f.y0, dx = gx - f.x, dy = gy + wave * 0.35 - f.y, l = Math.sqrt(sq(dx, dy)) || 1, v = Math.min(hunt ? 3.3 : 2, l * 2);
  f.vx += ((dx / l) * v - f.vx) * 0.055; f.vy += ((dy / l) * v - f.vy) * 0.055;
  if (Math.abs(f.vx) > 0.4) f.dir = f.vx > 0 ? 1 : -1;
}
/** Hides behind its shield, always turned to the nearer hero, but it turns slowly. */
function shell(w: World, f: Foe, prey: Hero | null, d2: number, i: number) {
  const dx = prey ? prey.x - f.x : 0, sees = prey && d2 < 100 && Math.abs(prey.y - f.y) < 3;
  if (f.state === 0) {
    f.vx = 0;
    if (!sees) { f.turn = 0; if (f.t > 150) { f.t = 0; f.dir = -f.dir; } return; }
    if (dx * f.dir < 0) { if (++f.turn > 44) { f.dir = -f.dir; f.turn = 0; } return; }
    f.turn = 0;
    if (Math.abs(dx) > 1.9) f.vx = f.dir * 1.7;
    else if (f.t > 40) { f.state = 1; f.t = 0; w.emit('wary', f.x, f.y + 1.7, i); }
  } else if (f.state === 1) { f.vx = 0; if (f.t > 28) { f.state = 2; f.t = 0; f.vx = f.dir * 9.5; w.emit('leap', f.x, f.y, i); } }
  else if (f.state === 2) { if (f.t > 14 || !f.vx) { f.state = 3; f.t = 0; } else f.vx = f.dir * 9.5; }
  else if (f.t > 62) { f.state = 0; f.t = 0; } // out of breath: shield down
}
/** Sits still and spits ink. */
function spit(w: World, f: Foe, prey: Hero | null, d2: number, i: number) {
  if (prey) f.dir = prey.x > f.x ? 1 : -1;
  if (f.state === 0) { if (prey && d2 < 150 && f.t > 86) { f.state = 1; f.t = 0; w.emit('wary', f.x, f.y + 1.1, i); } }
  else if (f.state === 1) {
    if (f.t > 26) {
      f.state = 0; f.t = 0;
      if (prey) { const x = f.x + f.dir * 0.4, y = f.y + 0.62, dx = prey.x - x, dy = prey.y + 0.7 - y, l = Math.sqrt(sq(dx, dy)) || 1; shoot(w, 2, x, y, (dx / l) * 7.6, (dy / l) * 7.6, 190, false, false, i); w.emit('spit', x, y, i); }
    }
  }
}

// ================================================================ saving

export function syncCombat(io: StateIO, r: World['room']) {
  for (const f of r.foes) { f.here = io.b(f.here); f.x = io.n(f.x); f.y = io.n(f.y); f.vx = io.n(f.vx); f.vy = io.n(f.vy); f.dir = io.n(f.dir); f.hp = io.n(f.hp); f.state = io.n(f.state); f.t = io.n(f.t); f.stun = io.n(f.stun); f.root = io.n(f.root); f.hit = io.n(f.hit); f.turn = io.n(f.turn); f.stop = io.n(f.stop); }
  for (const t of r.thickets) { t.hp = io.n(t.hp); t.burn = io.n(t.burn); }
  for (const t of r.targets) { t.on = io.b(t.on); t.left = io.n(t.left); }
  for (const t of r.torches) { t.on = io.b(t.on); t.left = io.n(t.left); }
  for (const o of r.ropes) o.cut = io.b(o.cut);
  const n = io.n(r.shots.length); if (io.reading) r.shots = Array.from({ length: n }, () => ({ kind: 0, x: 0, y: 0, vx: 0, vy: 0, fire: false, full: false, life: 0, foe: -1, struck: 0 }));
  for (const s of r.shots) { s.kind = io.n(s.kind); s.x = io.n(s.x); s.y = io.n(s.y); s.vx = io.n(s.vx); s.vy = io.n(s.vy); s.fire = io.b(s.fire); s.full = io.b(s.full); s.life = io.n(s.life); s.foe = io.n(s.foe); s.struck = io.n(s.struck); }
  const m = io.n(r.perches.length); if (io.reading) r.perches = Array.from({ length: m }, () => ({ x: 0, y: 0, dir: 1, left: 0 }));
  for (const p of r.perches) { p.x = io.n(p.x); p.y = io.n(p.y); p.dir = io.n(p.dir); p.left = io.n(p.left); }
}
export { BURR, FILO };
