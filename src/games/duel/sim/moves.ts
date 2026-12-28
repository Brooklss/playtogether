/**
 * Crownbreakers frame data. `MOVES` is the public part (what the view and the
 * HUD need); `MOVE_DATA` holds everything the simulation uses: hitboxes,
 * stun, pushback, launches, cancels, armour, movement during the move and the
 * projectiles it makes. `PROJ` describes each projectile kind,
 * `CROWN_PROJ` the stronger ones that Crown Arts use and `CUTS` those that
 * some move makes to a pattern of its own.
 *
 * Units: ticks (1/60 s), metres, metres per second. Hitboxes are measured
 * from the attacker's centre along the way it faces (`back`…`reach`) and up
 * from its feet (`lo`…`hi`).
 */
import type { FighterId, GuestId, MoveKey } from '../config/fighters';
import type { ChainData, ThrowData } from './throws';
import type { AnimId, HitLevel, MoveDef, MoveSlot, ProjectileKind, ReelKind, ThrowStyle } from './types';

/**
 * What a move may be cancelled into once it has touched the rival (hit or
 * block). The enders (light3, heavy2) go into a special only from a clean hit.
 * Beyond these: any launcher that hit can be followed by a jump, and one light
 * per combo can be cut short by a dash.
 */
export const C_HEAVY = 1;
export const C_SPECIAL = 2;
export const C_CROWN = 4;
export const C_AIRHEAVY = 8;
/** Air light into a second air light. */
export const C_AIRLIGHT = 32;
/** Into the next strike of the string: light → light2 → light3, heavy → heavy2. */
export const C_STRING = 16;

/** `count` projectiles of a kind, the first at tick `at` of the move, then one every `every` ticks. */
export interface Volley { kind: ProjectileKind; at: number; count: number; every: number; /** Made to a pattern of its own: see `CUTS`. */ cut?: number }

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
  /** Finishers: the freeze of each blow, one by one. */
  stops?: number[];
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
  /** At tick `at`, sets off so as to come down `gap` metres short of where the rival is now, `air` ticks later, at no more than `max` m/s. */
  leap?: { at: number; air: number; gap: number; max: number; /** Comes down this far beyond the rival instead, if the stage goes on that far, turning to face them as they pass below. */ over?: number };
  /** Once the hook has caught a rival, its owner is reeled in to them and strikes on arrival: speed, and the kick. */
  zip?: { speed: number; dmg: number; hitstun: number; push: number; stop: number; recovery: number };
  /**
   * Swings to and fro through a rival held by the move's own hook: `count` passes of `every` ticks from tick `from`, each
   * from `half` metres on one side to as far on the other and `high` metres up at the ends; `lead` ticks to get to the first. One hit per pass.
   */
  passes?: { from: number; every: number; count: number; half: number; high: number; lead: number };
  /** Ticks [from, to) in which shots along the stage pass beneath the fighter. What falls from the sky still hits. */
  clears?: [number, number];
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
  /** Throws the weapon itself out along `castAt` and gets it back: what it does to a rival in its way (once). */
  cast?: Cast;
  /** Leaves a standing rival folding up on the spot for this many ticks (once per combo; after that it floors them). */
  crumple?: number;
  /** Drives the rival into the floor so that they bounce up, standing or not (once per combo). */
  floorBounce?: boolean;
  /** Breaks a guard: a blocking rival staggers. */
  guardBreak?: boolean;
  /** Carries the fighter over a rival within `max` metres to their other side during [from, to), then turns round. */
  vault?: { from: number; to: number; max: number };
  /** How the rival reacts, and whether a heavy or counter hit spins them round instead. */
  reel: ReelKind;
  spins: boolean;
  /** Grabs only. */
  throw?: ThrowData;
  /** Crown Arts ignore the juggle limit. */
  noJuggleLimit?: boolean;
  /**
   * A stance that takes a blow and gives one back. A strike or shot that lands during ticks [from, to) does only `take`
   * of its damage, and the move goes on at once from tick `at`, a few ticks short of its own blow. If nothing comes it
   * is given up at tick `end`. Throws, blows that break a guard and Crown Arts go through it.
   */
  answer?: { from: number; to: number; at: number; end: number; take: number };
  /** Only looks like an attack: from tick `from` anything the fighter wants to do instead cuts it short; carried through to the end it earns this much meter and style. */
  feint?: { from: number; meter: number; style: number };
  /** A grab that slams the rival several times over (see throws.ts). It has one try, on the first active tick, like a throw. */
  chain?: ChainData;
}

/** The storm hammer of Call Down in flight. */
export interface Cast { dmg: number; hitstun: number; blockstun: number; push: number; stop: number; chip: number }
/** Ticks the flight takes there and back, how far it goes at most and at least (m), and the half width of the hammer's head. */
export const CAST = { ticks: 21, most: 5, least: 1.5, past: 0.3, half: 0.24, low: 1.05, arc: 0.22 };
/**
 * Where the hammer is `age` ticks after it left the hand: metres ahead of the thrower and above his feet. `far` is where
 * it turns round. The simulation strikes with it there and the view draws it there. Only sums and products, so every machine agrees.
 */
export function castAt(age: number, far: number): { x: number; y: number } {
  const u = Math.max(0, Math.min(1, age / CAST.ticks)), out = 4 * u * (1 - u), v = u < 0.5 ? 2 * u : 2 * u - 1;
  return { x: 0.5 + (far - 0.5) * out, y: CAST.low + CAST.arc * 4 * v * (1 - v) };
}
/** Is this fighter's thrown weapon out of the hand? (A hit it lands now is the weapon's, not the lightning's.) */
export const flung = (id: MoveKey, f: { state: string; move: MoveSlot | null; stateTicks: number }): boolean => {
  if (f.state !== 'attack' || !f.move) return false;
  const m = MOVE_DATA[id][f.move], t = f.stateTicks - m.def.startup;
  return !!m.cast && t >= 0 && t <= CAST.ticks;
};
/** Where the hammer turns round, for a mark `d` metres ahead. */
export const castFar = (d: number) => Math.max(CAST.least, Math.min(CAST.most, d + CAST.past));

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
  reel: ReelKind;
  /** Ticks it steers toward the rival. */
  homing: number;
  heavy: boolean;
  chip: number;
  /** Ticks of hit-stop, and of the last hit if longer. */
  stop: number;
  lastStop?: number;
  /** Breaks (event 'impact') on the floor or the wall. */
  breaks?: boolean;
  /** Bolts: ticks between the mark appearing and the strike. */
  delay?: number;
  /** How far past the edge of the stage it may go. */
  edge?: number;
  /** Comes back: how hard it is pulled home (m/s²). It cuts on the way out and again on the way back, and is caught. */
  back?: number;
  /** One of a volley of so many, of which only the last floors the rival (and freezes for `lastStop`). */
  of?: number;
  /** Spikes: how tall they grow (m), if not SPIKE_HEIGHT. */
  tall?: number;
}

const shot = { gravity: 0, vy: 0, hits: 1, every: 0, homing: 0, heavy: false, chip: 0.06, level: 'mid' as HitLevel, reel: 'body' as ReelKind };

