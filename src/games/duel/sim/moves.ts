/**
 * Crownbreakers frame data. `MOVES` is the public part (what the view and the
 * HUD need); `MOVE_DATA` holds everything the simulation uses: hitboxes,
 * stun, pushback, launches, cancels, armour, movement during the move and the
 * projectiles it makes. `PROJ` describes each projectile kind and
 * `CROWN_PROJ` the stronger ones that Crown Arts use.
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

/** `count` projectiles of a kind, the first at tick `at` of the move, then one every `every` ticks. */
export interface Volley { kind: ProjectileKind; at: number; count: number; every: number }

export interface MoveData {
  def: MoveDef;
  /** Damage of each separate hit; they are spread evenly over the active ticks. Empty = the body never hits (projectile moves). */
  hits: number[];
  box: { back: number; reach: number; lo: number; hi: number };
  hitstun: number;
  blockstun: number;
  /** Speed (m/s) the rival is shoved away with; friction stops it. */
  push: number;
  /** Ticks both fighters freeze on contact, and on the last hit if it should be longer. */
  stop: number;
  lastStop?: number;
  heavy: boolean;
  /** Fraction of the damage that still goes through a block. */
  chip: number;
  /** C_* bits. */
  cancel: number;
  /** Upward speed given to the rival by the last hit. */
  launch?: number;
  /** The last hit sends the rival flying: speeds away and up. Usually far enough to reach the wall. */
  blow?: { vx: number; vy: number };
  /** Hits an airborne rival down into the floor (they bounce up once per combo). */
  slam?: boolean;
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
  /** Upward speed held every tick in [from, to), without gravity. */
  lift?: { from: number; to: number; vy: number };
  /** Hangs still in the air during [from, to) (if airborne). */
  hang?: { from: number; to: number };
  /** Ends in a hover with at least this many ticks of it. */
  endHover?: number;
  /** Can be used in the air (once per jump, like an air attack). */
  air?: boolean;
  /** Landing jumps straight to the recovery. */
  endOnLand?: boolean;
  /** Tick at which the fighter reappears on the far side of the rival. */
  teleport?: number;
  /** Once it has connected, the fighter jumps to the rival's other side at these ticks. */
  blinks?: number[];
  /** Once it connects, the fighter rises along with the rival. */
  follow?: boolean;
  /** Projectiles made. */
  proj?: Volley[];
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
  /** Half width / half height of its box. A beam uses `h` above and `drop` below its line. */
  w: number;
  h: number;
  drop?: number;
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
  float?: number;
  slam?: boolean;
  knockdown?: boolean;
  /** When opposing projectiles touch, the stronger one flies on; equals destroy each other. */
  power: number;
  /** Ticks it steers toward the rival. */
  homing: number;
  heavy: boolean;
  chip: number;
  /** Ticks of hit-stop, and of the last hit if longer. */
  stop: number;
  lastStop?: number;
  /** Breaks (event 'impact') on the floor or the wall. */
  breaks?: boolean;
  /** How far past the edge of the stage it may go. */
  edge?: number;
}

const shot = { gravity: 0, vy: 0, hits: 1, every: 0, homing: 0, heavy: false, chip: 0.15, level: 'mid' as HitLevel };

