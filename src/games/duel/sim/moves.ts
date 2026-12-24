/**
 * Crownbreakers frame data. `MOVES` is the public part (what the view and the
 * HUD need); `MOVE_DATA` holds everything the simulation uses: hitboxes,
 * stun, pushback, launches, cancels, armour, movement during the move and the
 * projectiles it makes. `PROJ` describes each projectile kind.
 *
 * Units: ticks (1/60 s), metres, metres per second. Hitboxes are measured
 * from the attacker's centre along the way it faces (`back`…`reach`) and up
 * from its feet (`lo`…`hi`).
 */
import type { FighterId } from '../config/fighters';
import type { AnimId, HitLevel, MoveDef, MoveSlot, ProjectileKind } from './types';

/** What a move may be cancelled into once it has touched the rival (hit or block). */
export const C_HEAVY = 1;
export const C_SPECIAL = 2;
export const C_CROWN = 4;
export const C_AIRHEAVY = 8;

export interface MoveData {
  def: MoveDef;
  /** Damage of each separate hit; they are spread evenly over the active ticks. Empty = the body never hits (projectile moves). */
  hits: number[];
  box: { back: number; reach: number; lo: number; hi: number };
  hitstun: number;
  blockstun: number;
  /** Speed (m/s) the rival is shoved away with; friction stops it. */
  push: number;
  /** Ticks both fighters freeze on contact. */
  stop: number;
  heavy: boolean;
  /** Fraction of the damage that still goes through a block. */
  chip: number;
  /** C_* bits. */
  cancel: number;
  /** Upward speed given to the rival by the launching hit (the last hit, or every hit with `launchAll`). */
  launch?: number;
  launchAll?: boolean;
  /** The last hit trips the rival to the floor. */
  knockdown?: boolean;
  /** Every hit but the last lifts the rival (on the ground or not) at this upward speed, so the rest connect. */
  float?: number;
  /** Hitstun of the first hit if it should be longer than the rest (a pin). */
  pin?: number;
  /** Hits this move shrugs off during startup and active ticks. */
  armor?: number;
  /** Ticks [from, to) of the move during which nothing can touch the fighter. */
  invuln?: [number, number];
  /** Velocity set once at a given tick (vx is forwards). */
  impulses?: { at: number; vx?: number; vy?: number }[];
  /** Forward speed held every tick in [from, to). */
  drive?: { from: number; to: number; vx: number };
  /** Landing jumps straight to the recovery. */
  endOnLand?: boolean;
  /** Tick at which the fighter reappears on the far side of the rival. */
  teleport?: number;
  /** Once it connects, the rival is carried along in front of the fighter. */
  carry?: boolean;
  /** Projectiles made: `count` of them, the first at tick `at`, then every `every` ticks. */
  proj?: { kind: ProjectileKind; at: number; count: number; every: number };
  /** Crown Arts ignore the juggle limit. */
  noJuggleLimit?: boolean;
}

export interface ProjDef {
  /** Spawn offset (forward, up) from the owner's feet, and starting speed (vx forward). */
  dx: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  /** Half width / half height of its box. */
  w: number;
  h: number;
  life: number;
  hits: number;
  /** Ticks between two hits of a multi-hit projectile. */
  every: number;
  dmg: number;
  level: HitLevel;
  hitstun: number;
  blockstun: number;
  push: number;
  launch?: number;
  knockdown?: boolean;
  /** Clashing projectiles each lose the other's power; at 0 they vanish. */
  power: number;
  /** Ticks it steers toward the rival. */
  homing: number;
  heavy: boolean;
  dieOnFloor: boolean;
  chip: number;
  /** Ticks of hit-stop. */
  stop: number;
}

