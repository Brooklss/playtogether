/**
 * What each hero's power looks like, so that a move can be told from its picture alone: one shape, one way of
 * moving, a second colour beside the glow, a trail and a mark where it lands. Everything here is drawn with the
 * pools of fx.ts; nothing is added to the scene, and nothing here knows or changes the rules of the fight.
 *
 *   Ironroot     faults and slabs    crawls along the floor, falls hard    amber, lava red
 *   Zephyra      crescents           sweeps round                          sea green, pale jade
 *   Helia        sunrays             blooms                                gold, rose
 *   Foldwalker   slits in space      snaps open and shut                   cyan, indigo
 *   Tessel       empty hexagons      builds up tile by tile                magenta, violet
 *   Ramjack      shock diamonds      drives straight                       cyan, flame
 *   Thunderhead  branching arcs      jumps                                 blue, pale gold
 *   Highwire     taut strands        springs tight                         orange, steel
 *   Strait       fronts of air       swells outward                        jade, linen
 *   Quip         twinkles, needles   flicks round with a flourish          mint and orange in equal parts
 *   Raze         crystals            grows all at once, then falls apart   ice blue, copper
 *   Kiln         potsherds and heat  wavers upward                         kiln orange, porcelain
 */
import type { ProjectileKind } from '../sim/types';
import { finaleKey, type FinaleKey } from './finaleplan';
import type { Fx } from './fx';
import { CELL, type Style } from './sprites';

export type PowerKey = FinaleKey;
export const powerKey = finaleKey;

/** What chips and pieces are made of (fx.ts has a solid shape for each). */
export type Matter = 'rock' | 'crystal' | 'sherd';

interface Look {
  second: string;
  /** What breaks off, and its colour; the floor itself is always stone. */
  matter: Matter; body: string;
  /** The haze behind a Crown Art, and the dome of a burst: rays round the middle, rings outward, speed (minus = inward), how marked. All rays are whole numbers. */
  haze: [number, number, number, number];
  /** Pattern of a swing's trail (see `Trail`). */
  trail: number;
  /** Afterimages: bands across and up the body (per metre), how marked. */
  ghost: [number, number, number];
}

export const LOOKS: Record<PowerKey, Look> = {
  ironroot: { second: '#d83a12', matter: 'rock', body: '#57524b', haze: [0, 0, 0, 0], trail: 0, ghost: [0, 9, 0.7] },
  zephyra: { second: '#d2fff0', matter: 'rock', body: '#57524b', haze: [3, 2.6, 2.4, 0.6], trail: 1, ghost: [16, 10, 0.6] },
  helia: { second: '#ff5c4a', matter: 'rock', body: '#57524b', haze: [20, 0, 0.5, 0.75], trail: 2, ghost: [0, 0, 0] },
  foldwalker: { second: '#5548ff', matter: 'rock', body: '#57524b', haze: [2, 3.6, -3, 0.7], trail: 3, ghost: [0, 26, 0.95] },
  tessel: { second: '#8a5bff', matter: 'rock', body: '#3a4048', haze: [6, 4.2, 0.8, 0.6], trail: 4, ghost: [34, 34, 0.9] },
  ramjack: { second: '#ff8a30', matter: 'rock', body: '#3a4048', haze: [2, 0, 0, 0.7], trail: 5, ghost: [22, 0, 0.8] },
  thunderhead: { second: '#ffdf9a', matter: 'rock', body: '#57524b', haze: [0, 0, 0, 0], trail: 6, ghost: [20, 7, 0.7] },
  highwire: { second: '#e4ebf5', matter: 'rock', body: '#57524b', haze: [9, 0, 0, 0.7], trail: 7, ghost: [48, 0, 0.9] },
  strait: { second: '#ffe9c4', matter: 'rock', body: '#57524b', haze: [0, 4.4, 4, 0.75], trail: 8, ghost: [0, 5, 0.5] },
  quip: { second: '#ff7e26', matter: 'rock', body: '#57524b', haze: [4, 0, 3, 0.6], trail: 9, ghost: [30, 30, 0.8] },
  raze: { second: '#ff9a5a', matter: 'crystal', body: '#7fc4d8', haze: [7, 0, 0, 0.75], trail: 10, ghost: [14, -20, 0.9] },
  kiln: { second: '#ffe2b8', matter: 'sherd', body: '#cfc3ae', haze: [5, 1.2, 3, 0.4], trail: 11, ghost: [6, 14, 0.6] },
};

const UP = Math.PI / 2, DOWN = -UP;

