/**
 * The Crownbreakers simulation: one 1v1 match, advanced one fixed tick at a
 * time. Pure and deterministic: no Math.random, clock, DOM or three.js; the
 * same state and inputs give the same next state on every machine, and
 * `save()` captures everything (including private bookkeeping) so `load()`
 * followed by `step()` is bit-identical to never having saved.
 *
 * A fight tick runs in this order: read buttons (edges, buffers, double taps)
 * → hit-stop freeze → each fighter decides (control) → movement and gravity →
 * bodies pushed apart, walls, camera gap → facing → projectiles → hits from
 * both sides resolved together (so trades happen; two heavy blows clash) →
 * stage objects → round clock and KO.
 */
import { ROSTER as FIGHTERS, moveKey, type FighterInfo, type MoveKey } from '../config/fighters';
import {
  BEAM_AIR, CAST, castAt, castFar, C_AIRHEAVY, C_AIRLIGHT, C_CROWN, C_HEAVY, C_SPECIAL, C_STRING, CUTS, KNIFE_AIR, MOVE_DATA, ROCKET_SPREAD, SPIKE_HEIGHT, SPIKE_STEP, STORM, moveLength, projData,
  type MoveData, type ProjDef,
} from './moves';
import { BLAST, GRAB, HAZARD, PROP_H, PROP_RETURN, PROP_W, STAGE_PROPS, THROW_FAST, THROW_LOB } from './props';
import { END_HAZARDS, END_ID, END_REST, END_SPEED } from './ends';
import { TURN_AT, chainPose, throwPose, turns } from './throws';
import {
  MAX_GAP, MAX_HEALTH, MAX_METER, MOVE_SLOTS, NO_INPUT, STAGE_HALF, packInput, unpackInput,
  type DuelEvent, type DuelOptions, type DuelPhase, type DuelState, type FighterInput, type FighterState,
  type FighterStateName, type HitLevel, type IDuelSim, type MoveSlot, type Projectile, type ProjectileKind, type PropKind, type PropSkin, type ReelKind, type StageProp,
} from './types';

const DT = 1 / 60;
/** Gravity for jumps, m/s²: high, so jumps are quick and land with weight. */
const G = 46;
/** Gravity for a body knocked into the air (times the build's `fall`). */
const G_LAUNCHED = 34;
/** How fast friction stops a sliding fighter on the floor, m/s²; a body skidding on its back slides further. */
const FRICTION = 27;
const FRICTION_DOWN = 13;
/** Hitting the edge of the stage at this speed (m/s) bounces a fighter back off it. */
const WALL_SPEED = 4.5;
const WALL_BOUNCE = { vx: 3.4, vy: 9 };
/** Speed a slam drives an airborne rival down with, and how fast they bounce back up. */
const SLAM_VY = -20;
const GROUND_BOUNCE_VY = 9.5;
/** Walking speed against the figure on the fighter's card; walking back; the speed of a jump along the stage. */
const WALK = 1.15;
const WALK_BACK = 0.8;
/** Ticks of hovering per jump, and the drift speed while hovering. */
const HOVER_TICKS = 75;
const JET_TICKS = 32;
const HOVER_DRIFT = 2.4;
/** Tether: speed the rival is hauled in with, stun on arrival, longest a haul or a Full Mosaic hold can last. */
const PULL_SPEED = 15;
const PULL_STUN = 28;
const PULL_STALE = 5;
const PULL_MAX = 60;
const HOLD_MAX = 150;
/** Ticks a bolt can hit once it has struck. */
const BOLT_LIVE = 4;
/** Metres a beam grows per tick. */
const BEAM_GROW = 0.9;
/** The sweep of High Noon: metres along the floor per tick, and while it burns the rival. */
const SWEEP = { from: 0.6, to: 11, step: 0.24, slow: 0.03 };
const INTRO_TICKS = 90;
const KO_TICKS = 72;
const ROUND_END_TICKS = 150;
/** A press is remembered this many ticks, so it can come out as soon as the fighter is free. */
const BUFFER = 12;
/** Two taps of a direction within this many ticks = dash. */
const TAP_WINDOW = 12;
const DOWN_TICKS = 28;
const GETUP_TICKS = 10;
/** Hits a launched rival can take before further hits pass through them. */
const JUGGLE_MAX = 3;
/** Share of its damage the n-th hit of a combo does: gentle for a short string, steep for a long one. */
const SCALE = [1, 0.9, 0.78, 0.66, 0.55, 0.45, 0.37, 0.3, 0.24, 0.19, 0.15];
const scaleFor = (taken: number) => SCALE[Math.min(taken, SCALE.length - 1)];
/** A Crown Art at the end of a combo keeps at least this much. */
const CROWN_SCALE = 0.7;
/** Hitstun shrinks by this much per hit once a combo is longer than STALE_FROM hits. */
const STALE = 2;
const STALE_FROM = 6;
/** Freeze when a grab catches; ticks after it in which Heavy breaks free; how the two are pushed apart then. */
const GRAB_STOP = 4;
const ESCAPE_TICKS = 6;
const ESCAPE_STUN = 14;
const ESCAPE_PUSH = 7;
/** Part of a string move's recovery that must have passed before a whiff can continue into the next strike. */
const WHIFF_LINK = 0.4;
/** Combo assist: after a string strike that touched the rival, pressing the button again within this many ticks still goes on to the next one. */
const LINK_TICKS = 16;
/** Following a launched rival into the air: where the two meet, seconds after the jump. Then each air light carries both along. */
const CHASE = 0.2;
const AIR_LIFT = 5;
const AIR_LIGHTS = 2;
/** Parry: ticks after pressing Block in which a strike is turned aside, ticks before another try counts, and what follows. */
const PARRY_WINDOW = 6;
const PARRY_COOLDOWN = 16;
const PARRY_TICKS = 8;
const PARRY_FREE = 4;
const PARRY_STOP = 12;
const STAGGER_TICKS = 26;
/** Guard break: longer stagger, because the breaker is still recovering; share of the damage done. */
const BREAK_STAGGER = 30;
const BREAK_DAMAGE = 0.3;
/** Dodge: ticks nothing can touch, vulnerable ticks after them, distance, and how close a rival is slipped past. */
const DODGE_SAFE = 14;
const DODGE_TICKS = 22;
const DODGE_DIST = 1.6;
const DODGE_PAST = 1.3;
/** A hit during the rival's startup. */
const COUNTER_DAMAGE = 1.2;
const COUNTER_STUN = 8;
/** Freeze when a Crown Art starts (the "flash"). */
const CROWN_FREEZE = 24;
/** Ticks after the active window during which a move that touched the rival can still be cancelled. */
const CANCEL_GRACE = 10;
/** Light and Heavy this close together count as one press of both. */
const CHORD_TICKS = 2;
/** The same special from the third time in a row on. */
const STALE_SPECIAL = 0.6;
/** Ticks between two 'notReady' events. */
const DENY_EVERY = 20;
/** Pushing off the edge of the stage: how near it, how high up at least, and the speeds away and up. */
const WALL_KICK = { near: 0.2, y: 0.6, vx: 8.6, vy: 11 };
/** Marks in `hitMask`, above the hits themselves: on the way in along her line; swinging through a held rival. */
const ZIPPING = 32, CRADLED = 64;
/** And: this stance has been struck, and its answer is on the way. */
const ANSWERED = 4096;
/** And: this time the chain brings them down once more. */
const EXTRA = 8192;
/** Longest a clash, and a finale nobody ends, can last (the view's meters count against these). */
export const CLASH_TICKS = 90;
export const FINALE_TICKS = 180;
/** Clash: longest shove, how far one press moves it (eight more than the rival win it outright), how the two are placed and parted. */
const CLASH = { ticks: CLASH_TICKS, press: 0.125, within: 2, slack: 0.25, stop: 14, gap: 0.3, drift: 0.12, stagger: 46, vx: 9.5, wall: 3.2, wallVx: 13, part: 8, partStun: 12, meter: 8, style: 15 };
/** Burst: price, length, the tick of the shockwave and how far it reaches, and how it throws the rival. */
const BURST = { meter: 50, ticks: 24, at: 4, radius: 2.8, vx: 9.5, vy: 5 };
const TAUNT = { ticks: 50, meter: 15, style: 20 };
/** Meter per point of damage dealt and taken, per clean hit, per hit guarded, and per point the rival guarded. */
const GAIN = { dealt: 0.07, taken: 0.045, hit: 0.7, block: 1.5, blocked: 0.03 };
/** Style: a move not among the last few that landed, the same one again, and other things that look good; it fades every tick. */
const STYLE = { fresh: 7, again: -14, counter: 4, parry: 10, prop: 12, decay: 0.03, memory: 4 };
/**
 * Finale: ticks the winner has, ticks a finisher takes to step in, and the space it leaves between the two.
 * `run`: once the time is up the winner goes over by themselves, and dashes while they are this much out of reach (m);
 * `late`: how long after the time is up they may take to get there and end it.
 */
const FINALE = { ticks: FINALE_TICKS, step: 10, gap: 0.35, run: 2.4, late: 120 };
/** Practice: ticks without being hit until the bar refills, meter per tick, and how much shorter recharges are. */
const PRACTICE = { heal: 120, meter: 1, recharge: 0.25 };
const START_X = 2.5;

/**
 * Body size and weight per build: half width, height, crouch height, knockback
 * factor, how high launches lift them, how fast they fall, dash/backdash speed.
 */
const BUILD: Record<FighterInfo['build'], { hw: number; h: number; ch: number; weight: number; lift: number; fall: number; dash: number; back: number }> = {
  heavy: { hw: 0.45, h: 1.9, ch: 1.15, weight: 0.85, lift: 0.92, fall: 1.12, dash: 12.4, back: 9.5 },
  light: { hw: 0.32, h: 1.65, ch: 1.0, weight: 1.08, lift: 1.04, fall: 0.94, dash: 17.4, back: 13 },
  tall: { hw: 0.36, h: 2.05, ch: 1.25, weight: 1, lift: 1, fall: 1, dash: 14.4, back: 11.5 },
  medium: { hw: 0.36, h: 1.75, ch: 1.05, weight: 1, lift: 1, fall: 1, dash: 14.4, back: 11.5 },
  machine: { hw: 0.48, h: 2.0, ch: 1.2, weight: 0.82, lift: 0.9, fall: 1.15, dash: 12, back: 9 },
};
/**
 * How far above `y` the body really begins and ends while it is off the floor, as it is drawn: legs are drawn up under
 * a jump more and more over the first metre and a half, and a body knocked into the air lies back, clear of its own `y`.
 * Nothing below that is there to be hit.
 */
export const TUCK = { from: 0.5, rate: 0.4, most: 0.5 };
export const LAID = { low: 0.25, tall: 0.62 };
/** The heights [from, to] above the floor between which this body can be touched. The view aims its blows by it too. */
export function hurtSpan(f: FighterState): [number, number] {
  const b = BUILD[FIGHTERS[f.fighter].build], y = f.y;
  switch (f.state) {
    case 'crouch': case 'crouchBlock': return [y, y + b.ch];
    case 'down': return [y, y + 0.45];
    case 'launched': case 'wallBounce': { const low = Math.min(LAID.low, y); return [y + low, y + low + b.h * LAID.tall]; }
    case 'jump': case 'hover': return [y + tuck(y), y + b.h];
    case 'attack': {
      const low = f.move === 'crouchLight' || f.move === 'crouchHeavy' || (f.move && MOVE_DATA[moveKey(FIGHTERS[f.fighter])][f.move].def.anim === 'slide');
      return [y + tuck(y), y + (low ? b.ch : b.h)];
    }
    default: return [y, y + b.h];
  }
}
export const tuck = (y: number) => Math.max(0, Math.min(TUCK.most, (y - TUCK.from) * TUCK.rate));
const DASH_TICKS = 16;
/** Tick of a dash from which an attack can cut it short. */
const DASH_CANCEL = 3;
const BACKDASH_TICKS = 16;
const BACKDASH_INVULN = 6;

/** A fighter with the simulation's private bookkeeping. */
interface Fighter extends FighterState {
  /** Ticks left of hitstun, blockstun, lying down, getting up or being held. */
  stun: number;
  /** Bit i set = hit i of the current move has been used up. */
  hitMask: number;
  /** 1 once the current move has touched the rival (hit or block): it can be cancelled. */
  contact: number;
  armor: number;
  /** Air attacks used in this jump. */
  airUsed: number;
  /** Hits taken while launched (juggle limit) and in this combo (damage scaling). */
  juggle: number;
  taken: number;
  /** 1 = falls to the floor when landing; 0 = lands on its feet. */
  kdOnLand: number;
  invuln: number;
  /** Where the rival stood when the current move began (Rockfall falls there); once the storm hammer has left the hand, how far ahead it turns round. */
  aimX: number;
  /** Ticks of hovering left in this jump (for a hero who can kick off the wall: 1 while she still may), and how many of them do not need Up held. */
  hover: number;
  hoverFree: number;
  /** 1 while this body will bounce off the wall / the floor when it gets there, and whether it already has in this combo. */
  wbArm: number;
  wbUsed: number;
  gbArm: number;
  gbUsed: number;
  /** What the hazard at an end of the stage left them with for when they come down: 1 = they lie there for longer, 2 = on their feet, off balance. */
  landing: number;
  /** Packed input of the previous tick (for edges) and the input at the last press. */
  prev: number;
  bufIn: number;
  bufL: number;
  bufH: number;
  bufS: number;
  /** Double-tap tracking: last tapped direction and ticks since. */
  tapX: number;
  tapAge: number;
  dashDir: number;
  dashBuf: number;
  /** Parry window left, and ticks until pressing Block opens a new one. */
  parryT: number;
  parryCd: number;
  /** Double tap of Down: ticks since the last tap, buffered dodge, its direction, and the distance of the dodge under way. */
  downAge: number;
  dodgeBuf: number;
  dodgeDir: number;
  dodgeDist: number;
  /** 1 once this combo has used its crumple, and its dash cancel (kept on the one being hit). */
  crUsed: number;
  dcUsed: number;
  /** 1 while the last hit taken came from a Crown Art: no bursting out of those. */
  crHeld: number;
  /** Ticks since Light and Heavy were last pressed, and how long a press of both is still remembered. */
  ageL: number;
  ageH: number;
  chord: number;
  /** Combo assist: the string strike that last touched the rival (slot number + 1) and ticks left to go on from it. */
  linkSlot: number;
  linkT: number;
  /** Air lights used in this air string; 1 while a dash came out of a light. */
  airStr: number;
  dashLink: number;
  /** Burst: buffered press, and whether this round's has been used. */
  burstBuf: number;
  burstUsed: number;
  /** Ticks until 'notReady' may be said again. */
  denyT: number;
  /** The special used last and how many times in a row. */
  spLast: number;
  spCount: number;
  /** Share of its damage the Crown Art under way does. */
  crScale: number;
  /** Numbers of the last moves that landed, newest first (0 = none). */
  h1: number;
  h2: number;
  h3: number;
  h4: number;
  /** In 'grab': 1 = picking up, 2 = throwing straight, 3 = lobbing; and the prop reached for. */
  handling: number;
  reaching: number;
  /** Ticks since this fighter was last hurt (practice). */
  calm: number;
}

interface Proj extends Projectile {
  hitsLeft: number;
  /** Ticks until it may hit again. */
  cd: number;
  power: number;
  /** 1 = made by a Crown Art (see CROWN_PROJ). */
  crown: number;
  /** 1 = a tether that has caught the rival. */
  latched: number;
  /** Which of its volley it is, from 0. */
  n: number;
  /** High Noon: how far in front of Helia the beam meets the floor. A knife that comes back: which way it was thrown. */
  aim: number;
  /** 1 = the same special for the third time running: it does less. */
  stale: number;
  /** Which pattern it was made to (see CUTS; 0 = the ordinary one). */
  cut: number;
}

/** A stage object with its private bookkeeping. */
interface Prop extends StageProp {
  /** Where it stands and comes back to, and how many times it still may. */
  home: number;
  returns: number;
  /** Bit i set = fighter i has been hurt by this firing of the hazard. */
  mask: number;
  /** Ticks since it was last struck, and 1 if it was lobbed. */
  since: number;
  lob: number;
}

interface SimState extends DuelState {
  fighters: [Fighter, Fighter];
  projectiles: Proj[];
  props: Prop[];
  nextId: number;
  /** Seeded generator state (mulberry32); kept in the state so saving keeps it. */
  rng: number;
}

/** A hit about to be applied this tick. */
interface PendingHit {
  by: 0 | 1;
  dmg: number;
  level: HitLevel;
  hitstun: number;
  blockstun: number;
  push: number;
  /** Direction the victim is shoved. */
  dir: number;
  launch: number;
  blow: { vx: number; vy: number } | null;
  slam: boolean;
  /** Leaves the rival caught on the tether. */
  latch: boolean;
  knockdown: boolean;
  float: number;
  stop: number;
  heavy: boolean;
  chip: number;
  projectile: boolean;
  noJuggleLimit: boolean;
  crown: boolean;
  /** Pressing Block just in time turns it aside. */
  parryable: boolean;
  guardBreak: boolean;
  crumple: number;
  floorBounce: boolean;
  reel: ReelKind;
  spins: boolean;
  /** What landed, for style (slot number + 1, PROP_KEY for a stage object, 0 = nobody's doing). */
  key: number;
  /** First hit of its move or shot. */
  fresh: boolean;
  x: number;
  y: number;
}
const PROP_KEY = 100;
/** Shots fly at chest height; one passing this little above an explosive still sets it off. */
const SHOT_SLACK = 0.45;
const keyOf = (s: MoveSlot) => MOVE_SLOTS.indexOf(s) + 1;
const AIR_LIGHT = keyOf('airLight');

const STATES: FighterStateName[] = ['intro', 'idle', 'walk', 'crouch', 'jump', 'dash', 'backdash', 'attack', 'block', 'crouchBlock', 'hit', 'launched', 'down', 'getup', 'thrown', 'hover', 'pulled', 'wallBounce', 'ko', 'win', 'parry', 'stagger', 'dodge', 'clash', 'burst', 'taunt', 'grab', 'dazed'];
const REELS: ReelKind[] = ['none', 'head', 'body', 'legs', 'spin', 'crumple', 'lift'];
const PHASES: DuelPhase[] = ['intro', 'fight', 'ko', 'roundEnd', 'matchEnd', 'finale'];
const KINDS: ProjectileKind[] = ['boulder', 'spike', 'knife', 'beam', 'tether', 'swarm', 'hive', 'blast', 'rocket', 'bolt', 'storm', 'hook'];
const PROP_KINDS: PropKind[] = ['throwable', 'explosive', 'hazard'];
const SKINS: PropSkin[] = ['dish', 'steamvent', 'cardoor', 'barrel', 'canister', 'coil', 'speaker', 'sparkjet', 'strapbox', 'fuelcan', 'livewire', 'lifering', 'gasbottle', 'breaker'];
const PROP_STATES: StageProp['state'][] = ['idle', 'held', 'flying', 'warning', 'active', 'broken'];