export const PROJ: Record<ProjectileKind, ProjDef> = {
  ring: { dx: 0.9, y: 0.25, vx: 6.5, vy: 0, gravity: 0, w: 0.4, h: 0.25, life: 200, hits: 1, every: 0, dmg: 80, level: 'low', hitstun: 18, blockstun: 14, push: 3, power: 1, homing: 0, heavy: false, dieOnFloor: false, chip: 0.15, stop: 7 },
  orb: { dx: 0.9, y: 1.15, vx: 3.1, vy: 0, gravity: 0, w: 0.33, h: 0.33, life: 300, hits: 1, every: 0, dmg: 75, level: 'mid', hitstun: 20, blockstun: 15, push: 3.5, power: 1, homing: 0, heavy: false, dieOnFloor: false, chip: 0.15, stop: 7 },
  glass: { dx: 0.8, y: 1.25, vx: 10, vy: 0, gravity: 0, w: 0.4, h: 0.4, life: 60, hits: 1, every: 0, dmg: 58, level: 'mid', hitstun: 22, blockstun: 12, push: 1, power: 1, homing: 0, heavy: true, dieOnFloor: false, chip: 0.15, stop: 5 },
  swarm: { dx: 0.8, y: 1.3, vx: 2.7, vy: 0, gravity: 0, w: 0.45, h: 0.45, life: 240, hits: 1, every: 0, dmg: 62, level: 'mid', hitstun: 20, blockstun: 14, push: 2.5, power: 1, homing: 55, heavy: false, dieOnFloor: false, chip: 0.15, stop: 6 },
  smoke: { dx: 0.3, y: 0.9, vx: 0, vy: 0, gravity: 0, w: 0.55, h: 0.65, life: 100, hits: 1, every: 0, dmg: 50, level: 'mid', hitstun: 16, blockstun: 12, push: 2, power: 1, homing: 0, heavy: false, dieOnFloor: false, chip: 0.15, stop: 6 },
  hive: { dx: 0.9, y: 1.3, vx: 4.5, vy: 0, gravity: 0, w: 1.0, h: 1.3, life: 240, hits: 5, every: 5, dmg: 60, level: 'mid', hitstun: 20, blockstun: 12, push: 0.8, power: 5, homing: 0, heavy: true, dieOnFloor: false, chip: 0.15, stop: 6, knockdown: true },
  case: { dx: 0.6, y: 1.8, vx: 4.6, vy: 9.5, gravity: 18, w: 0.42, h: 0.36, life: 160, hits: 1, every: 0, dmg: 100, level: 'mid', hitstun: 22, blockstun: 15, push: 3.5, power: 2, homing: 0, heavy: true, dieOnFloor: true, chip: 0.15, stop: 8 },
};

interface Spec extends Partial<Omit<MoveData, 'def' | 'box' | 'hits'>> {
  name: string;
  anim: AnimId;
  s: number;
  a: number;
  r: number;
  hits: number[];
  level?: HitLevel;
  reach: number;
  back?: number;
  lo: number;
  hi: number;
  /** Extra damage for the public total (projectiles). */
  extra?: number;
  projectile?: ProjectileKind;
}

function M(o: Spec): MoveData {
  const { name, anim, s, a, r, hits, level = 'mid', reach, back = 0.1, lo, hi, extra = 0, projectile, ...rest } = o;
  let damage = extra;
  for (const h of hits) damage += h;
  const def: MoveDef = { name, anim, startup: s, active: a, recovery: r, damage, reach, level };
  if (projectile) def.projectile = projectile;
  return {
    hitstun: 14, blockstun: 10, push: 3, stop: 6, heavy: false, chip: 0, cancel: 0,
    ...rest,
    def, hits, box: { back, reach, lo, hi },
  };
}

const NORMAL = C_HEAVY | C_SPECIAL | C_CROWN;
const BIG = C_SPECIAL | C_CROWN;

