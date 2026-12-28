/**
 * Crownbreakers: the contract between the simulation (`sim/`), the visuals
 * (`view/`) and the game shell (`game.ts`, `input.ts`, `view/hud.ts`).
 *
 * The fight happens on a line: x runs along the stage in metres (0 = centre),
 * y is height above the floor. Time is counted in ticks of 1/60 s. The
 * simulation is deterministic: the same state and the same inputs always give
 * the same next state, on every machine. It never touches the DOM, three.js,
 * Math.random or the clock.
 */
import type { FighterId } from '../config/fighters';

export const TICK_RATE = 60;
/** The walls: a fighter's centre stays within ±STAGE_HALF metres. */
export const STAGE_HALF = 9;
/** Fighters never drift further apart than this (the camera has to hold both). */
export const MAX_GAP = 11;
/** A standard health bar; each fighter's is MAX_HEALTH × their `health` factor. */
export const MAX_HEALTH = 1000;
export const MAX_METER = 100;

// ------------------------------------------------------------------ input

/** What one player holds down during one tick. `x` is absolute: -1 = screen left, 1 = screen right. */
export interface FighterInput {
  x: -1 | 0 | 1;
  up: boolean;
  down: boolean;
  light: boolean;
  heavy: boolean;
  special: boolean;
  block: boolean;
}

export const NO_INPUT: FighterInput = { x: 0, up: false, down: false, light: false, heavy: false, special: false, block: false };

/** One byte per input, for the network. */
export function packInput(i: FighterInput): number {
  return (i.x < 0 ? 1 : 0) | (i.x > 0 ? 2 : 0) | (i.up ? 4 : 0) | (i.down ? 8 : 0) | (i.light ? 16 : 0) | (i.heavy ? 32 : 0) | (i.special ? 64 : 0) | (i.block ? 128 : 0);
}
export function unpackInput(b: number): FighterInput {
  return { x: b & 1 ? -1 : b & 2 ? 1 : 0, up: !!(b & 4), down: !!(b & 8), light: !!(b & 16), heavy: !!(b & 32), special: !!(b & 64), block: !!(b & 128) };
}

// ------------------------------------------------------------------ moves

/**
 * How the body moves during an attack. The view has one animation per id and
 * plays it over the move's startup / active / recovery ticks.
 *
 *  jab        quick straight punch            strike     big committed swing with the prop
 *  kick       mid kick                        sweep      low leg sweep from a crouch
 *  uppercut   rising hit from a crouch        overhead   downward smash
 *  lunge      long forward thrust / charge    spin       spinning rise (anti-air)
 *  slam       two-handed hit on the ground    cast       throw or blow something forward
 *  throw      grab and hurl                   airkick    kick while jumping
 *  dive       steep feet-first dive           flurry     many fast hits
 *  vanish     duck away and reappear          crown      wind-up of a Crown Art
 *  slash      fast cut with a blade           stab       two-handed spear thrust
 *  toss       overarm throw (a knife)         eyebeam    braced, head forward, firing from the eyes
 *  tether     arm out firing a line, then hauling it in
 *  summon     arm raised, calling something down from the sky
 *  blast      open palm thrust forward        rise       shooting straight up, fist first
 *  salvo      hunched, firing from the back
 *
 * Close combat (hands, elbows, knees, feet):
 *  cross      rear-hand straight, hips through   hook       short arcing punch to the head
 *  backfist   whipping back of the fist          elbow      stepping horizontal elbow
 *  palm       open-hand thrust to the chest      shoulder   short shoulder barge
 *  headbutt   grab-range head strike             knee       rising knee to the body
 *  frontkick  straight push kick                 roundhouse turning kick to the ribs or head
 *  spinkick   spinning back kick                 axekick    leg lifted high, heel dropped
 *  flyknee    leaping knee                       slide      low sliding kick along the floor
 *  leap       leaping overhand punch
 *
 * Two-handed polearm (the storm vane):
 *  butt       short jab with the butt end            arc        wide level swing, head first
 *  arcback    the swing brought back, rising         scoop      from behind, under and up
 *  crossram   charge behind the level shaft          vaultkick  both feet, hanging off the planted shaft
 *  polevault  up and over on the planted shaft, coming down with an overhead
 *
 * Steel cable (Highwire):
 *  barswing   both hands on a line from above, both feet swung in
 *  anchor     a hook thrown underarm along its line, then reeled in after it, boots first
 *  overswing  up on a line and over the rival's head, a kick on the way down
 *  cradle     lines thrown from every side, and three swings through the middle
 */