const P = {
  // earth
  fault: { cell: CELL.fault, size: 1.9, grow: 1.25, life: 0.5, exact: true, flat: true, hot: 2.2, fade: 0.8, alpha: 0.9 },
  /** Hot slabs knocked off a blow: broad and blunt, never a line (lines in the air are Thunderhead's). */
  slab: { cell: CELL.shard, size: 0.3, grow: 0.75, life: 0.42, speed: 6, spread: 1.5, up: 1, grav: -15, drag: 1.6, spin: 7, hot: 1.7, vz: 1.4, jitter: 0.12, floor: true, fade: 0.6, alpha: 0.95 },
  // wind
  cut: { cell: CELL.crescent, size: 0.95, grow: 1.5, life: 0.2, exact: true, aim: 1.25, hot: 1.6, fade: 0.9, alpha: 0.8 },
  gust: { cell: CELL.crescent, size: 0.5, grow: 2.2, life: 0.42, speed: 5, spread: 0.7, drag: 2.5, spin: 7, vz: 0.6, jitter: 0.2, hot: 1.2, alpha: 0.55 },
  // sun
  corona: { cell: CELL.rays, size: 0.85, grow: 2.1, life: 0.3, exact: true, hot: 1.7, fade: 0.9, alpha: 0.75 },
  sunbeam: { cell: CELL.shaft, size: 0.5, grow: 0.8, life: 0.75, speed: 0.3, jitter: 0.55, exact: false, aim: 4.6, hot: 1.1, fade: 1, alpha: 0.4, drag: 0 },
  // fold
  slit: { cell: CELL.slit, size: 0.62, grow: 0.06, life: 0.26, exact: true, aim: 2.5, hot: 2.4, fade: 0.3 },
  slitDark: { cell: CELL.dot, size: 0.5, grow: 0.06, life: 0.26, exact: true, aim: 3, fade: 0.3, alpha: 0.95 },
  chink: { cell: CELL.slit, size: 0.13, grow: 0.1, life: 0.4, exact: true, aim: 3.2, hot: 2, fade: 0.4 },
  // tiles
  cell: { cell: CELL.cell, size: 0.17, grow: 0.8, life: 0.42, exact: true, hot: 1.9, aim: 1, fade: 0.7 },
  cellBit: { cell: CELL.cell, size: 0.15, grow: 0.5, life: 0.6, speed: 4, drag: 3.2, spin: 5, hot: 1.8, vz: 1, jitter: 0.12 },
  // jets
  jet: { cell: CELL.diamonds, size: 1.5, grow: 1.25, life: 0.16, exact: true, aim: 0.75, hot: 2.6, fade: 0.7 },
  hardRing: { cell: CELL.rim, size: 0.2, grow: 2.4, life: 0.17, exact: true, aim: 2.6, hot: 2, fade: 0.9, alpha: 0.7 },
  // wire
  strand: { cell: CELL.strand, size: 2.5, grow: 1.12, life: 0.22, exact: true, aim: 0.26, hot: 1.7, fade: 1, alpha: 0.7 },
  // air
  front: { cell: CELL.ripple, size: 0.5, grow: 2.3, life: 0.26, speed: 3.2, exact: true, aim: 1.35, drag: 5, hot: 1.3, fade: 1, alpha: 0.6 },
  airRing: { cell: CELL.rim, size: 0.32, grow: 3.6, life: 0.34, exact: true, aim: 2.3, hot: 1.3, fade: 1.2, alpha: 0.6 },
  airFloor: { cell: CELL.rim, size: 0.7, grow: 4.4, life: 0.55, exact: true, flat: true, hot: 1.3, fade: 1.2, alpha: 0.55 },
  air: { cell: CELL.smoke, size: 0.3, grow: 3.2, life: 0.5, speed: 3.6, spread: 1.6, drag: 4, alpha: 0.2, spin: 1.2, jitter: 0.1, fade: 0.9 },
  steam: { cell: CELL.smoke, size: 0.42, grow: 2.2, life: 0.6, speed: 0.6, up: 1, drag: 1.5, alpha: 0.2, spin: 1.5, jitter: 0.18 },
  // blades and banter
  twinkle: { cell: CELL.twinkle, size: 0.55, grow: 0.25, life: 0.26, exact: true, aim: 1, hot: 2.4, fade: 0.6 },
  wink: { cell: CELL.twinkle, size: 0.2, grow: 0.2, life: 0.42, speed: 2.6, drag: 3, spin: 9, hot: 2.4, vz: 0.6, jitter: 0.2 },
  needle: { cell: CELL.streak, size: 1.5, grow: 1.3, life: 0.16, exact: true, aim: 0.09, hot: 3, fade: 0.6 },
  // crystal
  growth: { cell: CELL.prism, size: 0.45, grow: 1.9, life: 0.3, speed: 1.6, exact: true, aim: 0.75, drag: 9, hot: 1.5, fade: 0.55, alpha: 0.85 },
  splinter: { cell: CELL.prism, size: 0.17, grow: 0.7, life: 0.65, speed: 6, spread: 1.8, up: 1.2, grav: -11, drag: 1.2, spin: 10, hot: 1.5, vz: 1.8, jitter: 0.12, floor: true },
  // the kiln
  sherd: { cell: CELL.sherd, size: 0.2, grow: 0.8, life: 0.6, speed: 6, spread: 1.7, up: 1.6, grav: -13, drag: 1, spin: 9, hot: 0.75, vz: 1.8, jitter: 0.14, floor: true, fade: 0.4 },
  heat: { cell: CELL.heat, size: 0.85, grow: 1.35, life: 0.8, speed: 0.15, up: 1.1, spread: 0.3, aim: 1.5, drag: 0.4, hot: 0.75, alpha: 0.34, jitter: 0.25 },
  lick: { cell: CELL.fire, size: 0.5, grow: 1.5, life: 0.36, speed: 0.5, up: 2.2, drag: 1.5, aim: 1.5, alpha: 0.75, hot: 2.4, jitter: 0.16 },
  // shared
  fleck: { cell: CELL.streak, size: 0.016, life: 0.4, speed: 9, spread: 1.2, grav: -10, drag: 1.4, streak: 0.03, hot: 6, vz: 1.6, jitter: 0.05, floor: true },
  ember: { cell: CELL.dot, size: 0.04, grow: 0.4, life: 1, speed: 1, up: 2.4, drag: 0.8, hot: 4, vz: 0.7, jitter: 0.35 },
} satisfies Record<string, Style>;

const TAU = Math.PI * 2;
/** Where the tiles round the first one go, nearest first. */
const COMB = Array.from({ length: 18 }, (_, i) => { const k = i < 6 ? i : i - 6, a = (k / (i < 6 ? 6 : 12)) * TAU, d = i < 6 ? 1 : i % 2 ? 1.732 : 2; return [Math.cos(a) * d, Math.sin(a) * d] as const; });

/** A patch of `n` tiles round a point, thinner towards the edge, each `s` across. */
function comb(b: Fx, x: number, y: number, z: number, n: number, s: number, who: number) {
  for (let i = -1; i < n - 1; i++) { const q = i < 0 ? [0, 0] as const : COMB[i % 18]; b.glow.emit(P.cell, x + q[0] * s * 0.86, y + q[1] * s * 0.86, z, 1, i % 3 ? b.glowC[who] : b.second[who], 0, (s / 0.17) * (i < 6 ? 1 : 0.72)); }
}
/** A slit opens and shuts: dark inside, so that it reads as a gap and not as a light. */
export function slit(b: Fx, who: number, x: number, y: number, z: number, a: number, k: number) {
  b.soft.emit(P.slitDark, x, y, z - 0.03, 1, b.dark, a, k); b.glow.emit(P.slit, x, y, z, 1, b.glowC[who], a, k); b.glow.emit(P.slit, x + 0.07 * k, y, z - 0.05, 1, b.second[who], a, k * 1.2);
}
/** Crystals shoot out of a point, over `fan` radians round `a`. */
function grow(b: Fx, who: number, x: number, y: number, z: number, a: number, fan: number, n: number, k: number) {
  for (let i = 0; i < n; i++) { const u = n > 1 ? i / (n - 1) - 0.5 : 0, q = a + u * fan, s = k * (1.1 - Math.abs(u)) * (i % 2 ? 0.72 : 1); b.glow.emit(P.growth, x + Math.cos(q) * 0.2 * s, y + Math.sin(q) * 0.2 * s, z, 1, b.glowC[who], q, s); }
}

/** Dust carried on moving air; steam let go. */
const breath = (b: Fx, x: number, y: number, z: number, n: number, a: number, k: number) => b.soft.emit(P.air, x, y, z, n, b.dust, a, k);
const vent = (b: Fx, x: number, y: number, z: number, n: number) => b.soft.emit(P.steam, x, y, z, n, b.W);