// Shared shapes, tuned per fighter below.
const jab = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'jab', s, a: 2, r: 9, hits: [dmg], reach, lo: 0.8, hi: 1.6, hitstun: 14, blockstun: 10, push: 3, stop: 6, cancel: NORMAL, ...o });
const big = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 3, r: 18, hits: [dmg], reach, back: 0.2, lo: 0.7, hi: 1.75, hitstun: 20, blockstun: 15, push: 5, stop: 9, heavy: true, cancel: BIG, ...o });
const lowKick = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'kick', s, a: 2, r: 10, hits: [dmg], level: 'low', reach, lo: 0, hi: 0.6, hitstun: 13, blockstun: 9, push: 3, stop: 6, cancel: NORMAL, ...o });
const sweep = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'sweep', s, a: 3, r: 24, hits: [dmg], level: 'low', reach, lo: 0, hi: 0.5, hitstun: 20, blockstun: 14, push: 2, stop: 9, heavy: true, knockdown: true, cancel: BIG, ...o });
const uppercut = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'uppercut', s, a: 4, r: 24, hits: [dmg], reach, back: 0.3, lo: 0.4, hi: 2.9, hitstun: 20, blockstun: 14, push: 1.5, stop: 9, heavy: true, launch: 10, cancel: BIG, ...o });
const airL = (name: string, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'airkick', s: 5, a: 6, r: 6, hits: [dmg], level: 'high', reach, lo: -0.4, hi: 0.9, hitstun: 13, blockstun: 10, push: 2.5, stop: 6, cancel: C_AIRHEAVY, ...o });
const airH = (name: string, anim: AnimId, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s: 8, a: 5, r: 10, hits: [dmg], level: 'high', reach, lo: -0.5, hi: 1.0, hitstun: 18, blockstun: 13, push: 3.5, stop: 9, heavy: true, ...o });
const grab = (name: string, dmg: number, reach: number) =>
  M({ name, anim: 'throw', s: 5, a: 3, r: 26, hits: [dmg], reach, lo: 0, hi: 2, hitstun: 0, blockstun: 0, push: 4, stop: 8, heavy: true });

