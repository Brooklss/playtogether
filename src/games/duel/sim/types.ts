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
 */
export type AnimId = 'jab' | 'strike' | 'kick' | 'sweep' | 'uppercut' | 'overhead' | 'lunge' | 'spin' | 'slam' | 'cast' | 'throw' | 'airkick' | 'dive' | 'flurry' | 'vanish' | 'crown'
  | 'slash' | 'stab' | 'toss' | 'eyebeam' | 'tether' | 'summon' | 'blast' | 'rise' | 'salvo';

/** Which move a fighter is doing. Every fighter has all of them. */
export type MoveSlot = 'light' | 'heavy' | 'crouchLight' | 'crouchHeavy' | 'airLight' | 'airHeavy' | 'throw' | 'special1' | 'special2' | 'crownArt';
export const MOVE_SLOTS: MoveSlot[] = ['light', 'heavy', 'crouchLight', 'crouchHeavy', 'airLight', 'airHeavy', 'throw', 'special1', 'special2', 'crownArt'];

/** Where a hit lands: `low` must be blocked crouching, `high` (jump-ins, overheads) standing, `mid` either way. */
export type HitLevel = 'low' | 'mid' | 'high';

/**
 * The part of a move the view and the HUD need. `sim/moves.ts` exports
 * `MOVES: Record<FighterId, Record<MoveSlot, MoveDef>>`; the simulation may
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
  /** Rounds won this match. */
  wins: number;
}

export type ProjectileKind =
  | 'boulder' // Ironroot: a rock falling from the sky (its shadow shows where)
  | 'spike'   // Ironroot: a stone spike bursting from the floor
  | 'knife'   // Zephyra: a thrown dagger
  | 'beam'    // Helia: a beam from her eyes; `x, y` is where it starts, `size` how far it reaches
  | 'tether'  // Tessel: the tip of her line; it runs back to her wrist
  | 'swarm'   // Tessel: drone tiles that follow
  | 'hive'    // Tessel: the wide wall of tiles of Full Mosaic
  | 'blast'   // Ramjack: a bolt from his palm
  | 'rocket'; // Ramjack: a rocket from his back, arcing down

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
   * spike has grown. 0 for everything else.
   */
  size: number;
}

export type DuelPhase =
  | 'intro'      // "Round 2" … both walk on, nobody can act
  | 'fight'
  | 'ko'         // the last hit landed; slow motion, nobody can act
  | 'roundEnd'   // the winner's pose
  | 'matchEnd';  // somebody has enough rounds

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
}

// ------------------------------------------------------------------ events

/** Things that happened during a tick, for sound, sparks, camera shake and the announcer. */
export type DuelEvent =
  | { type: 'hit'; by: 0 | 1; x: number; y: number; damage: number; heavy: boolean; blocked: boolean; projectile: boolean }
  | { type: 'swing'; by: 0 | 1; slot: MoveSlot }
  | { type: 'special'; by: 0 | 1; slot: 'special1' | 'special2' }
  | { type: 'crownArt'; by: 0 | 1 }
  | { type: 'throw'; by: 0 | 1 }
  | { type: 'projectile'; owner: 0 | 1; kind: ProjectileKind; x: number; y: number }
  | { type: 'jump' | 'land' | 'dash' | 'knockdown'; who: 0 | 1; x: number }
  /** A fighter slammed into the edge of the stage, or was driven into the floor and bounced. */
  | { type: 'wallBounce' | 'groundBounce'; who: 0 | 1; x: number; y: number }
  /** A projectile hit the floor or the wall and broke (boulder, spike, rocket, knife). */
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