/** A special begins. (x, y: the hero's feet) */
export function opening(b: Fx, who: number, x: number, y: number, facing: number, second: boolean) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], n = (v: number) => b.count(v), h = b.at(who, 'handR', b.a), a = facing > 0 ? 0 : Math.PI;
  b.light(x, y + 1.2, 0.9, c, 2, 2.2, 0.3);
  switch (b.keys[who]) {
    case 'ironroot': g.emit(P.fault, x + facing * 1, 0.024, 0.15, 1, c, a, 1); b.crack(x, 1.7, c); b.debris(who, x, 0.1, 0.1, 10, 4.5, 0.11, UP, 1.2); b.dustPuff(x, 8, 1.1); break;
    case 'raze': grow(b, who, h.x, h.y, h.z + 0.1, facing > 0 ? 0.5 : Math.PI - 0.5, 2.4, 5, 0.8); g.emit(P.splinter, h.x, h.y, h.z, n(8), c, UP, 0.8); g.emit(P.fleck, x, 0.15, 0.2, n(7), c2, UP, 0.6); b.debris(who, x, 0.1, 0.1, 5, 3.6, 0.09, UP, 1.4); break;
    case 'kiln': g.emit(P.heat, h.x, h.y + 0.3, h.z, n(4), c, 0, 1); g.emit(P.lick, h.x, h.y, h.z, n(4), c, 0, 0.8); g.emit(P.ember, x, y + 0.6, 0.1, n(12), c, UP, 1); b.debris(who, x, 0.1, 0.1, 7, 4, 0.12, UP, 1.2); break;
    case 'zephyra': g.emit(P.cut, x - facing * 0.1, y + 1, 0.3, 1, c, a, 1.3); g.emit(P.gust, x, y + 0.5, 0.1, n(6), c2, a + Math.PI, 0.9); b.dustPuff(x - facing * 0.3, 6, 1); break;
    case 'quip': // the knife goes once round the fingers first
      for (let i = 0; i < 6; i++) { const q = (i / 6) * TAU; g.emit(P.twinkle, h.x + Math.cos(q) * 0.3, h.y + Math.sin(q) * 0.3, h.z + 0.2, 1, i % 2 ? c : c2, q, 0.4 + 0.1 * i); }
      g.emit(P.needle, h.x, h.y + 0.05, h.z + 0.1, 1, c2, a, 0.7); break;
    case 'helia': { const e = b.at(who, 'eyes', b.b); g.emit(P.corona, e.x, e.y, e.z - 0.1, 1, c, 0, 1); g.emit(P.corona, e.x, e.y, e.z - 0.15, 1, c2, 0, 0.6); g.emit(P.sunbeam, x, y + 1.6, -0.2, n(5), c, 0, 0.9); break; }
    case 'foldwalker': { const p = b.at(who, 'chest', b.b); if (second) slit(b, who, p.x, p.y - 0.1, p.z + 0.25, 0, 1.45); else { const t = b.at(who, 'weaponTip', b.a); slit(b, who, t.x, t.y, t.z + 0.1, 0, 0.75); } for (let i = 0; i < 5; i++) g.emit(P.chink, p.x + (Math.random() - 0.5) * 1.3, p.y + (Math.random() - 0.5) * 1.5, 0, 1, i % 2 ? c : c2, 0, 0.8 + Math.random()); break; }
    case 'tessel': comb(b, h.x, h.y, h.z + 0.2, 7, 0.17, who); g.emit(P.cellBit, h.x, h.y, h.z + 0.1, n(6), c, a, 0.7); break;
    case 'ramjack': { const k = b.at(who, 'back', b.b); vent(b, k.x, k.y, k.z, n(7)); g.emit(P.jet, k.x - facing * 0.45, k.y - 0.1, k.z, 1, b.flame, a + Math.PI, 0.6); g.emit(P.fleck, h.x, h.y, h.z + 0.1, n(8), b.flame, UP, 0.7); break; }
    // Nothing but a breath: air drawn in round his fists, and a scuff of the feet.
    case 'strait': g.emit(P.airFloor, x, 0.03, 0, 1, c2, 0, 0.55); g.emit(P.airRing, h.x, h.y, h.z + 0.1, 1, c2, a, 0.5); b.dustPuff(x - facing * 0.25, 7, 1); break;
    case 'thunderhead': { const t = b.at(who, 'weaponTip', b.b); for (let i = 0; i < 3; i++) b.arcFrom(t.x, t.y, t.z + 0.1, i * 2.1 + Math.random(), 0.7, 0.16, c); g.emit(P.fleck, t.x, t.y, t.z + 0.1, n(12), c2, UP, 0.8); b.dustPuff(x, 6, 1); break; }
    case 'highwire': g.emit(P.strand, h.x, h.y, h.z, 1, c, facing > 0 ? 1.1 : Math.PI - 1.1, 0.7); g.emit(P.fleck, h.x, h.y, h.z + 0.1, n(7), c2, UP, 0.6); b.dustPuff(x - facing * 0.2, 6, 1); break;
  }
}