export type AnimId = 'jab' | 'strike' | 'kick' | 'sweep' | 'uppercut' | 'overhead' | 'lunge' | 'spin' | 'slam' | 'cast' | 'throw' | 'airkick' | 'dive' | 'flurry' | 'vanish' | 'crown'
  | 'slash' | 'stab' | 'toss' | 'eyebeam' | 'tether' | 'summon' | 'blast' | 'rise' | 'salvo'
  | 'cross' | 'hook' | 'backfist' | 'elbow' | 'palm' | 'shoulder' | 'headbutt' | 'knee' | 'frontkick' | 'roundhouse' | 'spinkick' | 'axekick' | 'flyknee' | 'slide' | 'leap'
  | 'butt' | 'arc' | 'arcback' | 'scoop' | 'crossram' | 'vaultkick' | 'polevault'
  | 'barswing' | 'anchor' | 'overswing' | 'cradle';

/**
 * Which move a fighter is doing. Every fighter has all of them.
 *
 *  light → light2 → light3   pressing Light again during a light continues the string
 *  heavy → heavy2            pressing Heavy again during a heavy adds the ender
 *  forwardLight              toward + Light: a stepping strike that closes distance
 *  forwardHeavy              toward + Heavy out of throw range: a slow, big hit that breaks a guard
 *  dashAttack                Light or Heavy during a dash
 *  throw / backThrow         toward / away + Heavy up close; backThrow swaps sides
 */
export type MoveSlot =
  | 'light' | 'light2' | 'light3' | 'heavy' | 'heavy2' | 'forwardLight' | 'forwardHeavy'
  | 'crouchLight' | 'crouchHeavy' | 'airLight' | 'airHeavy' | 'dashAttack'
  | 'throw' | 'backThrow' | 'special1' | 'special2' | 'crownArt'
  | 'finisher'; // the match-ending blow, only in the 'finale' phase
export const MOVE_SLOTS: MoveSlot[] = [
  'light', 'light2', 'light3', 'heavy', 'heavy2', 'forwardLight', 'forwardHeavy',
  'crouchLight', 'crouchHeavy', 'airLight', 'airHeavy', 'dashAttack',
  'throw', 'backThrow', 'special1', 'special2', 'crownArt', 'finisher',
];

/**
 * What a throw does with the rival, so the view can move both bodies together.
 *
 *  slam      lifted overhead and driven into the floor in front
 *  toss      hauled over the hip and thrown away
 *  suplex    clasped from the front, arched over backwards and dropped behind
 *  shoulder  loaded across the shoulders, spun and dumped
 *  knees     held by the neck for two knees, then shoved off
 *  spin      swung round by the arm and released
 */
export type ThrowStyle = 'slam' | 'toss' | 'suplex' | 'shoulder' | 'knees' | 'spin';

/**
 * Where a hit landed, for the reaction: head snaps back, body folds over the
 * hit, legs are taken away, the whole body is spun round, crumples on the
 * spot (stun), or is lifted off the floor.
 */
export type ReelKind = 'none' | 'head' | 'body' | 'legs' | 'spin' | 'crumple' | 'lift';

/** Where a hit lands: `low` must be blocked crouching, `high` (jump-ins, overheads) standing, `mid` either way. */
export type HitLevel = 'low' | 'mid' | 'high';

/**
 * The part of a move the view and the HUD need. `sim/moves.ts` exports
 * `MOVES: Record<MoveKey, Record<MoveSlot, MoveDef>>`; the simulation may
 * keep richer private data (hitboxes, cancels) next to it.
 */
export interface MoveDef {
  name: string;
  anim: AnimId;
  /** Ticks before it can hit, while it can hit, and before the fighter can act again. */
  startup: number;
  active: number;
  recovery: number;
  /** Damage of the whole move if every hit lands. */
  damage: number;
  /** How far in front of the fighter it reaches, in metres (for the view's arm and prop extension). */
  reach: number;
  level: HitLevel;
  /** Kind of the projectile it creates, if any. */
  projectile?: ProjectileKind;
  /** Throws only: what happens to the rival, and the tick (from the move's start) they are let go or hit the floor. */
  throwStyle?: ThrowStyle;
  releaseTick?: number;
  /** Ticks (from the move's start) at which each hit of the move can land, for multi-hit moves; the view times its strikes to them. */
  hitTicks?: number[];
  /** Specials only: ticks before the same special can be used again (shown as a recharge on the HUD). */
  recharge?: number;
}

// ------------------------------------------------------------------ state