export const PROJ: Record<ProjectileKind, ProjDef> = {
  // dx is not used: a boulder appears above the spot the move aimed at.
  boulder: { ...shot, dx: 0, y: 7, vx: 0, vy: -3, gravity: 30, w: 0.5, h: 0.5, life: 90, dmg: 66, level: 'high', reel: 'head', hitstun: 24, blockstun: 18, push: 2, slam: true, knockdown: true, power: 3, heavy: true, stop: 12, breaks: true },
  spike: { ...shot, dx: 1, y: 0, vx: 0, w: 0.5, h: 0, life: 34, dmg: 80, hitstun: 24, blockstun: 16, push: 0.6, launch: 12, reel: 'lift', power: 0, heavy: true, stop: 14, breaks: true },
  knife: { ...shot, dx: 0.7, y: 1.2, vx: 15, w: 0.25, h: 0.15, life: 90, dmg: 38, hitstun: 17, blockstun: 12, push: 2, power: 1, stop: 5, breaks: true },
  // dx, y: her eyes. `drop` lets the ground beam scorch a crouching rival too.
  beam: { ...shot, dx: 0.18, y: 1.58, vx: 1, w: 0, h: 0.15, drop: 0.65, life: 20, hits: 4, every: 5, dmg: 25, hitstun: 18, blockstun: 14, push: 2.5, power: 4, stop: 3, lastStop: 7 },
  tether: { ...shot, dx: 0.7, y: 1.2, vx: 26, w: 0.2, h: 0.2, life: 13, dmg: 30, hitstun: 34, blockstun: 12, push: 3, power: 1, stop: 8 },
  swarm: { ...shot, dx: 0.8, y: 1.3, vx: 3, w: 0.42, h: 0.42, life: 200, dmg: 42, hitstun: 17, blockstun: 12, push: 1.5, power: 1, homing: 55, stop: 6 },
  hive: { ...shot, dx: 0.9, y: 1.3, vx: 6, w: 1.0, h: 1.4, life: 240, hits: 5, every: 5, dmg: 40, hitstun: 22, blockstun: 12, push: 1, power: 5, heavy: true, stop: 9, lastStop: 26, knockdown: true, edge: 1.5 },
  blast: { ...shot, dx: 0.9, y: 1.25, vx: 17, w: 0.3, h: 0.28, life: 90, dmg: 48, hitstun: 20, blockstun: 14, push: 3, power: 1, stop: 8 },
  // vx is worked out at launch so that it comes down on its target.
  rocket: { ...shot, dx: -0.3, y: 1.6, vx: 0, vy: 13, gravity: 30, w: 0.45, h: 0.4, life: 120, dmg: 36, hitstun: 22, blockstun: 14, push: 1.5, float: 4, reel: 'lift', knockdown: true, power: 3, heavy: true, stop: 9, breaks: true },
  // A mark on the floor, then lightning: it reaches from the sky to the ground, so jumping does not help.
  bolt: { ...shot, dx: 0, y: 0, vx: 0, w: 0.55, h: 9, delay: 40, life: 50, dmg: 78, hitstun: 26, blockstun: 17, push: 2.5, launch: 9.5, reel: 'lift', power: 0, heavy: true, stop: 13 },
  // Only a clock: see STORM. `power` 0 and no hits of its own.
  // Steel, not light: a little slower out than the tether, and it does not reach as far.
  hook: { ...shot, dx: 0.6, y: 1.2, vx: 24, w: 0.2, h: 0.2, life: 13, dmg: 20, hitstun: 30, blockstun: 12, push: 3, power: 1, stop: 6 },
  storm: { ...shot, dx: 0, y: 6, vx: 0, w: 0, h: 0, life: 254, hits: 0, dmg: 0, hitstun: 0, blockstun: 0, push: 0, power: 0, stop: 0 },
};
/** The storm of The Herd Arrives: ticks to its first mark, ticks between marks, how many bolts. Each mark follows the rival until `lock` ticks before it is struck. */
export const STORM = { first: 14, every: 36, count: 6, lock: 13 };

/** What changes when a Crown Art makes the projectile. */
export const CROWN_PROJ: Partial<Record<ProjectileKind, ProjDef>> = {
  boulder: { ...PROJ.boulder, w: 0.9, h: 0.75, dmg: 140, stop: 28 },
  beam: { ...PROJ.beam, h: 0.5, drop: 0.5, life: 110, hits: 5, every: 6, dmg: 47, hitstun: 24, push: 1.5, float: 3.5, knockdown: true, power: 5, heavy: true, stop: 9, lastStop: 26 },
  tether: { ...PROJ.tether, life: 22, dmg: 20, stop: 12 },
  hook: { ...PROJ.hook, vx: 30, life: 22, dmg: 20, stop: 10 },
  // One of the herd: they are felt one at a time, and only the last throws the rival (see `projHit`).
  bolt: { ...PROJ.bolt, w: 0.62, delay: 28, life: 38, dmg: 37, hitstun: 20, blockstun: 14, push: 0.8, launch: 12, reel: 'body', stop: 8, lastStop: 26 },
};
/** Projectiles made to a pattern of their own; a volley names one by its number here, from 1 (0 = the ordinary one). */
export const CUTS: ProjDef[] = [
  // 1: Callback. Out about five and a half metres, and home again.
  { ...PROJ.knife, vx: 15, life: 130, hits: 2, every: 16, dmg: 32, hitstun: 18, push: 1.6, back: 20 },
  // 2: Hearthquake. Low enough to jump, and it has to be guarded crouching.
  { ...PROJ.spike, dx: 0.7, w: 0.6, life: 26, level: 'low', dmg: 64, hitstun: 22, blockstun: 15, launch: 8.5, stop: 13, tall: 0.75 },
  // 3: Tough Crowd. Nine of these.
  { ...PROJ.knife, vx: 19, dmg: 24, hitstun: 22, blockstun: 12, push: 0.5, stop: 4, lastStop: 26, knockdown: true, of: 9 },
];
export const projData = (kind: ProjectileKind, crown: number, cut = 0): ProjDef => (cut ? CUTS[cut - 1] : crown ? CROWN_PROJ[kind] : undefined) ?? PROJ[kind];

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
  /** Specials: ticks before it can be used again. */
  recharge?: number;
}

/** Strikes that land on the head; the rest fold the body (low ones take the legs). */
const HEAD: AnimId[] = ['overswing', 'jab', 'cross', 'hook', 'backfist', 'elbow', 'strike', 'leap', 'overhead', 'arc', 'arcback', 'polevault', 'headbutt', 'roundhouse', 'spinkick', 'axekick', 'flyknee', 'airkick', 'uppercut', 'dive'];
/** Strikes that turn the rival round when they land heavily. */
const SPINS: AnimId[] = ['hook', 'backfist', 'roundhouse', 'spinkick', 'arcback'];

function M(o: Spec): MoveData {
  const { name, anim, s, a, r, hits, level = 'mid', reach, back = 0.1, lo, hi, extra = 0, projectile, recharge, ...rest } = o;
  let damage = extra;
  for (const h of hits) damage += h;
  const def: MoveDef = { name, anim, startup: s, active: a, recovery: r, damage, reach, level };
  if (projectile) def.projectile = projectile;
  if (recharge) def.recharge = recharge;
  if (hits.length > 1) def.hitTicks = hits.map((_, k) => s + Math.ceil((k * a) / hits.length));
  const reel: ReelKind = o.crumple ? 'crumple' : o.launch || o.float ? 'lift' : level === 'low' ? 'legs' : HEAD.includes(anim) ? 'head' : 'body';
  return {
    hitstun: 14, blockstun: 10, push: 3, stop: 6, heavy: false, chip: 0, cancel: 0, reel, spins: SPINS.includes(anim),
    ...rest,
    def, hits, box: { back, reach, lo, hi },
  };
}

