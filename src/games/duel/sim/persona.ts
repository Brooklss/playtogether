/**
 * Who the computer opponent is: how sharp it is at each skill (`handsFor`)
 * and how each hero likes to fight (`PERSONAS`). Only numbers; `ai.ts` reads
 * them the same way for everybody.
 */
import type { MoveKey } from '../config/fighters';

/** Ways to open an exchange. */
export type Opener =
  | 'jabs'      // walk up, the light string
  | 'step'      // toward + Light from just outside
  | 'low'       // crouching light
  | 'heavy'     // the heavy string from its full reach
  | 'rise'      // crouching heavy: launcher or sweep
  | 'breaker'   // toward + Heavy: breaks a guard
  | 'rush'      // dash attack
  | 'jump'      // jump in
  | 'throw'     // walk or dash into a throw
  | 'power1' | 'power2'
  | 'airshot';  // up, and shoot down from there
export const OPENERS: Opener[] = ['jabs', 'step', 'low', 'heavy', 'rise', 'breaker', 'rush', 'jump', 'throw', 'power1', 'power2', 'airshot'];

export interface Persona {
  /** Distance it likes to stand at between exchanges, in metres, and how far it sways about it. */
  range: number;
  sway: number;
  /** Ticks between two exchanges at normal skill. */
  tempo: number;
  /** On easy only: longer (above 1) or shorter pauses. Slow hands suit some heroes better than others, and this evens it out. */
  novice: number;
  /** 0…1: stays on the rival after an exchange instead of stepping out. */
  press: number;
  /** 0…1: gets out by dashing or jumping away after its own attack ("in and out"). */
  flit: number;
  /** 0…1: answers a strike it saw coming with one of its own instead of a guard. */
  trade: number;
  /** How often it goes for the recovery of something that missed. 1 = ordinary. */
  punish: number;
  /** How likely it is to raise its guard. 1 = ordinary. */
  guard: number;
  /** How likely it is to dodge, and to jump over things. 1 = ordinary. */
  agile: number;
  /** Fondness for stage objects and for showing off. 1 = ordinary. */
  tools: number;
  flair: number;
  /** How often each opener is chosen, against the others. */
  open: Partial<Record<Opener, number>>;
  /** Distances from which its powers are any use. */
  power1: [number, number];
  power2: [number, number];
  /** Which power ends a string that hit; whether it reaches a rival on the ground. */
  ender: 'special1' | 'special2';
  enderAirOnly?: boolean;
  /** Its answer to a jump. */
  antiAir: 'crouchHeavy' | 'heavy' | 'special2';
  /** The Crown Art reaches this far; `crownRaw` = good to use without a hit first. */
  crown: number;
  crownRaw: number;
  /** For whoever has a stance that answers a blow: how likely it is to take one it saw coming that way. */
  answer?: number;
}