export type FighterStateName =
  | 'intro'      // walking on before a round
  | 'idle' | 'walk' | 'crouch' | 'jump' | 'dash' | 'backdash'
  | 'attack'     // `move` says which
  | 'block' | 'crouchBlock'
  | 'hit'        // reeling on the ground
  | 'launched'   // knocked into the air
  | 'down'       // lying on the floor
  | 'getup'
  | 'thrown'     // held by the rival's throw
  | 'hover'      // hanging in the air (heroes that fly)
  | 'pulled'     // being hauled in by a tether
  | 'wallBounce' // thrown back off the edge of the stage, open to one more hit
  | 'parry'      // just turned a hit aside (blocked at the last moment); free to act almost at once
  | 'stagger'    // off balance and open: was parried, or had the guard broken
  | 'dodge'      // slipping through an attack; cannot be hit
  | 'clash'      // locked against the rival after two heavy blows met; both mash to win the shove
  | 'burst'      // breaking out of a combo with a shockwave (costs meter)
  | 'taunt'      // showing off: open to attack, gains meter if it finishes
  | 'grab'       // picking up, holding or throwing a stage object
  | 'dazed'      // beaten and swaying in the 'finale' phase, waiting for the final blow
  | 'ko' | 'win';

export interface FighterState {
  /** Index into FIGHTERS. */
  fighter: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 1 = facing screen right. */
  facing: 1 | -1;
  health: number;
  /** Top of this fighter's bar. */
  maxHealth: number;
  /** 0…MAX_METER; fills by hitting, being hit and blocking. */
  meter: number;
  state: FighterStateName;
  /** The attack in progress while `state` is 'attack'; otherwise null. */
  move: MoveSlot | null;
  /** Ticks since `state` (or the current `move`) began. */
  stateTicks: number;
  /** Hits landed in the current combo (0 or 1 = no combo to show). */
  combo: number;
  /** How the last hit landed on this fighter; set when entering 'hit', 'launched' or 'stagger', 'none' otherwise. */
  reel: ReelKind;
  /** Ticks until special1 and special2 can be used again (0 = ready). */
  recharge: [number, number];
  /** 0…100: how varied this fighter's recent offence has been. High style fills the meter faster; repeating one move drops it. */
  style: number;
  /** Id of the stage object in hand, or -1. */
  holding: number;
  /** Rounds won this match. */
  wins: number;
}

export type ProjectileKind =
  | 'boulder' // Ironroot: a rock falling from the sky (its shadow shows where)
  | 'spike'   // Ironroot: a stone spike bursting from the floor (Kiln: a low one)
  | 'knife'   // Zephyra: a thrown dagger (Quip: one that comes back)
  | 'beam'    // Helia: a beam from her eyes; `x, y` is where it starts, `size` how far it reaches
  | 'tether'  // Tessel: the tip of her line; it runs back to her wrist
  | 'swarm'   // Tessel: drone tiles that follow
  | 'hive'    // Tessel: the wide wall of tiles of Full Mosaic
  | 'blast'   // Ramjack: a bolt from his palm
  | 'rocket'  // Ramjack: a rocket from his back, arcing down
  | 'bolt'    // Thunderhead: a mark on the floor at `x` that lightning strikes; `size` = how far it has built (0…1; it strikes at 1)
  | 'storm'   // Thunderhead: the storm cell of The Herd Arrives, which makes bolts; it touches nobody itself
  | 'hook';   // Highwire: the hook at the end of her cable; the cable runs back to her hand

export interface Projectile {
  /** Unique within a round, so the view can keep its mesh. */
  id: number;
  /** 0 or 1: who made it. */
  owner: 0 | 1;
  kind: ProjectileKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Ticks it has existed. */
  ticks: number;
  /**
   * Kind-specific length in metres: how far a beam reaches from `x` (along
   * `vx`'s sign, or downward at an angle when `vy` is not 0), how tall a
   * spike has grown. For a bolt, how far its mark has built (0…1). 0 for
   * everything else.
   */
  size: number;
}

export type DuelPhase =
  | 'intro'      // "Round 2" … both walk on, nobody can act
  | 'fight'
  | 'finale'     // the match is won: the loser is 'dazed' and the winner has a few seconds to land a 'finisher'
  | 'ko'         // the last hit landed; slow motion, nobody can act
  | 'roundEnd'   // the winner's pose
  | 'matchEnd';  // somebody has enough rounds

/**
 * Things on the stage that fighters can use. What each one looks like is up
 * to the stage (`skin`); how it behaves is its `kind`:
 *
 *  throwable  lies on the floor; picked up with Light+Heavy together, then thrown with Light (straight) or Heavy (lobbed)
 *  explosive  struck by any attack it slides away along the floor and blows up on the first fighter it meets, or when its fuse runs out
 *  hazard     a fixed spot that comes alive now and then (a warning first), hurting anyone standing in it
 */