const NORMAL = C_STRING | C_HEAVY | C_SPECIAL | C_CROWN;
const BIG = C_STRING | C_SPECIAL | C_CROWN;

// Shared shapes, tuned per fighter below. Lights barely freeze, so strings flow; heavies and enders keep their weight.
const jab = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 2, r: 8, hits: [dmg], reach, lo: 0.8, hi: 1.5, hitstun: 17, blockstun: 10, push: 2.6, stop: 4, cancel: NORMAL, ...o });
const big = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 3, r: 17, hits: [dmg], reach, back: 0.2, lo: 0.7, hi: 1.5, hitstun: 22, blockstun: 15, push: 6.5, stop: 12, heavy: true, cancel: BIG, ...o });
const poke = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 2, r: 9, hits: [dmg], level: 'low', reach, lo: 0, hi: 0.45, hitstun: 16, blockstun: 9, push: 2.6, stop: 4, cancel: NORMAL, ...o });
const sweep = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'sweep', s, a: 3, r: 23, hits: [dmg], level: 'low', reach, lo: 0, hi: 0.4, hitstun: 20, blockstun: 14, push: 2, stop: 11, heavy: true, knockdown: true, cancel: BIG, ...o });
const uppercut = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim: 'uppercut', s, a: 4, r: 24, hits: [dmg], reach, back: 0.3, lo: 0.4, hi: 2.2, hitstun: 20, blockstun: 14, push: 1.5, stop: 12, heavy: true, launch: 12, cancel: BIG, ...o });
const airL = (name: string, anim: AnimId, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s: 4, a: 6, r: 6, hits: [dmg], level: 'high', reach, lo: 0.05, hi: 1.1, hitstun: 15, blockstun: 10, push: 2.5, stop: 4, cancel: C_AIRLIGHT | C_AIRHEAVY | C_SPECIAL, ...o });
const airH = (name: string, anim: AnimId, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s: 6, a: 6, r: 10, hits: [dmg], level: 'high', reach, lo: 0.15, hi: 1.1, hitstun: 20, blockstun: 13, push: 4, stop: 11, heavy: true, slam: true, ...o });
/** Second light of a string: steps in after the rival. */
const second = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 2, r: 11, hits: [dmg], reach, back: 0.2, lo: 0.8, hi: 1.5, hitstun: 19, blockstun: 11, push: 2.6, stop: 5, cancel: NORMAL, impulses: [{ at: 1, vx: 5 }], ...o });
/** Third light: ends the string with a consequence; a special or a Crown Art can follow a clean hit. */
const third = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 3, r: 18, hits: [dmg], reach, back: 0.2, lo: 0.4, hi: 1.5, hitstun: 22, blockstun: 14, push: 3, stop: 11, heavy: true, cancel: C_SPECIAL | C_CROWN, impulses: [{ at: 1, vx: 6 }], ...o });
/** Second heavy: drives in after the first. */
const follow = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 4, r: 22, hits: [dmg], reach, back: 0.3, lo: 0.2, hi: 1.3, hitstun: 22, blockstun: 16, push: 5, stop: 14, heavy: true, cancel: BIG, drive: { from: 1, to: s, vx: 9 }, ...o });
/** Toward + Light: steps in. */
const step = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 3, r: 13, hits: [dmg], reach, back: 0.2, lo: 0.6, hi: 1.5, hitstun: 18, blockstun: 11, push: 3, stop: 5, cancel: NORMAL, drive: { from: 2, to: s, vx: 7 }, ...o });
/** Toward + Heavy: slow, and it breaks a guard. An ordinary hit if the rival is not guarding. */
const breaker = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 4, r: 15, hits: [dmg], reach, back: 0.2, lo: 0.4, hi: 1.45, hitstun: 20, blockstun: 16, push: 6, stop: 14, heavy: true, guardBreak: true, cancel: C_CROWN, drive: { from: 8, to: s, vx: 4.5 }, ...o });
/** Light or Heavy out of a dash. */
const rush = (name: string, anim: AnimId, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a: 7, r: 17, hits: [dmg], reach, back: 0.2, lo: 0.3, hi: 1.4, hitstun: 20, blockstun: 13, push: 5, stop: 10, heavy: true, cancel: C_CROWN, drive: { from: 0, to: s + 5, vx: 9 }, ...o });
const slide = (name: string, s: number, dmg: number, reach: number, o: Partial<Spec> = {}) =>
  rush(name, 'slide', s, dmg, reach, { level: 'low', lo: 0, hi: 0.5, push: 2, knockdown: true, ...o });

/** Release tick, speeds at the release and whether it ends on the floor, per style. */
const THROWS: Record<ThrowStyle, { release: number; vx: number; vy: number; floor: boolean; reel: ReelKind }> = {
  slam: { release: 37, vx: 1.6, vy: 6, floor: true, reel: 'body' },
  toss: { release: 31, vx: 7.5, vy: 6, floor: false, reel: 'lift' },
  suplex: { release: 35, vx: 1.6, vy: 5.5, floor: true, reel: 'body' },
  shoulder: { release: 39, vx: 5.5, vy: 6, floor: false, reel: 'lift' },
  knees: { release: 36, vx: 9, vy: 4, floor: false, reel: 'body' },
  spin: { release: 36, vx: 11, vy: 5.5, floor: false, reel: 'spin' },
};
/** A grab; `early` are the ticks of the knees before the release, each a quarter of the damage. */
const grab = (name: string, style: ThrowStyle, dmg: number, reach: number, swap = false, early: number[] = []) => {
  const t = THROWS[style], knee = Math.round(dmg / 4);
  const m = M({
    name, anim: 'throw', s: 5, a: 3, r: t.release + 14 - 8, hits: [dmg], reach, lo: 0, hi: 2, hitstun: 0, blockstun: 0, push: 7, stop: 12, heavy: true, reel: t.reel,
    throw: { style, swap, release: t.release, early: early.map((at) => ({ at, dmg: knee })), whiff: 24, out: { vx: t.vx, vy: t.vy }, floor: t.floor },
  });
  m.def.throwStyle = style;
  m.def.releaseTick = t.release;
  if (early.length) m.def.hitTicks = [...early, t.release];
  return m;
};
/** A move that only makes projectiles. */
const fire = (name: string, anim: AnimId, s: number, a: number, r: number, projectile: ProjectileKind, extra: number, o: Partial<Spec> = {}) =>
  M({ name, anim, s, a, r, hits: [], reach: 1, lo: 0.5, hi: 1.6, projectile, extra, level: PROJ[projectile].level, proj: [{ kind: projectile, at: s, count: 1, every: 0 }], ...o });
/**
 * The match-ending sequence: `at` are the ticks its blows land on, the last of them being the knockout. It does no damage; the fight is already won.
 * `stops`: ticks the match freezes on each; `blow`: how the last one sends the loser off. What it looks like is the view's (finaleplan.ts).
 */
const finale = (name: string, anim: AnimId, at: number[], after: number, stops: number[], blow: { vx: number; vy: number }) => {
  const last = at[at.length - 1];
  const m = M({ name, anim, s: at[0], a: last - at[0] + 4, r: after, hits: [], reach: 2.2, lo: 0, hi: 2, stop: 7, lastStop: 34, heavy: true });
  m.def.hitTicks = at;
  m.stops = stops;
  m.blow = blow;
  return m;
};