/** Shots that come down from above. */
const FALLING: ReadonlySet<ProjectileKind> = new Set<ProjectileKind>(['boulder', 'rocket', 'bolt']);

/** Fighter fields saved as 64-bit floats (positions, speeds, health and meter can be fractional). */
const F_FLOAT = ['x', 'y', 'vx', 'vy', 'health', 'maxHealth', 'meter', 'aimX', 'dodgeDist', 'style', 'crScale'] as const;
/** Fighter fields saved as 32-bit integers. */
const F_INT = ['fighter', 'facing', 'stateTicks', 'combo', 'wins', 'stun', 'hitMask', 'contact', 'armor', 'airUsed', 'juggle', 'taken', 'kdOnLand',
  'invuln', 'prev', 'bufIn', 'bufL', 'bufH', 'bufS', 'tapX', 'tapAge', 'dashDir', 'dashBuf',
  'hover', 'hoverFree', 'wbArm', 'wbUsed', 'gbArm', 'gbUsed', 'landing', 'parryT', 'parryCd', 'downAge', 'dodgeBuf', 'dodgeDir', 'crUsed', 'holding',
  'dcUsed', 'crHeld', 'ageL', 'ageH', 'chord', 'linkSlot', 'linkT', 'airStr', 'dashLink', 'burstBuf', 'burstUsed', 'denyT', 'spLast', 'spCount',
  'h1', 'h2', 'h3', 'h4', 'handling', 'reaching', 'calm'] as const;

const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const clampX = (x: number) => (x < -STAGE_HALF ? -STAGE_HALF : x > STAGE_HALF ? STAGE_HALF : x);
const approach0 = (v: number, d: number) => (v > 0 ? Math.max(0, v - d) : Math.min(0, v + d));
/** Knocked into the air and helpless. */
const reeling = (f: { state: FighterStateName }) => f.state === 'launched' || f.state === 'wallBounce';
/** States in which `reel` says how the last hit landed. */
const REEL_STATES: FighterStateName[] = ['hit', 'launched', 'wallBounce', 'stagger', 'pulled', 'dazed'];
/** States in which a stage object stays in the hands. */
const HOLD_STATES: FighterStateName[] = ['idle', 'walk', 'crouch', 'jump', 'hover', 'block', 'crouchBlock', 'grab', 'parry', 'win'];
/** States a burst breaks out of. */
const HELD_STATES: FighterStateName[] = ['hit', 'launched', 'wallBounce', 'pulled'];
/** Strikes heavy enough to lock with one another. */
const CLASHES: (MoveSlot | null)[] = ['heavy', 'heavy2', 'forwardHeavy', 'dashAttack'];
/** Ground lights whose recovery a dash can cut short. */
const DASHABLE: (MoveSlot | null)[] = ['light', 'light2', 'forwardLight', 'crouchLight'];
/** Moves out of a neutral stance: a second button straight after turns them into a press of both. */
const OPENERS: (MoveSlot | null)[] = ['light', 'heavy', 'forwardLight', 'forwardHeavy', 'crouchLight', 'crouchHeavy', 'throw', 'backThrow'];
/** States from which a guard, and so a parry, can be raised. */
const GUARD_STATES: FighterStateName[] = ['idle', 'walk', 'crouch', 'block', 'crouchBlock'];
const isThrow = (s: MoveSlot | null) => s === 'throw' || s === 'backThrow';
/** What pressing the same button again leads to. */
const NEXT_LIGHT: Partial<Record<MoveSlot, MoveSlot>> = { light: 'light2', light2: 'light3', forwardLight: 'light2' };
const isString = (s: MoveSlot) => s === 'light2' || s === 'light3' || s === 'heavy2';
const isSpecial = (s: MoveSlot) => s === 'special1' || s === 'special2';

/** What every round starts with (health, place and stance aside). */
const fresh = () => ({
  vx: 0, vy: 0, y: 0, move: null, stateTicks: 0, combo: 0, reel: 'none' as ReelKind, recharge: [0, 0] as [number, number], style: 0, holding: -1,
  stun: 0, hitMask: 0, contact: 0, armor: 0, airUsed: 0, juggle: 0, taken: 0, kdOnLand: 0, invuln: 0,
  bufIn: 0, bufL: 0, bufH: 0, bufS: 0, tapX: 0, tapAge: 99, dashDir: 0, dashBuf: 0,
  aimX: 0, hover: 0, hoverFree: 0, wbArm: 0, wbUsed: 0, gbArm: 0, gbUsed: 0, landing: 0,
  parryT: 0, parryCd: 0, downAge: 99, dodgeBuf: 0, dodgeDir: 0, dodgeDist: 0, crUsed: 0, dcUsed: 0, crHeld: 0,
  ageL: 99, ageH: 99, chord: 0, linkSlot: 0, linkT: 0, airStr: 0, dashLink: 0, burstBuf: 0, burstUsed: 0, denyT: 0,
  spLast: 0, spCount: 0, crScale: 1, h1: 0, h2: 0, h3: 0, h4: 0, handling: 0, reaching: -1, calm: 0,
});

function newFighter(index: number): Fighter {
  const info = FIGHTERS[index];
  const maxHealth = MAX_HEALTH * info.health;
  return { fighter: index, x: 0, facing: 1, health: maxHealth, maxHealth, meter: 0, state: 'intro', wins: 0, prev: 0, ...fresh() };
}

export class DuelSim implements IDuelSim {
  readonly options: DuelOptions;
  private s: SimState;
  private ev: DuelEvent[] = [];

  constructor(options: DuelOptions) {
    this.options = options;
    const n = FIGHTERS.length;
    const pick = (v: number) => ((Math.floor(v) % n) + n) % n;
    this.s = {
      tick: 0, phase: 'intro', phaseTicks: 0, round: 1, timer: 0,
      fighters: [newFighter(pick(options.fighters[0])), newFighter(pick(options.fighters[1]))],
      projectiles: [], props: [], ends: [0, 0], clash: 0, clashTicks: 0, roundWinner: -1, matchWinner: -1, hitstop: 0, nextId: 1,
      rng: (options.seed >>> 0) || 1,
    };
    this.s.fighters.forEach((f, i) => { f.maxHealth *= options.boost?.[i]?.health ?? 1; });
    this.startRound();
  }

  get state(): DuelState { return this.s; }