export const PROJ: Record<ProjectileKind, ProjDef> = {
  // dx is not used: a boulder appears above the spot the move aimed at.
  boulder: { ...shot, dx: 0, y: 7, vx: 0, vy: -3, gravity: 30, w: 0.5, h: 0.5, life: 90, dmg: 85, level: 'high', hitstun: 24, blockstun: 18, push: 2, slam: true, knockdown: true, power: 3, heavy: true, stop: 12, breaks: true },
  spike: { ...shot, dx: 1, y: 0, vx: 0, w: 0.5, h: 0, life: 34, dmg: 120, hitstun: 24, blockstun: 16, push: 0.6, launch: 12, power: 0, heavy: true, stop: 14, breaks: true },
  knife: { ...shot, dx: 0.7, y: 1.2, vx: 15, w: 0.25, h: 0.15, life: 90, dmg: 50, hitstun: 17, blockstun: 12, push: 3, power: 1, stop: 6, breaks: true },
  // dx, y: her eyes. `drop` lets the ground beam scorch a crouching rival too.
  beam: { ...shot, dx: 0.18, y: 1.58, vx: 1, w: 0, h: 0.15, drop: 0.65, life: 20, hits: 4, every: 5, dmg: 23, hitstun: 18, blockstun: 14, push: 6, power: 4, stop: 3, lastStop: 7 },
  tether: { ...shot, dx: 0.7, y: 1.2, vx: 26, w: 0.2, h: 0.2, life: 13, dmg: 50, hitstun: 34, blockstun: 12, push: 3, power: 1, stop: 8 },
  swarm: { ...shot, dx: 0.8, y: 1.3, vx: 3, w: 0.45, h: 0.45, life: 240, dmg: 54, hitstun: 18, blockstun: 12, push: 2.5, power: 1, homing: 55, stop: 6 },
  hive: { ...shot, dx: 0.9, y: 1.3, vx: 6, w: 1.0, h: 1.4, life: 240, hits: 5, every: 5, dmg: 58, hitstun: 22, blockstun: 12, push: 1, power: 5, heavy: true, stop: 9, lastStop: 26, knockdown: true, edge: 1.5 },
  blast: { ...shot, dx: 0.9, y: 1.25, vx: 17, w: 0.3, h: 0.28, life: 90, dmg: 68, hitstun: 20, blockstun: 14, push: 5, power: 1, stop: 8 },
  // vx is worked out at launch so that it comes down on its target.
  rocket: { ...shot, dx: -0.3, y: 1.6, vx: 0, vy: 13, gravity: 30, w: 0.45, h: 0.4, life: 120, dmg: 54, hitstun: 22, blockstun: 14, push: 1.5, float: 4, knockdown: true, power: 3, heavy: true, stop: 9, breaks: true },
};

/** What changes when a Crown Art makes the projectile. */
export const CROWN_PROJ: Partial<Record<ProjectileKind, ProjDef>> = {
  boulder: { ...PROJ.boulder, w: 0.9, h: 0.75, dmg: 200, stop: 28 },
  beam: { ...PROJ.beam, h: 0.5, drop: 0.5, life: 110, hits: 5, every: 6, dmg: 64, hitstun: 24, push: 1.5, float: 3.5, knockdown: true, power: 5, heavy: true, stop: 9, lastStop: 26 },
  tether: { ...PROJ.tether, life: 26, dmg: 30, stop: 12 },
};
export const projData = (kind: ProjectileKind, crown: number): ProjDef => (crown ? CROWN_PROJ[kind] : undefined) ?? PROJ[kind];