export type PropKind = 'throwable' | 'explosive' | 'hazard';
/** How the stage dresses a prop: each stage uses a couple of these. */
export type PropSkin = 'dish' | 'steamvent' | 'cardoor' | 'barrel' | 'canister' | 'coil' | 'speaker' | 'sparkjet' | 'strapbox' | 'fuelcan' | 'livewire' | 'lifering' | 'gasbottle' | 'breaker';

export interface StageProp {
  /** Unique within a round. */
  id: number;
  kind: PropKind;
  skin: PropSkin;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /**
   * idle     waiting on the floor (a hazard: asleep)
   * held     in a fighter's hands (`owner`)
   * flying   thrown or sliding; can hit
   * warning  a hazard about to fire
   * active   a hazard firing
   * broken   used up; fades and comes back later in the round, or not at all
   */
  state: 'idle' | 'held' | 'flying' | 'warning' | 'active' | 'broken';
  /** Who holds or last launched it (-1 = nobody). */
  owner: -1 | 0 | 1;
  /** Ticks in the current `state`. */
  ticks: number;
  /** Half-width in metres of the area a hazard covers; 0 for the others. */
  reach: number;
}

export interface DuelState {
  tick: number;
  phase: DuelPhase;
  /** Ticks since `phase` began. */
  phaseTicks: number;
  /** 1-based. */
  round: number;
  /** Ticks left on the round clock. */
  timer: number;
  fighters: [FighterState, FighterState];
  projectiles: Projectile[];
  /** Winner of the round that just ended (-1 = none yet, 2 = draw). */
  roundWinner: -1 | 0 | 1 | 2;
  /** Winner of the match (-1 while it is still going). */
  matchWinner: -1 | 0 | 1;
  /** Ticks both fighters stay frozen after a hit (the simulation counts it down itself). */
  hitstop: number;
  /** Stage objects in play this round. */
  props: StageProp[];
  /** The hazard at the left and the right end of the stage (see `sim/ends.ts`): ticks until it can go off again, 0 = ready. */
  ends: [number, number];
  /**
   * The shove while both fighters are in 'clash': -1 = fighter 0 is being
   * pushed over, 1 = fighter 1 is, 0 = level. `clashTicks` counts down to the
   * moment it is decided (0 = no clash).
   */
  clash: number;
  clashTicks: number;
}

// ------------------------------------------------------------------ events

/** Things that happened during a tick, for sound, sparks, camera shake and the announcer. */
export type DuelEvent =
  | { type: 'hit'; by: 0 | 1; x: number; y: number; damage: number; heavy: boolean; blocked: boolean; projectile: boolean; /** Landed while the rival was starting an attack. */ counter?: boolean }
  /** A hit was turned aside at the last moment; the attacker is staggered. */
  | { type: 'parry'; by: 0 | 1; x: number; y: number }
  /** A guard was broken by a forwardHeavy. */
  | { type: 'guardBreak'; who: 0 | 1; x: number; y: number }
  | { type: 'dodge'; who: 0 | 1; x: number }
  /** Two heavy blows met; the shove begins. `clashEnd` names who won it (2 = nobody: they broke apart). */
  | { type: 'clash'; x: number; y: number }
  | { type: 'clashEnd'; winner: 0 | 1 | 2; x: number; y: number }
  /** A fighter broke out of a combo. */
  | { type: 'burst'; who: 0 | 1; x: number; y: number }
  /** A taunt finished (meter gained) or was started. */
  | { type: 'taunt'; who: 0 | 1; done: boolean }
  /** A throw was escaped. */
  | { type: 'throwEscape'; who: 0 | 1; x: number; y: number }
  /** A special was pressed while still recharging. */
  | { type: 'notReady'; who: 0 | 1; slot: 'special1' | 'special2' }
  /** Stage objects: picked up, thrown, struck into motion, blown up or broken, and a hazard warning / firing. */
  | { type: 'propGrab' | 'propThrow'; who: 0 | 1; id: number }
  | { type: 'propKick'; who: 0 | 1; id: number; x: number; y: number }
  | { type: 'propBreak'; id: number; x: number; y: number; explosion: boolean }
  | { type: 'hazard'; id: number; x: number; stage: 'warning' | 'active' }
  // (The hazards at the two ends of the stage are told the same way when they go off: 'active', with END_ID for the left one
  // and END_ID + 1 for the right one in place of a prop's id; see `endOf` in ends.ts. What it did to somebody is a 'hit' before it.)
  /** The match-winning hit landed: the finale begins. Then the final blow itself, if the winner takes it. */
  | { type: 'finale'; winner: 0 | 1 }
  | { type: 'finisher'; by: 0 | 1 }
  | { type: 'swing'; by: 0 | 1; slot: MoveSlot }
  | { type: 'special'; by: 0 | 1; slot: 'special1' | 'special2' }
  | { type: 'crownArt'; by: 0 | 1 }
  | { type: 'throw'; by: 0 | 1 }
  | { type: 'projectile'; owner: 0 | 1; kind: ProjectileKind; x: number; y: number }
  | { type: 'jump' | 'land' | 'dash' | 'knockdown'; who: 0 | 1; x: number }
  /** A fighter slammed into the edge of the stage, or was driven into the floor and bounced. */
  | { type: 'wallBounce' | 'groundBounce'; who: 0 | 1; x: number; y: number }
  /** A projectile hit the floor or the wall and broke (boulder, spike, rocket, knife), or a bolt struck its mark. */
  | { type: 'impact'; kind: ProjectileKind; x: number; y: number }
  | { type: 'round'; n: number }
  | { type: 'fight' }
  | { type: 'ko'; loser: 0 | 1 }
  | { type: 'timeUp' }
  | { type: 'roundEnd'; winner: 0 | 1 | 2; perfect: boolean }
  | { type: 'matchEnd'; winner: 0 | 1 };