/** Cat's Cradle: the hook, and if it holds the rival, three swings through them; if not, only the hook. */
function cradle(): MoveData {
  const P = { from: 52, every: 23, count: 3, half: 2.3, high: 1.7, lead: 10 };
  const m = M({
    name: "Cat's Cradle", anim: 'cradle', s: 20, a: P.from + P.every * P.count - 20, r: 30, hits: [54, 54, 92], reach: 0.55, back: 0.45, lo: -0.2, hi: 1.7, projectile: 'hook', extra: CROWN_PROJ.hook!.dmg,
    proj: [{ kind: 'hook', at: 20, count: 1, every: 0 }], hitstun: 44, blockstun: 12, push: 0, stop: 10, lastStop: 28, heavy: true, chip: 0.1, blow: { vx: 11, vy: 7 }, invuln: [0, 18], noJuggleLimit: true, passes: P,
  });
  m.def.reach = 10;
  m.def.hitTicks = m.hits.map((_, k) => P.from + P.every * k + 9);
  return m;
}

const HEROES: Record<FighterId, Record<MoveSlot, MoveData>> = {
  // Stone fists: slow, long and heavy.
  ironroot: {
    light: jab('Knuckle Stone', 'jab', 5, 30, 1.15, { r: 10 }),
    light2: second('Chisel Cross', 'cross', 6, 30, 1.3),
    light3: third('Rib Quarry', 'hook', 8, 42, 1.3, { crumple: 40, push: 1, stop: 14, hi: 1.35 }),
    heavy: big('Overhang', 'leap', 12, 68, 1.65, { r: 21, push: 8, stop: 14, hi: 1.5 }),
    heavy2: follow('Keystone Drop', 'slam', 13, 59, 1.5, { r: 26, floorBounce: true, armor: 1, stop: 17, hi: 0.9 }),
    forwardLight: step('Boulder Shoulder', 'shoulder', 10, 35, 1.1, { push: 4, r: 15, hi: 1.15 }),
    forwardHeavy: breaker('Bedrock Brow', 'headbutt', 24, 70, 1.15, { hi: 1.5 }),
    dashAttack: rush('Rolling Stone', 'shoulder', 8, 46, 1.1, { blow: { vx: 9, vy: 5 }, hi: 1.1 }),
    crouchLight: poke('Gravel Kick', 'kick', 5, 28, 1.1),
    crouchHeavy: uppercut('Bedrock Rise', 9, 60, 1.25, { r: 26, launch: 12.5, hi: 2.3 }),
    airLight: airL('Falling Knee', 'flyknee', 32, 0.95),
    airHeavy: airH('Hammerfall', 'overhead', 64, 1.3, { s: 8, stop: 14 }),
    throw: grab('Uprooted', 'slam', 111, 1.15),
    backThrow: grab('Backfill', 'suplex', 111, 1.15, true),
    special1: fire('Rockfall', 'summon', 14, 4, 18, 'boulder', PROJ.boulder.dmg, { recharge: 170 }),
    special2: M({
      name: 'Landslide', anim: 'lunge', s: 12, a: 14, r: 22, hits: [76], reach: 1.2, back: 0.2, lo: 0.3, hi: 1.45, recharge: 120,
      hitstun: 22, blockstun: 16, push: 7, stop: 15, heavy: true, chip: 0.12, armor: 1, drive: { from: 6, to: 26, vx: 9.5 }, blow: { vx: 14, vy: 6 },
    }),
    crownArt: fire('Aftershock', 'slam', 14, 44, 26, 'spike', PROJ.spike.dmg + CROWN_PROJ.boulder!.dmg, {
      reach: 9.5, proj: [{ kind: 'spike', at: 14, count: 8, every: 5 }, { kind: 'boulder', at: 56, count: 1, every: 0 }], invuln: [0, 16],
    }),
    finisher: finale('The Quarry Closes', 'slam', [28, 50, 72, 96, 146], 46, [8, 9, 10, 12, 34], { vx: 6, vy: 6 }),
  },
  // Twin daggers: fast, short, light, and everything cancels.
  zephyra: {
    light: jab('Quick Cut', 'slash', 3, 30, 1.2, { r: 7, stop: 3, hi: 1.5 }),
    light2: second('Backdraft Cut', 'slash', 4, 28, 1.3, { r: 10, stop: 4, hi: 0.95 }),
    light3: third('Crosswind Heel', 'roundhouse', 7, 39, 1.35, { r: 13, launch: 12, push: 0.5, hi: 1.9 }),
    heavy: big('Pinwheel Heel', 'spinkick', 9, 62, 1.35, { r: 15, push: 6, stop: 10, hi: 1.7 }),
    heavy2: follow('Twin Shear', 'slash', 8, 0, 1.45, { hits: [28, 35], a: 8, r: 19, stop: 6, lastStop: 13, push: 2, blow: { vx: 8, vy: 5.5 }, drive: { from: 1, to: 13, vx: 9 }, hi: 1.05 }),
    forwardLight: step('Lunging Cut', 'slash', 7, 33, 1.4, { r: 11, drive: { from: 1, to: 7, vx: 10 }, hi: 1.2 }),
    forwardHeavy: breaker('Falling Leaf', 'axekick', 22, 54, 1.25, { r: 14, level: 'high', hi: 1.5 }),
    dashAttack: slide('Low Draft', 6, 48, 1.25, { r: 14 }),
    crouchLight: poke('Heel Nick', 'slash', 4, 24, 1.1, { r: 8, stop: 3 }),
    crouchHeavy: uppercut('Updraft Blades', 7, 54, 1.0, { r: 21, hi: 1.9 }),
    airLight: airL('Swallow Cut', 'slash', 26, 1.0, { s: 3, lo: 0.5, hi: 1.7 }),
    airHeavy: airH('Falling Talons', 'slash', 50, 1.15, { s: 6 }),
    throw: grab('Whirl Away', 'spin', 100, 1.1),
    backThrow: grab('Change of Wind', 'toss', 100, 1.1, true),
    special1: fire('Knife Throw', 'toss', 9, 3, 15, 'knife', PROJ.knife.dmg, { air: true, hang: { from: 0, to: 12 }, recharge: 100 }),
    special2: M({
      name: 'Gale Dive', anim: 'dive', s: 12, a: 30, r: 14, hits: [68], level: 'high', reach: 0.95, back: 0.3, lo: 0.6, hi: 1.4, recharge: 110,
      hitstun: 20, blockstun: 14, push: 5, stop: 12, heavy: true, chip: 0.12, endOnLand: true, slam: true,
      impulses: [{ at: 0, vx: 5, vy: 12.5 }, { at: 12, vx: 13, vy: -5 }],
    }),
    crownArt: M({
      name: 'Hundred Cuts', anim: 'flurry', s: 20, a: 45, r: 26, hits: [16, 16, 16, 16, 16, 16, 16, 16, 92], reach: 1.6, back: 0.6, lo: -0.3, hi: 1.7,
      hitstun: 24, blockstun: 10, push: 4, stop: 5, lastStop: 28, heavy: true, chip: 0.1, blow: { vx: 10, vy: 6 }, float: 5.5, invuln: [0, 18], noJuggleLimit: true,
      follow: true, drive: { from: 6, to: 24, vx: 15 },
    }),
    finisher: finale('Every Leaf at Once', 'flurry', [18, 30, 42, 58, 74, 120], 44, [5, 5, 8, 8, 10, 34], { vx: 1.2, vy: 3.5 }),
  },
  // Solar brawler who would rather be in the air.
  helia: {
    light: jab('Glint Jab', 'jab', 4, 30, 1.05),
    light2: second('Bright Elbow', 'elbow', 5, 30, 1.15, { hi: 1.4 }),
    light3: third('Dayrise Knee', 'knee', 7, 45, 1.2, { r: 14, launch: 12, push: 0.5, hi: 1.15 }),
    heavy: big('Corona Kick', 'roundhouse', 11, 64, 1.4, { r: 21, hi: 2 }),
    heavy2: follow('Solar Wheel', 'spinkick', 11, 67, 1.5, { blow: { vx: 14, vy: 5.5 }, hi: 1.4 }),
    forwardLight: step('Terrace Kick', 'frontkick', 8, 38, 1.45, { push: 5 }),
    forwardHeavy: breaker('Noonfall Heel', 'axekick', 23, 60, 1.35, { level: 'high', hi: 1.5 }),
    dashAttack: rush('Sunrise Knee', 'flyknee', 7, 53, 1.15, { blow: { vx: 5, vy: 7 }, hi: 1.2 }),
    crouchLight: poke('Low Ember', 'kick', 5, 26, 1.05),
    crouchHeavy: sweep('Horizon Sweep', 10, 55, 1.5),
    airLight: airL('Ray Kick', 'airkick', 31, 0.95),
    airHeavy: airH('Zenith Smash', 'overhead', 62, 1.2),
    throw: grab('Double Eclipse', 'knees', 108, 1.1, false, [14, 25]),
    backThrow: grab('Sundown Toss', 'toss', 108, 1.1, true),
    special1: fire('Sunlance', 'eyebeam', 18, 20, 20, 'beam', PROJ.beam.dmg * PROJ.beam.hits, { reach: 9, air: true, hang: { from: 0, to: 38 }, recharge: 200 }),
    special2: M({
      name: 'Skyward', anim: 'rise', s: 5, a: 14, r: 12, hits: [70], reach: 1.0, back: 0.4, lo: 0.2, hi: 2.1, recharge: 130,
      hitstun: 20, blockstun: 16, push: 2, stop: 12, heavy: true, chip: 0.12, launch: 13, invuln: [0, 9], lift: { from: 4, to: 17, vy: 11 }, hang: { from: 17, to: 31 }, endHover: 30,
    }),
    crownArt: fire('High Noon', 'eyebeam', 26, 90, 16, 'beam', CROWN_PROJ.beam!.dmg * CROWN_PROJ.beam!.hits, {
      reach: 10, lift: { from: 4, to: 24, vy: 10.5 }, hang: { from: 24, to: 116 }, invuln: [0, 40],
    }),
    finisher: finale('The Sun Goes In', 'spinkick', [22, 42, 64, 84, 134], 46, [7, 8, 9, 11, 34], { vx: 6, vy: 6 }),
  },
  // The spear: long and slow, weak up close.
  foldwalker: {
    light: jab('Point Check', 'stab', 5, 30, 1.75, { r: 8, hi: 1.4 }),
    light2: second('Haft Rap', 'backfist', 6, 30, 1.6, { r: 11, hi: 1.4 }),
    light3: third('Far Point', 'stab', 9, 41, 2.6, { r: 18, back: 0, blow: { vx: 9, vy: 4.5 }, hi: 1.35 }),
    heavy: big('Crescent Haft', 'strike', 11, 63, 2.5, { r: 13, back: 0 }),
    heavy2: follow('Plunging Arc', 'overhead', 12, 62, 2.4, { r: 25, floorBounce: true, drive: { from: 1, to: 12, vx: 5 }, hi: 1.05 }),
    forwardLight: step('Measured Step', 'stab', 9, 32, 1.95, { r: 14, hi: 1.4 }),
    forwardHeavy: breaker('Pole Vault', 'leap', 26, 60, 1.7, { r: 17, level: 'high', hi: 1.4 }),
    dashAttack: slide('Under the Guard', 8, 39, 1.4, { r: 18 }),
    crouchLight: poke('Ankle Pin', 'stab', 5, 27, 1.65, { r: 10 }),
    crouchHeavy: sweep('Shaft Sweep', 10, 56, 2.0, { r: 21 }),
    airLight: airL('Skip Kick', 'airkick', 27, 1.1),
    airHeavy: airH('Plumb Line', 'stab', 54, 1.6, { s: 7, lo: -0.2 }),
    throw: grab('Fold Over', 'toss', 92, 1.15),
    backThrow: grab('Turnstile', 'spin', 92, 1.15, true),
    special1: M({
      name: 'Long Thrust', anim: 'stab', s: 15, a: 4, r: 22, hits: [62], reach: 4.8, back: 0, lo: 0.8, hi: 1.5, recharge: 140,
      hitstun: 22, blockstun: 16, push: 5, stop: 13, heavy: true, chip: 0.08,
    }),
    special2: M({
      name: 'Shortcut', anim: 'vanish', s: 17, a: 4, r: 21, hits: [52], reach: 1.5, back: 0.2, lo: 0.5, hi: 1.5, recharge: 150,
      hitstun: 20, blockstun: 12, push: 3, stop: 9, heavy: false, chip: 0.12, invuln: [2, 19], teleport: 14,
    }),
    crownArt: M({
      name: 'Blind Corner', anim: 'stab', s: 10, a: 48, r: 28, hits: [36, 22, 22, 22, 22, 78], reach: 4.8, back: 0.6, lo: 0, hi: 1.65,
      hitstun: 22, blockstun: 14, push: 0.4, stop: 8, lastStop: 28, heavy: true, chip: 0.1, pin: 30, blow: { vx: 11, vy: 7 }, invuln: [0, 16], noJuggleLimit: true,
      blinks: [15, 23, 31, 39, 47],
    }),
    finisher: finale('No Way Out but Through', 'stab', [22, 42, 62, 84, 132], 44, [7, 8, 8, 10, 34], { vx: 9, vy: 6 }),
  },
  // Ordinary fists; the tether does the work.
  tessel: {
    light: jab('Relay Palm', 'palm', 4, 30, 1.1),
    light2: second('Return Signal', 'backfist', 5, 30, 1.2, { hi: 1.4 }),
    light3: third('Spiral Key', 'spinkick', 8, 40, 1.3, { blow: { vx: 8, vy: 5.5 } }),
    heavy: big('Hex Cartwheel', 'axekick', 12, 61, 1.4, { r: 19, hi: 1.45 }),
    heavy2: follow('Flip Side', 'roundhouse', 14, 63, 1.4, { drive: undefined, vault: { from: 2, to: 12, max: 2.4 }, launch: 11.5, push: 1, r: 22, hi: 1.4 }),
    forwardLight: step('Toe Ping', 'frontkick', 8, 34, 1.4, { push: 4 }),
    forwardHeavy: breaker('Raised Vertex', 'flyknee', 23, 60, 1.2, { hi: 1.15 }),
    dashAttack: slide('Under Grid', 7, 43, 1.25),
    crouchLight: poke('Grid Tap', 'kick', 5, 26, 1.05),
    crouchHeavy: uppercut('Rising Facet', 9, 53, 1.0, { hi: 1.95 }),
    airLight: airL('Drift Kick', 'airkick', 29, 0.9),
    airHeavy: airH('Tile Breaker', 'axekick', 53, 1.15),
    throw: grab('Lattice Whirl', 'spin', 98, 1.1),
    backThrow: grab('Load Transfer', 'shoulder', 98, 1.1, true),
    special1: fire('Tether', 'tether', 16, 14, 31, 'tether', PROJ.tether.dmg, { reach: 6, recharge: 210 }),
    special2: fire('Tile Swarm', 'cast', 15, 2, 28, 'swarm', PROJ.swarm.dmg, { recharge: 160 }),
    crownArt: fire('Full Mosaic', 'tether', 24, 26, 34, 'hive', CROWN_PROJ.tether!.dmg + PROJ.hive.dmg * PROJ.hive.hits, {
      reach: 11, proj: [{ kind: 'tether', at: 24, count: 1, every: 0 }, { kind: 'hive', at: 38, count: 1, every: 0 }], invuln: [0, 18],
    }),
    finisher: finale('The Last Tile', 'roundhouse', [22, 42, 64, 86, 136], 44, [6, 8, 9, 10, 34], { vx: 10, vy: 7 }),
  },
  // Pistons and ordnance.
  ramjack: {
    light: jab('Piston Jab', 'jab', 4, 31, 1.15),
    light2: second('Crank Hook', 'hook', 6, 30, 1.25),
    light3: third('Overpressure', 'uppercut', 8, 40, 1.15, { r: 16, hi: 2.05, launch: 12, push: 0.5 }),
    heavy: big('Ram Cross', 'cross', 12, 64, 1.55, { r: 17, armor: 1, push: 7.5, stop: 13, hi: 1.4 }),
    heavy2: follow('Hull Breach', 'shoulder', 12, 64, 1.3, { r: 24, stop: 16, blow: { vx: 15, vy: 5.5 }, drive: { from: 1, to: 15, vx: 9.5 }, hi: 1.1 }),
    forwardLight: step('Elbow Joint', 'elbow', 8, 37, 1.25, { hi: 1.4 }),
    forwardHeavy: breaker('Drop Forge', 'overhead', 24, 62, 1.35, { hi: 0.9 }),
    dashAttack: rush('Shunt', 'shoulder', 8, 49, 1.1, { blow: { vx: 9, vy: 5 }, hi: 1.1 }),
    crouchLight: poke('Tread Kick', 'kick', 5, 28, 1.05),
    crouchHeavy: uppercut('Jack Lift', 9, 59, 1.05, { hi: 2.1 }),
    airLight: airL('Valve Knee', 'flyknee', 32, 0.9),
    airHeavy: airH('Freight Drop', 'overhead', 62, 1.2, { stop: 13 }),
    throw: grab('Clamp and Dump', 'shoulder', 103, 1.2),
    backThrow: grab('Scrap Press', 'slam', 103, 1.2, true),
    special1: fire('Palm Cannon', 'blast', 12, 3, 17, 'blast', PROJ.blast.dmg, { air: true, hang: { from: 0, to: 15 }, recharge: 160 }),
    special2: M({
      name: 'Pile Driver', anim: 'flurry', s: 8, a: 24, r: 18, hits: [19, 19, 19, 32], reach: 1.35, back: 0.2, lo: 0.5, hi: 1.15, recharge: 130,
      hitstun: 18, blockstun: 12, push: 3.5, stop: 5, lastStop: 15, heavy: false, chip: 0.12, drive: { from: 5, to: 33, vx: 4.5 }, blow: { vx: 13, vy: 6 },
    }),
    crownArt: fire('Rocket Salvo', 'salvo', 14, 30, 24, 'rocket', PROJ.rocket.dmg * 6, {
      reach: 10, proj: [{ kind: 'rocket', at: 14, count: 6, every: 5 }], armor: 99, invuln: [0, 8],
    }),
    finisher: finale('Full Head of Steam', 'cross', [18, 30, 42, 60, 80, 128], 44, [5, 6, 8, 9, 11, 34], { vx: 11, vy: 7 }),
  },
  // The storm vane: broader and heavier than the spear, a little shorter, and slow to bring round again.
  thunderhead: {
    light: jab("Drover's Nudge", 'butt', 5, 30, 1.45, { r: 10, hi: 1.6 }),
    light2: second('Long Pasture', 'arc', 7, 28, 1.75, { r: 13 }),
    // The third swing discharges: the vane's cut, then the shock that jumps from it.
    light3: third('Static Lash', 'arcback', 9, 0, 1.85, { hits: [33, 16], a: 6, r: 20, stop: 7, lastStop: 12, push: 1.2, blow: { vx: 5.5, vy: 7 }, hi: 2.2 }),
    heavy: big('Weather Turn', 'strike', 12, 70, 2.1, { r: 19, back: 0, hi: 1.5, stop: 14 }),
    heavy2: follow('Ridge Lifter', 'scoop', 12, 65, 1.85, { r: 25, hi: 2.4, launch: 13, push: 1, drive: { from: 1, to: 12, vx: 7 } }),
    forwardLight: step("Herdsman's Reach", 'arc', 10, 37, 1.7, { r: 15, hi: 1.4 }),
    forwardHeavy: breaker('Over the Stile Kick', 'vaultkick', 24, 64, 1.5, { r: 17, hi: 1.5 }),
    dashAttack: rush('Gate Crash', 'crossram', 8, 45, 1.2, { r: 19, blow: { vx: 8, vy: 5 } }),
    crouchLight: poke('Heather Tap', 'butt', 5, 27, 1.4, { r: 10 }),
    crouchHeavy: sweep('Bog Sweep', 11, 59, 1.95, { r: 24 }),
    airLight: airL('Hopping Heel', 'airkick', 29, 1.0),
    airHeavy: airH('Hailstone', 'overhead', 58, 1.5, { s: 7, stop: 12, lo: 0 }),
    throw: grab('Stray Lamb', 'shoulder', 110, 1.15),
    backThrow: grab('Out to Pasture', 'toss', 110, 1.15, true),
    special1: fire('Call Down', 'summon', 15, 4, 18, 'bolt', PROJ.bolt.dmg + 22, {
      reach: 10, recharge: 200, cast: { dmg: 22, hitstun: 18, blockstun: 14, push: 6.5, stop: 10, chip: 0.06 },
    }),
    special2: M({
      name: 'Storm Leap', anim: 'polevault', s: 38, a: 9, r: 14, hits: [75], level: 'high', reach: 1.65, back: 0.3, lo: 0, hi: 1.3, recharge: 120,
      hitstun: 22, blockstun: 16, push: 4, stop: 14, heavy: true, chip: 0.12, slam: true, endOnLand: true, lift: { from: 8, to: 21, vy: 6.6 }, clears: [11, 34], leap: { at: 8, air: 39, gap: 0.95, max: 8 },
    }),
    crownArt: fire('The Herd Arrives', 'crown', 24, 4, 16, 'storm', CROWN_PROJ.bolt!.dmg * STORM.count, { reach: 10, level: 'mid', invuln: [0, 24] }),
    finisher: finale('Weather Closes In', 'polevault', [26, 48, 70, 94, 146], 46, [9, 9, 10, 12, 34], { vx: 6, vy: 7 }),
  },
  // Legs and cable: quick, long for bare feet, and light. Her strings carry her past the end of a fist; up close she would rather leave.
  highwire: {
    light: jab('Toe Clip', 'kick', 4, 30, 1.25, { hi: 1.35 }),
    light2: second('Crossover', 'roundhouse', 5, 30, 1.35, { hi: 1.7 }),
    light3: third('Slingshot Heel', 'spinkick', 8, 42, 1.45, { blow: { vx: 9, vy: 5 }, hi: 1.75 }),
    heavy: big('Bar Swing', 'barswing', 11, 62, 1.8, { r: 17, back: 0, hi: 1.7 }),
    heavy2: follow('Let Go', 'axekick', 12, 60, 1.4, { r: 24, hi: 2.6, launch: 12, push: 0.8, drive: { from: 1, to: 11, vx: 6 } }),
    forwardLight: step('Step Off', 'frontkick', 8, 35, 1.6, { hi: 1.65 }),
    forwardHeavy: breaker('Plumb Bob', 'axekick', 23, 56, 1.35, { level: 'high' }),
    dashAttack: rush('Zip Kick', 'barswing', 8, 46, 1.4, { blow: { vx: 8, vy: 5 }, hi: 1.5 }),
    crouchLight: poke('Ankle Hitch', 'kick', 5, 25, 1.15),
    crouchHeavy: sweep('Trip Wire', 10, 52, 1.6),
    airLight: airL('Free Swing', 'airkick', 27, 0.95),
    airHeavy: airH('Dead Weight', 'barswing', 52, 1.1, { reel: 'head', lo: -0.1 }),
    throw: grab('Over the Side', 'toss', 98, 1.1),
    backThrow: grab('Counterweight', 'suplex', 98, 1.1, true),
    special1: fire('Anchor', 'anchor', 14, 12, 28, 'hook', PROJ.hook.dmg + 45, {
      reach: 5.6, recharge: 200, zip: { speed: 17, dmg: 45, hitstun: 24, push: 2.4, stop: 11, recovery: 13 },
    }),
    // The kick lands behind them, on the way down.
    special2: M({
      name: 'Swing', anim: 'overswing', s: 36, a: 13, r: 14, hits: [68], level: 'high', reach: 1.15, back: 0.4, lo: 0.55, hi: 1.4, recharge: 130,
      hitstun: 22, blockstun: 15, push: 3.5, stop: 12, heavy: true, chip: 0.12, slam: true, endOnLand: true, lift: { from: 6, to: 15, vy: 10.3 }, leap: { at: 6, air: 43, gap: 0.8, max: 9, over: 1.1 },
    }),
    crownArt: cradle(),
    finisher: finale('No Net', 'cradle', [20, 38, 58, 80, 132], 46, [6, 8, 9, 6, 34], { vx: 3, vy: 5 }),
  },
};