/** A Crown Art begins: the same words, shouted. */
export function crownOpening(b: Fx, who: number, x: number, y: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], n = (v: number) => b.count(v), Y = y + 1.15;
  b.light(x, y + 1.4, 1.2, c, 3.5, 3, 0.6); b.dustPuff(x, 10, 1.4);
  switch (b.keys[who]) {
    case 'ironroot': for (const a of [0, Math.PI, 0.35, Math.PI - 0.35]) g.emit(P.fault, x + Math.cos(a) * 1.5, 0.024, 0.1 - Math.sin(a) * 0.9, 1, a > 0.1 && a < 3 ? c2 : c, a, 1.5); b.crack(x, 3, c); b.debris(who, x, 0.1, 0.2, 18, 6, 0.13, UP, 1.3); break;
    case 'raze': grow(b, who, x, Y, -0.35, UP, 5.4, 11, 2.1); g.emit(P.splinter, x, Y, 0.2, n(18), c, UP, 1.2); b.debris(who, x, 0.1, 0.2, 12, 5, 0.13, UP, 1.6); b.crack(x, 2.4, c); break;
    case 'kiln': g.emit(P.heat, x, Y, -0.2, n(9), c, 0, 1.7); g.emit(P.lick, x, y + 0.4, -0.15, n(10), c, 0, 1.5); g.emit(P.ember, x, y + 0.6, 0.1, n(26), c, UP, 1.5); g.emit(P.sherd, x, Y, 0.2, n(9), c2, UP, 1); b.debris(who, x, 0.1, 0.2, 9, 5, 0.14, UP, 1.4); b.crack(x, 2.6, c); break;
    case 'zephyra': for (let i = 0; i < 5; i++) g.emit(P.cut, x, Y, -0.2, 1, i % 2 ? c2 : c, i * 1.257, 1.5 + 0.25 * i); g.emit(P.gust, x, y + 0.7, 0, n(16), c, UP, 1.5); break;
    case 'quip': for (let i = 0; i < 10; i++) { const q = (i / 10) * TAU; g.emit(P.twinkle, x + Math.cos(q) * 1.05, Y + Math.sin(q) * 1.05, 0.1, 1, i % 2 ? c : c2, q, 0.6 + 0.06 * i); } g.emit(P.needle, x, Y, -0.2, 1, c, 0.6, 2); g.emit(P.needle, x, Y, -0.2, 1, c2, Math.PI - 0.6, 2); g.emit(P.wink, x, Y, 0.1, n(16), c2, UP, 1.8); break;
    case 'helia': g.emit(P.corona, x, Y + 0.3, -0.4, 1, c, 0, 2.7); g.emit(P.corona, x, Y + 0.3, -0.45, 1, c2, 0, 1.7); g.emit(P.sunbeam, x, y + 2.2, -0.3, n(9), c, 0, 1.6); break;
    case 'foldwalker': for (const d of [-1.5, -0.75, 0, 0.75, 1.5]) slit(b, who, x + d, Y, -0.35 - Math.abs(d) * 0.2, d * 0.12, 1.9 - Math.abs(d) * 0.55); break;
    case 'tessel': comb(b, x, Y, -0.4, b.low ? 7 : 19, 0.46, who); g.emit(P.cellBit, x, Y, 0.1, n(14), c, UP, 1.4); break;
    case 'ramjack': { const k = b.at(who, 'back', b.b); for (const s of [-0.5, 0, 0.5]) g.emit(P.jet, k.x + s * 0.7, k.y - 0.75, k.z - 0.1, 1, s ? b.flame : c, DOWN + s, 1.1); vent(b, k.x, k.y, k.z, n(14)); g.emit(P.fleck, k.x, k.y, k.z, n(24), b.flame, DOWN, 1.2); g.emit(P.hardRing, x, 0.35, 0, 1, c, UP, 1.6); break; }
    case 'strait': for (let i = 0; i < 3; i++) g.emit(P.airFloor, x, 0.03 + i * 0.002, 0, 1, i ? c2 : c, 0, 0.7 + 0.5 * i); for (const a of [0, Math.PI]) { g.emit(P.front, x + Math.cos(a) * 0.4, Y, -0.1, 1, c2, a, 1.7); g.emit(P.front, x + Math.cos(a) * 0.2, Y, -0.1, 1, c, a, 1.1); } breath(b, x, 0.3, 0, n(9), 0, 1.4); breath(b, x, 0.3, 0, n(9), Math.PI, 1.4); break;
    case 'thunderhead': for (let i = 0; i < 6; i++) b.arcFrom(x, Y, 0, i * 1.05 + Math.random() * 0.5, 1.5, 0.24, c); g.emit(P.fleck, x, Y, 0.2, n(26), c2, UP, 1.3); b.crack(x, 2.6, c); break;
    case 'highwire': for (let i = 0; i < 6; i++) { const a = 0.3 + i * 0.5; g.emit(P.strand, x + Math.cos(a) * 1.6, Y - 0.5 + Math.sin(a) * 1.6, -0.25, 1, i % 2 ? c2 : c, a, 1.5); } g.emit(P.fleck, x, Y, 0.2, n(20), c2, UP, 1.1); break;
  }
}

/** What hangs about the hero while the stage is dark for a Crown Art. `on` 0…1. */
export function aura(b: Fx, who: number, x: number, y: number, on: number, dt: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], few = (b.calm ? 0.5 : 1) * on, r = (v: number) => b.rate(v * few * b.many, dt), side = () => Math.random() - 0.5;
  switch (b.keys[who]) {
    case 'ironroot': if (r(5)) b.debris(who, x + side() * 1.6, 0.05, 0.1, 1, 3.4, 0.09, UP, 0.3); if (r(4)) g.emit(P.fault, x + side() * 3, 0.024, side() * 0.6, 1, c, Math.random() < 0.5 ? 0 : Math.PI, 0.7); break;
    case 'raze': if (r(7)) grow(b, who, x + side() * 1.6, 0.05, side() * 0.6, UP + side() * 0.7, 0, 1, 0.5 + Math.random() * 0.5); break;
    case 'kiln': g.emit(P.heat, x + side() * 0.9, y + 0.5, -0.1, r(7), c, 0, 1.2); g.emit(P.ember, x, 0.3, 0, r(18), c, UP, 1.1); break;
    case 'zephyra': g.emit(P.gust, x + side(), 0.5 + Math.random() * 1.4, 0, r(9), Math.random() < 0.5 ? c : c2, Math.random() < 0.5 ? 0 : Math.PI, 0.7); break;
    case 'quip': g.emit(P.wink, x + side() * 1.5, y + side() * 1.7, 0.1, r(11), Math.random() < 0.5 ? c : c2, UP, 0.9); break;
    case 'helia': g.emit(P.sunbeam, x, y + 0.7, -0.2, r(8), c, 0, 1.1); break;
    case 'foldwalker': if (r(9)) g.emit(P.chink, x + side() * 2.2, y + side() * 2, side() * 0.5, 1, Math.random() < 0.6 ? c : c2, side() * 0.3, 0.8 + Math.random() * 1.8); break;
    case 'tessel': g.emit(P.cell, x + Math.round(side() * 8) * 0.2, y + Math.round(side() * 9) * 0.2, -0.15, r(16), Math.random() < 0.6 ? c : c2, 0, 1.15); break;
    case 'ramjack': { const k = b.at(who, 'back', b.b); g.emit(P.fleck, k.x, k.y - 0.2, k.z, r(28), b.flame, DOWN, 0.6); vent(b, k.x, k.y, k.z, b.rate(5 * few, dt)); break; }
    case 'strait': if (r(3)) g.emit(P.airFloor, x, 0.03, 0, 1, Math.random() < 0.5 ? c : c2, 0, 0.9); breath(b, x + side(), 0.15, 0, b.rate(6 * few, dt), UP, 0.6); break;
    case 'thunderhead': if (r(7)) b.arcFrom(x + side() * 0.8, 0.06, 0.15, side() * 0.5 + (Math.random() < 0.5 ? 0.15 : Math.PI - 0.15), 0.9, 0.13, c); break;
    case 'highwire': if (r(5)) g.emit(P.strand, x + side() * 1.8, y + 0.4, -0.2, 1, Math.random() < 0.5 ? c : c2, UP + side() * 0.5, 1.1); break;
  }
}