export const PERSONAS: Record<MoveKey, Persona> = {
  // Walks forward and trades: he will take one to give one.
  ironroot: {
    range: 1.9, sway: 0.35, tempo: 34, novice: 1.15, press: 0.75, flit: 0.02, trade: 0.55, punish: 1, guard: 0.7, agile: 0.4, tools: 1.3, flair: 0.6,
    open: { jabs: 1.6, step: 1, low: 0.6, heavy: 2.4, rise: 0.6, breaker: 1.32, rush: 0.5, jump: 0.25, throw: 2.55, power1: 1.4, power2: 0.95 },
    power1: [2, 10], power2: [1.4, 4], ender: 'special2', antiAir: 'crouchHeavy', crown: 7, crownRaw: 0.5,
  },
  // In, two cuts, gone; comes from above as often as not.
  zephyra: {
    range: 3.1, sway: 1.1, tempo: 24, novice: 1, press: 0.25, flit: 0.7, trade: 0.1, punish: 1, guard: 0.7, agile: 2, tools: 0.6, flair: 1.2,
    open: { jabs: 1.6, step: 2.2, low: 0.9, heavy: 0.8, rise: 0.6, breaker: 0.42, rush: 2, jump: 2, throw: 1.05, power1: 1.2, power2: 1.6, airshot: 1.3 },
    power1: [2.4, 8], power2: [2.2, 4.8], ender: 'special2', antiAir: 'crouchHeavy', crown: 3.2, crownRaw: 0.25,
  },
  // Keeps her distance, hangs in the air and burns the floor.
  helia: {
    range: 5, sway: 0.9, tempo: 32, novice: 1, press: 0.15, flit: 0.7, trade: 0.15, punish: 1, guard: 1, agile: 1.2, tools: 0.8, flair: 1,
    open: { jabs: 0.8, step: 1.1, low: 0.4, heavy: 1, rise: 0.4, breaker: 0.48, rush: 0.8, jump: 0.8, throw: 0.9, power1: 2.6, power2: 1.4, airshot: 3.2 },
    power1: [3, 9.5], power2: [0, 1.25], ender: 'special2', antiAir: 'special2', crown: 8, crownRaw: 0.1,
  },
  // Pokes from the very end of the spear, and steps through when you wait for it.
  foldwalker: {
    range: 2.9, sway: 0.4, tempo: 38, novice: 0.87, press: 0.3, flit: 0.35, trade: 0, punish: 0.3, guard: 1, agile: 0.9, tools: 0.6, flair: 0.8,
    open: { jabs: 1.1, step: 1.2, low: 1.2, heavy: 2.2, rise: 1.3, breaker: 0.72, rush: 0.4, jump: 0.25, throw: 0.6, power1: 1.6, power2: 1.8 },
    power1: [2.7, 4.9], power2: [1.8, 7], ender: 'special1', antiAir: 'heavy', crown: 4.4, crownRaw: 0.3,
  },
  // Lets the tiles out and walks in behind them, or pulls the rival in.
  tessel: {
    range: 3.9, sway: 0.7, tempo: 32, novice: 0.93, press: 0.5, flit: 0.3, trade: 0.1, punish: 1, guard: 1, agile: 1.3, tools: 1.7, flair: 1,
    open: { jabs: 1.1, step: 0.9, low: 0.9, heavy: 1, rise: 0.8, breaker: 0.48, rush: 1, jump: 0.5, throw: 0.9, power1: 2.8, power2: 2.8 },
    power1: [2.2, 5.6], power2: [2.8, 9], ender: 'special2', antiAir: 'crouchHeavy', crown: 7, crownRaw: 0.4,
  },
  // Bullies: armoured crosses, barges and the clinch, with the cannon to cover the walk in.
  ramjack: {
    range: 1.7, sway: 0.4, tempo: 28, novice: 1.16, press: 0.8, flit: 0.03, trade: 0.45, punish: 1, guard: 0.7, agile: 0.4, tools: 1.1, flair: 0.8,
    open: { jabs: 1.6, step: 1, low: 0.5, heavy: 2, rise: 0.6, breaker: 1.56, rush: 1.2, jump: 0.25, throw: 3, power1: 1.6, power2: 1.5 },
    power1: [2.4, 9], power2: [1, 2.6], ender: 'special2', antiAir: 'crouchHeavy', crown: 9, crownRaw: 0.8,
  },
  // Marks the ground, then holds the middle with the vane while they walk off it.
  thunderhead: {
    range: 2.5, sway: 0.5, tempo: 34, novice: 0.94, press: 0.5, flit: 0.12, trade: 0.25, punish: 1, guard: 1, agile: 0.7, tools: 0.8, flair: 0.7,
    open: { jabs: 1.1, step: 1.1, low: 1, heavy: 2, rise: 1.4, breaker: 0.72, rush: 0.5, jump: 0.2, throw: 1.05, power1: 2.4, power2: 1.4 },
    power1: [2.8, 10], power2: [2.2, 5], ender: 'special2', enderAirOnly: true, antiAir: 'heavy', crown: 9, crownRaw: 0.9,
  },
  // Hovers at the end of her line; hooks in, a string of kicks, and out over the top.
  highwire: {
    range: 3.3, sway: 0.9, tempo: 28, novice: 0.85, press: 0.35, flit: 0.4, trade: 0.1, punish: 1, guard: 0.85, agile: 1.6, tools: 0.8, flair: 1.2,
    open: { jabs: 1.6, step: 1.7, low: 1, heavy: 1.4, rise: 0.8, breaker: 0.5, rush: 1.3, jump: 0.8, throw: 1, power1: 1.5, power2: 0.9 },
    power1: [2.2, 5.2], power2: [1.6, 5], ender: 'special1', antiAir: 'heavy', crown: 7, crownRaw: 0.4,
  },
  // Stands just inside your reach and waits for it; when it does not come, three to the body.
  strait: {
    range: 1.8, sway: 0.4, tempo: 28, novice: 1.1, press: 0.6, flit: 0.08, trade: 0.15, punish: 1.1, guard: 1, agile: 0.8, tools: 0.8, flair: 0.6,
    open: { jabs: 2.2, step: 1.2, low: 0.7, heavy: 1.6, rise: 0.6, breaker: 1.1, rush: 0.7, jump: 0.25, throw: 1.9, power1: 1.3, power2: 1.7 },
    power1: [0.95, 2.3], power2: [0.95, 2.4], ender: 'special2', antiAir: 'crouchHeavy', crown: 3, crownRaw: 0.4, answer: 0.6,
  },
  // Never quite where the knife is. Half of what he starts is a joke, and he follows the joke in.
  quip: {
    range: 3.4, sway: 1, tempo: 24, novice: 1, press: 0.35, flit: 0.55, trade: 0.1, punish: 1, guard: 0.7, agile: 1.8, tools: 1.2, flair: 2,
    open: { jabs: 1.8, step: 2.2, low: 1, heavy: 1.1, rise: 0.7, breaker: 0.5, rush: 1.8, jump: 1.3, throw: 1.2, power1: 2, power2: 1.5, airshot: 0.8 },
    power1: [2.2, 6], power2: [2, 5], ender: 'special1', antiAir: 'crouchHeavy', crown: 6, crownRaw: 0.6,
  },
  // Through you, round, and at you again from the other side.
  raze: {
    range: 2.4, sway: 0.7, tempo: 28, novice: 1.3, press: 0.6, flit: 0.2, trade: 0.3, punish: 1, guard: 0.7, agile: 1, tools: 0.8, flair: 0.6,
    open: { jabs: 1.8, step: 1.3, low: 0.7, heavy: 1.9, rise: 0.5, breaker: 0.8, rush: 1.1, jump: 0.6, throw: 1.3, power1: 1.1, power2: 2 },
    power1: [0, 1.6], power2: [1.7, 3.9], ender: 'special1', antiAir: 'crouchHeavy', crown: 3.2, crownRaw: 0.3,
  },
  // Comes on, and keeps coming.
  kiln: {
    range: 2, sway: 0.3, tempo: 34, novice: 1.35, press: 0.75, flit: 0.02, trade: 0.6, punish: 0.9, guard: 0.7, agile: 0.3, tools: 1.4, flair: 0.5,
    open: { jabs: 1.4, step: 1, low: 0.6, heavy: 2.2, rise: 0.6, breaker: 1.2, rush: 0.5, jump: 0.2, throw: 2.4, power1: 1.8, power2: 1.5 },
    power1: [2, 6.8], power2: [0.8, 2.5], ender: 'special1', antiAir: 'crouchHeavy', crown: 2.4, crownRaw: 0.8,
  },
};