// ------------------------------------------------------------------ the three parts

export interface DuelOptions {
  /** Index into FIGHTERS for player 1 (starts on the left) and player 2. */
  fighters: [number, number];
  /** Rounds needed to win the match. */
  roundsToWin: number;
  /** Length of a round in seconds. */
  roundSeconds: number;
  seed: number;
  /** Which stage the fight is on (index into the stage list), so the right objects are placed. Default 0. */
  stage?: number;
  /** Practice: nobody can be knocked out, health and meter refill, the clock stands still. */
  practice?: boolean;
  /** A stated advantage per side, for the final of the Crown Circuit (see ladder.ts). Never set online. */
  boost?: [SideBoost | null, SideBoost | null];
}

/** Factors on what a fighter has anyway: 1.25 = a quarter more. */
export interface SideBoost {
  /** On the health they start every round with. */
  health?: number;
  /** On the Crown meter they earn by fighting (a taunt pays the same to everybody). */
  meter?: number;
}

/**
 * The simulation, implemented by `DuelSim` in `sim/duel.ts`:
 *
 *   new DuelSim(options: DuelOptions)
 */
export interface IDuelSim {
  readonly options: DuelOptions;
  /** The live state. Read it; only `step` and `load` change it. */
  readonly state: DuelState;
  /** Advance one tick. Returns what happened, in order. */
  step(inputs: [FighterInput, FighterInput]): DuelEvent[];
  /** The whole state as bytes (snapshots, rollback). `load(save())` changes nothing. */
  save(): Uint8Array;
  load(bytes: Uint8Array): void;
}

/** What a computer-controlled fighter presses; `sim/ai.ts` exports `cpuInput`. */
export type CpuInput = (state: DuelState, me: 0 | 1, skill: number, memory: CpuMemory) => FighterInput;
/** Scratch space the AI keeps between ticks (create with `newCpuMemory(seed)` from `sim/ai.ts`). */
export interface CpuMemory { [key: string]: number }

export interface DuelViewOptions {
  blood?: boolean;
  /** Index into FIGHTERS and into OUTFITS for each side. */
  fighters: [number, number];
  outfits: [number, number];
  /** The colour each player picked on the home page (used by the "My colour" outfit). */
  colors: [string, string];
  /** Which stage to build (index into STAGES exported by `view/stage.ts`). */
  stage: number;
  /** Rounds needed to win the match, so the stage knows the deciding round (default 2). */
  roundsToWin?: number;
}

/**
 * The visuals, implemented by `DuelView` in `view/stage.ts`:
 *
 *   new DuelView(core: RenderCore, options: DuelViewOptions)
 *
 * It owns the scene and camera and calls `core.setView` itself.
 */
export interface IDuelView {
  /** Draw `state`. `events` are those of the ticks since the last call; `dt` is the frame time in seconds. */
  update(state: DuelState, events: DuelEvent[], dt: number): void;
  /** Screen position (CSS pixels) of a point on the stage, for HUD elements that follow a fighter. */
  project(x: number, y: number): { x: number; y: number };
  dispose(): void;
}

export type { FighterId };