/** The mark a special, a shot or a Crown Art leaves where it lands; `a` is the way it drives. Behind the bodies and brief: the blow itself stays in sight. */
export function impactMark(b: Fx, who: number, x: number, y: number, a: number, k: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], n = (v: number) => b.count(v * k), z = 0.12;
  switch (b.keys[who]) {
    case 'ironroot': g.emit(P.slab, x, y, z, n(5), c, a, 1); g.emit(P.slab, x, y, z, n(4), c2, a, 0.75); if (y < 1.7) g.emit(P.fault, x + Math.cos(a) * 0.5, 0.024, 0.15, 1, c, Math.cos(a) < 0 ? Math.PI : 0, 0.8); b.debris(who, x, y, 0.15, 10 * k, 5.5, 0.12, a, 1.6); break;
    case 'raze': grow(b, who, x, y, z, a, 2.7, 6, 1.05 * k); g.emit(P.splinter, x, y, 0.25, n(9), c, a, 0.9); break;
    case 'kiln': g.emit(P.sherd, x, y, 0.25, n(8), c2, a, 1); g.emit(P.lick, x, y, z, n(4), c, 0, 0.9 * k); b.debris(who, x, y, 0.15, 5 * k, 4.6, 0.11, a, 1.6); break;
    case 'zephyra': g.emit(P.cut, x, y, z, 1, c, a + 0.55, 1.05 * k); g.emit(P.cut, x, y, z, 1, c2, a + Math.PI - 0.55, 0.85 * k); break;
    case 'quip': g.emit(P.needle, x, y, z, 1, c, a + 0.7, 1.15 * k); g.emit(P.needle, x, y, z, 1, c2, a - 0.7, 1.15 * k); g.emit(P.twinkle, x, y, z + 0.1, 1, b.W, 0.3, 0.9 * k); g.emit(P.wink, x, y, 0.3, n(6), c2, a, 1); break;
    case 'helia': g.emit(P.corona, x, y, z, 1, c, 0, 1.05 * k); g.emit(P.corona, x, y, z - 0.05, 1, c2, 0, 0.7 * k); break;
    case 'foldwalker': slit(b, who, x, y, z, a, 1.05 * k); break;
    case 'tessel': comb(b, x, y, z, 7, 0.2 * k, who); g.emit(P.cellBit, x, y, 0.25, n(7), c, a, 1); break;
    case 'ramjack': g.emit(P.hardRing, x, y, z, 1, c, a, 1.1 * k); g.emit(P.jet, x + Math.cos(a) * 0.22 * k, y + Math.sin(a) * 0.22 * k, z, 1, c, a, 0.62 * k); g.emit(P.fleck, x, y, 0.3, n(12), b.flame, a, 1.1); break;
    case 'strait': for (let i = 0; i < 3; i++) g.emit(P.front, x + Math.cos(a) * 0.18 * i, y + Math.sin(a) * 0.18 * i, z, 1, i % 2 ? c : c2, a, k * (0.7 + 0.35 * i)); breath(b, x, y, 0.2, n(5), a, 1); break;
    case 'thunderhead': for (let i = 0; i < 4; i++) b.arcFrom(x, y, 0.3, a + (i - 1.5) * 0.75 + (Math.random() - 0.5) * 0.4, 0.8 * k, 0.17, c); g.emit(P.fleck, x, y, 0.3, n(9), c2, a, 1); break;
    case 'highwire': for (const d of [0, 0.95, -0.95]) g.emit(P.strand, x, y, z, 1, d ? c : c2, a + UP + d, 0.62 * k); g.emit(P.fleck, x, y, 0.3, n(10), c2, a, 0.9); break;
  }
}

/** Fast travel: what is left hanging behind the hero (dash, charge, dive). `x`, `y`: the chest; `back`: the way it streams. */
export function wake(b: Fx, who: number, x: number, y: number, z: number, back: number, dt: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], r = (v: number) => b.rate(v * b.many, dt), Y = y - 0.2 + (Math.random() - 0.5) * 1.1, X = x + Math.cos(back) * 0.3;
  switch (b.keys[who]) {
    case 'ironroot': if (y < 2) { if (r(9)) g.emit(P.fault, X, 0.024, (Math.random() - 0.5) * 0.4, 1, c, back, 0.7); b.debris(who, X, 0.1, 0.1, r(14), 3.4, 0.09, UP, 1.2, true); } break;
    case 'raze': g.emit(P.splinter, X, Y, z - 0.1, r(16), c, back, 0.7); if (y < 2 && r(8)) grow(b, who, X, 0.03, 0, UP + Math.cos(back) * -0.35, 0, 1, 0.75); break;
    case 'kiln': g.emit(P.heat, X, y - 0.2, z - 0.2, r(12), c, 0, 1.1); g.emit(P.ember, X, Y, z - 0.1, r(20), c, back, 1); break;
    case 'zephyra': g.emit(P.gust, X, Y, z - 0.2, r(16), Math.random() < 0.6 ? c : c2, back, 0.75); break;
    case 'quip': g.emit(P.needle, X + Math.cos(back) * 0.6, Y, z - 0.2, r(15), Math.random() < 0.5 ? c : c2, back + Math.PI, 0.75); g.emit(P.wink, X, Y, z, r(9), c2, back, 0.6); break;
    case 'helia': g.emit(P.sunbeam, X, y + 0.2, z - 0.25, r(16), c, 0, 0.6); break;
    case 'foldwalker': if (r(18)) g.emit(P.chink, X, y - 0.1, z - 0.2, 1, Math.random() < 0.5 ? c : c2, 0, 3); break;
    case 'tessel': g.emit(P.cell, Math.round(X / 0.2) * 0.2, Math.round(Y / 0.2) * 0.2, z - 0.2, r(26), Math.random() < 0.6 ? c : c2, 0, 1); break;
    case 'ramjack': if (r(20)) g.emit(P.jet, X + Math.cos(back) * 0.55, y + 0.05, z - 0.25, 1, Math.random() < 0.5 ? c : b.flame, back, 0.7); break;
    case 'strait': if (r(12)) g.emit(P.airRing, X, y - 0.1, z - 0.2, 1, c2, back, 0.75); break;
    case 'thunderhead': if (r(12)) b.arcFrom(X, Y, z - 0.1, back + (Math.random() - 0.5) * 0.6, 0.8, 0.12, c); break;
    case 'highwire': if (r(14)) g.emit(P.strand, X + Math.cos(back) * 0.6, Y, z - 0.2, 1, Math.random() < 0.6 ? c : c2, back, 0.6); break;
  }
}