/** How good the hands and the head are. Chances are 0…1. */
export interface Hands {
  /** Reaction delay in ticks: average, and how much it varies either way. */
  delay: number;
  spread: number;
  /** Pause between exchanges, against the hero's own tempo; and how long it stands there after its own attack. */
  pause: number;
  rest: number;
  /** Goes on with a string by habit, without having seen whether the last strike landed. */
  blind: number;
  /** Drops a string that is landing, per strike; ends one with something big (power, launch, air string). */
  drop: number;
  finish: number;
  /** Notices what is coming at all and does something about it; guards at the wrong height. */
  heed: number;
  wrong: number;
  /** Keeps a guard up when standing in the rival's reach. */
  wary: number;
  parry: number;
  dodge: number;
  antiAir: number;
  /** Uses the recovery of a strike that missed or was guarded. */
  punish: number;
  escape: number;
  burst: number;
  /** Learns: throws and breaks a guard that never comes down, and expects what it has seen three times running. */
  adapt: number;
  /** Uses the stage: picks things up, kicks them, keeps off a hazard. */
  tools: number;
  hazard: number;
  /** Misjudges a distance by up to this many metres. */
  misjudge: number;
  /** Presses per second in a clash. */
  mash: number;
  /** Uses the Crown Art when it is sure to land rather than when it is ready. */
  crownSense: number;
}

const EASY: Hands = {
  delay: 26, spread: 6, pause: 1.65, rest: 18, blind: 0.65, drop: 0.24, finish: 0.25, heed: 0.7, wrong: 0.3, wary: 0.25, parry: 0.04, dodge: 0.06, antiAir: 0.12,
  punish: 0.24, escape: 0.1, burst: 0.15, adapt: 0.15, tools: 0.45, hazard: 0.6, misjudge: 0.24, mash: 3.8, crownSense: 0.3,
};
const NORMAL: Hands = {
  delay: 17, spread: 5, pause: 1.5, rest: 2, blind: 0.45, drop: 0.08, finish: 0.6, heed: 0.93, wrong: 0.09, wary: 0.8, parry: 0.2, dodge: 0.2, antiAir: 0.55,
  punish: 0.78, escape: 0.7, burst: 0.45, adapt: 0.65, tools: 0.8, hazard: 0.88, misjudge: 0.12, mash: 5.8, crownSense: 0.7,
};
const HARD: Hands = {
  delay: 12, spread: 3, pause: 1, rest: 0, blind: 0.15, drop: 0.04, finish: 0.85, heed: 0.96, wrong: 0.04, wary: 0.85, parry: 0.3, dodge: 0.3, antiAir: 0.85,
  punish: 0.9, escape: 0.85, burst: 0.75, adapt: 0.95, tools: 1, hazard: 0.98, misjudge: 0.06, mash: 7.6, crownSense: 0.95,
};
/** The three skills of the menu, where they sit on the 0…1 scale; anything between is in between, anything below easy is easy. */
export const SKILLS: [number, Hands][] = [[0.25, EASY], [0.6, NORMAL], [1, HARD]];

export function handsFor(skill: number): Hands {
  if (skill <= SKILLS[0][0]) return EASY;
  if (skill >= 1) return HARD;
  const k = skill < SKILLS[1][0] ? 0 : 1, [a, lo] = SKILLS[k], [b, hi] = SKILLS[k + 1], t = (skill - a) / (b - a);
  return Object.fromEntries((Object.keys(lo) as (keyof Hands)[]).map((key) => [key, lo[key] + (hi[key] - lo[key]) * t])) as unknown as Hands;
}