  /** Next number from the seeded generator, in [0, 1). Reserved for random effects; kept in the state. */
  random(): number {
    const a = (this.s.rng + 0x6d2b79f5) >>> 0;
    this.s.rng = a;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private get stage() { const n = STAGE_PROPS.length; return (((this.options.stage ?? 0) % n) + n) % n; }
  private info(f: Fighter) { return FIGHTERS[f.fighter]; }
  /** Whose moves they have. */
  private id(f: Fighter): MoveKey { return moveKey(FIGHTERS[f.fighter]); }
  private body(f: Fighter) { return BUILD[FIGHTERS[f.fighter].build]; }
  private data(f: Fighter): MoveData | null { return f.move ? MOVE_DATA[this.id(f)][f.move] : null; }

  /** Health, places and stances back to the start; meter and wins carry over. */
  private startRound() {
    const s = this.s;
    s.phase = 'intro';
    s.phaseTicks = 0;
    s.timer = Math.max(1, Math.round(this.options.roundSeconds * 60));
    s.projectiles = [];
    s.roundWinner = -1;
    s.hitstop = 0;
    s.nextId = 1;
    s.clash = s.clashTicks = 0;
    s.fighters.forEach((f, i) => {
      Object.assign(f, fresh(), { x: i === 0 ? -START_X : START_X, facing: i === 0 ? 1 : -1, health: f.maxHealth, state: 'intro' });
    });
    s.ends = [0, 0];
    s.props = STAGE_PROPS[this.stage].map((p) => ({
      id: s.nextId++, kind: p.kind, skin: p.skin, x: p.x, y: 0, vx: 0, vy: 0, state: 'idle', owner: -1, ticks: 0, reach: p.kind === 'hazard' ? HAZARD.reach : 0,
      home: p.x, returns: 1, mask: 0, since: 99, lob: 0,
    }));
  }

  // ------------------------------------------------------------------ the tick

  step(inputs: [FighterInput, FighterInput]): DuelEvent[] {
    const s = this.s;
    this.ev = [];
    s.tick++;
    const [f0, f1] = s.fighters;
    switch (s.phase) {
      case 'intro':
        if (s.phaseTicks === 0) this.ev.push({ type: 'round', n: s.round });
        f0.prev = packInput(inputs[0]);
        f1.prev = packInput(inputs[1]);
        s.phaseTicks++;
        f0.stateTicks++; f1.stateTicks++; // the entrances play by it
        if (s.phaseTicks >= INTRO_TICKS) {
          s.phase = 'fight';
          s.phaseTicks = 0;
          for (const f of s.fighters) { f.state = 'idle'; f.stateTicks = 0; }
          this.ev.push({ type: 'fight' });
        }
        break;
      case 'fight':
        this.readInput(f0, inputs[0]);
        this.readInput(f1, inputs[1]);
        if (s.hitstop > 0) { s.hitstop--; break; }
        s.phaseTicks++;
        this.simulate(inputs, true);
        if (this.options.practice) this.practise();
        this.checkRoundOver();
        break;
      case 'finale':
        this.readInput(f0, inputs[0]);
        this.readInput(f1, inputs[1]);
        if (s.hitstop > 0) { s.hitstop--; break; }
        s.phaseTicks++;
        this.simulate(inputs, false);
        this.finaleTick();
        break;
      case 'ko':
        s.phaseTicks++;
        if (s.hitstop > 0) s.hitstop--;
        else this.simulate([NO_INPUT, NO_INPUT], false);
        if (s.phaseTicks >= KO_TICKS) this.endRound();
        break;
      case 'roundEnd':
        s.phaseTicks++;
        this.simulate([NO_INPUT, NO_INPUT], false);
        if (s.phaseTicks >= ROUND_END_TICKS) {
          const need = Math.max(1, this.options.roundsToWin);
          const w = f0.wins >= need ? 0 : f1.wins >= need ? 1 : -1;
          if (w >= 0) {
            s.phase = 'matchEnd';
            s.phaseTicks = 0;
            s.matchWinner = w as 0 | 1;
            this.ev.push({ type: 'matchEnd', winner: w as 0 | 1 });
          } else {
            s.round++;
            this.startRound();
          }
        }
        break;
      case 'matchEnd':
        s.phaseTicks++;
        this.simulate([NO_INPUT, NO_INPUT], false);
        break;
    }
    return this.ev;
  }

  /** Edges, buffered presses and double taps. Runs even during hit-stop so presses there are not lost. */
  private readInput(f: Fighter, inp: FighterInput) {
    const now = packInput(inp);
    const prev = unpackInput(f.prev);
    if (f.state === 'clash') {
      // Every fresh press of Light or Heavy is a shove; nothing is kept for afterwards.
      const n = (inp.light && !prev.light ? 1 : 0) + (inp.heavy && !prev.heavy ? 1 : 0);
      if (n && this.s.hitstop <= 0) this.shove(f, n * CLASH.press);
      f.prev = now;
      return;
    }
    if (inp.light && !prev.light) { f.bufL = BUFFER; f.bufIn = now; f.ageL = 0; if (f.ageH <= CHORD_TICKS) f.chord = CHORD_TICKS + 1; }
    if (inp.heavy && !prev.heavy) { f.bufH = BUFFER; f.bufIn = now; f.ageH = 0; if (f.ageL <= CHORD_TICKS) f.chord = CHORD_TICKS + 1; }
    if (inp.block && inp.special && !(prev.block && prev.special)) { if (HELD_STATES.includes(f.state)) f.burstBuf = BUFFER; }
    if (inp.special && !prev.special) { f.bufS = BUFFER; f.bufIn = now; }
    if (inp.x !== 0 && inp.x !== prev.x) {
      if (f.tapX === inp.x && f.tapAge <= TAP_WINDOW && !inp.down && !inp.up) { f.dashDir = inp.x; f.dashBuf = BUFFER; f.tapX = 0; }
      else { f.tapX = inp.x; f.tapAge = 0; }
    }
    if (inp.down && !prev.down && !inp.block && !inp.up) {
      if (f.downAge <= TAP_WINDOW) { f.dodgeBuf = BUFFER; f.dodgeDir = inp.x; f.downAge = 99; }
      else f.downAge = 0;
    }
    if (inp.block && !prev.block && f.y <= 0 && GUARD_STATES.includes(f.state)) {
      if (f.parryCd <= 0) f.parryT = PARRY_WINDOW;
      f.parryCd = PARRY_COOLDOWN; // mashing Block keeps the next window shut
    }
    f.prev = now;
  }

  /** One unfrozen tick. `live` = the fight is on (control and hits); otherwise bodies just settle. */
  private simulate(inputs: [FighterInput, FighterInput], live: boolean) {
    const s = this.s;
    const [f0, f1] = s.fighters;
    const px0 = f0.x, px1 = f1.x;
    if (s.phase === 'finale') {
      const w = s.roundWinner as 0 | 1;
      this.finaleControl(w, inputs[w]);
      this.control((1 - w) as 0 | 1, NO_INPUT, false);
    } else {
      this.reach();
      this.control(0, live ? inputs[0] : NO_INPUT, live);
      this.control(1, live ? inputs[1] : NO_INPUT, live);
    }
    this.physics(0);
    this.physics(1);
    this.separate(px0, px1);
    this.face(f0, f1);
    this.face(f1, f0);
    const hits: [PendingHit | null, PendingHit | null] = [null, null];
    const projHits = this.stepProjectiles(live);
    if (live) {
      hits[0] = this.melee(0);
      hits[1] = this.melee(1);
      this.throws();
      for (const i of [0, 1] as const) { const h = this.hammer(i); if (h) projHits.push(h); }
    }
    if (projHits.length || !this.meet(hits)) {
      // Melee and projectile hits of this tick all land together, so trades happen.
      if (hits[0]) this.applyHit(hits[0]);
      if (hits[1]) this.applyHit(hits[1]);
      for (const h of projHits) this.applyHit(h);
    }
    if (live && s.clashTicks > 0) this.clashTick();
    this.stepProps(live);
    for (const f of s.fighters) {
      if (f.bufL > 0) f.bufL--;
      if (f.bufH > 0) f.bufH--;
      if (f.bufS > 0) f.bufS--;
      if (f.dashBuf > 0) f.dashBuf--;
      if (f.invuln > 0) f.invuln--;
      if (f.tapAge < 99) f.tapAge++;
      if (f.downAge < 99) f.downAge++;
      if (f.dodgeBuf > 0) f.dodgeBuf--;
      if (f.parryT > 0) f.parryT--;
      if (f.parryCd > 0) f.parryCd--;
      if (f.ageL < 99) f.ageL++;
      if (f.ageH < 99) f.ageH++;
      if (f.chord > 0) f.chord--;
      if (f.linkT > 0) f.linkT--;
      if (f.burstBuf > 0) f.burstBuf--;
      if (f.denyT > 0) f.denyT--;
      if (f.recharge[0] > 0) f.recharge[0]--;
      if (f.recharge[1] > 0) f.recharge[1]--;
      f.style = Math.max(0, f.style - STYLE.decay);
      f.calm++;
      f.stateTicks++;
    }
    if (live) for (const k of [0, 1] as const) if (s.ends[k] > 0) s.ends[k]--;
    if (live && !this.options.practice && s.timer > 0) s.timer--;
  }

  // ------------------------------------------------------------------ deciding

  private go(f: Fighter, st: FighterStateName) {
    if (f.state !== st) { f.state = st; f.stateTicks = 0; }
    if (st !== 'attack') f.move = null;
    if (st !== 'dash') f.dashLink = 0;
    if (!REEL_STATES.includes(st)) f.reel = 'none';
    // `stun` only means something while reeling, lying down or held; free states start clear.
    if (st !== 'hit' && st !== 'down' && st !== 'getup' && st !== 'thrown' && st !== 'pulled' && st !== 'stagger' && st !== 'parry') f.stun = 0;
  }

  private control(i: 0 | 1, inp: FighterInput, live: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    if (live && f.burstBuf > 0 && this.tryBurst(i)) return;
    switch (f.state) {
      case 'intro': case 'ko': case 'win': case 'dazed':
        return;
      case 'clash':
        if (!live) this.neutral(i, inp, live);
        return;
      case 'burst':
        f.vx = f.vy = 0;
        if (f.stateTicks === BURST.at) this.shockwave(i);
        if (f.stateTicks >= BURST.ticks) { f.airUsed = 9; this.neutral(i, inp, live); }
        return;
      case 'taunt':
        f.vx = approach0(f.vx, FRICTION * DT);
        if (f.stateTicks < TAUNT.ticks) return;
        if (live) {
          f.meter = Math.min(MAX_METER, f.meter + TAUNT.meter);
          this.flair(f, TAUNT.style);
          this.ev.push({ type: 'taunt', who: i, done: true });
        }
        this.neutral(i, inp, live);
        return;
      case 'grab':
        this.handle(i, inp, live);
        return;
      case 'thrown':
        // Released early (the thrower was hit): fall.
        if (!this.holds(r)) { this.go(f, 'launched'); f.reel = 'body'; f.kdOnLand = 1; f.vy = 2; }
        else if (live && f.bufH > 0 && f.stateTicks <= ESCAPE_TICKS && isThrow(r.move)) this.escape(i);
        return;
      case 'stagger':
        if (f.y <= 0 && --f.stun <= 0) this.neutral(i, inp, live);
        return;
      case 'parry':
        if (--f.stun <= 0) { this.neutral(i, inp, live); return; }
        if (f.stun <= PARRY_TICKS - PARRY_FREE && live) this.tryAttack(i);
        return;
      case 'dodge': {
        const t = f.stateTicks;
        f.vx = this.dodgeSpeed(f);
        if (t >= DODGE_TICKS) this.neutral(i, inp, live);
        return;
      }
      case 'hit':
        if (--f.stun <= 0) this.neutral(i, inp, live);
        return;
      case 'block': case 'crouchBlock':
        if (f.stun > 0) {
          f.stun--;
          // Blockstun: locked in a guard, but may switch between standing and crouching.
          f.state = inp.down ? 'crouchBlock' : 'block';
          return;
        }
        this.neutral(i, inp, live);
        return;
      case 'launched': case 'wallBounce':
        return;
      case 'pulled':
        // The line is gone (she was hit, or it ran out): free again.
        if (!s.projectiles.some((p) => p.latched && p.owner !== i)) {
          if (f.y > 0) { this.go(f, 'launched'); f.kdOnLand = 0; } else this.neutral(i, inp, live);
        }
        return;
      case 'down':
        if (--f.stun <= 0) {
          if (f.health <= 0) { this.go(f, 'ko'); return; }
          this.go(f, 'getup'); f.stun = GETUP_TICKS;
        }
        return;
      case 'getup':
        if (--f.stun <= 0) { this.go(f, 'idle'); f.invuln = 2; }
        return;
      case 'jump':
        if (live && this.tryAttack(i)) return;
        // Heroes that fly hang in the air near the top of the jump while Up is held.
        if (this.info(f).flies && live && inp.up && f.hover > 0 && f.vy <= 1.5 && f.y > 0.8) { this.go(f, 'hover'); this.hoverTick(f, inp); }
        else if (this.info(f).wallKick && live && inp.up) this.wallKick(i, inp);
        return;
      case 'hover':
        if (live && this.tryAttack(i)) return;
        if (!live || f.hover <= 0 || !(inp.up || f.hoverFree > 0)) { this.go(f, 'jump'); f.hoverFree = 0; return; }
        this.hoverTick(f, inp);
        return;
      case 'dash': case 'backdash': {
        const len = f.state === 'dash' ? DASH_TICKS : BACKDASH_TICKS;
        const b = this.body(f);
        const t = f.stateTicks / len;
        const speed = (f.state === 'dash' ? b.dash : b.back) * (1 - t * t);
        f.vx = (f.state === 'dash' ? f.facing : -f.facing) * speed;
        // A forward dash may be cut short by an attack.
        if (f.state === 'dash' && f.stateTicks >= DASH_CANCEL && live && this.tryAttack(i)) return;
        if (f.stateTicks >= len) this.neutral(i, inp, live);
        return;
      }
      case 'attack':
        this.attackTick(i, inp, live);
        return;
      default:
        this.neutral(i, inp, live);
    }
  }

  /** One tick of hanging in the air: no falling, a slow drift. */
  private hoverTick(f: Fighter, inp: FighterInput) {
    f.hover--;
    if (f.hoverFree > 0) f.hoverFree--;
    f.vy = 0;
    const want = inp.x * HOVER_DRIFT;
    f.vx = want + approach0(f.vx - want, 20 * DT);
  }

  /** Up against the edge of the stage in the air: Up and away from it pushes off, once per jump. */
  private wallKick(i: 0 | 1, inp: FighterInput) {
    const f = this.s.fighters[i], side = sign(f.x);
    if (f.hover <= 0 || f.y < WALL_KICK.y || Math.abs(f.x) < STAGE_HALF - WALL_KICK.near || inp.x !== -side || f.vx * side < 0) return;
    f.hover = 0;
    f.stateTicks = 0;
    f.vx = -side * WALL_KICK.vx;
    f.vy = WALL_KICK.vy;
    this.ev.push({ type: 'jump', who: i, x: f.x });
  }

  /** Free on the ground: attack, dash, jump, guard, crouch, walk or stand. */
  private neutral(i: 0 | 1, inp: FighterInput, live: boolean) {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    if (f.taken || f.juggle || f.wbUsed || f.gbUsed) this.recover(f, r);
    f.wbArm = 0;
    f.gbArm = 0;
    f.landing = 0;
    f.kdOnLand = 0;
    if (f.y > 0) { this.go(f, 'jump'); return; }
    if (!live) { this.go(f, 'idle'); f.vx = approach0(f.vx, FRICTION * DT); return; }
    if (this.tryAttack(i)) return;
    // Both hands full: no dashing, no dodging, slower steps.
    const laden = f.holding >= 0;
    if (laden) f.dodgeBuf = f.dashBuf = 0;
    if (f.dodgeBuf > 0) { this.startDodge(i, inp); return; }
    if (f.dashBuf > 0) {
      const fwd = f.dashDir === f.facing;
      f.dashBuf = 0;
      this.go(f, fwd ? 'dash' : 'backdash');
      f.stateTicks = 0;
      if (!fwd) f.invuln = BACKDASH_INVULN;
      this.ev.push({ type: 'dash', who: i, x: f.x });
      return;
    }
    const info = this.info(f);
    if (inp.up) {
      this.go(f, 'jump');
      f.airUsed = f.airStr = 0;
      f.hover = info.id === 'ramjack' ? JET_TICKS : info.flies ? HOVER_TICKS : info.wallKick ? 1 : 0;
      f.hoverFree = 0;
      f.vy = Math.sqrt(2 * G * info.jump);
      f.vx = inp.x * (3.2 + info.walk * 0.6);
      this.ev.push({ type: 'jump', who: i, x: f.x });
      return;
    }
    if (inp.block) { this.go(f, inp.down ? 'crouchBlock' : 'block'); f.vx = approach0(f.vx, FRICTION * DT); return; }
    if (inp.down) { this.go(f, 'crouch'); f.vx = approach0(f.vx, FRICTION * DT); return; }
    if (inp.x !== 0) {
      this.go(f, 'walk');
      f.vx = inp.x * info.walk * WALK * (inp.x === f.facing ? 1 : WALK_BACK) * (laden ? GRAB.walk : 1);
      return;
    }
    this.go(f, 'idle');
    f.vx = approach0(f.vx, FRICTION * DT);
  }

  /** The combo on `f` is over. */
  private recover(f: Fighter, r: Fighter) {
    f.taken = f.juggle = f.wbUsed = f.gbUsed = f.crUsed = f.dcUsed = f.crHeld = 0;
    r.combo = 0;
  }

  /** Quick at first, easing out by the end of the safe ticks; adds up to `dodgeDist`. */
  private dodgeSpeed(f: Fighter) {
    return f.stateTicks < DODGE_SAFE ? f.dodgeDir * f.dodgeDist * (1 - f.stateTicks / DODGE_SAFE) * 120 / (DODGE_SAFE + 1) : 0;
  }

  /** Double-tap Down: slip through attacks, towards the direction held. Close rivals are passed cleanly. */
  private startDodge(i: 0 | 1, inp: FighterInput) {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    f.dodgeBuf = 0;
    f.dodgeDir = f.dodgeDir || inp.x;
    f.dodgeDist = DODGE_DIST;
    const ahead = (r.x - f.x) * f.dodgeDir, body = this.body(f).hw + this.body(r).hw;
    if (f.dodgeDir && ahead > 0 && r.y <= 0) {
      const room = Math.abs(r.x + f.dodgeDir * body) <= STAGE_HALF;
      if (ahead <= DODGE_PAST && room) f.dodgeDist = Math.max(DODGE_DIST, ahead + body + 0.05);
      else f.dodgeDist = Math.min(DODGE_DIST, Math.max(0, ahead - body));
    }
    this.go(f, 'dodge');
    f.stateTicks = 0;
    f.vx = this.dodgeSpeed(f);
    this.ev.push({ type: 'dodge', who: i, x: f.x });
  }

  /** Fighter i breaks out of the grab: nobody is hurt and both are pushed apart, hands up. */
  private escape(i: 0 | 1) {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    f.bufH = 0;
    f.y = 0;
    const dir = sign(f.x - r.x) || -f.facing;
    for (const [who, d] of [[f, dir], [r, -dir]] as const) {
      this.go(who, 'block');
      who.stateTicks = 0;
      who.stun = ESCAPE_STUN;
      who.vx = d * ESCAPE_PUSH;
      who.vy = 0;
    }
    this.s.hitstop = Math.max(this.s.hitstop, 6);
    this.ev.push({ type: 'throwEscape', who: i, x: (f.x + r.x) / 2, y: 1.2 });
  }

  /** Which move a buffered press asks for (null = none or not available). */
  private wanted(i: 0 | 1, cancelling = false): MoveSlot | null {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    const d = unpackInput(f.bufIn);
    if (f.y > 0) {
      // One attack per jump; heroes that fly get two. An air string counts as one.
      if (!cancelling && f.airUsed >= (this.info(f).flies ? 2 : 1)) return null;
      if (f.bufS > 0 && MOVE_DATA[this.id(f)].special1.air) return 'special1';
      if (f.bufH > 0) return 'airHeavy';
      return f.bufL > 0 && !(cancelling && f.airStr >= AIR_LIGHTS) ? 'airLight' : null;
    }
    if (f.bufS > 0) {
      if (d.down && f.meter >= MAX_METER) return 'crownArt';
      return d.x !== 0 ? 'special2' : 'special1';
    }
    if (cancelling) {
      // Inside a string the direction held does not matter, only the button.
      if (f.bufH > 0) return f.move === 'heavy' ? 'heavy2' : d.down ? 'crouchHeavy' : 'heavy';
      return f.bufL > 0 && f.move ? NEXT_LIGHT[f.move] ?? null : null;
    }
    // A dash out of a light goes on with the string from the start.
    if (f.state === 'dash' && f.dashLink && f.bufL > 0 && f.bufH <= 0) return 'light';
    if (f.state === 'dash' && (f.bufH > 0 || f.bufL > 0)) return 'dashAttack';
    if (f.linkT > 0 && !d.down && r.y <= 0) {
      const last = MOVE_SLOTS[f.linkSlot - 1];
      if (f.bufH > 0 && last === 'heavy') return 'heavy2';
      const next = f.bufH > 0 ? undefined : NEXT_LIGHT[last];
      if (f.bufL > 0 && next) return next;
    }
    const toward = d.x === f.facing, away = d.x === -f.facing;
    if (f.bufH > 0) {
      if (d.down) return 'crouchHeavy';
      const close = Math.abs(r.x - f.x) <= this.body(f).hw + this.body(r).hw + 0.45 && r.y <= 0;
      if (close && (toward || away)) return toward ? 'throw' : 'backThrow';
      return toward ? 'forwardHeavy' : 'heavy';
    }
    if (f.bufL > 0) return d.down ? 'crouchLight' : toward ? 'forwardLight' : 'light';
    return null;
  }

  /** A special that throws one of the single projectiles waits until the last one is gone. */
  private projectileBusy(i: 0 | 1, slot: MoveSlot) {
    const m = MOVE_DATA[this.id(this.s.fighters[i])][slot];
    if (!m.proj) return false;
    const kind = m.proj[0].kind;
    // One storm at a time, and while it is up the sky answers to nothing else.
    if (kind === 'storm' || kind === 'bolt') { if (this.s.projectiles.some((p) => p.owner === i && p.kind === 'storm')) return true; }
    if (slot === 'crownArt') return false;
    return this.s.projectiles.some((p) => p.owner === i && p.kind === kind);
  }

  /** A special asked for before it has recharged: say so (not too often) and forget the press. */
  private deny(i: 0 | 1) {
    const f = this.s.fighters[i];
    if (f.bufS <= 0) return;
    const d = unpackInput(f.bufIn);
    if (f.y > 0 ? !MOVE_DATA[this.id(f)].special1.air : d.down && f.meter >= MAX_METER) return;
    const k = f.y <= 0 && d.x !== 0 ? 1 : 0;
    if (f.recharge[k] <= 0) return;
    f.bufS = 0;
    if (f.denyT > 0) return;
    f.denyT = DENY_EVERY;
    this.ev.push({ type: 'notReady', who: i, slot: k ? 'special2' : 'special1' });
  }

  private tryAttack(i: 0 | 1): boolean {
    const f = this.s.fighters[i];
    if (f.holding >= 0) return this.tryThrowProp(i);
    this.deny(i);
    if (f.chord > 0 && this.tryBoth(i)) return true;
    const slot = this.wanted(i);
    if (!slot) return false;
    f.bufL = f.bufH = f.bufS = 0;
    if (this.projectileBusy(i, slot)) return false;
    this.startMove(i, slot);
    this.moveEffects(i, true);
    return true;
  }

  private startMove(i: 0 | 1, slot: MoveSlot) {
    const s = this.s;
    const f = s.fighters[i];
    const m = MOVE_DATA[this.id(f)][slot];
    f.state = 'attack';
    f.move = slot;
    f.reel = 'none';
    f.stateTicks = 0;
    f.hitMask = 0;
    f.contact = 0;
    f.armor = m.armor ?? 0;
    f.aimX = s.fighters[1 - i].x;
    f.linkT = f.dashLink = 0;
    if (f.y > 0) f.airUsed++;
    if (slot === 'airLight') f.airStr++;
    f.bufL = f.bufH = f.bufS = 0;
    if (f.y <= 0) f.vx = 0;
    this.ev.push({ type: 'swing', by: i, slot });
    if (isSpecial(slot)) {
      this.ev.push({ type: 'special', by: i, slot: slot as 'special1' | 'special2' });
      f.recharge[slot === 'special1' ? 0 : 1] = Math.ceil((m.def.recharge ?? 0) * (this.options.practice ? PRACTICE.recharge : 1));
      f.spCount = f.spLast === keyOf(slot) ? f.spCount + 1 : 1;
      f.spLast = keyOf(slot);
    } else f.spLast = f.spCount = 0;
    if (slot === 'crownArt') {
      f.meter = 0;
      f.crScale = Math.max(CROWN_SCALE, scaleFor(s.fighters[1 - i].taken));
      this.ev.push({ type: 'crownArt', by: i });
      s.hitstop = Math.max(s.hitstop, CROWN_FREEZE);
    }
  }

  /** One tick of a move in progress: cancels, movement, teleport, projectiles, and its end. */
  private attackTick(i: 0 | 1, inp: FighterInput, live: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    const m = this.data(f)!;
    const t = f.stateTicks;
    const S = m.def.startup, A = m.def.active;
    if (live && t <= CHORD_TICKS && f.chord > 0 && !f.contact && OPENERS.includes(f.move) && this.tryBoth(i)) return;
    if (t >= moveLength(m) || (m.throw && !(f.hitMask & 1) && t >= S + A + m.throw.whiff) || (m.chain && (!live || (!(f.hitMask & 1) && t >= S + m.chain.whiff)))) {
      f.move = null;
      if (f.y <= 0) { this.neutral(i, inp, live); return; }
      f.airUsed = Math.max(1, f.airUsed);
      if (m.endHover && live) { this.go(f, 'hover'); f.airUsed = 1; f.hover = m.endHover; f.hoverFree = m.endHover; f.vx = 0; this.hoverTick(f, inp); }
      else this.go(f, 'jump');
      return;
    }
    // A stance nobody struck is given up; a feint gives way to whatever comes next.
    if (m.answer && t >= m.answer.end && !(f.hitMask & ANSWERED)) { f.move = null; this.neutral(i, inp, live); return; }
    if (m.feint && live && f.y <= 0) {
      if (t >= m.feint.from && (f.bufL > 0 || f.bufH > 0 || f.bufS > 0 || f.dashBuf > 0 || f.dodgeBuf > 0 || inp.up)) { f.move = null; this.neutral(i, inp, live); return; }
      if (t === S + A) { this.gain(f, m.feint.meter); this.flair(f, m.feint.style); }
    }
    // Go on to the next strike of a string, or cancel a move that touched the rival into a stronger one.
    if (live) {
      this.deny(i);
      // A launcher that hit: Up follows them into the air. A light that hit: a dash cuts it short, once per combo.
      if (f.contact === 2 && t > S && f.y <= 0) {
        if (m.launch && !isSpecial(f.move!) && inp.up && r.state === 'launched') { this.chase(i); return; }
        if (f.dashBuf > 0 && f.dashDir === f.facing && !r.dcUsed && DASHABLE.includes(f.move) && r.taken > 0) {
          f.dashBuf = 0;
          r.dcUsed = 1;
          this.go(f, 'dash');
          f.dashLink = 1;
          f.vx = f.facing * this.body(f).dash;
          this.ev.push({ type: 'dash', who: i, x: f.x });
          return;
        }
      }
      const next = this.wanted(i, true);
      if (next && (next !== f.move || next === 'airLight') && this.canCancel(f, m, next) && !this.projectileBusy(i, next)) {
        const n = m.hits.length;
        // A move of several hits lands them all first.
        const touched = f.contact && t > S + (n > 1 ? Math.ceil(((n - 1) * A) / n) : 0);
        if (touched ? isString(next) || t < S + A + CANCEL_GRACE : isString(next) && !f.contact && t >= S + A + Math.ceil(m.def.recovery * WHIFF_LINK)) {
          this.startMove(i, next);
          this.attackTick(i, inp, live);
          return;
        }
      }
    }
    // Throw: hold the rival (see `carry`), knee them, then let go.
    if (m.throw && f.hitMask & 1 && r.state === 'thrown') {
      for (const e of m.throw.early) if (e.at === t) this.throwHit(i, e.dmg, false);
      if (t === m.throw.release) this.release(i, m);
    }
    if (m.chain && f.hitMask & 1 && r.state === 'thrown') this.slam(i, m);
    this.moveEffects(i, live);
  }

  /** Has this fighter got hold of the rival? */
  private holds(f: Fighter) { return f.state === 'attack' && !!(f.hitMask & 1) && (isThrow(f.move) || !!this.data(f)?.chain); }

  /** A rival on the chain: brought down on this tick, or not. The last one lets them go. */
  private slam(i: 0 | 1, m: MoveData) {
    const s = this.s, c = m.chain!;
    const f = s.fighters[i], r = s.fighters[1 - i];
    const k = c.slams.findIndex((q) => q.at === f.stateTicks), more = !!(f.hitMask & EXTRA);
    if (k < 0 || (c.slams[k].extra && !more)) return;
    const q = c.slams[k], last = k === c.slams.length - 1;
    this.carry(f, r, m);
    const dmg = Math.min(Math.round((more ? q.low : q.dmg) * f.crScale), last ? Infinity : Math.max(0, Math.ceil(r.health) - 1));
    this.hurt(r, dmg);
    this.gain(r, dmg * GAIN.taken);
    r.taken++;
    r.crHeld = 1;
    f.combo = r.taken;
    if (!k) this.landed(f, keyOf(f.move!));
    s.hitstop = Math.max(s.hitstop, q.stop);
    this.ev.push({ type: 'hit', by: i, x: r.x, y: r.y + 0.5, damage: dmg, heavy: true, blocked: false, projectile: false });
    this.ev.push({ type: 'groundBounce', who: (1 - i) as 0 | 1, x: r.x, y: 0 });
    if (last) {
      this.go(r, 'launched');
      r.stateTicks = 0;
      r.reel = 'body';
      r.kdOnLand = 1;
      r.gbUsed = 1;
      r.juggle = JUGGLE_MAX;
      r.y = 0.01;
      r.vx = (sign(r.x - f.x) || f.facing) * c.out.vx * this.body(r).weight;
      r.vy = c.out.vy * this.body(r).lift;
    } else if (c.slams[k + 1].extra && !more) f.stateTicks = c.slams[k + 1].at; // straight on to the one after it
  }

  /** Damage done inside a throw. Only the release can finish a rival. */
  private throwHit(i: 0 | 1, raw: number, last: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    const dmg = Math.min(this.scaled(r, raw), last ? Infinity : Math.max(0, Math.ceil(r.health) - 1));
    this.hurt(r, dmg);
    this.gain(f, dmg * GAIN.dealt + (last ? GAIN.hit : 0));
    this.gain(r, dmg * GAIN.taken);
    if (last) this.landed(f, keyOf(f.move!));
    this.ev.push({ type: 'hit', by: i, x: (f.x + r.x) / 2, y: r.y + 1, damage: dmg, heavy: last, blocked: false, projectile: false });
    s.hitstop = Math.max(s.hitstop, last ? 12 : 7);
  }

  /** The end of a throw: the rival is driven into the floor or flung away. */
  private release(i: 0 | 1, m: MoveData) {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    const t = m.throw!;
    this.carry(f, r, m);
    this.throwHit(i, t.early.reduce((n, e) => n - e.dmg, m.hits[0]), true);
    const away = sign(r.x - f.x) || f.facing;
    if (t.style === 'spin') f.facing = away as 1 | -1;
    r.taken++;
    f.combo = r.taken;
    this.go(r, 'launched');
    r.reel = m.reel;
    r.kdOnLand = 1;
    r.vx = away * t.out.vx * this.body(r).weight;
    r.vy = t.out.vy * this.body(r).lift;
    r.y = Math.max(r.y, 0.01);
    if (t.floor) {
      r.gbUsed = 1;
      this.ev.push({ type: 'groundBounce', who: (1 - i) as 0 | 1, x: r.x, y: 0 });
    } else r.wbArm = 1;
  }

  /** Put a held rival where the throw has them on this tick. At the edge of the stage the thrower gives way instead. */
  private carry(f: Fighter, r: Fighter, m: MoveData) {
    const S = m.def.startup;
    if (m.chain) {
      const q = chainPose(m.chain, f.stateTicks, S, f.aimX), x = f.x + f.facing * q.dx;
      r.x = clampX(x);
      f.x = clampX(f.x + r.x - x);
      r.y = q.y;
      r.vx = r.vy = 0;
      return;
    }
    const t = m.throw!;
    const p = Math.min(1, Math.max(0, (f.stateTicks - S) / (t.release - S)));
    if (t.swap && turns(t.style) && p >= TURN_AT && !(f.hitMask & 4)) { f.hitMask |= 4; f.facing = -f.facing as 1 | -1; }
    const pose = throwPose(t, p, this.body(f).hw + this.body(r).hw + 0.1, this.body(f).h, S);
    let x = f.x + f.facing * pose.dx;
    // They are gathered in over the first few ticks from wherever the grab caught them.
    if (f.stateTicks - S <= ESCAPE_TICKS) x = r.x + (x - r.x) * 0.35;
    r.x = clampX(x);
    f.x = clampX(f.x + r.x - x);
    r.y = pose.y;
    r.vx = r.vy = 0;
  }

  /** Come out on the far side of the rival, facing them. */
  private stepBehind(f: Fighter, r: Fighter) {
    const b = this.body(f).hw + this.body(r).hw + 0.25;
    const dir = sign(r.x - f.x) || f.facing;
    let nx = r.x + dir * b;
    if (Math.abs(nx) > STAGE_HALF) nx = r.x - dir * b; // no room behind: come out in front
    f.x = clampX(nx);
    f.facing = (sign(r.x - f.x) || f.facing) as 1 | -1;
  }

  /** What the move does to its owner on this tick: teleport, pushes, driving forward, projectiles. */
  private moveEffects(i: 0 | 1, live: boolean) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    const m = this.data(f)!;
    const t = f.stateTicks;
    if (m.teleport !== undefined && t === m.teleport) {
      this.stepBehind(f, r);
    }
    if (m.vault && t >= m.vault.from && t <= m.vault.to && !(f.hitMask & 128)) {
      // Over the rival in one even move, landing just past them; then round to face them.
      const gap = this.body(f).hw + this.body(r).hw + 0.2;
      const goal = r.x + f.facing * gap;
      const ahead = (r.x - f.x) * f.facing;
      if (t === m.vault.from && (ahead < 0 || ahead > m.vault.max || Math.abs(goal) > STAGE_HALF)) f.hitMask |= 128; // too far, or no room: a step instead
      else if (t < m.vault.to) f.vx = (goal - f.x) / (m.vault.to - t) / DT;
      else { f.facing = (sign(r.x - f.x) || f.facing) as 1 | -1; f.vx = 0; }
    }
    const vaulting = this.vaulting(f);
    if (m.blinks && f.contact && r.state === 'hit' && m.blinks.includes(t)) this.stepBehind(f, r);
    if (m.impulses) for (const im of m.impulses) if (im.at === t) {
      if (im.vx !== undefined) f.vx = f.facing * im.vx;
      if (im.vy !== undefined) { f.vy = im.vy; if (im.vy > 0 && f.y <= 0) f.y = 0.001; }
    }
    if (m.drive && !vaulting && t >= m.drive.from && t < m.drive.to) f.vx = f.facing * m.drive.vx;
    else if (f.y <= 0 && !vaulting && !(m.impulses && m.impulses.some((im) => im.at === t))) f.vx = approach0(f.vx, FRICTION * DT);
    if (m.lift && t >= m.lift.from && t < m.lift.to) { f.vy = m.lift.vy; if (f.y <= 0) f.y = 0.001; }
    if (m.leap && t === m.leap.at) {
      // A longer flight goes further past them, so that she is still up there when she crosses their head.
      const ahead = (r.x - f.x) * f.facing, over = m.leap.over ? m.leap.over + 0.15 * Math.max(0, ahead) : 0;
      const room = over > 0 && Math.abs(r.x + f.facing * over) <= STAGE_HALF;
      f.vx = f.facing * Math.max(1.2, Math.min(m.leap.max, (ahead - (room ? -over : m.leap.gap)) / (m.leap.air * DT)));
    }
    if (m.leap?.over && t > m.leap.at && f.y > 0) f.facing = (sign(r.x - f.x) || f.facing) as 1 | -1;
    if (m.passes) this.swingThrough(f, r, m, live);
    if (m.hang && t >= m.hang.from && t < m.hang.to && f.y > 0) { f.vx = 0; f.vy = 0; }
    if (m.follow && f.contact && reeling(r)) {
      // Rise with the rival, cutting all the way.
      const gap = this.body(f).hw + this.body(r).hw + 0.15;
      f.vx = Math.max(-8, Math.min(8, (r.x - f.facing * gap - f.x) * 10));
      f.vy = Math.max(-8, Math.min(8, (Math.max(0.05, r.y - 0.15) - f.y) * 10));
      if (f.y <= 0) f.y = 0.001;
    }
    if (m.proj && live) for (const v of m.proj) {
      const k = t - v.at;
      if (k < 0) continue;
      const n = v.every > 0 ? k / v.every : k;
      if (Number.isInteger(n) && n < v.count) this.spawn(i, v.kind, n, f.move === 'crownArt', v.cut);
    }
  }