/** A shot leaves its owner, for those whose shots are not the ones fx.ts knows. True = drawn. */
export function launched(b: Fx, who: number, kind: ProjectileKind, x: number, y: number, a: number): boolean {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], n = (v: number) => b.count(v);
  switch (kind) {
    case 'blast': { const h = b.at(who, 'handR', b.a), X = h.x + Math.cos(a) * 0.25;
      if (b.keys[who] === 'strait') { g.emit(P.airRing, X, h.y, h.z + 0.2, 1, c2, a, 1.15); g.emit(P.front, X, h.y, h.z + 0.15, 1, c, a, 1.2); breath(b, h.x, h.y, h.z, n(7), a, 1); breath(b, h.x, 0.12, 0, n(6), a + Math.PI, 1); b.light(h.x, h.y, 0.8, c2, 1.1, 1.8, 0.14); return true; }
      g.emit(P.hardRing, X, h.y, h.z + 0.2, 1, c, a, 1.1); g.emit(P.jet, X + Math.cos(a) * 0.5, h.y, h.z + 0.15, 1, c, a, 0.85); g.emit(P.fleck, h.x, h.y, h.z + 0.2, n(16), b.flame, a, 1); vent(b, h.x, h.y, h.z, n(5)); b.light(h.x, h.y, 0.8, c, 4, 2.4, 0.2); return true; }
    case 'rocket': if (b.keys[who] !== 'strait') return false;
      { const h = b.at(who, 'handR', b.a); g.emit(P.airRing, h.x, h.y, h.z + 0.1, 1, c2, UP, 0.85); g.emit(P.front, h.x, h.y + 0.2, h.z, 1, c, UP, 0.9); breath(b, h.x, h.y, h.z, n(4), DOWN, 0.9); g.emit(P.airFloor, h.x, 0.03, 0, 1, c2, 0, 0.5); return true; }
    case 'knife': if (b.keys[who] === 'quip') { g.emit(P.twinkle, x, y, 0.3, 1, c2, 0, 0.9); g.emit(P.needle, x, y + 0.06, 0.2, 1, c, a, 0.6); g.emit(P.wink, x, y, 0.2, n(5), c2, a, 0.8); } else { g.emit(P.cut, x, y, 0.2, 1, c, a, 0.7); g.emit(P.gust, x, y, 0.1, n(4), c2, a + Math.PI, 0.6); } return true;
    case 'beam': { const h = b.at(who, 'eyes', b.a); g.emit(P.corona, h.x, h.y, h.z + 0.1, 1, c, 0, 0.8); return true; }
    case 'spike': b.debris(who, x, 0.1, 0, 7, 6, 0.12, UP, 1.1); b.light(x, 0.5, 0.6, c, 1.6, 1.8, 0.25);
      if (b.keys[who] === 'raze') { grow(b, who, x, 0.1, 0.2, UP, 2.2, 4, 0.9); g.emit(P.splinter, x, 0.2, 0.2, n(5), c, UP, 0.9); }
      else if (b.keys[who] === 'kiln') { g.emit(P.lick, x, 0.3, 0.05, n(5), c, 0, 1.1); g.emit(P.heat, x, 0.7, -0.1, n(2), c, 0, 1.2); g.emit(P.ember, x, 0.2, 0.1, n(5), c, UP, 1); b.crack(x, 1.3, c); }
      else { b.dustPuff(x, 7, 1.2); b.crack(x, 1.6, c); g.emit(P.fault, x + Math.cos(a) * 0.6, 0.024, 0.2, 1, c, a, 1); }
      return true;
    case 'swarm': case 'hive': comb(b, x, y, 0.1, kind === 'hive' ? 13 : 7, kind === 'hive' ? 0.33 : 0.2, who); g.emit(P.cellBit, x, y, 0.2, n(kind === 'hive' ? 16 : 7), c, 0, 1); return true;
    default: return false;
  }
}

/** A shot breaks up, likewise. Returns how hard the camera shakes, or -1 = not drawn here. */
export function broken(b: Fx, who: number, kind: ProjectileKind, x: number, y: number, vx: number): number {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], key = b.keys[who], n = (v: number) => b.count(v), back = vx > 0 ? Math.PI : 0;
  switch (kind) {
    case 'boulder':
      if (key === 'raze') { b.debris(who, x, 0.35, 0.1, 26, 8, 0.2, UP, 2.4); grow(b, who, x, 0.15, 0.2, UP, 2.9, 9, 2.3); g.emit(P.splinter, x, 0.4, 0.3, n(24), c, UP, 1.4); g.emit(P.fleck, x, 0.3, 0.3, n(12), c2, UP, 1.1); b.crack(x, 3, c); b.dustPuff(x, 8, 1.3); b.light(x, 0.8, 0.8, c, 5, 3.2, 0.35); return 0.75; }
      if (key === 'kiln') { b.debris(who, x, 0.4, 0.1, 28, 8, 0.24, UP, 2.6); g.emit(P.sherd, x, 0.5, 0.3, n(16), c2, UP, 1.4); for (const s of [-0.75, 0, 0.75]) g.emit(P.lick, x + s, 0.25, -0.1, n(3), c, 0, 1.25); g.emit(P.heat, x, 1, -0.1, n(4), c, 0, 1.8); g.emit(P.ember, x, 0.4, 0.2, n(22), c, UP, 1.7); b.crack(x, 2.8, c); b.dustPuff(x, 8, 1.3); b.light(x, 0.8, 0.8, c, 5.5, 3.2, 0.45); return 0.75; }
      for (const a of [0.2, Math.PI - 0.2]) g.emit(P.fault, x + Math.cos(a) * 1.3, 0.024, 0.2, 1, c, a, 1.5); return -1;
    case 'spike': b.debris(who, x, 0.6, 0, 12, 3.6, 0.17, UP, 2.6); if (key === 'raze') g.emit(P.splinter, x, 0.7, 0.1, n(8), c, UP, 0.8); else if (key === 'kiln') { g.emit(P.ember, x, 0.5, 0.1, n(7), c, UP, 1); g.emit(P.sherd, x, 0.7, 0.1, n(4), c2, UP, 0.7); } else b.dustPuff(x, 9, 1.3); return 0.12;
    case 'knife': { const w = y < 0.3 ? UP : back; g.emit(P.fleck, x, y, 0.2, n(10), key === 'quip' ? c2 : c, w, 0.9); impactMark(b, who, x, y, w, 0.6); b.light(x, y, 0.5, c, 1, 1.2, 0.14); return 0.08; }
    case 'blast': if (key === 'strait') { impactMark(b, who, x, y, back + Math.PI, 1.1); g.emit(P.airRing, x, y, 0.3, 1, c2, back, 1.5); breath(b, x, y, 0.1, n(8), back, 1.3); b.light(x, y, 0.8, c2, 1, 2, 0.15); return 0.3; }
      impactMark(b, who, x, y, back + Math.PI, 1.15); g.emit(P.fleck, x, y, 0.3, n(16), b.flame, back, 1.1); vent(b, x, y, 0, n(6)); b.light(x, y, 0.8, c, 4, 2.6, 0.25); return 0.3;
    // A fist of air comes down: no fire, a dent in the dust that runs outward.
    case 'rocket': if (key !== 'strait') return -1;
      for (let i = 0; i < 2; i++) g.emit(P.front, x, y + 0.15 + 0.25 * i, 0.3, 1, i ? c : c2, DOWN, 1.5 - 0.4 * i); for (let i = 0; i < 2; i++) g.emit(P.airFloor, x, 0.03, 0, 1, i ? c : c2, 0, 0.8 + 0.5 * i);
      for (const a of [0.15, Math.PI - 0.15]) breath(b, x, 0.15, 0.1, n(8), a, 1.8); if (y < 0.8) b.rubble(x, 0.15, 0.1, 5, b.stone, 5, 0.08, UP, 1.6); b.light(x, y + 0.6, 0.8, c2, 1.6, 2.4, 0.2); return 0.5;
    case 'swarm': case 'hive': comb(b, x, y, 0.2, kind === 'hive' ? 19 : 7, kind === 'hive' ? 0.33 : 0.2, who); g.emit(P.cellBit, x, y, 0.2, n(kind === 'hive' ? 30 : 12), c, 0, 1.4); b.rubble(x, y, 0, kind === 'hive' ? 10 : 4, b.metal, 4, 0.06, UP, 4); return 0.1;
    case 'tether': g.emit(P.cellBit, x, y, 0.2, n(7), c, UP, 0.8); return 0;
    default: return -1;
  }
}