/**
 * Fired Again: the broken chain of his shackle thrown out at whoever stands in front of him, guard or no guard. Hauled in
 * and down at his feet; over his head and down behind him; dragged back across the floor and down in front; and both fists
 * on top of that. Clay that is fired again gets harder: every blow is heavier than the last, and when little is left of him
 * there is one more.
 */
function firedAgain(): MoveData {
  const chain: ChainData = {
    reach: 1.35, whiff: 40, under: 1 / 3, out: { vx: 6, vy: 7.5 },
    slams: [
      { at: 40, dmg: 30, low: 26, stop: 9, dx: 1.15, high: 1.0 },
      { at: 64, dmg: 42, low: 34, stop: 11, dx: -1.2, high: 2.3 },
      { at: 90, dmg: 56, low: 44, stop: 13, dx: 1.2, high: 0.9, drag: true },
      { at: 112, dmg: 0, low: 56, stop: 15, dx: 1.2, high: 1.9, extra: true },
      { at: 132, dmg: 92, low: 78, stop: 28, dx: 1.2, high: 0 },
    ],
  };
  const last = chain.slams[chain.slams.length - 1].at, s = 20;
  const m = M({
    name: 'Fired Again', anim: 'slam', s, a: last - s + 3, r: 26, hits: [], extra: chain.slams.reduce((n, q) => n + q.dmg, 0), reach: 2.2, lo: 0, hi: 2, stop: 9, lastStop: 28, heavy: true,
    invuln: [0, 20], noJuggleLimit: true, drive: { from: 8, to: 20, vx: 4 }, chain,
  });
  m.def.hitTicks = chain.slams.map((q) => q.at);
  return m;
}
/** Ticks by which a move that touched nobody is over; the first of them on which it can no longer do anything. */
export const missed = (m: MoveData) => (m.chain ? { idle: m.def.startup + 2, end: m.def.startup + m.chain.whiff } : { idle: m.def.startup + m.def.active, end: moveLength(m) });