  /** Cat's Cradle: over to one side of the held rival, then to and fro through them. Nothing caught, or nothing left to hit: down again. */
  private swingThrough(f: Fighter, r: Fighter, m: MoveData, live: boolean) {
    const P = m.passes!, t = f.stateTicks, to = P.from + P.every * P.count, k = Math.floor((t - P.from) / P.every);
    if (t < P.from - P.lead || t >= to) return;
    const start = t === P.from - P.lead || (t >= P.from && (t - P.from) % P.every === 0);
    if (start && (!(f.hitMask & CRADLED) || !live || (r.state !== 'pulled' && r.state !== 'hit' && !reeling(r)))) { f.hitMask &= ~CRADLED; f.stateTicks = to; return; }
    if (start && k > 0) f.facing = -f.facing as 1 | -1;
    let along = -1, left = P.from - t;
    if (k >= 0) { const u = (t - P.from - k * P.every + 1) / P.every; along = u * u * (3 - 2 * u) * 2 - 1; left = 1; }
    // Straight to where the line has her on the next tick; high at both ends, low through the middle.
    f.vx = (clampX(r.x + f.facing * P.half * along) - f.x) / left / DT;
    f.vy = (0.12 + P.high * along * along - f.y) / left / DT;
    if (f.y <= 0) f.y = 0.001;
  }

  /** Swinging through a rival, or over them: bodies do not touch. */
  private passing(f: Fighter) {
    const m = this.data(f);
    if (!m) return false;
    if (m.passes) return !!(f.hitMask & CRADLED) && f.stateTicks < m.def.startup + m.def.active;
    return !!m.leap?.over && f.stateTicks >= m.leap.at && f.y > 1;
  }

  /** Passing over the rival (Tessel's handspring), or through them (Raze's rift). */
  private vaulting(f: Fighter) {
    const v = this.data(f)?.vault;
    return !!v && f.stateTicks >= v.from && f.stateTicks < v.to && !(f.hitMask & 128);
  }

  /** Is this fighter held up by a hover or by its move this tick (no gravity)? */
  private weightless(f: Fighter) {
    if (f.state === 'hover' || f.state === 'burst') return true;
    const m = this.data(f);
    if (!m) return false;
    const t = f.stateTicks;
    if (m.lift && t >= m.lift.from && t < m.lift.to) return true;
    if (m.hang && t >= m.hang.from && t < m.hang.to) return true;
    if (m.zip && f.hitMask & ZIPPING) return true;
    if (m.passes && f.hitMask & CRADLED && t < m.def.startup + m.def.active) return true;
    return !!m.follow && !!f.contact && reeling(this.s.fighters[f === this.s.fighters[0] ? 1 : 0]);
  }

  private canCancel(f: Fighter, m: MoveData, next: MoveSlot) {
    if (isString(next)) return !!(m.cancel & C_STRING);
    if (next === 'heavy' || next === 'crouchHeavy') return !!(m.cancel & C_HEAVY);
    if (next === 'airLight') return !!(m.cancel & C_AIRLIGHT);
    if (isSpecial(next)) return !!(m.cancel & C_SPECIAL) && (f.contact === 2 || (f.move !== 'light3' && f.move !== 'heavy2'));
    if (next === 'crownArt') return !!(m.cancel & C_CROWN);
    if (next === 'airHeavy') return !!(m.cancel & C_AIRHEAVY);
    return false;
  }

  // ------------------------------------------------------------------ style, meter, health

  private hurt(f: Fighter, dmg: number) {
    f.health = Math.max(this.options.practice ? 1 : 0, f.health - dmg);
    f.calm = 0;
  }

  /** Meter earned; a varied fighter earns up to half as much again. */
  private gain(f: Fighter, v: number) {
    f.meter = Math.min(MAX_METER, f.meter + v * (1 + f.style / 200) * (this.options.boost?.[this.s.fighters.indexOf(f)]?.meter ?? 1));
  }

  private flair(f: Fighter, v: number) {
    f.style = Math.max(0, Math.min(100, f.style + v));
  }

  /** A move of f's landed cleanly: new ones look good, the same one again does not. */
  private landed(f: Fighter, key: number) {
    if (key === PROP_KEY) this.flair(f, STYLE.prop);
    else if (f.h1 === key) this.flair(f, STYLE.again);
    else if (f.h2 !== key && f.h3 !== key && f.h4 !== key) this.flair(f, STYLE.fresh);
    f.h4 = f.h3; f.h3 = f.h2; f.h2 = f.h1; f.h1 = key;
  }

  // ------------------------------------------------------------------ combo helpers

  /** Remember a string strike that touched the rival, so the next one can follow a late press. */
  private link(a: Fighter, h: PendingHit) {
    if (h.projectile || !a.move || a.state !== 'attack' || !(NEXT_LIGHT[a.move] || a.move === 'heavy')) return;
    a.linkSlot = h.key;
    a.linkT = moveLength(this.data(a)!) - a.stateTicks + LINK_TICKS;
  }

  /** Jump after a rival who has just been launched, so as to meet them on the way up. */
  private chase(i: 0 | 1) {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    const dir = sign(r.x - f.x) || f.facing;
    const gap = this.body(f).hw + this.body(r).hw + 0.25;
    const ry = r.y + r.vy * CHASE - 0.5 * G_LAUNCHED * this.body(r).fall * CHASE * CHASE;
    this.go(f, 'jump');
    f.stateTicks = 0;
    f.airUsed = f.airStr = f.hover = f.hoverFree = 0;
    f.bufL = f.bufH = f.bufS = 0;
    f.vy = Math.max(8, Math.min(15, (ry - 0.3) / CHASE + 0.5 * G * CHASE));
    f.vx = Math.max(-7, Math.min(7, (r.x + r.vx * CHASE - dir * gap - f.x) / CHASE));
    this.ev.push({ type: 'jump', who: i, x: f.x });
  }

  // ------------------------------------------------------------------ burst, taunt, clash

  /** Block and Special together while being hit: out of it with a shockwave. */
  private tryBurst(i: 0 | 1): boolean {
    const s = this.s;
    const f = s.fighters[i], r = s.fighters[1 - i];
    if (!HELD_STATES.includes(f.state) || f.burstUsed || f.meter < BURST.meter || f.health <= 0) return false;
    if (f.crHeld || r.move === 'crownArt' || s.projectiles.some((p) => p.crown && p.owner !== i)) return false;
    f.meter -= BURST.meter;
    f.burstUsed = 1;
    f.bufL = f.bufH = f.bufS = f.burstBuf = f.dashBuf = f.dodgeBuf = f.chord = 0;
    this.recover(f, r);
    f.wbArm = f.gbArm = f.kdOnLand = 0;
    this.go(f, 'burst');
    f.stateTicks = 0;
    f.vx = f.vy = 0;
    this.ev.push({ type: 'burst', who: i, x: f.x, y: f.y + 1 });
    return true;
  }

  private shockwave(i: 0 | 1) {
    const f = this.s.fighters[i], r = this.s.fighters[1 - i];
    if (Math.abs(r.x - f.x) > BURST.radius || Math.abs(r.y - f.y) > BURST.radius || !this.hittable(r)) return;
    this.go(r, 'launched');
    r.stateTicks = 0;
    r.reel = 'body';
    r.y = Math.max(r.y, 0.01);
    r.vx = (sign(r.x - f.x) || f.facing) * BURST.vx;
    r.vy = BURST.vy;
    r.kdOnLand = 0;
    r.wbArm = r.gbArm = 0;
    r.juggle = JUGGLE_MAX; // sent away, not set up
  }

  /** Light and Heavy together: pick up what lies at hand, or else show off. Never in the middle of a combo. */
  private tryBoth(i: 0 | 1): boolean {
    const s = this.s;
    const f = s.fighters[i], r = s.fighters[1 - i];
    if (f.y > 0 || f.holding >= 0 || HELD_STATES.includes(r.state) || r.state === 'stagger') return false;
    let best: Prop | null = null;
    for (const p of s.props) {
      if (p.kind !== 'throwable' || p.state !== 'idle' || p.y > 0 || Math.abs(p.x - f.x) > GRAB.range) continue;
      if (!best || Math.abs(p.x - f.x) < Math.abs(best.x - f.x)) best = p;
    }
    if (!best && f.state === 'dash') return false;
    f.bufL = f.bufH = f.bufS = f.chord = f.linkT = 0;
    f.vx = 0;
    this.go(f, best ? 'grab' : 'taunt');
    f.stateTicks = 0;
    if (best) { f.handling = 1; f.reaching = best.id; } else this.ev.push({ type: 'taunt', who: i, done: false });
    return true;
  }

  /** Would this fighter's heavy strike reach the rival within the next couple of ticks? */
  private aboutToHit(f: Fighter, r: Fighter) {
    const m = this.data(f)!;
    const t = f.stateTicks;
    if (f.contact || t >= m.def.startup + m.def.active || m.def.startup - t > CLASH.within) return false;
    const ahead = (r.x - f.x) * f.facing;
    return ahead > 0 && ahead - this.body(r).hw <= m.box.reach + CLASH.slack;
  }

  /** Two heavy blows about to land on each other lock instead. True if they did (this tick's strikes are off). */
  private meet(hits: [PendingHit | null, PendingHit | null]): boolean {
    const s = this.s;
    const [a, b] = s.fighters;
    if (!hits[0] && !hits[1]) return false;
    for (const f of s.fighters) if (f.state !== 'attack' || !CLASHES.includes(f.move) || f.y > 0 || f.taken) return false;
    if (!(hits[0] || this.aboutToHit(a, b)) || !(hits[1] || this.aboutToHit(b, a))) return false;
    const dir = sign(b.x - a.x) || a.facing;
    const half = (this.body(a).hw + this.body(b).hw + CLASH.gap) / 2;
    const mid = Math.max(half - STAGE_HALF, Math.min(STAGE_HALF - half, (a.x + b.x) / 2));
    for (const [f, side] of [[a, -dir], [b, dir]] as const) {
      this.go(f, 'clash');
      f.stateTicks = 0;
      f.x = mid + side * half;
      f.facing = -side as 1 | -1;
      f.vx = f.vy = 0;
      f.bufL = f.bufH = f.bufS = f.dashBuf = f.dodgeBuf = f.chord = f.linkT = 0;
    }
    s.clash = 0;
    s.clashTicks = CLASH.ticks;
    s.hitstop = Math.max(s.hitstop, CLASH.stop);
    this.ev.push({ type: 'clash', x: mid, y: 1.3 });
    return true;
  }

  /** One push in a clash; the pair gives ground with it. */
  private shove(f: Fighter, v: number) {
    const s = this.s;
    const [a, b] = s.fighters;
    s.clash = Math.max(-1, Math.min(1, s.clash + (f === a ? v : -v)));
    const d = f.facing * CLASH.drift * v / CLASH.press;
    if (Math.abs(a.x + d) <= STAGE_HALF && Math.abs(b.x + d) <= STAGE_HALF) { a.x += d; b.x += d; }
  }