/** The blade that Zephyra or Quip has thrown, `a` along its flight; the steel itself is drawn by fx.ts. */
export function bladeAir(b: Fx, who: number, x: number, y: number, a: number, t: number, dt: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], ux = Math.cos(a), uy = Math.sin(a);
  if (b.keys[who] === 'quip') {
    // two thin lines, one of each colour, and a twinkle each time the flat of the blade comes round
    g.put(CELL.streak, x - ux * 0.95 - uy * 0.05, y - uy * 0.95 + ux * 0.05, 0, 2.1, 0.1, a, c2, 0.95, 3); g.put(CELL.streak, x - ux * 0.75 + uy * 0.06, y - uy * 0.75 - ux * 0.06, 0.02, 1.7, 0.1, a, c, 0.95, 3);
    const w = b.calm ? 0.5 : Math.pow(Math.abs(Math.sin(t * 16)), 4); g.put(CELL.twinkle, x, y, 0.12, 0.35 + 0.6 * w, 0.35 + 0.6 * w, 0.4, b.W, 0.35 + 0.6 * w, 2.2);
    g.emit(P.wink, x - ux * 0.2, y, 0, b.rate(16 * b.many, dt), c2, a + Math.PI, 0.6); b.steady(x, y, 0.5, c2, 0.6, 1.2); return;
  }
  // the air it turns goes round with it, and curls away behind
  const sp = -(ux < 0 ? -1 : 1) * t * 32;
  for (let i = 0; i < 2; i++) g.put(CELL.crescent, x, y, 0.06, 0.72, 0.95, sp + i * Math.PI, i ? c2 : c, 0.75, 1.8);
  for (let i = 1; i < 4; i++) { const d = i * 0.42, s = Math.sin(t * 26 - i * 1.5) * 0.1 * i; g.put(CELL.crescent, x - ux * d - uy * s, y - uy * d + ux * s, 0, 0.42, 0.62 - i * 0.08, a + (i % 2 ? 0.5 : -0.5), c, 0.62 - i * 0.15, 1.5); }
  g.emit(P.gust, x - ux * 0.3, y - uy * 0.3, 0, b.rate(14 * b.many, dt), c2, a + Math.PI, 0.5); b.steady(x, y, 0.5, c, 0.7, 1.2);
}

/** A bolt from a palm, or the wave off a fist. */
export function shotAir(b: Fx, who: number, x: number, y: number, a: number, dt: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], ux = Math.cos(a), uy = Math.sin(a), q = b.calm ? 1 : 1 + 0.06 * Math.sin(b.time * 50);
  if (b.keys[who] === 'strait') {
    // one front after another, the first the strongest; dust is drawn along under it
    for (let i = 0; i < 4; i++) { const d = 0.05 + i * 0.32, s = (1.02 - i * 0.14) * q; g.put(CELL.ripple, x - ux * d, y - uy * d, 0.1 - i * 0.02, s * 0.75, s * 1.05, a, i % 2 ? c : c2, 0.85 - i * 0.18, b.low ? 2.6 : 1.5); }
    for (const s of [-1, 1]) g.put(CELL.streak, x - ux * 0.9 - uy * s * 0.36, y - uy * 0.9 + ux * s * 0.36, 0, 1.6, 0.07, a, c2, 0.4, 1);
    breath(b, x - ux * 0.4, y - uy * 0.4, 0, b.rate(18, dt), a + Math.PI, 0.6); if (y < 2) breath(b, x, 0.1, 0, b.rate(12, dt), a + Math.PI, 0.6); b.steady(x, y, 0.7, c2, 0.55, 1.6); return;
  }
  g.put(CELL.diamonds, x - ux * 0.78, y - uy * 0.78, 0.1, 2.3 * q, 1.05, a, c, 1, 2.6); g.put(CELL.diamonds, x - ux * 0.5, y - uy * 0.5, 0.08, 1.5, 0.45, a, c2, 0.9, 2.6);
  g.put(CELL.dot, x, y, 0.12, 0.95, 0.95, 0, c, 0.6, 1.6); g.put(CELL.dot, x, y, 0.16, 0.34, 0.3, 0, b.W, 1, 5); g.put(CELL.rim, x - ux * 0.25, y - uy * 0.25, 0.11, 0.22, 0.85 * q, a, c, 0.9, 2.2);
  g.emit(P.fleck, x - ux * 0.3, y, 0, b.rate(26 * b.many, dt), c2, a + Math.PI, 0.5); b.steady(x, y, 0.7, c, 2.6, 2);
}

/** One of the six fists of air over the stage (Strait), where the rules have a rocket. */
export function airFist(b: Fx, who: number, x: number, y: number, a: number, dt: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], ux = Math.cos(a), uy = Math.sin(a);
  for (let i = 0; i < 3; i++) { const d = i * 0.24, s = 1 - i * 0.17; g.put(CELL.ripple, x - ux * d, y - uy * d, 0.05 - i * 0.02, s * 0.7, s * 0.95, a, i % 2 ? c : c2, 0.8 - i * 0.2, b.low ? 2.6 : 1.5); }
  g.put(CELL.streak, x - ux * 0.9, y - uy * 0.9, 0, 1.4, 0.3, a, c2, 0.22, 1); breath(b, x - ux * 0.4, y - uy * 0.4, -0.05, b.rate(b.low ? 7 : 13, dt), a + Math.PI, 0.7);
}

/** Behind a falling boulder. Raze's is a cluster of crystal, Kiln's a great pot with the fire still in it. True = drawn. */
export function fallAir(b: Fx, who: number, x: number, y: number, R: number, dt: number): boolean {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], key = b.keys[who];
  if (key === 'raze') { for (const s of [-1, 0, 1]) g.put(CELL.prism, x + s * R * 0.6, y + R * (1.35 + (s ? 0 : 0.35)), -0.1, 1.2, 0.34, DOWN, c, 0.3, 1); g.emit(P.splinter, x, y + R, 0, b.rate(18 * b.many, dt), c, UP, 0.5); return true; }
  if (key === 'kiln') { g.emit(P.lick, x + (Math.random() - 0.5) * R, y + R * 1.05, -0.05, b.rate(38 * b.many, dt), c, 0, 1.7); g.emit(P.heat, x, y + R * 2, -0.1, b.rate(6, dt), c, 0, 1.2); g.emit(P.ember, x, y + R, 0, b.rate(20 * b.many, dt), c2, UP, 0.9); b.steady(x, y, 0.7, c, 1.6, 2.2); return true; }
  return false;
}