/** The same blows under other names. */
function renamed(base: Record<MoveSlot, MoveData>, names: Partial<Record<MoveSlot, string>>): Record<MoveSlot, MoveData> {
  return Object.fromEntries((Object.keys(base) as MoveSlot[]).map((slot) => {
    const m = base[slot], name = names[slot];
    return [slot, name ? { ...m, def: { ...m.def, name } } : m];
  })) as Record<MoveSlot, MoveData>;
}

/**
 * The guests. Each grew out of one of the eight and still throws most of that hero's plain blows, under their own names;
 * the powers, the Crown Art and a blow or two are theirs alone. The ticks of the finisher stay those of the hero.
 */
const GUESTS: Record<GuestId, Record<MoveSlot, MoveData>> = {
  // Quicker hands than Ramjack and nothing to hide behind: no armour, no cannon. He would rather you went first.
  strait: {
    ...renamed(HEROES.ramjack, {
      light2: 'Tax Hook', light3: 'Under the Table', heavy2: 'Collar Tie', forwardLight: 'Doorstep Elbow', forwardHeavy: 'Overdue', dashAttack: 'Cut the Ring', crouchLight: 'Shin Reminder',
      crouchHeavy: 'Rent Goes Up', airLight: 'Stair Knee', airHeavy: 'From the Balcony', throw: 'Out the Back', backThrow: 'Seat by the Wall', finisher: 'The Long Count',
    }),
    light: jab('Range Finder', 'jab', 3, 28, 1.2, { r: 7 }),
    heavy: big('Straight Talk', 'cross', 10, 62, 1.6, { r: 16, push: 6.5, hi: 1.45 }),
    special1: M({
      name: 'Short Answer', anim: 'cross', s: 34, a: 4, r: 19, hits: [82], reach: 1.6, back: 0.3, lo: 0.3, hi: 1.7, recharge: 140,
      hitstun: 24, blockstun: 16, push: 6, stop: 16, heavy: true, chip: 0.12, blow: { vx: 11, vy: 5 }, drive: { from: 28, to: 35, vx: 8 }, invuln: [28, 37],
      answer: { from: 3, to: 18, at: 28, end: 28, take: 0.25 },
    }),
    special2: M({
      name: 'Rent Day', anim: 'flurry', s: 9, a: 21, r: 21, hits: [21, 21, 36], reach: 1.35, back: 0.2, lo: 0.4, hi: 1.2, recharge: 140,
      hitstun: 20, blockstun: 12, push: 2.2, stop: 6, lastStop: 14, heavy: false, chip: 0.12, drive: { from: 3, to: 26, vx: 3.6 }, crumple: 36, reel: 'body',
    }),
    crownArt: M({
      name: 'Closing Argument', anim: 'flurry', s: 16, a: 40, r: 26, hits: [17, 17, 17, 17, 17, 17, 17, 97], reach: 1.5, back: 0.5, lo: 0, hi: 1.7,
      hitstun: 22, blockstun: 11, push: 0.8, stop: 5, lastStop: 28, heavy: true, chip: 0.1, blow: { vx: 12, vy: 6 }, invuln: [0, 16], noJuggleLimit: true, drive: { from: 5, to: 18, vx: 13 },
    }),
  },
  // Zephyra's speed without her wind: he cannot dive at anybody, so he makes them flinch and walks in.
  quip: {
    ...renamed(HEROES.zephyra, {
      light: 'Excuse Me', light2: 'As I Was Saying', light3: 'Heel Turn', heavy: 'Round of Applause', heavy2: 'Air Quotes', forwardHeavy: 'Mind Your Head', dashAttack: 'Slippery Subject', crouchLight: 'Footnote',
      airLight: 'Drop-in', airHeavy: 'Falling Flat', throw: 'You First', backThrow: 'No, You First', finisher: 'The Last Word',
    }),
    forwardLight: step('Pointed Remark', 'slash', 8, 36, 1.5, { r: 12, drive: { from: 1, to: 8, vx: 10.5 }, hi: 1.2 }),
    crouchHeavy: uppercut('Raised Eyebrow', 8, 56, 1.1, { r: 22, hi: 2 }),
    special1: fire('Callback', 'toss', 10, 3, 16, 'knife', CUTS[0].dmg * CUTS[0].hits, { air: true, hang: { from: 0, to: 13 }, recharge: 150, proj: [{ kind: 'knife', at: 10, count: 1, every: 0, cut: 1 }] }),
    // (`projectile` is what it pretends to be: that is all a rival has to go by)
    special2: M({ name: 'Made You Look', anim: 'toss', s: 10, a: 3, r: 15, hits: [], reach: 1, lo: 0.5, hi: 1.6, projectile: 'knife', recharge: 110, feint: { from: 9, meter: 8, style: 8 } }),
    crownArt: fire('Tough Crowd', 'flurry', 20, 45, 22, 'knife', CUTS[2].dmg * CUTS[2].of!, { reach: 10, proj: [{ kind: 'knife', at: 20, count: 9, every: 5, cut: 3 }], invuln: [0, 20] }),
  },
  // Lighter on his feet than the mountain, and he gives up the armour for it.
  raze: {
    ...renamed(HEROES.ironroot, {
      light2: 'Hoarfrost', light3: 'Rib Splitter', forwardLight: 'Black Ice', forwardHeavy: 'Flat Helm', dashAttack: 'Cold Front', crouchLight: 'Frozen Ground',
      crouchHeavy: 'Stalagmite', airLight: 'Icicle Knee', airHeavy: 'Calving', throw: 'Under the Ice', backThrow: 'Over the Ledge', finisher: 'The Rift Opens',
    }),
    light: jab('First Splinter', 'jab', 4, 29, 1.2, { r: 9 }),
    heavy: big('Glacier Hand', 'leap', 11, 64, 1.7, { r: 19, push: 6.5, stop: 13, hi: 1.55 }),
    heavy2: follow('Crevasse', 'slam', 12, 58, 1.5, { r: 26, floorBounce: true, stop: 16, hi: 0.9 }),
    special1: M({
      name: 'Icebreaker', anim: 'uppercut', s: 8, a: 8, r: 26, hits: [26, 46], reach: 1.4, back: 0.3, lo: 0.1, hi: 2.4, recharge: 140,
      hitstun: 22, blockstun: 16, push: 1.5, stop: 6, lastStop: 13, heavy: true, chip: 0.12, float: 5, launch: 13, drive: { from: 2, to: 9, vx: 5 },
    }),
    special2: M({
      name: 'Through the Seam', anim: 'lunge', s: 11, a: 10, r: 18, hits: [66], reach: 0.95, back: 0.5, lo: 0.2, hi: 1.5, recharge: 150,
      hitstun: 24, blockstun: 14, push: 1.2, stop: 12, heavy: true, chip: 0.12, drive: { from: 8, to: 20, vx: 14 }, vault: { from: 8, to: 20, max: 3.4 }, clears: [6, 20],
    }),
    crownArt: M({
      name: 'Every Facet', anim: 'flurry', s: 18, a: 45, r: 26, hits: [15, 15, 15, 15, 15, 15, 15, 15, 92], reach: 1.7, back: 0.6, lo: 0, hi: 1.7,
      hitstun: 24, blockstun: 11, push: 0.4, stop: 5, lastStop: 28, heavy: true, chip: 0.1, blow: { vx: 11, vy: 7 }, invuln: [0, 18], noJuggleLimit: true, drive: { from: 5, to: 20, vx: 13 }, blinks: [26, 36, 46],
    }),
  },
  // Everything a little later than Ironroot's, and nothing small enough to stop it.
  kiln: {
    ...renamed(HEROES.ironroot, {
      light2: 'Second Coat', light3: 'Hairline Crack', heavy2: 'Kiln Shelf', forwardLight: 'Shoulder to the Door', forwardHeavy: 'Bare Clay', dashAttack: 'Runaway Cart', crouchLight: 'Broken Shackle',
      crouchHeavy: 'Out of the Pit', airLight: 'Falling Brick', airHeavy: 'Roof Comes In', throw: 'Set Down Hard', backThrow: 'Thrown on the Heap', finisher: 'Door of the Kiln',
    }),
    light: jab('Clay Fist', 'jab', 6, 33, 1.2, { r: 11, push: 3.2 }),
    heavy: big('Wedging', 'leap', 14, 74, 1.7, { r: 23, push: 8.5, stop: 15, hi: 1.5, armor: 1 }),
    special1: fire('Hearthquake', 'slam', 17, 4, 23, 'spike', CUTS[1].dmg, { reach: 7, recharge: 180, level: 'low', proj: [{ kind: 'spike', at: 17, count: 5, every: 4, cut: 2 }] }),
    special2: M({
      name: 'Load Bearer', anim: 'overhead', s: 21, a: 5, r: 24, hits: [84], reach: 1.55, back: 0.3, lo: 0, hi: 1.6, recharge: 140,
      hitstun: 24, blockstun: 18, push: 5, stop: 17, heavy: true, chip: 0.14, armor: 2, floorBounce: true, drive: { from: 4, to: 21, vx: 4.2 },
    }),
    crownArt: firedAgain(),
  },
};

/** Everybody's moves, by `moveKey`. */
export const MOVE_DATA: Record<MoveKey, Record<MoveSlot, MoveData>> = { ...HEROES, ...GUESTS };

/** The public frame data. */
export const MOVES: Record<MoveKey, Record<MoveSlot, MoveDef>> = Object.fromEntries(
  (Object.keys(MOVE_DATA) as MoveKey[]).map((id) => [
    id,
    Object.fromEntries((Object.keys(MOVE_DATA[id]) as MoveSlot[]).map((slot) => [slot, MOVE_DATA[id][slot].def])),
  ]),
) as Record<MoveKey, Record<MoveSlot, MoveDef>>;

/** Total length of a move in ticks. */
export const moveLength = (m: MoveData) => m.def.startup + m.def.active + m.def.recovery;