/** Direction of a beam or knife used in the air: 30° and 35° below the horizontal. */
export const BEAM_AIR = { x: 0.8660254, y: -0.5 };
export const KNIFE_AIR = { x: 0.8191520, y: -0.5735764 };
/** Where the six rockets come down, in metres from the rival. */
export const ROCKET_SPREAD = [0, -0.35, 0.35, -0.15, 0.5, 0];
/** Distance between two spikes of the row. */
export const SPIKE_STEP = 1.35;
export const SPIKE_HEIGHT = 1.7;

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
const jab = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 2, r: 9, hits: [dmg], reach, lo: 0.8, hi: 1.6, hitstun: 15, blockstun: 10, push: 3, stop: 6, cancel: NORMAL, ...o });
const big = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 3, r: 18, hits: [dmg], reach, back: 0.2, lo: 0.7, hi: 1.75, hitstun: 21, blockstun: 15, push: 7, stop: 12, heavy: true, cancel: BIG, ...o });
const poke = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 2, r: 10, hits: [dmg], level: 'low', reach, lo: 0, hi: 0.6, hitstun: 14, blockstun: 9, push: 3, stop: 6, cancel: NORMAL, ...o });
const sweep = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'sweep', s, a: 3, r: 24, hits: [dmg], level: 'low', reach, lo: 0, hi: 0.5, hitstun: 20, blockstun: 14, push: 2, stop: 11, heavy: true, knockdown: true, cancel: BIG, ...o });
const uppercut = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'uppercut', s, a: 4, r: 24, hits: [dmg], reach, back: 0.3, lo: 0.4, hi: 2.9, hitstun: 20, blockstun: 14, push: 1.5, stop: 12, heavy: true, launch: 12, cancel: BIG, ...o });
const airL = (name: string, anim: AnimId, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s: 5, a: 6, r: 6, hits: [dmg], level: 'high', reach, lo: -0.4, hi: 0.9, hitstun: 14, blockstun: 10, push: 2.5, stop: 6, cancel: C_AIRHEAVY | C_SPECIAL, ...o });
const airH = (name: string, anim: AnimId, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s: 7, a: 6, r: 10, hits: [dmg], level: 'high', reach, lo: -0.6, hi: 1.0, hitstun: 20, blockstun: 13, push: 4, stop: 11, heavy: true, slam: true, ...o });
const grab = (name: string, dmg: number, reach: number) =>
  M({ name, anim: 'throw', s: 5, a: 3, r: 26, hits: [dmg], reach, lo: 0, hi: 2, hitstun: 0, blockstun: 0, push: 7, stop: 12, heavy: true });
/** A move that only makes projectiles. */
const fire = (name: string, anim: AnimId, s: number, a: number, r: number, projectile: ProjectileKind, extra: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a, r, hits: [], reach: 1, lo: 0.5, hi: 1.6, projectile, extra, level: PROJ[projectile].level, proj: [{ kind: projectile, at: s, count: 1, every: 0 }], ...o });