/** Tended every frame while a special or a Crown Art is under way. `t` = ticks into it, `live` = its body can hit now, `far` = it has just jumped through space from (fx, fy). */
export function during(b: Fx, who: number, slot: string, t: number, live: boolean, x: number, y: number, facing: number, dt: number) {
  const g = b.glow, c = b.glowC[who], c2 = b.second[who], a = facing > 0 ? 0 : Math.PI, r = (v: number) => b.rate(v * b.many, dt);
  switch (b.keys[who]) {
    case 'foldwalker':
      // the spear goes through a row of slits on its way
      if (live && slot === 'special1') { const p = b.at(who, 'weaponTip', b.a), h = b.at(who, 'handR', b.b); for (let i = 0; i < 4; i++) { const u = 0.38 + i * 0.2, k = 0.34 + 0.13 * i; g.put(CELL.slit, h.x + (p.x - h.x) * u, h.y + (p.y - h.y) * u, h.z + 0.1, k * 0.8, k * 2.5, 0, i % 2 ? c2 : c, 0.9, 2); } }
      break;
    case 'zephyra': if (live && slot === 'crownArt' && r(20)) { const q = Math.random() * TAU; g.emit(P.cut, x + facing * (0.55 + Math.random() * 0.5), y + 0.6 + Math.random() * 0.9, 0.2, 1, Math.random() < 0.6 ? c : c2, q, 0.8 + Math.random() * 0.5); }
      if (live && slot === 'special2') { const p = b.at(who, 'weaponTip', b.a); g.put(CELL.crescent, p.x, p.y, p.z, 0.8, 1.35, a - facing * 0.35, c, 0.55, 1.5); } break;
    case 'quip': if (live && slot === 'crownArt' && r(20)) { const X = x + facing * (0.55 + Math.random() * 0.5), Y = y + 0.6 + Math.random() * 0.9; g.emit(P.needle, X, Y, 0.2, 1, Math.random() < 0.5 ? c : c2, Math.random() * TAU, 0.9 + Math.random() * 0.5); if (Math.random() < 0.4) g.emit(P.twinkle, X, Y, 0.3, 1, b.W, 0.4, 0.6); }
      if (live && slot === 'special2') { const p = b.at(who, 'weaponTip', b.a); g.put(CELL.twinkle, p.x, p.y, p.z + 0.1, 0.75, 0.75, t * 0.12, c2, 0.8, 2); } break;
    // the pistons knock out diamonds; the boxer only air
    case 'ramjack': if (live && slot === 'special2') { const h = b.at(who, 'handR', b.a), k = 0.75 + 0.25 * Math.sin(t * 1.05); g.put(CELL.diamonds, h.x - facing * 0.42, h.y, h.z + 0.05, 1.1 * k, 0.55, a, c, 0.8, 2); if (r(24)) g.emit(P.fleck, h.x, h.y, h.z, 2, b.flame, a + Math.PI, 0.7); } break;
    case 'strait': if (live && slot === 'special2' && r(16)) { const h = b.at(who, 'handR', b.a); g.emit(P.front, h.x + facing * 0.1, h.y, h.z + 0.05, 1, Math.random() < 0.5 ? c : c2, a, 0.75); } break;
    case 'helia': if (live && slot === 'special2') { const h = b.at(who, 'handR', b.a); g.put(CELL.rays, h.x, h.y, h.z, 1.5, 1.5, t * 0.05, c, 0.6, 1.5); } break;
    case 'raze': if (live && slot === 'special2' && r(15)) { const h = b.at(who, 'chest', b.a); grow(b, who, h.x + facing * 0.25, h.y, h.z + 0.1, a, 2, 3, 0.75); } break;
    case 'kiln': if (live && slot === 'special2') { const h = b.at(who, 'chest', b.a); g.emit(P.lick, h.x + facing * 0.1, h.y, h.z - 0.1, r(26), c, 0, 1.2); } break;
    case 'highwire': if (slot === 'special2' && t > 8 && r(12)) { const h = b.at(who, 'handL', b.a), f = b.at(who, 'footL', b.b), q = Math.atan2(h.y - f.y, h.x - f.x); g.emit(P.strand, (h.x + f.x) / 2, (h.y + f.y) / 2, -0.15, 1, Math.random() < 0.6 ? c : c2, q, 0.75); } break;
    default: break;
  }
}
/** Foldwalker has stepped from one place to another between two frames. */
export function stepThrough(b: Fx, who: number, x0: number, y0: number, x1: number, y1: number) {
  slit(b, who, x0, y0 + 1, 0.1, 0, 1.45); slit(b, who, x1, y1 + 1, -0.1, 0, 1.6);
  for (let i = 0; i < 6; i++) b.glow.emit(P.chink, x0 + ((x1 - x0) * (i + 0.5)) / 6, y0 + 1 + (Math.random() - 0.5) * 0.5, -0.3, 1, i % 2 ? b.second[who] : b.glowC[who], 0, 1.6 - 0.12 * i);
  b.light(x1, y1 + 1.1, 0.8, b.glowC[who], 2, 2, 0.2);
}

/** What holds a hero up in the air: Ramjack's jets, Helia's own light. */
export function lift(b: Fx, who: number, x: number, y: number, z: number, dt: number) {
  const g = b.glow, c = b.glowC[who], q = b.calm ? 1 : 1 + 0.12 * Math.sin(b.time * 60 + x);
  if (b.keys[who] === 'helia') { g.put(CELL.shaft, x, y - 0.55, z - 0.1, 0.5, 1.3, Math.PI, c, 0.5, 1.4); g.emit(P.ember, x, y - 0.1, z, b.rate(5 * b.many, dt), c, DOWN, 0.4); return; }
  g.put(CELL.diamonds, x, y - 0.5 * q, z, 1.05 * q, 0.5, UP, c, 0.95, 2.4); g.put(CELL.dot, x, y - 0.06, z, 0.3, 0.3, 0, b.W, 0.8, 2); g.emit(P.fleck, x, y - 0.1, z, b.rate(12 * b.many, dt), b.flame, DOWN, 0.5);
}
/** Under Helia, light falls on the floor in rays; under a jet, dust is blown aside. */
export function liftFloor(b: Fx, who: number, x: number, h: number) {
  const c = b.glowC[who], k = Math.exp(-h * 0.4);
  if (b.keys[who] === 'helia') b.glow.put(CELL.rays, x, 0.022, 0, 2.4, 1.8, b.calm ? 0 : b.time * 0.4, c, 0.5 * k, 1.4, true); else b.glow.put(CELL.ring, x, 0.02, 0, 1.6, 1.2, 0, c, 0.35 * k, 1.4, true);
}
/** A tile drops out of the back of the wall. */
export function tileLeft(b: Fx, who: number, x: number, y: number) { b.glow.emit(P.cell, x, y, 0, 1, Math.random() < 0.5 ? b.glowC[who] : b.second[who], 0, 1.7); }
/** Where the beam ends. */
export function sunSpot(b: Fx, who: number, x: number, y: number, z: number, k: number) {
  const t = b.calm ? 0 : b.time; b.glow.put(CELL.rays, x, y, z, 2 * k, 2 * k, t * 1.7, b.glowC[who], 0.8, 1.8); b.glow.put(CELL.rays, x, y, z - 0.02, 1.4 * k, 1.4 * k, -t * 2.3, b.second[who], 0.7, 1.6);
}