  private clashTick() {
    const s = this.s;
    s.clashTicks--;
    if (Math.abs(s.clash) < 1 && s.clashTicks > 0) return;
    const [a, b] = s.fighters;
    const winner = s.clash > 0 ? 0 : s.clash < 0 ? 1 : 2;
    s.clash = s.clashTicks = 0;
    const x = (a.x + b.x) / 2;
    for (const f of s.fighters) { this.go(f, 'idle'); f.stateTicks = 0; }
    if (winner === 2) {
      for (const f of s.fighters) { this.go(f, 'block'); f.stun = CLASH.partStun; f.vx = -f.facing * CLASH.part; }
    } else {
      const w = s.fighters[winner], l = s.fighters[1 - winner];
      const dir = w.facing;
      if (STAGE_HALF - l.x * dir < CLASH.wall) {
        // The wall is right behind them.
        this.go(l, 'launched');
        l.reel = 'body';
        l.y = 0.01;
        l.vx = dir * CLASH.wallVx;
        l.vy = 5;
        l.kdOnLand = 1;
        l.wbArm = 1;
      } else this.stagger(l, CLASH.stagger, 'body', dir * CLASH.vx);
      this.gain(w, CLASH.meter);
      this.flair(w, CLASH.style);
    }
    s.hitstop = Math.max(s.hitstop, 8);
    this.ev.push({ type: 'clashEnd', winner, x, y: 1.3 });
  }

  // ------------------------------------------------------------------ stage objects

  /** Two hands on the same thing in the same tick: the seeded generator decides whose it is. */
  private reach() {
    const [a, b] = this.s.fighters;
    for (const f of [a, b]) if (f.state !== 'grab' || f.handling !== 1 || f.stateTicks !== GRAB.at) return;
    if (a.reaching === b.reaching) (this.random() < 0.5 ? a : b).reaching = -1;
  }

  /** The 'grab' state: bending down for a prop, or throwing the one in hand. */
  private handle(i: 0 | 1, inp: FighterInput, live: boolean) {
    const s = this.s;
    const f = s.fighters[i], r = s.fighters[1 - i];
    f.vx = approach0(f.vx, FRICTION * DT);
    if (f.stateTicks >= (f.handling === 1 ? GRAB.pickup : GRAB.throwing)) { f.handling = 0; this.neutral(i, inp, live); return; }
    if (f.stateTicks !== GRAB.at || !live) return;
    const p = s.props.find((q) => q.id === (f.handling === 1 ? f.reaching : f.holding));
    if (!p) return;
    if (f.handling === 1) {
      if (p.state !== 'idle' || Math.abs(p.x - f.x) > GRAB.range + 0.3) return;
      p.state = 'held';
      p.ticks = 0;
      p.owner = i;
      f.holding = p.id;
      this.carryProp(p, f);
      this.ev.push({ type: 'propGrab', who: i, id: p.id });
      return;
    }
    f.holding = -1;
    p.state = 'flying';
    p.ticks = 0;
    p.lob = f.handling === 3 ? 1 : 0;
    p.x = clampX(f.x + f.facing * 0.6);
    if (p.lob) {
      const T = THROW_LOB.air * DT;
      p.vx = Math.max(-12, Math.min(12, (r.x - p.x) / T));
      p.vy = (0.6 - p.y) / T + 0.5 * THROW_LOB.gravity * T;
    } else {
      p.y = f.y + THROW_FAST.y;
      p.vx = f.facing * THROW_FAST.vx;
      p.vy = 0;
    }
    this.ev.push({ type: 'propThrow', who: i, id: p.id });
  }

  private tryThrowProp(i: 0 | 1): boolean {
    const f = this.s.fighters[i];
    f.bufS = 0;
    if (f.y > 0 || (f.bufL <= 0 && f.bufH <= 0)) return false;
    f.handling = f.bufH > 0 ? 3 : 2;
    f.bufL = f.bufH = f.chord = 0;
    f.vx = 0;
    this.go(f, 'grab');
    f.stateTicks = 0;
    return true;
  }

  /** A held prop rides above the head. */
  private carryProp(p: Prop, f: Fighter) {
    p.x = f.x + f.facing * 0.1;
    p.y = f.y + this.height(f) + 0.1;
    p.vx = p.vy = 0;
  }

  private overlaps(p: Prop, r: Fighter) {
    const [y0, y1] = hurtSpan(r);
    return Math.abs(p.x - r.x) < PROP_W + this.body(r).hw && p.y < y1 && y0 < p.y + PROP_H;
  }

  /** A hit by a stage object on fighter i. */
  private propHit(p: Prop, i: 0 | 1, o: { dmg: number; stop: number; blockstun: number; chip: number; push?: number; hitstun?: number; launch?: number; blow?: { vx: number; vy: number } }): PendingHit {
    const f = this.s.fighters[i];
    const by = (1 - i) as 0 | 1;
    return {
      by, dmg: o.dmg, level: 'mid', hitstun: o.hitstun ?? 20, blockstun: o.blockstun, push: o.push ?? 4,
      dir: p.kind === 'throwable' ? sign(p.vx) || -f.facing : sign(f.x - p.x) || -f.facing,
      launch: o.launch ?? 0, blow: o.blow ?? null, slam: false, latch: false, knockdown: false, float: 0, stop: o.stop, heavy: true, chip: o.chip,
      projectile: true, noJuggleLimit: false, crown: false, parryable: p.kind === 'throwable', guardBreak: false, crumple: 0, floorBounce: false,
      reel: o.launch ? 'lift' : 'body', spins: false, key: p.owner === by ? PROP_KEY : 0, fresh: true,
      x: Math.max(f.x - this.body(f).hw, Math.min(f.x + this.body(f).hw, p.x)), y: f.y + 1,
    };
  }

  private setProp(p: Prop, state: StageProp['state']) {
    p.state = state;
    p.ticks = 0;
    if (state !== 'flying') p.vx = p.vy = 0;
    if (state === 'broken') p.y = Math.max(0, p.y);
    if (state === 'broken' || state === 'idle') p.owner = -1;
  }

  /** Everything the stage objects do this tick; `live` = they can hurt. */
  private stepProps(live: boolean) {
    for (const p of this.s.props) {
      p.ticks++;
      if (p.since < 99) p.since++;
      if (p.state === 'broken') {
        if (!live || p.ticks < PROP_RETURN || !(p.returns > 0 || this.options.practice)) continue;
        p.returns--;
        this.setProp(p, 'idle');
        p.x = p.home;
        p.y = 0;
        p.lob = 0;
      } else if (p.kind === 'hazard') this.hazardTick(p, live);
      else if (p.kind === 'throwable') this.throwableTick(p, live);
      else this.explosiveTick(p, live);
    }
  }

  private hazardTick(p: Prop, live: boolean) {
    const s = this.s;
    switch (p.state) {
      case 'idle': {
        const left = s.timer / Math.max(1, Math.round(this.options.roundSeconds * 60));
        if (!live || p.ticks < HAZARD.late + (HAZARD.gap - HAZARD.late) * left) return;
        this.setProp(p, 'warning');
        this.ev.push({ type: 'hazard', id: p.id, x: p.x, stage: 'warning' });
        return;
      }
      case 'warning':
        if (p.ticks < HAZARD.warning) return;
        this.setProp(p, 'active');
        p.mask = 0;
        this.ev.push({ type: 'hazard', id: p.id, x: p.x, stage: 'active' });
        return;
      case 'active':
        if (p.ticks >= HAZARD.active) { this.setProp(p, 'idle'); return; }
        if (!live) return;
        for (const i of [0, 1] as const) {
          const f = s.fighters[i];
          if (p.mask & (1 << i) || Math.abs(f.x - p.x) > HAZARD.reach + this.body(f).hw || f.y > HAZARD.top || !this.hittable(f)) continue;
          p.mask |= 1 << i;
          this.applyHit(this.propHit(p, i, HAZARD));
        }
    }
  }

  private throwableTick(p: Prop, live: boolean) {
    const s = this.s;
    if (p.state === 'idle') {
      // Dropped: it falls to the floor.
      if (p.y > 0) { p.vy -= G_LAUNCHED * DT; p.y = Math.max(0, p.y + p.vy * DT); if (p.y <= 0) p.vy = 0; }
      return;
    }
    if (p.state === 'held') {
      const f = s.fighters[p.owner as 0 | 1];
      if (f.holding === p.id && HOLD_STATES.includes(f.state)) { this.carryProp(p, f); return; }
      f.holding = -1;
      this.setProp(p, 'idle');
      return;
    }
    if (p.lob) p.vy -= THROW_LOB.gravity * DT;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    const i = (1 - p.owner) as 0 | 1, r = s.fighters[i];
    let gone = p.y <= 0 || Math.abs(p.x) > STAGE_HALF + 0.3;
    if (live && !gone && this.hittable(r) && this.overlaps(p, r) && !(reeling(r) && r.juggle >= JUGGLE_MAX)) {
      gone = true;
      this.applyHit(this.propHit(p, i, p.lob ? { ...THROW_LOB, push: 5, blow: { vx: THROW_LOB.vx, vy: THROW_LOB.vy } } : THROW_FAST));
    }
    if (gone) this.breakProp(p, false);
  }

  private breakProp(p: Prop, explosion: boolean) {
    this.setProp(p, 'broken');
    this.ev.push({ type: 'propBreak', id: p.id, x: p.x, y: p.y, explosion });
  }

  private explosiveTick(p: Prop, live: boolean) {
    const s = this.s;
    if (live && p.since >= BLAST.again) {
      // Whoever's blow reaches it this tick sends it sliding; two at once just light the fuse.
      const by = ([0, 1] as const).filter((i) => this.strikes(i, p) || s.projectiles.some((q) => q.owner === i && this.shotStrikes(q, p)));
      if (by.length) {
        if (p.state === 'idle') this.setProp(p, 'flying');
        p.since = 0;
        p.vx = 0;
        p.owner = by.length === 1 ? by[0] : -1;
        for (const i of by) {
          const f = s.fighters[i], m = this.strikes(i, p) ? this.data(f) : null;
          p.vx += (m ? f.facing : sign(p.x - f.x) || f.facing) * (m?.heavy ? BLAST.heavy : BLAST.light);
          this.ev.push({ type: 'propKick', who: i, id: p.id, x: p.x, y: p.y + PROP_H / 2 });
        }
      }
    }
    if (p.state !== 'flying') return;
    p.x += p.vx * DT;
    p.vx = approach0(p.vx, BLAST.drag * DT);
    if (Math.abs(p.x) >= STAGE_HALF) { p.x = clampX(p.x); p.vx *= -0.6; }
    const met = live && s.fighters.some((f, i) => !(p.owner === i && p.since < BLAST.own) && this.hittable(f) && this.overlaps(p, f));
    if (!met && p.ticks < BLAST.fuse) return;
    if (live) for (const i of [0, 1] as const) {
      const f = s.fighters[i], d = Math.abs(f.x - p.x);
      if (d > BLAST.radius || f.y > BLAST.top || !this.hittable(f)) continue;
      const h = this.propHit(p, i, BLAST);
      if (d <= BLAST.close && this.blocks(f, 'mid')) {
        // Right on top of it a guard saves the bones, not the footing.
        this.go(f, 'idle');
        h.dmg = Math.round(h.dmg * BLAST.chip);
      }
      this.applyHit(h);
    }
    this.breakProp(p, true);
  }

  /** Does fighter i's strike reach this prop on this tick? */
  private strikes(i: 0 | 1, p: Prop) {
    const f = this.s.fighters[i];
    if (f.state !== 'attack' || isThrow(f.move)) return false;
    const m = this.data(f)!, t = f.stateTicks - m.def.startup;
    if (!m.hits.length || t < 0 || t >= m.def.active) return false;
    const x0 = f.x - f.facing * m.box.back, x1 = f.x + f.facing * m.box.reach;
    return Math.max(x0, x1) >= p.x - PROP_W && Math.min(x0, x1) <= p.x + PROP_W && f.y + m.box.lo <= p.y + PROP_H && f.y + m.box.hi >= p.y;
  }

  /** A shot sets off an explosive that is still waiting, or one the other side sent. */
  private shotStrikes(q: Proj, p: Prop) {
    const top = p.y + PROP_H + SHOT_SLACK;
    if (q.hitsLeft <= 0 || q.latched || q.kind === 'storm' || q.kind === 'tether' || q.kind === 'hook' || (p.state === 'flying' && p.owner === q.owner)) return false;
    if (q.kind === 'bolt' && q.size < 1) return false;
    const d = projData(q.kind, q.crown, q.cut);
    if (q.kind === 'beam') return this.beamEntry(q, d, { x0: p.x - PROP_W, x1: p.x + PROP_W, y0: p.y, y1: top }) <= q.size;
    return Math.abs(q.x - p.x) < d.w + PROP_W && q.y - d.h < top && q.y + d.h > p.y;
  }

  // ------------------------------------------------------------------ moving