export const MOVE_DATA: Record<FighterId, Record<MoveSlot, MoveData>> = {
  // Stone fists: slow, long and heavy.
  ironroot: {
    light: jab('Knuckle Stone', 'jab', 5, 46, 1.15, { r: 11 }),
    heavy: big('Quarry Hook', 'strike', 13, 115, 1.65, { r: 20, push: 8.5, stop: 14 }),
    crouchLight: poke('Gravel Kick', 'kick', 6, 40, 1.1),
    crouchHeavy: uppercut('Bedrock Rise', 10, 100, 1.25, { r: 27, launch: 12.5 }),
    airLight: airL('Falling Knee', 'airkick', 48, 0.95),
    airHeavy: airH('Hammerfall', 'overhead', 100, 1.3, { s: 9, stop: 14 }),
    throw: grab('Uprooted', 140, 1.15),
    special1: fire('Rockfall', 'summon', 14, 4, 20, 'boulder', PROJ.boulder.dmg),
    special2: M({
      name: 'Landslide', anim: 'lunge', s: 13, a: 14, r: 22, hits: [115], reach: 1.2, back: 0.2, lo: 0.3, hi: 1.9,
      hitstun: 22, blockstun: 16, push: 7, stop: 15, heavy: true, chip: 0.15, armor: 1, drive: { from: 6, to: 27, vx: 9.5 }, blow: { vx: 14, vy: 6 },
    }),
    crownArt: fire('Aftershock', 'slam', 14, 44, 26, 'spike', PROJ.spike.dmg + CROWN_PROJ.boulder!.dmg, {
      reach: 9.5, proj: [{ kind: 'spike', at: 14, count: 8, every: 5 }, { kind: 'boulder', at: 56, count: 1, every: 0 }], invuln: [0, 16],
    }),
  },
  // Twin daggers: fast, short, light, and everything cancels.
  zephyra: {
    light: jab('Quick Cut', 'slash', 4, 36, 1.1, { r: 7 }),
    heavy: big('Cross Slash', 'slash', 9, 82, 1.35, { r: 15, push: 6, stop: 10 }),
    crouchLight: poke('Heel Nick', 'slash', 4, 32, 1.1, { r: 8 }),
    crouchHeavy: uppercut('Updraft Blades', 7, 78, 1.0, { r: 21 }),
    airLight: airL('Swallow Cut', 'slash', 36, 1.0, { s: 4 }),
    airHeavy: airH('Falling Talons', 'slash', 74, 1.15, { s: 6 }),
    throw: grab('Whirl Away', 110, 1.1),
    special1: fire('Knife Throw', 'toss', 10, 3, 16, 'knife', PROJ.knife.dmg, { air: true, hang: { from: 0, to: 13 } }),
    special2: M({
      name: 'Gale Dive', anim: 'dive', s: 12, a: 30, r: 14, hits: [95], level: 'high', reach: 0.95, back: 0.3, lo: -0.4, hi: 0.9,
      hitstun: 20, blockstun: 14, push: 5, stop: 12, heavy: true, chip: 0.15, endOnLand: true, slam: true,
      impulses: [{ at: 0, vx: 5, vy: 12.5 }, { at: 12, vx: 13, vy: -5 }],
    }),
    crownArt: M({
      name: 'Hundred Cuts', anim: 'flurry', s: 20, a: 45, r: 26, hits: [25, 25, 25, 25, 25, 25, 25, 25, 110], reach: 1.6, back: 0.6, lo: -0.3, hi: 2.4,
      hitstun: 24, blockstun: 10, push: 4, stop: 5, lastStop: 28, heavy: true, chip: 0.15, blow: { vx: 10, vy: 6 }, float: 5.5, invuln: [0, 18], noJuggleLimit: true,
      follow: true, drive: { from: 6, to: 24, vx: 15 },
    }),
  },
  // Solar brawler who would rather be in the air.
  helia: {
    light: jab('Glint Jab', 'jab', 5, 40, 1.0),
    heavy: big('Corona Kick', 'kick', 11, 90, 1.4),
    crouchLight: poke('Low Ember', 'kick', 5, 35, 1.05),
    crouchHeavy: sweep('Horizon Sweep', 10, 85, 1.5),
    airLight: airL('Ray Kick', 'airkick', 40, 0.95),
    airHeavy: airH('Zenith Smash', 'overhead', 84, 1.2),
    throw: grab('Sundown Toss', 120, 1.1),
    special1: fire('Sunlance', 'eyebeam', 18, 20, 22, 'beam', PROJ.beam.dmg * PROJ.beam.hits, { reach: 9, air: true, hang: { from: 0, to: 38 } }),
    special2: M({
      name: 'Skyward', anim: 'rise', s: 5, a: 14, r: 12, hits: [90], reach: 1.0, back: 0.4, lo: 0.2, hi: 2.6,
      hitstun: 20, blockstun: 16, push: 2, stop: 12, heavy: true, chip: 0.15, launch: 13, invuln: [0, 9], lift: { from: 4, to: 17, vy: 11 }, hang: { from: 17, to: 31 }, endHover: 30,
    }),
    crownArt: fire('High Noon', 'eyebeam', 26, 90, 16, 'beam', CROWN_PROJ.beam!.dmg * CROWN_PROJ.beam!.hits, {
      reach: 10, lift: { from: 4, to: 24, vy: 10.5 }, hang: { from: 24, to: 116 }, invuln: [0, 40],
    }),
  },
  // The spear: long and slow, weak up close.
  foldwalker: {
    light: jab('Point Check', 'stab', 6, 38, 1.75, { r: 12 }),
    heavy: big('Spear Drive', 'stab', 13, 92, 2.5, { r: 22, back: 0 }),
    crouchLight: poke('Ankle Pin', 'stab', 6, 35, 1.65, { r: 12 }),
    crouchHeavy: sweep('Shaft Sweep', 12, 82, 2.0, { r: 26 }),
    airLight: airL('Skip Kick', 'airkick', 38, 1.1),
    airHeavy: airH('Plumb Line', 'stab', 82, 1.6, { s: 8 }),
    throw: grab('Fold Over', 110, 1.15),
    special1: M({
      name: 'Long Thrust', anim: 'stab', s: 18, a: 4, r: 28, hits: [100], reach: 4.8, back: 0, lo: 0.8, hi: 1.6,
      hitstun: 22, blockstun: 16, push: 7, stop: 13, heavy: true, chip: 0.15,
    }),
    special2: M({
      name: 'Shortcut', anim: 'vanish', s: 18, a: 4, r: 22, hits: [72], reach: 1.5, back: 0.2, lo: 0.5, hi: 1.8,
      hitstun: 18, blockstun: 12, push: 4, stop: 9, heavy: false, chip: 0.15, invuln: [2, 20], teleport: 15,
    }),
    crownArt: M({
      name: 'Blind Corner', anim: 'stab', s: 10, a: 48, r: 28, hits: [60, 35, 35, 35, 35, 120], reach: 4.8, back: 0.6, lo: 0, hi: 2.2,
      hitstun: 22, blockstun: 14, push: 0.4, stop: 8, lastStop: 28, heavy: true, chip: 0.15, pin: 30, blow: { vx: 11, vy: 7 }, invuln: [0, 16], noJuggleLimit: true,
      blinks: [15, 23, 31, 39, 47],
    }),
  },
  // Ordinary fists; the tether does the work.
  tessel: {
    light: jab('Relay Jab', 'jab', 5, 40, 1.0),
    heavy: big('Hex Kick', 'kick', 11, 88, 1.4),
    crouchLight: poke('Grid Tap', 'kick', 5, 35, 1.05),
    crouchHeavy: uppercut('Rising Facet', 8, 84, 1.0),
    airLight: airL('Drift Kick', 'airkick', 40, 0.9),
    airHeavy: airH('Tile Breaker', 'overhead', 80, 1.15),
    throw: grab('Lattice Hold', 115, 1.1),
    special1: fire('Tether', 'tether', 15, 14, 27, 'tether', PROJ.tether.dmg, { reach: 6 }),
    special2: fire('Tile Swarm', 'cast', 15, 2, 26, 'swarm', PROJ.swarm.dmg),
    crownArt: fire('Full Mosaic', 'tether', 12, 26, 30, 'hive', CROWN_PROJ.tether!.dmg + PROJ.hive.dmg * PROJ.hive.hits, {
      reach: 11, proj: [{ kind: 'tether', at: 12, count: 1, every: 0 }, { kind: 'hive', at: 26, count: 1, every: 0 }], invuln: [0, 18],
    }),
  },
  // Pistons and ordnance.
  ramjack: {
    light: jab('Piston Jab', 'jab', 6, 45, 1.1),
    heavy: big('Ram Swing', 'strike', 13, 108, 1.5, { armor: 1, push: 8, stop: 13 }),
    crouchLight: poke('Tread Kick', 'kick', 6, 40, 1.05),
    crouchHeavy: uppercut('Jack Lift', 10, 94, 1.05),
    airLight: airL('Valve Knee', 'airkick', 45, 0.9),
    airHeavy: airH('Freight Drop', 'overhead', 94, 1.2, { stop: 13 }),
    throw: grab('Clamp Down', 130, 1.2),
    special1: fire('Palm Cannon', 'blast', 12, 3, 18, 'blast', PROJ.blast.dmg),
    special2: M({
      name: 'Pile Driver', anim: 'flurry', s: 10, a: 24, r: 20, hits: [28, 28, 28, 44], reach: 1.35, back: 0.2, lo: 0.5, hi: 1.8,
      hitstun: 18, blockstun: 12, push: 3.5, stop: 5, lastStop: 15, heavy: false, chip: 0.15, drive: { from: 6, to: 34, vx: 4.5 }, blow: { vx: 13, vy: 6 },
    }),
    crownArt: fire('Rocket Salvo', 'salvo', 14, 30, 24, 'rocket', PROJ.rocket.dmg * 6, {
      reach: 10, proj: [{ kind: 'rocket', at: 14, count: 6, every: 5 }], armor: 99, invuln: [0, 8],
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
