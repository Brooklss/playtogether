/**
 * Vocabulary shared by the level files, the rules and the pictures.
 *
 * Everything in `sim/` must give exactly the same result on every computer
 * (both players run the whole game and only exchange key presses), so it uses
 * nothing but + - * / and Math.sqrt/abs/min/max/floor. No sin, no hypot, no random.
 */
export const DT = 1 / 60;

/** Input bits, one number per hero and frame. */
export const L = 1, R = 2, U = 4, D = 8, JUMP = 16, SKILL = 32, POWER = 64, CALL = 128, RESET = 256, ATTACK = 512;
/** Set while the bow is aimed by mouse, stick or finger; the eight bits above it say where to (0 = right, 64 = up). */
export const AIM = 1024, AIM_AT = 11, KEY_MASK = (1 << 19) - 1;
/** All 256 directions, x and y in turn. Rounded, so that every browser gets the very same numbers. */
export const DIRS = Array.from({ length: 512 }, (_, i) => Math.round((i % 2 ? Math.sin : Math.cos)(((i >> 1) / 128) * Math.PI) * 1e6) / 1e6);

/** Gravity for crates and creatures. */
export const G = 46;
/**
 * How brisk the heroes are. Speeds grow with this and accelerations with its square: every jump
 * keeps its height and width and only takes less time, so rooms never need to change with it.
 */
export const TEMPO = 1.12;
export const HERO_G = G * TEMPO * TEMPO;

/** The two heroes. */
export const BURR = 0, FILO = 1;
export type HeroId = 0 | 1;

/** Tiles. Burr can cling to rock, never to metal. Arrows stay stuck in soft bark. */
export const T = { EMPTY: 0, ROCK: 1, METAL: 2, BRANCH: 3, THORN_UP: 4, THORN_DOWN: 5, THORN_RIGHT: 6, THORN_LEFT: 7, IVY: 8, BARK: 9 } as const;

/** Signal expression, e.g. "a", "!a", "a&b", "a|b&!c". */
export type Expr = string;

export type EntDef =
  /** Something Burr can grow. `sun` buds only wake up (and stay alive) in light. */
  | { t: 'bud'; kind: 'ladder' | 'bridge' | 'bloom' | 'nerve'; dir?: 'u' | 'd' | 'l' | 'r'; len?: number; high?: number; sun?: boolean; to?: string; from?: Expr; sig?: string }
  /** Filo can leave his spark here. `hold` = seconds it stays live after he takes it back. */
  | { t: 'coil'; sig: string; hold?: number }
  | { t: 'plate'; sig: string; heavy?: boolean }
  | { t: 'lever'; sig: string; on?: boolean }
  | { t: 'door'; when: Expr }
  | { t: 'arc'; when?: Expr; on?: number; off?: number; phase?: number }
  | { t: 'lift'; dx?: number; dy?: number; when?: Expr; loop?: boolean; speed?: number; wait?: number }
  | { t: 'crate'; w?: number }
  /** Holds the crate with this letter in the air until it is cut (sword or arrow). */
  | { t: 'rope'; holds: string }
  /** Creature of the Hush. `sig` turns on when all with the same name are gone. With `when` it only rises from the ink then. */
  | { t: 'foe'; kind: 'blot' | 'wisp' | 'shell' | 'spit'; dir?: 1 | -1; hp?: number; sig?: string; when?: string }
  /** Brambles in the way: two cuts, or fire. `hard` = only fire. */
  | { t: 'thicket'; hard?: boolean }
  /** Answers only to an arrow. `hold` = seconds until it swings back. */
  | { t: 'target'; sig: string; hold?: number }
  /** A bowl of oil: a burning arrow or the lit sword sets it on fire. Gives light that is safe to stand in. */
  | { t: 'torch'; sig?: string; hold?: number; r?: number; on?: boolean }
  | { t: 'cable'; to: string; when?: Expr }
  | { t: 'fan'; when?: Expr; dir?: 'u' | 'l' | 'r'; power?: number; on?: number; off?: number; phase?: number }
  | { t: 'lamp'; when?: Expr; r?: number }
  | { t: 'crumble' }
  | { t: 'husk'; speed?: number; dir?: 1 | -1 }
  /** Overrides the water body that touches this letter: `alt` = change of height while `when` is on. */
  | { t: 'water'; when: Expr; alt: number; speed?: number }
  /** The Hush: a wave of darkness that moves in when `when` turns on. */
  | { t: 'tide'; dir: 'r' | 'u' | 'l'; speed: number; when?: Expr; delay?: number }
  | { t: 'latch'; when: Expr; sig: string }
  | { t: 'warden'; sig: string }
  | { t: 'point' };

export interface Line { who: 'burr' | 'filo' | 'echo'; text: string }

export interface ChamberDef {
  /** Picture of the room, one character per tile. See docs/ADDING_A_ROOTLIGHT_LEVEL.md. */
  map: string;
  ents?: Record<string, EntDef>;
  /** Machines without a place, like latches. */
  logic?: EntDef[];
  /** Whole room is under the Hush: stay in the light. */
  dark?: boolean;
  /** Someone falls: the whole room starts over (chases, boss). */
  strict?: boolean;
  /** Lines spoken when someone first comes near a letter ("[" = on arrival). */
  say?: Record<string, Line[]>;
  /** Shown while you are in the room for the first time. */
  hint?: string;
  /** Solution for the automatic play-through, see tests/rootlight. */
  solve?: string;
}

export interface LevelDef {
  id: string;
  name: string;
  chambers: ChamberDef[];
}

export interface MissionDef {
  name: string;
  biome: 'glasshouse' | 'waterworks' | 'stormcrown' | 'hush';
  music: string;
  /** Told before the first level. */
  story: string[];
  /** Told after the last level. */
  ending?: string[];
  levels: LevelDef[];
}

export type SimEvent =
  | 'jump' | 'walljump' | 'land' | 'dash' | 'hook' | 'unhook' | 'whip' | 'zip' | 'zipend' | 'splash' | 'stroke' | 'bounce' | 'glide'
  | 'grow' | 'wither' | 'asleep' | 'spark' | 'recall' | 'fizz' | 'lever' | 'plate' | 'door' | 'gate' | 'chamber' | 'done' | 'seed' | 'flip'
  | 'death' | 'respawn' | 'reset' | 'crumble' | 'thud' | 'call' | 'arc' | 'coil' | 'slam' | 'bound' | 'freed' | 'crack' | 'tide' | 'power'
  | 'slash' | 'shoot' | 'drawn' | 'wave' | 'stick' | 'splat' | 'perch' | 'unperch' | 'fire' | 'hit' | 'block' | 'kill' | 'hurt' | 'heal' | 'rise' | 'wary' | 'leap' | 'spit' | 'reflect'
  | 'target' | 'light' | 'burn' | 'cut' | 'rope' | 'burst';

export interface Ev { type: SimEvent; x: number; y: number; id: number; a: number }