  private physics(i: 0 | 1) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    if (f.state === 'thrown') return;
    const airborne = f.y > 0 || f.vy > 0;
    if (airborne) {
      if (!this.weightless(f)) f.vy -= (reeling(f) ? G_LAUNCHED * this.body(f).fall : G) * DT;
      f.x += f.vx * DT;
      f.y += f.vy * DT;
      if (f.y <= 0) {
        f.y = 0;
        f.vy = 0;
        if (reeling(f) && f.gbArm && !f.gbUsed) {
          // Slammed into the floor: up they go again, once per combo.
          f.gbArm = 0;
          f.gbUsed = 1;
          f.juggle = JUGGLE_MAX - 1; // one clean follow-up
          f.y = 0.001;
          f.vy = GROUND_BOUNCE_VY * this.body(f).lift;
          f.kdOnLand = 1;
          this.go(f, 'launched');
          f.stateTicks = 0;
          this.ev.push({ type: 'groundBounce', who: i, x: f.x, y: 0 });
        } else this.land(i);
      }
    } else {
      f.x += f.vx * DT;
      // Sliding after a shove slows down unless the fighter is driving itself.
      if (f.state === 'hit' || f.state === 'block' || f.state === 'crouchBlock' || f.state === 'down' || f.state === 'ko' || f.state === 'win' || f.state === 'getup' || f.state === 'stagger' || f.state === 'parry' || f.state === 'dazed') {
        f.vx = approach0(f.vx, (f.state === 'down' || f.state === 'ko' ? FRICTION_DOWN : FRICTION) * DT);
      }
    }
    if (Math.abs(f.x) >= STAGE_HALF && f.wbArm && !f.wbUsed && sign(f.vx) === sign(f.x) && Math.abs(f.vx) >= WALL_SPEED && (f.state === 'hit' || f.state === 'launched')) {
      // Thrown into the edge of the stage: rebound into the air, once per combo.
      const side = sign(f.x), hard = f.state === 'launched' && Math.abs(f.vx) >= END_SPEED;
      f.wbArm = 0;
      f.wbUsed = 1;
      f.vx = -side * WALL_BOUNCE.vx;
      f.vy = WALL_BOUNCE.vy * this.body(f).lift;
      f.y = Math.max(f.y, 0.01);
      f.kdOnLand = 1;
      f.juggle = JUGGLE_MAX - 1; // one clean follow-up
      this.go(f, 'wallBounce');
      this.ev.push({ type: 'wallBounce', who: i, x: side * STAGE_HALF, y: f.y + this.height(f) * 0.5 });
      if (s.phase === 'fight' && f.health > 0 && hard && s.ends[side < 0 ? 0 : 1] <= 0) this.endHazard(i, side);
    }
    f.x = clampX(f.x);
    if (f.state === 'clash') f.y = f.vx = f.vy = 0;
    if (this.holds(f) && r.state === 'thrown') this.carry(f, r, this.data(f)!);
  }

  /**
   * Fighter i has just been driven into the end of the stage on `side` (-1 left, 1 right), and what stands there goes off.
   * It counts as one more hit of the combo they are in, never takes the last of anybody's health, and replaces the
   * ordinary bounce with a reaction of its own (see ends.ts).
   */
  private endHazard(i: 0 | 1, side: number) {
    const s = this.s, by = (1 - i) as 0 | 1, h = END_HAZARDS[this.stage];
    const f = s.fighters[i], a = s.fighters[by], b = this.body(f);
    s.ends[side < 0 ? 0 : 1] = Math.ceil(END_REST * (this.options.practice ? PRACTICE.recharge : 1));
    const dmg = Math.min(this.scaled(f, h.dmg), Math.max(0, Math.ceil(f.health) - 1));
    this.hurt(f, dmg);
    this.gain(f, dmg * GAIN.taken);
    this.flair(a, STYLE.prop);
    f.taken++;
    a.combo = f.taken;
    s.hitstop = Math.max(s.hitstop, h.stop);
    this.ev.push({ type: 'hit', by, x: side * STAGE_HALF, y: f.y + 1, damage: dmg, heavy: true, blocked: false, projectile: true });
    this.ev.push({ type: 'hazard', id: side < 0 ? END_ID : END_ID + 1, x: side * STAGE_HALF, stage: 'active' });
    f.gbArm = 0;
    if (h.kind === 'shock') { this.stagger(f, h.stun, 'spin', -side * h.vx); f.vy = h.vy; return; }
    // (the bounce has already put them in the air; these say how they leave the wall, and what can still be done to them)
    f.vx = -side * h.vx;
    f.vy = h.vy * (h.vy > 0 ? b.lift : 1);
    switch (h.kind) {
      case 'blast': f.juggle = JUGGLE_MAX - 2; f.reel = 'lift'; break;
      case 'hurl': f.reel = 'spin'; break;
      case 'slam': this.go(f, 'launched'); f.reel = 'body'; f.y = Math.max(f.y, 0.3); f.gbArm = 1; f.gbUsed = 0; break;
      case 'floor': this.go(f, 'launched'); f.reel = 'body'; f.juggle = JUGGLE_MAX; f.landing = 1; break;
      case 'wash': this.go(f, 'launched'); f.reel = 'legs'; f.juggle = JUGGLE_MAX; f.landing = 2; break;
    }
  }

  private land(i: 0 | 1) {
    const f = this.s.fighters[i];
    const m = this.data(f);
    switch (f.state) {
      case 'jump':
        this.go(f, 'idle');
        f.vx = 0;
        this.ev.push({ type: 'land', who: i, x: f.x });
        break;
      case 'launched': case 'wallBounce':
        f.wbArm = f.gbArm = 0;
        if (f.health <= 0) { this.go(f, 'ko'); f.vx *= 0.6; this.ev.push({ type: 'knockdown', who: i, x: f.x }); break; }
        if (f.landing === 2) {
          this.stagger(f, END_HAZARDS[this.stage].stun, 'legs', f.vx);
          this.ev.push({ type: 'land', who: i, x: f.x });
        } else if (f.kdOnLand) {
          this.go(f, 'down');
          f.stun = DOWN_TICKS + (f.landing === 1 ? END_HAZARDS[this.stage].stun : 0);
          f.vx *= 0.6;
          this.ev.push({ type: 'knockdown', who: i, x: f.x });
        } else {
          this.go(f, 'idle');
          f.vx = 0;
          this.ev.push({ type: 'land', who: i, x: f.x });
        }
        f.juggle = f.landing = 0;
        break;
      case 'attack':
        this.ev.push({ type: 'land', who: i, x: f.x });
        if (f.move === 'airLight' || f.move === 'airHeavy') { this.go(f, 'idle'); f.vx = 0; }
        else if (m?.air) { f.stateTicks = Math.max(f.stateTicks, moveLength(m) - 8); f.vx = 0; }
        else if (m?.endOnLand) { f.stateTicks = Math.max(f.stateTicks, m.def.startup + m.def.active); f.vx = 0; }
        else f.vx = 0;
        break;
      default:
        f.vx = 0;
    }
  }

  private solid(f: Fighter) {
    return f.state !== 'thrown' && !(f.state === 'dodge' && f.stateTicks < DODGE_SAFE) && !this.vaulting(f) && !this.passing(f);
  }

  /** Bodies cannot overlap; walls; and the two never get further apart than the camera can hold. */
  private separate(px0: number, px1: number) {
    const [a, b] = this.s.fighters;
    const ba = this.body(a), bb = this.body(b);
    if (this.solid(a) && this.solid(b)) {
      const ha = a.state === 'down' ? 0.5 : ba.h, hb = b.state === 'down' ? 0.5 : bb.h;
      const vertical = a.y < b.y + hb && b.y < a.y + ha;
      const min = ba.hw + bb.hw;
      const dx = b.x - a.x;
      if (vertical && Math.abs(dx) < min) {
        // Who is on the left: by position, or by who was on the left last tick when they stand on the same spot.
        const dir = dx !== 0 ? sign(dx) : (px1 - px0 !== 0 ? sign(px1 - px0) : a.facing);
        const over = min - Math.abs(dx);
        a.x = clampX(a.x - dir * over / 2);
        b.x = clampX(b.x + dir * over / 2);
        const left = min - Math.abs(b.x - a.x);
        if (left > 1e-9) {
          // One is against a wall: the other takes the rest.
          if (Math.abs(a.x) >= STAGE_HALF) b.x = clampX(a.x + dir * min);
          else a.x = clampX(b.x - dir * min);
        }
      }
    }
    const gap = Math.abs(b.x - a.x);
    if (gap > MAX_GAP) {
      const excess = gap - MAX_GAP;
      const dir = sign(b.x - a.x);
      // Blame whoever moved away this tick; if neither did, share it.
      const awayA = Math.max(0, -(a.x - px0) * dir), awayB = Math.max(0, (b.x - px1) * dir);
      const tot = awayA + awayB;
      const shareA = tot > 0 ? awayA / tot : 0.5;
      a.x = clampX(a.x + dir * excess * shareA);
      b.x = clampX(b.x - dir * excess * (1 - shareA));
    }
  }

  private face(f: Fighter, r: Fighter) {
    if (f.y > 0 && f.state !== 'hover') return;
    switch (f.state) {
      case 'hover':
      case 'idle': case 'walk': case 'crouch': case 'block': case 'crouchBlock': case 'hit': case 'getup': case 'intro': case 'taunt': case 'grab': case 'clash': case 'dazed': {
        const d = sign(r.x - f.x);
        if (d !== 0) f.facing = d as 1 | -1;
      }
    }
  }

  // ------------------------------------------------------------------ hitting

  private height(f: Fighter) {
    const b = this.body(f);
    switch (f.state) {
      case 'crouch': case 'crouchBlock': return b.ch;
      case 'attack': return f.move === 'crouchLight' || f.move === 'crouchHeavy' || this.data(f)?.def.anim === 'slide' ? b.ch : b.h;
      case 'down': return 0.45;
      case 'launched': case 'wallBounce': return b.h * 0.7;
      default: return b.h;
    }
  }

  /** Can anything touch this fighter right now? */
  private hittable(f: Fighter) {
    if (f.health <= 0 || f.invuln > 0) return false;
    switch (f.state) {
      case 'down': case 'getup': case 'ko': case 'win': case 'intro': case 'thrown': case 'clash': case 'burst': case 'dazed': return false;
      case 'dodge': return f.stateTicks >= DODGE_SAFE;
    }
    const m = this.data(f);
    if (m?.chain && f.hitMask & 1) return false; // his hands are full, and so is the chain
    if (m?.invuln && f.stateTicks >= m.invuln[0] && f.stateTicks < m.invuln[1]) return false;
    return true;
  }

  private scaled(r: Fighter, dmg: number) {
    return Math.max(1, Math.round(dmg * scaleFor(r.taken)));
  }

  /** The hit, if any, fighter i's move lands this tick. */
  private melee(i: 0 | 1): PendingHit | null {
    const f = this.s.fighters[i];
    const r = this.s.fighters[1 - i];
    if (f.state !== 'attack' || isThrow(f.move)) return null;
    const m = this.data(f)!;
    const n = m.hits.length;
    const t = f.stateTicks - m.def.startup;
    if (n === 0 || t < 0 || t >= m.def.active) return null;
    // Swinging through: one hit per pass, and none at all unless the lines hold.
    if (m.passes && (!(f.hitMask & CRADLED) || f.stateTicks < m.passes.from)) return null;
    const k = m.passes ? Math.floor((f.stateTicks - m.passes.from) / m.passes.every) : Math.floor((t * n) / m.def.active);
    if (f.hitMask & (1 << k)) return null;
    if (!this.hittable(r)) return null;
    // The rest of a move that has already caught them still lands.
    if (reeling(r) && r.juggle >= JUGGLE_MAX && !m.noJuggleLimit && !f.contact) return null;
    const x0 = f.x + f.facing * m.box.back * -1, x1 = f.x + f.facing * m.box.reach;
    const hx0 = Math.min(x0, x1), hx1 = Math.max(x0, x1);
    const hy0 = f.y + m.box.lo, hy1 = f.y + m.box.hi;
    const rb = this.body(r);
    const rx0 = r.x - rb.hw, rx1 = r.x + rb.hw, [ry0, ry1] = hurtSpan(r);
    if (hx1 < rx0 || rx1 < hx0 || hy1 < ry0 || ry1 < hy0) return null;
    f.hitMask |= 1 << k;
    const last = k === n - 1;
    return {
      by: i, dmg: m.hits[k] * (isSpecial(f.move!) && f.spCount >= 3 ? STALE_SPECIAL : 1), level: m.def.level, key: keyOf(f.move!), fresh: !f.contact, hitstun: k === 0 && m.pin ? m.pin : m.hitstun, blockstun: m.blockstun, push: m.push,
      dir: sign(r.x - f.x) || f.facing, launch: m.launch && last ? m.launch : 0, blow: last && m.blow ? m.blow : null, slam: !!m.slam, latch: false,
      knockdown: !!m.knockdown && last, float: !last && m.float ? m.float : 0, stop: last && m.lastStop ? m.lastStop : m.stop, heavy: m.heavy || (last && !!m.blow), chip: m.chip,
      projectile: false, noJuggleLimit: !!m.noJuggleLimit, crown: f.move === 'crownArt',
      parryable: f.move !== 'crownArt', guardBreak: !!m.guardBreak, crumple: (last && m.crumple) || 0, floorBounce: last && !!m.floorBounce, reel: last && m.crumple ? 'crumple' : m.reel, spins: m.spins,
      x: (Math.max(hx0, rx0) + Math.min(hx1, rx1)) / 2, y: (Math.max(hy0, ry0) + Math.min(hy1, ry1)) / 2,
    };
  }

  /** The storm hammer on its way out or back: it strikes a rival it passes through on this tick, once. */
  private hammer(i: 0 | 1): PendingHit | null {
    const f = this.s.fighters[i], r = this.s.fighters[1 - i], m = this.data(f), c = m?.cast;
    if (f.state !== 'attack' || !m || !c || f.hitMask & 1) return null;
    // (it is drawn after this tick has been counted, so this is where it will be seen)
    const age = f.stateTicks - m.def.startup + 1;
    if (age < 1 || age >= CAST.ticks || !this.hittable(r) || (reeling(r) && r.juggle >= JUGGLE_MAX)) return null;
    const a = castAt(age - 1, f.aimX), b = castAt(age, f.aimX), [y0, y1] = hurtSpan(r), hw = this.body(r).hw;
    const xa = f.x + f.facing * a.x, xb = f.x + f.facing * b.x, lo = f.y + Math.min(a.y, b.y) - CAST.half, hi = f.y + Math.max(a.y, b.y) + CAST.half;
    if (Math.max(xa, xb) + CAST.half < r.x - hw || Math.min(xa, xb) - CAST.half > r.x + hw || hi < y0 || lo > y1) return null;
    f.hitMask |= 1;
    // Out or back, it drives them the way it is going.
    const dir = sign(xb - xa) || f.facing;
    return {
      by: i, dmg: c.dmg * (f.spCount >= 3 ? STALE_SPECIAL : 1), level: 'mid', key: keyOf('special1'), fresh: true, hitstun: c.hitstun, blockstun: c.blockstun, push: c.push,
      dir, launch: 0, blow: null, slam: false, latch: false, knockdown: false, float: 0, stop: c.stop, heavy: true, chip: c.chip,
      projectile: true, noJuggleLimit: false, crown: false, parryable: true, guardBreak: false, crumple: 0, floorBounce: false, reel: 'body', spins: false,
      x: Math.max(r.x - hw, Math.min(r.x + hw, xb)), y: Math.max(y0, Math.min(y1, f.y + b.y)),
    };
  }

  /** Throws, and Kiln's chain, connect on their first active tick against a grounded rival in reach. Both throwing at once: both miss. */
  private throws() {
    const s = this.s;
    const grabbing = [0, 1].map((i) => {
      const f = s.fighters[i];
      if (f.state !== 'attack') return false;
      const m = this.data(f)!;
      if (!isThrow(f.move) && !m.chain) return false;
      return f.stateTicks === m.def.startup;
    });
    if (grabbing[0] && grabbing[1]) return;
    for (const i of [0, 1] as const) {
      if (!grabbing[i]) continue;
      const f = s.fighters[i];
      const r = s.fighters[1 - i];
      const m = this.data(f)!;
      f.hitMask |= 2; // the throw's single try is used
      if (!this.hittable(r) || r.y > 0) continue;
      if (m.chain && r.state === 'hit') { /* the end of a string: they are held as they reel */ } else if ((r.stun > 0 && r.state !== 'stagger') || !['idle', 'walk', 'crouch', 'block', 'crouchBlock', 'dash', 'attack', 'dodge', 'stagger', 'parry', 'taunt', 'grab'].includes(r.state)) continue;
      if (Math.abs(r.x - f.x) > this.body(f).hw + this.body(r).hw + (m.chain ? m.chain.reach : m.def.reach * 0.5)) continue;
      if (m.chain) { f.aimX = Math.abs(r.x - f.x); if (f.health < f.maxHealth * m.chain.under) f.hitMask |= EXTRA; }
      this.go(r, 'thrown');
      r.stateTicks = 0;
      r.vx = r.vy = 0;
      r.bufH = 0; // only a press after the grab escapes it
      s.hitstop = Math.max(s.hitstop, GRAB_STOP);
      f.hitMask |= 1;
      f.contact = 1;
      this.ev.push({ type: 'throw', by: i });
    }
  }

  /** Make projectile number `n` of a volley. */
  private spawn(i: 0 | 1, kind: ProjectileKind, n: number, crownMove: boolean, pattern = 0) {
    const s = this.s;
    const f = s.fighters[i];
    const r = s.fighters[1 - i];
    const crown = crownMove ? 1 : 0;
    // A knife thrown at the floor from the air stays there: only one thrown level comes back.
    const cut = pattern && f.y > 0 && CUTS[pattern - 1].back ? 0 : pattern;
    const d = projData(kind, crown, cut);
    const p: Proj = {
      id: s.nextId, owner: i, kind, x: f.x + f.facing * d.dx, y: f.y + d.y, vx: f.facing * d.vx, vy: d.vy, ticks: 0, size: 0,
      hitsLeft: d.hits, cd: 0, power: d.power, crown, latched: 0, n, aim: SWEEP.from, stale: !crown && f.spCount >= 3 ? 1 : 0, cut,
    };
    if (d.back) p.aim = f.facing;
    switch (kind) {
      case 'boulder':
        // Rockfall comes down where the rival stood when he raised his arm; Aftershock's on where they are now.
        if (crown && f.hitMask & 1) return; // the spike that hit has already called it down
        if (crown) f.hitMask |= 1;
        p.x = crown ? r.x : f.aimX;
        p.y = d.y;
        p.vx = 0;
        break;
      case 'spike':
        p.x += f.facing * n * SPIKE_STEP;
        p.y = 0;
        if (Math.abs(p.x) > STAGE_HALF + 0.3) return;
        if (f.hitMask & 1) p.hitsLeft = 0; // one spike of the row hits; the rest are for show
        break;
      case 'blast':
        // The jet suit fires on a fixed descending line without tracking a target.
        if (f.y > 0) { p.vx = f.facing * d.vx * 0.92; p.vy = -d.vx * 0.392; }
        break;
      case 'knife':
        if (f.y > 0) { p.vx = f.facing * d.vx * KNIFE_AIR.x; p.vy = d.vx * KNIFE_AIR.y; }
        break;
      case 'beam':
        if (!crown && f.y > 0) { p.vx = f.facing * BEAM_AIR.x; p.vy = BEAM_AIR.y; }
        break;
      case 'bolt':
        // The mark appears under the rival as they stand now.
        p.x = clampX(r.x);
        p.vx = 0;
        if (!crown && this.data(f)?.cast) f.aimX = castFar((p.x - f.x) * f.facing);
        break;
      case 'rocket': {
        // Time until it is back down at chest height, then the speed that covers the distance by then.
        const T = (d.vy + Math.sqrt(d.vy * d.vy + 2 * d.gravity * (p.y - 0.9))) / d.gravity;
        p.vx = (clampX(r.x + ROCKET_SPREAD[n % ROCKET_SPREAD.length]) - p.x) / T;
      }
    }
    if (kind !== 'spike' && kind !== 'rocket') p.x = clampX(p.x);
    s.nextId++;
    s.projectiles.push(p);
    this.ev.push({ type: 'projectile', owner: i, kind, x: p.x, y: p.y });
  }

  /** Move projectiles, let opposing ones cancel, and collect the hits they land. */
  private stepProjectiles(live: boolean): PendingHit[] {
    const s = this.s;
    const out: PendingHit[] = [];
    const list = s.projectiles;
    for (const p of list) {
      const d = projData(p.kind, p.crown, p.cut);
      const f = s.fighters[p.owner], r = s.fighters[1 - p.owner];
      p.ticks++;
      if (p.cd > 0) p.cd--;
      if (p.kind === 'beam') { this.aimBeam(p, d, f, r); continue; }
      if (p.latched) { const h = this.haul(p, f, r); if (h && live) out.push(h); continue; }
      if (p.kind === 'storm') {
        const k = (p.ticks - STORM.first) / STORM.every;
        if (live && Number.isInteger(k) && k >= 0 && k < STORM.count) this.spawn(p.owner, 'bolt', k, true);
        continue;
      }
      if (p.kind === 'bolt') {
        const delay = d.delay ?? 0;
        p.size = Math.min(1, p.ticks / delay);
        // The storm's own marks follow the rival almost to the end; Call Down's stays where it was put.
        if (p.crown && p.ticks <= delay - STORM.lock) p.x = clampX(r.x);
        continue;
      }
      if (p.kind === 'spike') { const tall = d.tall ?? SPIKE_HEIGHT; p.size = Math.min(tall, tall * p.ticks / 7); }
      if (d.back) {
        // Pulled home all the way; the edge of the stage only turns it round sooner.
        p.vx -= p.aim * d.back * DT;
        if (p.vx * p.aim > 0 && p.x * p.aim >= STAGE_HALF) p.vx = 0;
      }
      if (d.homing > 0 && p.ticks <= d.homing) {
        // Steer toward the rival's chest at a constant speed.
        const tx = r.x - p.x, ty = r.y + 1.0 - p.y;
        const len = Math.sqrt(tx * tx + ty * ty) || 1;
        const sp = d.vx;
        p.vx += (tx / len * sp - p.vx) * 0.06;
        p.vy += (ty / len * sp - p.vy) * 0.06;
      }
      p.vy -= d.gravity * DT;
      // The wall of tiles grinds through a rival slowly, so every row of it bites.
      const grind = p.kind === 'hive' && p.hitsLeft > 0 && this.hittable(r) && this.touches(p, d, r) ? 0.35 : 1;
      p.x += p.vx * DT * grind;
      p.y += p.vy * DT;
    }
    // Opposing projectiles that touch: the stronger flies on, equals destroy each other.
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const p = list[a], q = list[b];
      if (p.owner === q.owner || p.power <= 0 || q.power <= 0 || p.latched || q.latched) continue;
      if (!this.clash(p, q)) continue;
      const pp = p.power;
      if (pp <= q.power) p.power = -1;
      if (q.power <= pp) q.power = -1;
    }
    if (live) for (const p of list) {
      if (p.power < 0 || p.cd > 0 || p.hitsLeft <= 0 || p.latched) continue;
      const d = projData(p.kind, p.crown, p.cut);
      const r = s.fighters[1 - p.owner];
      if (!this.hittable(r) || (!FALLING.has(p.kind) && this.clears(r))) continue;
      if (reeling(r) && r.juggle >= JUGGLE_MAX && !p.crown) continue;
      if (p.kind === 'spike' && p.ticks > 16) continue;
      if (p.kind === 'rocket' && p.vy > 0) continue;
      if (p.kind === 'bolt' && (p.size < 1 || p.ticks >= (d.delay ?? 0) + BOLT_LIVE)) continue;
      if (!this.touches(p, d, r)) continue;
      p.hitsLeft--;
      p.cd = d.every;
      out.push(this.projHit(p, d, r, p.hitsLeft <= 0));
      if (p.kind === 'spike') this.rowHit(p);
      if ((p.kind === 'tether' || p.kind === 'hook') && !this.blocks(r, d.level) && !this.armored(r) && !(this.parrying(r) && !p.crown) && !(this.waiting(r) && !p.crown)) {
        p.latched = 1; p.vx = 0; p.x = r.x; p.y = r.y + 1.1;
        // Highwire goes to whoever is on the floor, or too heavy to haul out of the air; `n` = 1 says so.
        if (p.kind === 'hook' && !p.crown) p.n = r.y > 0.3 && this.body(r).weight >= 1 ? 0 : 1;
        const f = s.fighters[p.owner];
        if (p.kind === 'hook' && f.state === 'attack') f.hitMask |= p.crown ? CRADLED : p.n ? ZIPPING : 0;
      }
    }
    s.projectiles = s.projectiles.filter((p) => this.alive(p));
    return out;
  }

  /** One spike of a row struck: the others are spent, and after Aftershock's the boulder comes down on the rival at once. */
  private rowHit(p: Proj) {
    const f = this.s.fighters[p.owner];
    for (const q of this.s.projectiles) if (q.owner === p.owner && q.kind === 'spike') q.hitsLeft = 0;
    if (f.state === 'attack' && f.move === 'crownArt') this.spawn(p.owner, 'boulder', 0, true);
    else if (f.state === 'attack' && f.move === 'special1') f.hitMask |= 1; // those still to come are for show as well
  }

  /** Whether a projectile stays; breaks it (event 'impact') on the floor or the wall. */
  private alive(p: Proj): boolean {
    const d = projData(p.kind, p.crown, p.cut);
    const s = this.s;
    const f = s.fighters[p.owner];
    if (p.power < 0) return false;
    if (p.latched) return true; // `haul` ends it
    const over = p.ticks >= d.life;
    switch (p.kind) {
      case 'beam': return !over && f.state === 'attack' && !!this.data(f)?.proj?.some((v) => v.kind === 'beam') && p.aim < SWEEP.to;
      case 'spike':
        if (over) this.ev.push({ type: 'impact', kind: p.kind, x: p.x, y: 0 });
        return !over;
      case 'boulder':
        // It falls on past whoever it hit and shatters on the floor.
        if (p.y - d.h <= 0) { this.ev.push({ type: 'impact', kind: p.kind, x: p.x, y: 0 }); return false; }
        return !over;
      case 'bolt':
        if (p.ticks === d.delay) this.ev.push({ type: 'impact', kind: p.kind, x: p.x, y: 0 });
        return !over;
      case 'storm': return !over;
      case 'rocket':
        if (p.hitsLeft <= 0 || p.y <= 0.15) { this.ev.push({ type: 'impact', kind: p.kind, x: p.x, y: Math.max(0, p.y) }); return false; }
        return !over;
    }
    if (over || p.hitsLeft <= 0) return false;
    if (d.back && p.vx * p.aim < 0 && (f.x - p.x) * p.aim >= 0) return false; // caught
    const edge = STAGE_HALF + (d.edge ?? 0.5);
    if (Math.abs(p.x) > edge || p.y <= 0) {
      if (d.breaks) this.ev.push({ type: 'impact', kind: p.kind, x: Math.max(-edge, Math.min(edge, p.x)), y: Math.max(0, p.y) });
      return false;
    }
    return true;
  }

  /** Keep a beam at her eyes and work out how far it reaches this tick. */
  private aimBeam(p: Proj, d: ProjDef, f: Fighter, r: Fighter) {
    p.x = f.x + f.facing * d.dx;
    p.y = f.y + d.y;
    if (p.crown) {
      // High Noon: the spot on the floor runs outwards, and lingers on the rival while it burns them.
      const burning = p.hitsLeft > 0 && this.hittable(r) && this.beamEntry(p, d, this.box(r)) <= p.size;
      p.aim += burning ? SWEEP.slow : SWEEP.step;
      const len = Math.sqrt(p.aim * p.aim + p.y * p.y) || 1;
      p.vx = f.facing * p.aim / len;
      p.vy = -p.y / len;
    }
    let max = ((p.vx > 0 ? STAGE_HALF + 0.5 - p.x : p.x + STAGE_HALF + 0.5)) / (Math.abs(p.vx) || 1e-6);
    if (p.vy < 0) max = Math.min(max, p.y / -p.vy);
    // An ordinary beam stops at the rival's body; the wide one burns through.
    if (!p.crown && this.hittable(r)) max = Math.min(max, this.beamEntry(p, d, this.box(r)) + this.body(r).hw);
    p.size = Math.max(0, Math.min(p.size + BEAM_GROW, max));
  }

  private box(r: Fighter) {
    const hw = this.body(r).hw;
    const [y0, y1] = hurtSpan(r);
    return { x0: r.x - hw, x1: r.x + hw, y0, y1 };
  }

  /** Distance along a beam at which it enters a box (Infinity = it misses). */
  private beamEntry(p: Proj, d: ProjDef, b: { x0: number; x1: number; y0: number; y1: number }): number {
    // The beam's thickness is added to the box, so the beam itself can be a line.
    const y0 = b.y0 - d.h, y1 = b.y1 + (d.drop ?? d.h);
    let near = 0, far = Infinity;
    for (const [o, v, lo, hi] of [[p.x, p.vx, b.x0, b.x1], [p.y, p.vy, y0, y1]]) {
      if (v === 0) { if (o < lo || o > hi) return Infinity; continue; }
      const t0 = (lo - o) / v, t1 = (hi - o) / v;
      near = Math.max(near, Math.min(t0, t1));
      far = Math.min(far, Math.max(t0, t1));
    }
    return near <= far ? near : Infinity;
  }

  /** Up on the planted vane, over whatever crosses the stage. */
  private clears(r: Fighter) {
    const c = this.data(r)?.clears;
    return !!c && r.stateTicks >= c[0] && r.stateTicks < c[1];
  }

  private touches(p: Proj, d: ProjDef, r: Fighter): boolean {
    const b = this.box(r);
    if (p.kind === 'beam') return this.beamEntry(p, d, b) <= p.size;
    if (p.kind === 'spike') return p.x + d.w >= b.x0 && p.x - d.w <= b.x1 && p.size >= b.y0;
    return p.x + d.w >= b.x0 && p.x - d.w <= b.x1 && p.y + d.h >= b.y0 && p.y - d.h <= b.y1;
  }

  private clash(p: Proj, q: Proj): boolean {
    const dp = projData(p.kind, p.crown, p.cut), dq = projData(q.kind, q.crown, q.cut);
    if (p.kind === 'beam' && q.kind === 'beam') return Math.abs(p.x - q.x) <= p.size + q.size && Math.abs(p.y - q.y) < 0.5 && p.vx * q.vx < 0;
    if (p.kind === 'beam') return this.beamEntry(p, dp, { x0: q.x - dq.w, x1: q.x + dq.w, y0: q.y - dq.h, y1: q.y + dq.h }) <= p.size;
    if (q.kind === 'beam') return this.clash(q, p);
    return Math.abs(p.x - q.x) < dp.w + dq.w && Math.abs(p.y - q.y) < dp.h + dq.h;
  }

  /** A tether that has caught the rival: haul them in, or (Full Mosaic) hold them where they are. */
  private haul(p: Proj, f: Fighter, r: Fighter): PendingHit | null {
    if (r.state !== 'pulled' || (!p.crown && (f.state !== 'attack' || f.move !== 'special1'))) { p.power = -1; f.hitMask &= f.state === 'attack' && f.move === 'special1' ? ~ZIPPING : -1; return null; }
    if (p.kind === 'hook' && !p.crown && p.n) return this.zip(p, f, r);
    const dir = sign(r.x - f.x) || f.facing;
    const goal = f.x + dir * (this.body(f).hw + this.body(r).hw + 0.2);
    r.stun--;
    p.vx = p.vy = 0;
    if (p.crown) {
      r.vx = 0;
      if (r.stun <= 0) p.power = -1;
      if (p.kind === 'hook') {
        // The lines bring them down to the floor, and she is off as soon as they hold.
        if (r.y > 0) r.vy = Math.min(r.vy, -14);
        const P = this.data(f)?.passes;
        if (P && f.hitMask & CRADLED) f.stateTicks = Math.max(f.stateTicks, P.from - P.lead - 1);
      }
    } else {
      // She keeps hauling until the rival has arrived.
      const m = this.data(f)!;
      f.stateTicks = Math.min(f.stateTicks, m.def.startup + m.def.active - 2);
      const left = (r.x - goal) * dir;
      if ((left <= PULL_SPEED * DT && r.y <= 0) || r.stun <= 0) {
        if (left > 0) r.x = goal;
        r.vx = 0;
        this.go(r, 'hit');
        r.reel = 'body';
        r.stateTicks = 0;
        r.stun = Math.max(8, PULL_STUN - PULL_STALE * Math.max(0, r.taken - 1)); // less the longer the combo already is
        if (r.taken > 1) r.juggle = Math.max(r.juggle, JUGGLE_MAX - 1);
        f.stateTicks = moveLength(m) - 3;
        p.power = -1;
        return null;
      }
      r.vx = left > 0 ? -dir * PULL_SPEED : 0;
      p.vx = r.vx;
    }
    p.x = r.x;
    p.y = r.y + 1.1;
    return null;
  }

  /** The hook holds the rival and the drum takes its owner in to them, boots first. Returns the kick once she is there. */
  private zip(p: Proj, f: Fighter, r: Fighter): PendingHit | null {
    const m = this.data(f)!, z = m.zip!, dir = sign(r.x - f.x) || f.facing;
    const left = (r.x - f.x) * dir - this.body(f).hw - this.body(r).hw - 0.15;
    r.stun--;
    r.vx = p.vx = p.vy = 0;
    p.x = r.x;
    p.y = r.y + 1.1;
    if (left > z.speed * DT && r.stun > 0) {
      // (held on this tick of the move for as long as it takes)
      f.stateTicks = Math.min(f.stateTicks, m.def.startup + m.def.active - 2);
      f.vx = dir * z.speed;
      f.vy = Math.max(-6, Math.min(6, (r.y + 0.4 - f.y) * 12));
      if (f.y <= 0) f.y = 0.001;
      return null;
    }
    p.power = -1;
    f.hitMask &= ~ZIPPING;
    f.stateTicks = moveLength(m) - z.recovery;
    f.vx = -dir * 1.5; // off them again with a push of the legs
    f.vy = 3;
    return {
      by: p.owner, dmg: z.dmg * (p.stale ? STALE_SPECIAL : 1), level: 'mid', key: keyOf('special1'), fresh: false, hitstun: Math.max(12, z.hitstun - PULL_STALE * Math.max(0, r.taken - 1)), blockstun: 12, push: z.push,
      dir, launch: 0, blow: null, slam: false, latch: false, knockdown: false, float: 0, stop: z.stop, heavy: true, chip: 0,
      projectile: false, noJuggleLimit: false, crown: false, parryable: false, guardBreak: false, crumple: 0, floorBounce: false, reel: 'body', spins: false,
      x: r.x - dir * this.body(r).hw, y: r.y + 1,
    };
  }

  private armored(r: Fighter) {
    const m = this.data(r);
    return r.state === 'attack' && r.armor > 0 && !!m && r.stateTicks < m.def.startup + m.def.active;
  }

  private projHit(p: Proj, d: ProjDef, r: Fighter, last: boolean): PendingHit {
    const b = this.box(r);
    const f = this.s.fighters[p.owner];
    let hx = p.x, hy = p.kind === 'spike' ? p.size * 0.6 : p.y;
    if (p.kind === 'beam') { const e = this.beamEntry(p, d, b); hx += p.vx * e; hy += p.vy * e; }
    const falling = p.kind === 'boulder' || p.kind === 'rocket' || p.kind === 'spike' || p.kind === 'bolt';
    // Of the storm's bolts only the last one lifts them off their feet.
    const herd = p.kind === 'bolt' && !!p.crown, ends = last && (!herd || p.n === STORM.count - 1) && (!d.of || p.n === d.of - 1);
    if (p.kind === 'bolt') hy = b.y0 + 1.1;
    return {
      by: p.owner, dmg: d.dmg * (p.stale ? STALE_SPECIAL : 1), level: d.level,
      key: keyOf(p.crown ? 'crownArt' : p.kind === 'swarm' ? 'special2' : 'special1'), fresh: p.hitsLeft === d.hits - 1, hitstun: d.hitstun, blockstun: d.blockstun, push: d.push,
      dir: (falling ? sign(r.x - f.x) : sign(p.vx)) || sign(r.x - p.x) || 1,
      launch: ends && d.launch ? d.launch : 0, blow: null, slam: !!d.slam, latch: p.kind === 'tether' || p.kind === 'hook', knockdown: !!d.knockdown && ends,
      float: d.float && (!last || d.hits === 1) ? d.float : 0,
      stop: p.kind === 'rocket' && p.n === 5 ? 26 : ends && d.lastStop ? d.lastStop : d.stop, heavy: d.heavy, chip: d.chip, projectile: true,
      noJuggleLimit: !!p.crown, crown: !!p.crown,
      parryable: !p.crown && (d.hits === 1 || !!d.back), guardBreak: false, crumple: 0, floorBounce: false, reel: d.reel, spins: false,
      x: Math.max(b.x0, Math.min(b.x1, hx)), y: Math.max(b.y0, Math.min(b.y1, hy)),
    };
  }

  private blocks(r: Fighter, level: HitLevel) {
    if (r.y > 0) return false;
    if (r.state === 'block') return level !== 'low';
    if (r.state === 'crouchBlock') return level !== 'high';
    return false;
  }

  /** Block was pressed within the last few ticks: the next strike is turned aside. */
  private parrying(r: Fighter) {
    return r.parryT > 0 && r.y <= 0 && GUARD_STATES.includes(r.state);
  }

  /** Standing behind a cocked fist, waiting to be struck (Strait's Short Answer). */
  private waiting(r: Fighter) {
    const a = this.data(r)?.answer;
    return !!a && r.state === 'attack' && r.y <= 0 && r.stateTicks >= a.from && r.stateTicks < a.to;
  }

  /** And here it comes: most of it is shrugged off, whoever struck cannot go on from it, and the answer is a few ticks away. */
  private answer(h: PendingHit) {
    const s = this.s;
    const a = s.fighters[h.by], r = s.fighters[1 - h.by], m = this.data(r)!.answer!;
    const dmg = Math.min(Math.round(h.dmg * m.take), Math.max(0, Math.ceil(r.health) - 1));
    this.hurt(r, dmg);
    this.gain(r, GAIN.block);
    this.flair(r, STYLE.parry);
    if (!h.projectile) a.contact = 0;
    r.hitMask |= ANSWERED;
    r.stateTicks = m.at - 1; // (it is counted on at the end of this tick)
    r.facing = (sign(a.x - r.x) || r.facing) as 1 | -1;
    s.hitstop = Math.max(s.hitstop, h.stop);
    this.ev.push({ type: 'hit', by: h.by, x: h.x, y: h.y, damage: dmg, heavy: h.heavy, blocked: true, projectile: h.projectile });
  }

  /** The hit is turned aside: no damage, and whoever struck is left open. */
  private parry(h: PendingHit) {
    const s = this.s;
    const a = s.fighters[h.by];
    const r = s.fighters[1 - h.by];
    this.go(r, 'parry');
    r.stateTicks = 0;
    r.stun = PARRY_TICKS;
    r.vx = 0;
    r.parryT = r.parryCd = 0;
    r.invuln = Math.max(r.invuln, PARRY_FREE);
    this.gain(r, 6);
    this.flair(r, STYLE.parry);
    s.hitstop = Math.max(s.hitstop, PARRY_STOP);
    this.ev.push({ type: 'parry', by: (1 - h.by) as 0 | 1, x: h.x, y: h.y });
    if (!h.projectile) this.stagger(a, STAGGER_TICKS, 'head', h.dir * -2.5);
  }

  private stagger(f: Fighter, ticks: number, reel: ReelKind, vx: number) {
    this.go(f, 'stagger');
    f.stateTicks = 0;
    f.stun = ticks;
    f.reel = reel;
    f.vx = vx;
    f.vy = Math.min(0, f.vy);
  }

  private applyHit(h: PendingHit) {
    const s = this.s;
    const a = s.fighters[h.by];
    const r = s.fighters[1 - h.by];
    if (r.state === 'parry' && r.stateTicks === 0) return; // two hits on the same tick: one parry takes both
    if (h.parryable && this.parrying(r)) { this.parry(h); return; }
    if (!h.crown && !h.guardBreak) {
      if (this.waiting(r)) { this.answer(h); return; }
      if (r.state === 'attack' && r.hitMask & ANSWERED && r.stateTicks + 1 === this.data(r)?.answer?.at) return; // two on the same tick: one answer for both
    }
    const first = h.projectile || !a.contact;
    if (!h.projectile) a.contact = Math.max(a.contact, 1);
    const w = this.body(r).weight;
    if (h.guardBreak && (r.state === 'block' || r.state === 'crouchBlock') && r.y <= 0) {
      // Straight through the guard: little damage (never the last of it), but wide open.
      const dmg = Math.min(Math.round(h.dmg * BREAK_DAMAGE), Math.max(0, Math.ceil(r.health) - 1));
      this.hurt(r, dmg);
      this.gain(a, 4);
      this.landed(a, h.key);
      this.stagger(r, BREAK_STAGGER, h.reel, h.dir * 3 * w);
      s.hitstop = Math.max(s.hitstop, h.stop);
      this.ev.push({ type: 'hit', by: h.by, x: h.x, y: h.y, damage: dmg, heavy: true, blocked: false, projectile: false });
      this.ev.push({ type: 'guardBreak', who: (1 - h.by) as 0 | 1, x: h.x, y: h.y });
      return;
    }
    if (this.blocks(r, h.level)) {
      const chip = Math.round(h.dmg * h.chip);
      this.hurt(r, chip);
      r.stun = h.blockstun;
      r.vx = h.dir * h.push * 1.3 * w;
      if (!h.crown && h.key) this.gain(a, h.dmg * GAIN.blocked);
      this.gain(r, GAIN.block);
      this.wallPush(a, r, h);
      this.link(a, h);
      s.hitstop = Math.max(s.hitstop, Math.max(4, h.stop - 2));
      this.ev.push({ type: 'hit', by: h.by, x: h.x, y: h.y, damage: chip, heavy: h.heavy, blocked: true, projectile: h.projectile });
      if (r.health <= 0) { this.go(r, 'launched'); r.vy = 6; r.y = 0.01; r.vx = h.dir * 2; r.kdOnLand = 1; r.reel = h.reel; }
      return;
    }
    // Damage shrinks as the combo grows; a Crown Art's was settled when it began.
    const armored = this.armored(r);
    const counter = !h.crown && !armored && r.state === 'attack' && r.stateTicks < (this.data(r)?.def.startup ?? 0);
    const dmg = h.crown ? Math.round(h.dmg * a.crScale) : Math.round(this.scaled(r, h.dmg) * (counter ? COUNTER_DAMAGE : 1));
    this.hurt(r, dmg);
    if (!h.projectile) a.contact = 2;
    if (!h.crown && h.key) this.gain(a, dmg * GAIN.dealt + GAIN.hit);
    this.gain(r, dmg * GAIN.taken);
    if (h.fresh && h.key) this.landed(a, h.key);
    if (counter) this.flair(a, STYLE.counter);
    s.hitstop = Math.max(s.hitstop, h.stop);
    this.ev.push({ type: 'hit', by: h.by, x: h.x, y: h.y, damage: dmg, heavy: h.heavy, blocked: false, projectile: h.projectile, ...(counter ? { counter } : {}) });
    // Armour: the move keeps going, only the damage counts.
    if (armored && r.health > 0) {
      r.armor--;
      return;
    }
    r.taken++;
    a.combo = r.taken;
    this.link(a, h);
    r.crHeld = h.crown ? 1 : 0;
    r.move = null;
    const wasAir = r.y > 0 || reeling(r);
    r.gbArm = r.landing = 0;
    r.wbArm = h.blow || (h.heavy && h.push >= 5) ? 1 : 0;
    if (h.latch && r.health > 0) {
      this.go(r, 'pulled');
      r.stateTicks = 0;
      r.stun = h.crown ? HOLD_MAX : PULL_MAX;
      r.vx = r.vy = 0;
      if (!wasAir) { const d = sign(a.x - r.x); if (d) r.facing = d as 1 | -1; }
    } else if (h.launch || h.blow || h.float || h.knockdown || h.floorBounce || (h.crumple && r.crUsed) || wasAir || r.health <= 0) {
      const b = this.body(r);
      if (reeling(r) && first) r.juggle++;
      this.go(r, 'launched');
      r.stateTicks = 0;
      r.y = Math.max(r.y, 0.01);
      if (h.floorBounce && !r.gbUsed) { r.y = Math.max(r.y, 0.3); r.vy = SLAM_VY; r.vx = h.dir * 1.5 * w; r.kdOnLand = 1; r.gbArm = 1; }
      else if (h.slam && wasAir) { r.vy = SLAM_VY; r.vx = h.dir * 2.2 * w; r.kdOnLand = 1; r.gbArm = 1; }
      else if (h.launch) { r.vy = h.launch * b.lift; r.vx = h.dir * h.push * 0.5 * w + h.dir * 1.2; r.kdOnLand = 1; }
      else if (h.blow) { r.vy = h.blow.vy * b.lift; r.vx = h.dir * h.blow.vx * w; r.kdOnLand = 1; }
      else if (h.float) { r.vy = h.float; r.vx = h.dir * 0.6 * w; r.kdOnLand = 1; }
      else if (h.knockdown || (h.crumple && !wasAir)) { r.vy = 4.5; r.vx = h.dir * 2.5 * w; r.kdOnLand = 1; }
      else { r.vy = h.heavy ? 6 : 4.5; r.vx = h.dir * (h.heavy ? Math.max(3, h.push) : 2.4) * w; if (h.heavy) r.kdOnLand = 1; } // a light tap out of a jump: lands on their feet
      if (r.health <= 0) { r.vy = Math.max(r.vy, 7); r.vx = h.dir * Math.max(Math.abs(r.vx), 5) * w; r.wbArm = 1; r.gbArm = 0; r.kdOnLand = 1; }
      else if (h.key === AIR_LIGHT && wasAir && a.y > 0) {
        // An air string: both are carried along until the last blow.
        a.vy = AIR_LIFT;
        r.vy = AIR_LIFT - 0.5;
        a.vx = h.dir * 1.6;
        r.vx = h.dir * 1.2;
      }
    } else {
      this.go(r, 'hit');
      r.stateTicks = 0;
      r.stun = (h.crumple || h.hitstun) + (counter ? COUNTER_STUN : 0) - Math.max(0, r.taken - STALE_FROM) * STALE;
      if (r.stun < 6) r.stun = 6;
      if (h.crumple) r.crUsed = 1;
      r.vx = h.dir * h.push * w;
      this.wallPush(a, r, h);
    }
    // How the body takes it: launched off its feet, spun round by a big or counter hit, or as the strike says.
    r.reel = h.crumple && r.state === 'launched' ? 'body' : h.spins && (h.heavy || counter) && !h.crumple && !h.launch ? 'spin' : h.reel;
  }

  /** A rival pinned on the wall cannot slide back, so the attacker is pushed off instead. */
  private wallPush(a: Fighter, r: Fighter, h: PendingHit) {
    if (h.projectile || a.y > 0) return;
    if (Math.abs(r.x) >= STAGE_HALF - 0.05 && sign(r.x) === h.dir) a.vx = -h.dir * h.push * 0.55;
  }

  // ------------------------------------------------------------------ rounds

  private checkRoundOver() {
    const s = this.s;
    const [f0, f1] = s.fighters;
    if (this.options.practice) return;
    const ko0 = f0.health <= 0, ko1 = f1.health <= 0;
    if (ko0 !== ko1) {
      const w = ko0 ? 1 : 0;
      if (s.fighters[w].wins + 1 >= Math.max(1, this.options.roundsToWin)) { this.startFinale(w); return; }
    }
    if (ko0 || ko1) {
      s.clash = s.clashTicks = 0;
      s.roundWinner = ko0 && ko1 ? 2 : ko0 ? 1 : 0;
      if (ko0) this.ev.push({ type: 'ko', loser: 0 });
      if (ko1) this.ev.push({ type: 'ko', loser: 1 });
      s.phase = 'ko';
      s.phaseTicks = 0;
      return;
    }
    if (s.timer <= 0) {
      // Time: the bigger share of their own bar wins; equal is a draw.
      const a = f0.health / f0.maxHealth, b = f1.health / f1.maxHealth;
      s.roundWinner = a > b ? 0 : b > a ? 1 : 2;
      s.clash = s.clashTicks = 0;
      this.ev.push({ type: 'timeUp' });
      s.phase = 'ko';
      s.phaseTicks = 0;
    }
  }

  /** The match is won: the loser stays up, just, and the winner gets a few seconds to finish it in style. */
  private startFinale(w: 0 | 1) {
    const s = this.s;
    const l = s.fighters[1 - w];
    s.phase = 'finale';
    s.phaseTicks = 0;
    s.roundWinner = w;
    s.clash = s.clashTicks = 0;
    l.health = 1;
    this.go(l, 'dazed');
    l.stateTicks = 0;
    l.reel = 'none';
    l.vx = sign(l.vx) * Math.min(3, Math.abs(l.vx));
    l.vy = 0;
    l.wbArm = l.gbArm = 0;
    for (const f of s.fighters) f.bufL = f.bufH = f.bufS = f.chord = 0;
    this.ev.push({ type: 'finale', winner: w });
  }

  /**
   * The winner in the finale: walks, and any attack button in reach starts the finisher. Once the time is up they do it
   * unasked: over to the loser on foot, a dash or two if it is far, and the finisher as soon as it reaches.
   */
  private finaleControl(w: 0 | 1, inp: FighterInput) {
    const f = this.s.fighters[w];
    const l = this.s.fighters[1 - w];
    if (f.state === 'attack' && f.move === 'finisher') { this.finisherTick(w); return; }
    const due = this.s.phaseTicks >= FINALE.ticks, d = Math.abs(l.x - f.x), reach = MOVE_DATA[this.id(f)].finisher.def.reach;
    const free = f.y <= 0 && (f.state === 'idle' || f.state === 'walk' || f.state === 'crouch' || ((f.state === 'block' || f.state === 'crouchBlock') && f.stun <= 0)
      || (due && f.state === 'dash' && f.facing === sign(l.x - f.x) && (d <= reach || f.stateTicks >= DASH_TICKS)));
    if (!free) { this.control(w, NO_INPUT, false); return; }
    if ((due || f.bufL > 0 || f.bufH > 0 || f.bufS > 0) && l.y <= 0 && d <= reach) {
      f.facing = (sign(l.x - f.x) || f.facing) as 1 | -1;
      this.startMove(w, 'finisher');
      this.finisherTick(w);
      return;
    }
    if (due) {
      f.facing = (sign(l.x - f.x) || f.facing) as 1 | -1;
      if (d > reach + FINALE.run) {
        this.go(f, 'dash');
        f.stateTicks = 0;
        f.vx = f.facing * this.body(f).dash;
        this.ev.push({ type: 'dash', who: w, x: f.x });
      } else if (d <= reach) {
        // (they are still on their way down from the last blow)
        this.go(f, 'idle');
        f.vx = approach0(f.vx, FRICTION * DT);
      } else {
        this.go(f, 'walk');
        f.vx = f.facing * this.info(f).walk * WALK;
      }
      return;
    }
    if (inp.x !== 0) {
      this.go(f, 'walk');
      f.vx = inp.x * this.info(f).walk * WALK * (inp.x === f.facing ? 1 : WALK_BACK);
    } else {
      this.go(f, 'idle');
      f.vx = approach0(f.vx, FRICTION * DT);
    }
  }

  private finisherTick(w: 0 | 1) {
    const s = this.s;
    const f = s.fighters[w];
    const l = s.fighters[1 - w];
    const m = this.data(f)!;
    const t = f.stateTicks, at = m.def.hitTicks!;
    // Step to the right distance first, whichever side of it they stand on.
    f.vx = 0;
    if (t < FINALE.step) f.vx = f.facing * (Math.abs(l.x - f.x) - this.body(f).hw - this.body(l).hw - FINALE.gap) / (FINALE.step - t) / DT;
    if (!at.includes(t)) return;
    const last = t === at[at.length - 1];
    this.ev.push({ type: 'hit', by: w, x: (f.x + l.x) / 2, y: l.y + 1.2, damage: last ? 1 : 0, heavy: last, blocked: false, projectile: false });
    s.hitstop = Math.max(s.hitstop, m.stops?.[at.indexOf(t)] ?? (last && m.lastStop ? m.lastStop : m.stop));
    if (!last) { l.reel = at.indexOf(t) % 2 ? 'body' : 'head'; return; }
    this.ev.push({ type: 'finisher', by: w });
    this.fall((1 - w) as 0 | 1, f.facing * (m.blow?.vx ?? 11), m.blow?.vy ?? 8);
    l.wbArm = 1;
  }

  /**
   * The time is up and the winner has had two more seconds to go over and end it (see `finaleControl`), and still has
   * not, held up in the air or caught in something: the loser topples over.
   */
  private finaleTick() {
    const s = this.s;
    if (s.phase !== 'finale' || s.phaseTicks < FINALE.ticks + FINALE.late) return;
    const w = s.roundWinner as 0 | 1;
    const f = s.fighters[w], l = s.fighters[1 - w];
    if (f.state === 'attack' && f.move === 'finisher') return;
    this.fall((1 - w) as 0 | 1, -l.facing * 0.8, 2);
  }

  /** The dazed loser goes down for good. */
  private fall(i: 0 | 1, vx: number, vy: number) {
    const s = this.s;
    const l = s.fighters[i];
    l.health = 0;
    this.go(l, 'launched');
    l.stateTicks = 0;
    l.reel = 'body';
    l.kdOnLand = 1;
    l.y = Math.max(l.y, 0.01);
    l.vx = vx;
    l.vy = vy;
    this.ev.push({ type: 'ko', loser: i });
    s.phase = 'ko';
    s.phaseTicks = 0;
  }

  /** Practice: meter flows back, and a fighter left alone for a while is as good as new. */
  private practise() {
    for (const f of this.s.fighters) {
      f.meter = Math.min(MAX_METER, f.meter + PRACTICE.meter);
      if (f.calm >= PRACTICE.heal && !HELD_STATES.includes(f.state)) { f.health = f.maxHealth; f.burstUsed = 0; }
    }
  }

  private endRound() {
    const s = this.s;
    const w = s.roundWinner === -1 ? 2 : s.roundWinner;
    s.phase = 'roundEnd';
    s.phaseTicks = 0;
    s.hitstop = 0;
    s.projectiles = [];
    let perfect = false;
    if (w === 0 || w === 1) {
      const f = s.fighters[w];
      f.wins++;
      perfect = f.health >= f.maxHealth;
      f.state = 'win';
      f.move = null;
      f.stateTicks = 0;
      f.vx = 0;
    }
    for (const f of s.fighters) f.combo = 0;
    this.ev.push({ type: 'roundEnd', winner: w, perfect });
  }

  // ------------------------------------------------------------------ save / load

  save(): Uint8Array {
    const s = this.s;
    const w = new Writer();
    w.u8(7); // format version
    w.i32(s.tick); w.u8(PHASES.indexOf(s.phase)); w.i32(s.phaseTicks); w.i32(s.round); w.i32(s.timer);
    w.i8(s.roundWinner); w.i8(s.matchWinner); w.i32(s.hitstop); w.i32(s.nextId); w.u32(s.rng);
    w.f64(s.clash); w.i32(s.clashTicks); w.i32(s.ends[0]); w.i32(s.ends[1]);
    for (const f of s.fighters) {
      for (const k of F_FLOAT) w.f64(f[k]);
      for (const k of F_INT) w.i32(f[k]);
      w.i32(f.recharge[0]); w.i32(f.recharge[1]);
      w.u8(STATES.indexOf(f.state));
      w.u8(REELS.indexOf(f.reel));
      w.u8(f.move ? MOVE_SLOTS.indexOf(f.move) + 1 : 0);
    }
    w.u16(s.projectiles.length);
    for (const p of s.projectiles) {
      w.i32(p.id); w.u8(p.owner); w.u8(KINDS.indexOf(p.kind));
      w.f64(p.x); w.f64(p.y); w.f64(p.vx); w.f64(p.vy);
      w.i32(p.ticks); w.i32(p.hitsLeft); w.i32(p.cd); w.i32(p.power);
      w.f64(p.size); w.f64(p.aim); w.u8(p.crown); w.u8(p.latched); w.u8(p.n); w.u8(p.stale); w.u8(p.cut);
    }
    w.u8(s.props.length);
    for (const p of s.props) {
      w.i32(p.id); w.u8(PROP_KINDS.indexOf(p.kind)); w.u8(SKINS.indexOf(p.skin)); w.u8(PROP_STATES.indexOf(p.state)); w.i8(p.owner);
      w.f64(p.x); w.f64(p.y); w.f64(p.vx); w.f64(p.vy); w.f64(p.reach); w.f64(p.home);
      w.i32(p.ticks); w.i32(p.returns); w.i32(p.since); w.u8(p.mask); w.u8(p.lob);
    }
    return w.finish();
  }

  load(bytes: Uint8Array): void {
    const s = this.s;
    const r = new Reader(bytes);
    if (r.u8() !== 7) throw new Error('DuelSim.load: unknown save format');
    s.tick = r.i32(); s.phase = PHASES[r.u8()]; s.phaseTicks = r.i32(); s.round = r.i32(); s.timer = r.i32();
    s.roundWinner = r.i8() as DuelState['roundWinner']; s.matchWinner = r.i8() as DuelState['matchWinner'];
    s.hitstop = r.i32(); s.nextId = r.i32(); s.rng = r.u32();
    s.clash = r.f64(); s.clashTicks = r.i32(); s.ends = [r.i32(), r.i32()];
    for (const f of s.fighters) {
      for (const k of F_FLOAT) f[k] = r.f64();
      for (const k of F_INT) (f as unknown as Record<string, number>)[k] = r.i32();
      f.recharge = [r.i32(), r.i32()];
      f.state = STATES[r.u8()];
      f.reel = REELS[r.u8()];
      const m = r.u8();
      f.move = m ? MOVE_SLOTS[m - 1] : null;
    }
    const count = r.u16();
    const list: Proj[] = [];
    for (let k = 0; k < count; k++) {
      const id = r.i32(), owner = r.u8() as 0 | 1, kind = KINDS[r.u8()];
      const x = r.f64(), y = r.f64(), vx = r.f64(), vy = r.f64();
      const ticks = r.i32(), hitsLeft = r.i32(), cd = r.i32(), power = r.i32();
      const size = r.f64(), aim = r.f64(), crown = r.u8(), latched = r.u8(), n = r.u8(), stale = r.u8(), cut = r.u8();
      list.push({ id, owner, kind, x, y, vx, vy, ticks, hitsLeft, cd, power, size, aim, crown, latched, n, stale, cut });
    }
    s.projectiles = list;
    s.props = Array.from({ length: r.u8() }, () => {
      const id = r.i32(), kind = PROP_KINDS[r.u8()], skin = SKINS[r.u8()], state = PROP_STATES[r.u8()], owner = r.i8() as StageProp['owner'];
      const x = r.f64(), y = r.f64(), vx = r.f64(), vy = r.f64(), reach = r.f64(), home = r.f64();
      return { id, kind, skin, state, owner, x, y, vx, vy, reach, home, ticks: r.i32(), returns: r.i32(), since: r.i32(), mask: r.u8(), lob: r.u8() };
    });
  }
}