export const MOVE_DATA: Record<FighterId, Record<MoveSlot, MoveData>> = {
  ironroot: {
    light: jab('Stone Jab', 5, 45, 1.0),
    heavy: big('Boulder Hook', 'strike', 13, 115, 1.5),
    crouchLight: lowKick('Shin Knock', 5, 40, 1.05),
    crouchHeavy: sweep('Root Sweep', 11, 100, 1.6),
    airLight: airL('Knee Drop', 50, 0.9),
    airHeavy: airH('Rockfall', 'overhead', 100, 1.2),
    throw: grab('Uproot', 140, 1.15),
    special1: M({ name: 'Faultline', anim: 'slam', s: 16, a: 2, r: 24, hits: [], reach: 1.0, lo: 0, hi: 0.5, level: 'low', projectile: 'ring', extra: PROJ.ring.dmg, proj: { kind: 'ring', at: 16, count: 1, every: 0 } }),
    special2: M({
      name: 'Landslide', anim: 'lunge', s: 12, a: 12, r: 22, hits: [120], reach: 1.2, back: 0.2, lo: 0.4, hi: 1.9,
      hitstun: 22, blockstun: 16, push: 7, stop: 10, heavy: true, chip: 0.15, armor: 1, drive: { from: 6, to: 24, vx: 7 },
    }),
    crownArt: M({
      name: 'Aftershock', anim: 'crown', s: 8, a: 30, r: 30, hits: [90, 100, 140], reach: 2.0, back: 0.6, lo: 0, hi: 3.2,
      hitstun: 26, blockstun: 16, push: 1, stop: 12, heavy: true, chip: 0.15, launch: 9, invuln: [0, 16], noJuggleLimit: true, float: 4,
    }),
  },
  zephyra: {
    light: jab('Breeze Jab', 4, 40, 1.05),
    heavy: big('Crosswind Kick', 'kick', 9, 95, 1.4, { r: 16 }),
    crouchLight: lowKick('Ankle Flick', 4, 36, 1.05),
    crouchHeavy: uppercut('Thermal', 7, 80, 1.0),
    airLight: airL('Toe Tap', 40, 0.9, { s: 4 }),
    airHeavy: airH('Tailwind Kick', 'airkick', 78, 1.15, { s: 7 }),
    throw: grab('Whirl Toss', 110, 1.1),
    special1: M({
      name: 'Updraft', anim: 'spin', s: 4, a: 12, r: 24, hits: [60, 60], reach: 1.1, back: 0.6, lo: 0.5, hi: 2.9,
      hitstun: 20, blockstun: 14, push: 2, stop: 8, heavy: true, chip: 0.15, launch: 9, float: 6, invuln: [0, 8], impulses: [{ at: 4, vx: 1.5, vy: 9 }],
    }),
    special2: M({
      name: 'Gale Dive', anim: 'dive', s: 12, a: 30, r: 14, hits: [100], level: 'high', reach: 0.9, back: 0.3, lo: -0.4, hi: 0.8,
      hitstun: 20, blockstun: 14, push: 4, stop: 9, heavy: true, chip: 0.15, endOnLand: true,
      impulses: [{ at: 0, vx: 5, vy: 10 }, { at: 12, vx: 10, vy: -4 }],
    }),
    crownArt: M({
      name: 'Eye of the Storm', anim: 'crown', s: 6, a: 40, r: 26, hits: [60, 40, 40, 40, 40, 90], reach: 2.0, back: 0.4, lo: 0, hi: 3.6,
      hitstun: 24, blockstun: 10, push: 0.6, stop: 7, heavy: true, chip: 0.15, launch: 9, float: 3.5, invuln: [0, 14], noJuggleLimit: true,
      drive: { from: 6, to: 46, vx: 1.2 },
    }),
  },
  helia: {
    light: jab('Spark Jab', 5, 40, 1.0),
    heavy: big('Corona Swing', 'strike', 11, 88, 1.35),
    crouchLight: lowKick('Boot Poke', 5, 35, 1.05),
    crouchHeavy: sweep('Low Arc', 10, 85, 1.5),
    airLight: airL('Heel Tap', 40, 0.9),
    airHeavy: airH('Noon Chop', 'overhead', 85, 1.2),
    throw: grab('Sunset Toss', 120, 1.1),
    special1: M({ name: 'Sunspot', anim: 'cast', s: 16, a: 2, r: 30, hits: [], reach: 1.0, lo: 0.9, hi: 1.5, projectile: 'orb', extra: PROJ.orb.dmg, proj: { kind: 'orb', at: 16, count: 1, every: 0 } }),
    special2: M({
      name: 'Flare', anim: 'strike', s: 12, a: 4, r: 24, hits: [80], reach: 1.65, back: 0.2, lo: 0.4, hi: 1.9,
      hitstun: 22, blockstun: 18, push: 9, stop: 10, heavy: true, chip: 0.15,
    }),
    crownArt: M({
      name: 'Daybreak', anim: 'crown', s: 10, a: 30, r: 30, hits: [], reach: 1.2, lo: 1, hi: 1.6, extra: PROJ.glass.dmg * 5,
      projectile: 'glass', proj: { kind: 'glass', at: 10, count: 5, every: 6 }, invuln: [0, 16], chip: 0.15,
    }),
  },
  foldwalker: {
    light: jab('Reach', 6, 40, 1.4, { r: 10 }),
    heavy: big('Long Stride', 'strike', 13, 95, 2.1, { r: 20, back: 0.4 }),
    crouchLight: lowKick('Needle Low', 6, 35, 1.4, { r: 11 }),
    crouchHeavy: sweep('Arc Sweep', 12, 85, 2.0, { r: 26 }),
    airLight: airL('Skip Kick', 40, 1.2),
    airHeavy: airH('Plumb Drop', 'overhead', 85, 1.6),
    throw: grab('Fold Over', 110, 1.15),
    special1: M({
      name: 'Long Step', anim: 'lunge', s: 13, a: 4, r: 24, hits: [100], reach: 3.6, back: 1.0, lo: 0.8, hi: 1.6,
      hitstun: 22, blockstun: 16, push: 5, stop: 10, heavy: true, chip: 0.15,
    }),
    special2: M({
      name: 'Shortcut', anim: 'vanish', s: 18, a: 4, r: 22, hits: [70], reach: 1.3, back: 0.2, lo: 0.5, hi: 1.8,
      hitstun: 18, blockstun: 12, push: 3, stop: 8, heavy: false, chip: 0.15, invuln: [2, 20], teleport: 15,
    }),
    crownArt: M({
      name: 'Blind Corner', anim: 'crown', s: 8, a: 30, r: 30, hits: [70, 260], reach: 4.6, back: 0.3, lo: 0, hi: 2.2,
      hitstun: 26, blockstun: 16, push: 1, stop: 12, heavy: true, chip: 0.15, pin: 30, knockdown: true, invuln: [0, 16], noJuggleLimit: true,
    }),
  },
  tessel: {
    light: jab('Glove Jab', 5, 40, 1.0),
    heavy: big('Hex Kick', 'kick', 11, 90, 1.35),
    crouchLight: lowKick('Grid Kick', 5, 35, 1.05),
    crouchHeavy: uppercut('Rising Tile', 8, 85, 1.0),
    airLight: airL('Drift Kick', 40, 0.9),
    airHeavy: airH('Tile Drop', 'airkick', 80, 1.15),
    throw: grab('Lattice Hold', 115, 1.1),
    special1: M({ name: 'Tile Swarm', anim: 'cast', s: 15, a: 2, r: 22, hits: [], reach: 1.0, lo: 1, hi: 1.6, projectile: 'swarm', extra: PROJ.swarm.dmg, proj: { kind: 'swarm', at: 15, count: 1, every: 0 } }),
    special2: M({
      name: 'Scatter Step', anim: 'cast', s: 2, a: 30, r: 6, hits: [], reach: 0.6, lo: 0.5, hi: 1.4, projectile: 'smoke', extra: PROJ.smoke.dmg,
      proj: { kind: 'smoke', at: 1, count: 1, every: 0 }, invuln: [0, 12], impulses: [{ at: 0, vx: -6, vy: 6 }], endOnLand: true,
    }),
    crownArt: M({
      name: 'Full Mosaic', anim: 'crown', s: 12, a: 2, r: 30, hits: [], reach: 1.2, lo: 0.5, hi: 2, extra: PROJ.hive.dmg * PROJ.hive.hits,
      projectile: 'hive', proj: { kind: 'hive', at: 12, count: 1, every: 0 }, invuln: [0, 18], chip: 0.15,
    }),
  },
  ramjack: {
    light: jab('Piston Jab', 6, 45, 1.05),
    heavy: big('Ram Swing', 'strike', 13, 110, 1.5, { armor: 1 }),
    crouchLight: lowKick('Tread Kick', 6, 40, 1.05),
    crouchHeavy: uppercut('Jack Lift', 10, 95, 1.05),
    airLight: airL('Valve Knee', 45, 0.9),
    airHeavy: airH('Freight Drop', 'overhead', 95, 1.2),
    throw: grab('Clamp Down', 130, 1.2),
    special1: M({ name: 'Lob Charge', anim: 'cast', s: 16, a: 2, r: 22, hits: [], reach: 1.0, lo: 1, hi: 2, projectile: 'case', extra: PROJ.case.dmg, proj: { kind: 'case', at: 16, count: 1, every: 0 } }),
    special2: M({
      name: 'Pile Driver', anim: 'flurry', s: 10, a: 24, r: 20, hits: [32, 32, 32, 32], reach: 1.35, back: 0.2, lo: 0.6, hi: 1.7,
      hitstun: 16, blockstun: 12, push: 3.5, stop: 5, heavy: false, chip: 0.15, drive: { from: 10, to: 34, vx: 2.5 },
    }),
    crownArt: M({
      name: 'Full Throttle', anim: 'crown', s: 10, a: 45, r: 30, hits: [70, 70, 70, 120], reach: 1.1, back: 0.5, lo: 0, hi: 2.1,
      hitstun: 26, blockstun: 12, push: 1, stop: 8, heavy: true, chip: 0.15, launch: 8, armor: 99, invuln: [0, 10], carry: true,
      noJuggleLimit: true, drive: { from: 10, to: 55, vx: 9 },
    }),
  },
};

/** The public frame data. */
export const MOVES: Record<FighterId, Record<MoveSlot, MoveDef>> = Object.fromEntries(
  (Object.keys(MOVE_DATA) as FighterId[]).map((id) => [
    id,
    Object.fromEntries((Object.keys(MOVE_DATA[id]) as MoveSlot[]).map((slot) => [slot, MOVE_DATA[id][slot].def])),
  ]),
) as Record<FighterId, Record<MoveSlot, MoveDef>>;

/** Total length of a move in ticks. */
export const moveLength = (m: MoveData) => m.def.startup + m.def.active + m.def.recovery;