/** Little-endian writer with 64-bit floats, so positions survive a save exactly. */
class Writer {
  private buf = new ArrayBuffer(512);
  private view = new DataView(this.buf);
  private o = 0;
  private need(n: number) {
    if (this.o + n <= this.buf.byteLength) return;
    const next = new ArrayBuffer(Math.max(this.buf.byteLength * 2, this.o + n));
    new Uint8Array(next).set(new Uint8Array(this.buf, 0, this.o));
    this.buf = next;
    this.view = new DataView(next);
  }
  u8(v: number) { this.need(1); this.view.setUint8(this.o, v); this.o += 1; }
  i8(v: number) { this.need(1); this.view.setInt8(this.o, v); this.o += 1; }
  u16(v: number) { this.need(2); this.view.setUint16(this.o, v, true); this.o += 2; }
  i32(v: number) { this.need(4); this.view.setInt32(this.o, v, true); this.o += 4; }
  u32(v: number) { this.need(4); this.view.setUint32(this.o, v, true); this.o += 4; }
  f64(v: number) { this.need(8); this.view.setFloat64(this.o, v, true); this.o += 8; }
  finish() { return new Uint8Array(this.buf.slice(0, this.o)); }
}

class Reader {
  private view: DataView;
  private o = 0;
  constructor(b: Uint8Array) { this.view = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  u8() { const v = this.view.getUint8(this.o); this.o += 1; return v; }
  i8() { const v = this.view.getInt8(this.o); this.o += 1; return v; }
  u16() { const v = this.view.getUint16(this.o, true); this.o += 2; return v; }
  i32() { const v = this.view.getInt32(this.o, true); this.o += 4; return v; }
  u32() { const v = this.view.getUint32(this.o, true); this.o += 4; return v; }
  f64() { const v = this.view.getFloat64(this.o, true); this.o += 8; return v; }
}
