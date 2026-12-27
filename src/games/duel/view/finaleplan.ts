/**
 * What happens in each hero's finishing sequence, told in ticks: which of the
 * hero's own moves is struck when, what every blow does to the rival, where the
 * camera stands, and what the last blow takes off.
 *
 * The simulation knows only the ticks of the blows (`hitTicks` in sim/moves.ts);
 * everything here is worked out from the tick alone, so it looks the same
 * online and in the replay. The poses that are nobody's ordinary move are in
 * finishers.ts, under the names used here.
 */
import type { FighterId, FighterInfo } from '../config/fighters';
import type { MoveSlot } from '../sim/types';
import { MOVES } from '../sim/moves';
import type { Cut } from './sever';

/** Everybody on the roster has a sequence of their own; guests share the ticks of the hero whose moves they use. */
export type FinaleKey = FighterId | 'strait' | 'quip' | 'raze' | 'kiln';
export const finaleKey = (i: FighterInfo): FinaleKey => i.variant ?? i.id;

/** One stretch of the hero's part: an ordinary move, or poses made for this (`keys`: a name in finishers.ts). */
export interface Act {
  /** Tick it begins (not before the freeze of the blow before it is over: two ticks after that at the least). */
  t: number;
  slot?: MoveSlot;
  keys?: string;
  /** Which blow of the sequence it lands; or, for a move that lands none, the tick its own moment comes (`h`). */
  k?: number; h?: number;
  /** Facing the other way (from behind the rival). */
  turn?: boolean;
  /** Metres to the rival at the blow. Left out: worked out for this body, so that the blow touches. */
  gap?: number;
  /** How far the blow goes in (+) or stays short (m) when that is worked out. */
  in?: number;
  /** Struck lower than usual (m). */
  low?: number;
  /** The right arm raised by so much at the blow (radians): a straight that has to reach the chin (more of it for somebody taller). */
  high?: number;
}
/** Where the hero is drawn: metres from the rival (negative: beyond them) and off the floor. The blows are points of their own. */
export interface Way { t: number; gap?: number; up?: number }

/** What a body can be made to do. */
export type Reel = 'dazed' | 'head' | 'body' | 'legs' | 'twist' | 'buckle' | 'fold' | 'lift' | 'stagger' | 'reach' | 'arched' | 'launched' | 'down' | 'kneel' | 'slump' | 'pulled';
/** The rival's part: from tick `t` they are in `at`, and pass over into `to`. */
export interface Take {
  t: number; at: Reel; to: Reel;
  /** Ticks they stay as they were struck, and take to become the second. */
  hold?: number; ease?: number;
  /** Off the floor at the end of it (m), and how much higher on the way; ticks that takes (else until the next). */
  up?: number; high?: number; dur?: number;
  /** Knocked this far from where they stood (m, away from the hero). */
  x?: number;
  /** Turned about their own axis, and pitched back (radians), from … to. */
  yaw?: [number, number]; tip?: [number, number];
}

/** What a blow does to the picture. `cut`: it opens the skin. `k` 0…1: how hard. */
export interface Beat { k: number; cut?: boolean; fx?: FinaleFx }
export type FinaleFx = 'stone' | 'strike' | 'bolt' | 'cannon' | 'light' | 'ember' | 'tile' | 'fold' | 'wind' | 'line' | 'ground';

/** A place for the camera, from tick `t` on. */
export interface Shot {
  t: number;
  /** Radians round the two of them: + = on the rival's side looking back at the hero, - = over the hero's shoulder. */
  yaw: number;
  /** Metres of the scene that fill the height of the picture, and how high the lens is. */
  h: number; eye: number;
  /** Whom it is about: 0 the hero … 1 the rival. */
  on?: number;
  /** Tilt, and how far it goes on round and closes in, per second. */
  roll?: number; drift?: number; push?: number;
  /** Close work: it need not hold both of them. */
  tight?: boolean;
  /** Goes there instead of cutting. */
  soft?: boolean;
  /** Middle of the picture (m), if the bodies do not say it. */
  y?: number;
}

export interface FinalePlan {
  name: string;
  acts: Act[]; way: Way[]; takes: Take[]; beats: Beat[]; shots: Shot[];
  /** What the last blow can take off. */
  cuts: Cut[];
}

const PLANS: Record<FinaleKey, FinalePlan> = {
  // Ribs, jaw, brow; a stamp that brings the floor up under them; and as they come down again the two halves of the quarry meet.
  ironroot: {
    name: 'The Quarry Closes',
    acts: [{ t: 0, slot: 'light3', k: 0 }, { t: 34, slot: 'crouchHeavy', k: 1 }, { t: 55, slot: 'heavy', k: 2 }, { t: 80, keys: 'stamp', k: 3, gap: 1.25 }, { t: 98, keys: 'clap', k: 4 }],
    way: [{ t: 0, gap: 1.05 }, { t: 40, gap: 0.9 }, { t: 62, gap: 1.15 }, { t: 112, gap: 1.05 }, { t: 136, gap: 0.98 }],
    takes: [{ t: 28, at: 'body', to: 'buckle' }, { t: 50, at: 'lift', to: 'stagger', high: 0.42, dur: 19, ease: 16, tip: [-0.15, 0] }, { t: 72, at: 'head', to: 'kneel', ease: 13 }, { t: 96, at: 'lift', to: 'arched', hold: 8, ease: 20, up: 0.12, high: 1.05, tip: [-0.35, -0.05], yaw: [0, 0.5] }],
    beats: [{ k: 0.6, fx: 'stone' }, { k: 0.8, fx: 'stone' }, { k: 0.9 }, { k: 0.9, fx: 'ground' }, { k: 1, fx: 'stone' }],
    shots: [{ t: 0, yaw: -0.35, h: 2.7, eye: 0.8, drift: -0.2 }, { t: 28, yaw: 0.45, h: 2.35, eye: 0.6 }, { t: 50, yaw: 0.6, h: 2.6, eye: 0.35, soft: true }, { t: 72, yaw: -0.65, h: 2.4, eye: 1.5, roll: 0.05 }, { t: 96, yaw: 0.5, h: 3.4, eye: 0.35, push: 0.5 }, { t: 146, yaw: 0.55, h: 2.6, eye: 0.6, roll: -0.05 }],
    cuts: ['head'],
  },
  // Four rakes, each hand in turn and then both; the talons go in under the ribs and lift; and what the first cuts drew, the last pulls apart.
  raze: {
    name: 'The Rift Opens',
    acts: [{ t: 0, keys: 'rakeR', k: 0 }, { t: 33, keys: 'rakeL', k: 1 }, { t: 55, keys: 'rakeX', k: 2 }, { t: 78, keys: 'gaff', k: 3, gap: 0.98 }, { t: 98, keys: 'tear', k: 4, gap: 0.68 }],
    way: [{ t: 0, gap: 1.1 }, { t: 40, gap: 1.05 }, { t: 62, gap: 1.2 }, { t: 88, gap: 1.05 }, { t: 118, gap: 0.7 }, { t: 138, gap: 0.68 }],
    takes: [{ t: 28, at: 'twist', to: 'dazed', yaw: [0.35, 0] }, { t: 50, at: 'twist', to: 'dazed', yaw: [-0.45, 0] }, { t: 72, at: 'stagger', to: 'buckle' }, { t: 96, at: 'lift', to: 'arched', hold: 10, ease: 18, up: 0.62, dur: 22, tip: [0.05, -0.1] }],
    beats: [{ k: 0.6, cut: true }, { k: 0.7, cut: true }, { k: 0.85, cut: true }, { k: 1, cut: true }, { k: 1, cut: true }],
    shots: [{ t: 0, yaw: -0.3, h: 2.7, eye: 0.7 }, { t: 28, yaw: -0.6, h: 2.2, eye: 1.3, roll: 0.06 }, { t: 50, yaw: 0.6, h: 2.2, eye: 0.7, roll: -0.06 }, { t: 72, yaw: 0.15, h: 2.5, eye: 0.6, soft: true }, { t: 96, yaw: 0.62, h: 3.0, eye: 0.35, drift: -0.35, push: 0.55 }, { t: 146, yaw: -0.15, h: 2.9, eye: 0.7 }],
    cuts: ['half'],
  },
  // Shoulder, brow, both fists: each one opens another crack in him. Then he takes them in his arms, and the door of the kiln is shut.
  kiln: {
    name: 'Door of the Kiln',
    acts: [{ t: 0, slot: 'forwardLight', k: 0, gap: 0.82 }, { t: 33, slot: 'forwardHeavy', k: 1 }, { t: 54, slot: 'heavy2', k: 2, gap: 0.98 }, { t: 78, keys: 'seize', k: 3, gap: 0.6 }, { t: 98, keys: 'crush', k: 4, gap: 0.5 }],
    way: [{ t: 0, gap: 1.2 }, { t: 40, gap: 1.0 }, { t: 60, gap: 1.05 }, { t: 88, gap: 0.8 }, { t: 116, gap: 0.5 }],
    takes: [{ t: 28, at: 'body', to: 'stagger', x: 0.25 }, { t: 50, at: 'head', to: 'dazed', x: 0.4, ease: 14 }, { t: 72, at: 'buckle', to: 'slump', x: 0.4 }, { t: 96, at: 'reach', to: 'dazed', hold: 6, ease: 22, up: 0.45, dur: 20, x: 0.4, tip: [0, -0.08] }],
    beats: [{ k: 0.7, fx: 'ember' }, { k: 0.8, fx: 'ember' }, { k: 0.9, fx: 'ground' }, { k: 0.8, fx: 'ember' }, { k: 1, fx: 'ember' }],
    shots: [{ t: 0, yaw: -0.4, h: 2.9, eye: 0.5 }, { t: 28, yaw: 0.35, h: 2.6, eye: 0.6 }, { t: 50, yaw: 0.55, h: 2.2, eye: 1.2, soft: true }, { t: 72, yaw: -0.6, h: 2.6, eye: 0.5 }, { t: 96, yaw: 0.1, h: 2.8, eye: 0.9, drift: 0.4, push: 0.4 }, { t: 146, yaw: 0.3, h: 2.9, eye: 0.6 }],
    cuts: ['half'],
  },
  // Two cuts and a heel, both blades up under them, one more where they hang; she lands beyond them, and nothing moves. Then the blades are flicked clean.
  zephyra: {
    name: 'Every Leaf at Once',
    acts: [{ t: 0, slot: 'light', k: 0 }, { t: 20, slot: 'light2', k: 1 }, { t: 32, slot: 'heavy', k: 2 }, { t: 46, slot: 'crouchHeavy', k: 3 }, { t: 63, slot: 'airHeavy', k: 4 }, { t: 78, keys: 'past', k: 5, gap: -1.55 }],
    way: [{ t: 0, gap: 1.2 }, { t: 56, up: 0 }, { t: 64, gap: 0.95, up: 0.3 }, { t: 74, up: 0.72 }, { t: 84, gap: -0.5, up: 0.7 }, { t: 92, gap: -1.45, up: 0 }, { t: 118, gap: -1.55 }],
    takes: [{ t: 18, at: 'twist', to: 'dazed', yaw: [0.3, 0], ease: 8 }, { t: 30, at: 'twist', to: 'dazed', yaw: [-0.35, 0], ease: 8 }, { t: 42, at: 'head', to: 'buckle', ease: 10 }, { t: 58, at: 'lift', to: 'launched', up: 0.85, high: 0.1, ease: 10, tip: [-0.1, -0.4] }, { t: 74, at: 'arched', to: 'launched', hold: 10, ease: 24, up: 0.35, high: 0.5, tip: [-0.5, -0.25], yaw: [0, 0.4] }],
    beats: [{ k: 0.45, cut: true, fx: 'wind' }, { k: 0.5, cut: true, fx: 'wind' }, { k: 0.7 }, { k: 0.8, cut: true, fx: 'wind' }, { k: 0.8, cut: true, fx: 'wind' }, { k: 1, cut: true, fx: 'wind' }],
    shots: [{ t: 0, yaw: -0.3, h: 2.6, eye: 0.7 }, { t: 18, yaw: 0.45, h: 2.2, eye: 0.8 }, { t: 42, yaw: -0.5, h: 2.5, eye: 0.6 }, { t: 58, yaw: -0.2, h: 3.0, eye: 0.35, soft: true }, { t: 84, yaw: 0.62, h: 2.9, eye: 0.75, on: 0.55, push: 0.45, drift: -0.12 }, { t: 120, yaw: 0.5, h: 3.0, eye: 0.6, on: 0.6 }],
    cuts: ['half'],
  },
  // A heel, two cuts, a heel on the crown of the head; over the top of them and a cut on landing; a word in their ear; and the scissors close.
  quip: {
    name: 'The Last Word',
    acts: [{ t: 0, slot: 'light3', k: 0 }, { t: 20, slot: 'light', k: 1 }, { t: 32, slot: 'light2', k: 2 }, { t: 43, slot: 'forwardHeavy', k: 3 }, { t: 61, slot: 'light', k: 4, turn: true, low: 0.36, in: 0.12 }, { t: 80, keys: 'scissors', k: 5, gap: -0.52 }],
    way: [{ t: 0, gap: 1.2 }, { t: 60, gap: 0.95, up: 0 }, { t: 66, gap: 0.1, up: 0.95 }, { t: 71, gap: -0.8, up: 0 }, { t: 92, gap: -0.55 }, { t: 112, gap: -0.52 }, { t: 122, gap: -0.55 }, { t: 138, gap: -1.25 }],
    takes: [{ t: 18, at: 'head', to: 'dazed', yaw: [0.4, 0], ease: 8 }, { t: 30, at: 'twist', to: 'dazed', yaw: [-0.3, 0], ease: 8 }, { t: 42, at: 'body', to: 'buckle', ease: 10 }, { t: 58, at: 'buckle', to: 'slump', hold: 2, ease: 12 }, { t: 74, at: 'kneel', to: 'kneel', ease: 16 }],
    beats: [{ k: 0.65 }, { k: 0.45, cut: true }, { k: 0.5, cut: true }, { k: 0.85 }, { k: 0.6, cut: true }, { k: 1, cut: true }],
    shots: [{ t: 0, yaw: -0.35, h: 2.6, eye: 0.6 }, { t: 18, yaw: 0.5, h: 2.25, eye: 0.8, roll: 0.05 }, { t: 42, yaw: -0.4, h: 2.4, eye: 1.3 }, { t: 58, yaw: 0.1, h: 2.8, eye: 0.45, soft: true }, { t: 86, yaw: -0.62, h: 1.9, eye: 0.95, tight: true, push: 0.3, drift: 0.12, y: 1.15 }, { t: 120, yaw: -0.4, h: 2.8, eye: 0.6 }],
    cuts: ['head'],
  },
  // Knee, heel, and up with them on one fist; both hands send them back to the ground. She stays up there and takes the light in, and gives it back all at once.
  helia: {
    name: 'The Sun Goes In',
    acts: [{ t: 0, slot: 'light3', k: 0 }, { t: 26, slot: 'heavy2', k: 1 }, { t: 50, slot: 'special2', k: 2, high: -0.9 }, { t: 70, slot: 'airHeavy', k: 3 }, { t: 90, keys: 'gather' }, { t: 114, slot: 'special1', k: 4, gap: 1.75 }],
    way: [{ t: 0, gap: 1.0 }, { t: 54, gap: 0.8 }, { t: 58, up: 0 }, { t: 64, up: 0.05 }, { t: 76, gap: 0.75, up: 1.3 }, { t: 84, up: 1.3 }, { t: 104, gap: 1.6, up: 1.35 }, { t: 134, up: 1.15 }, { t: 160, gap: 1.6, up: 0 }],
    takes: [{ t: 22, at: 'body', to: 'dazed' }, { t: 42, at: 'body', to: 'stagger', x: 0.2, ease: 14 }, { t: 64, at: 'lift', to: 'launched', x: 0.2, up: 1.15, high: 0.12, tip: [-0.1, -0.5] }, { t: 84, at: 'lift', to: 'down', x: 0.2, hold: 2, ease: 8, up: 0, dur: 9 }, { t: 100, at: 'down', to: 'kneel', x: 0.2, hold: 2, ease: 24, up: 0 }],
    beats: [{ k: 0.6 }, { k: 0.8 }, { k: 0.8, fx: 'light' }, { k: 0.9, fx: 'light' }, { k: 1, cut: true, fx: 'light' }],
    shots: [{ t: 0, yaw: -0.3, h: 2.6, eye: 0.7 }, { t: 22, yaw: 0.45, h: 2.4, eye: 0.7 }, { t: 42, yaw: -0.4, h: 2.7, eye: 0.6 }, { t: 64, yaw: -0.15, h: 3.2, eye: 0.35, soft: true }, { t: 92, yaw: 0.55, h: 2.2, eye: 1.6, on: 0.05, tight: true, push: 0.4, drift: -0.2 }, { t: 122, yaw: -0.5, h: 3.7, eye: 1.7 }, { t: 134, yaw: -0.4, h: 3.6, eye: 0.7, soft: true }],
    cuts: ['half'],
  },
  // From the front; from behind; the legs from the front again; and up off the back of the haft. Then from as far away as the stage allows, once, through.
  foldwalker: {
    name: 'No Way Out but Through',
    acts: [{ t: 0, slot: 'light', k: 0 }, { t: 31, slot: 'light2', k: 1, turn: true, gap: -0.72 }, { t: 50, slot: 'crouchHeavy', k: 2 }, { t: 72, slot: 'heavy', k: 3, turn: true }, { t: 98, keys: 'level' }, { t: 114, slot: 'special1', k: 4 }],
    way: [{ t: 0, gap: 1.9 }, { t: 30, gap: 1.75 }, { t: 31, gap: -1.35 }, { t: 49, gap: -1.35 }, { t: 50, gap: 1.85 }, { t: 71, gap: 1.8 }, { t: 72, gap: -1.8 }, { t: 97, gap: -1.8 }, { t: 98, gap: 3.6 }, { t: 122, gap: 3.6 }],
    takes: [{ t: 22, at: 'body', to: 'dazed' }, { t: 42, at: 'reach', to: 'buckle', x: -0.12 }, { t: 62, at: 'legs', to: 'launched', high: 0.35, up: 0.1, ease: 12, tip: [0, -0.7] }, { t: 84, at: 'arched', to: 'launched', hold: 6, ease: 26, up: 0.03, high: 0.95, tip: [-0.7, -0.1] }],
    beats: [{ k: 0.6, cut: true }, { k: 0.7, fx: 'fold' }, { k: 0.7 }, { k: 0.85, fx: 'fold' }, { k: 1, cut: true, fx: 'fold' }],
    shots: [{ t: 0, yaw: -0.4, h: 2.8, eye: 0.7 }, { t: 22, yaw: 0.3, h: 2.6, eye: 0.7 }, { t: 42, yaw: -0.4, h: 2.7, eye: 0.6 }, { t: 62, yaw: 0.35, h: 2.7, eye: 0.35 }, { t: 84, yaw: 0, h: 3.2, eye: 0.4, soft: true }, { t: 100, yaw: -0.8, h: 2.9, eye: 1.3, on: 0.35, push: 0.5, drift: 0.2 }, { t: 132, yaw: 0.5, h: 3.1, eye: 0.6, on: 0.8 }],
    cuts: ['half', 'head'],
  },
  // Ankle, chin, the wheel, the knee: four corners. A line goes out to them where they lie back from it, and the last piece is reeled into place.
  tessel: {
    name: 'The Last Tile',
    acts: [{ t: 0, slot: 'crouchLight', k: 0 }, { t: 27, slot: 'crouchHeavy', k: 1 }, { t: 46, slot: 'heavy', k: 2 }, { t: 68, slot: 'forwardHeavy', k: 3 }, { t: 92, slot: 'special1', h: 104 }, { t: 124, slot: 'light3', k: 4 }],
    way: [{ t: 0, gap: 1.1 }, { t: 52, gap: 1.2 }, { t: 74, gap: 1.15 }, { t: 94, gap: 1.6 }, { t: 104, gap: 1.75 }, { t: 124, gap: 1.35 }],
    takes: [{ t: 22, at: 'legs', to: 'dazed' }, { t: 42, at: 'lift', to: 'stagger', high: 0.5, dur: 19, ease: 14, tip: [-0.2, 0] }, { t: 64, at: 'buckle', to: 'kneel', ease: 12 }, { t: 86, at: 'head', to: 'stagger', x: 1.1, high: 0.25, dur: 14, ease: 14 }, { t: 106, at: 'pulled', to: 'pulled', x: 1.0, dur: 6 }, { t: 116, at: 'pulled', to: 'pulled', x: 0, dur: 20, high: 0.12, up: 0.1 }],
    beats: [{ k: 0.5 }, { k: 0.75, fx: 'tile' }, { k: 0.85, fx: 'tile' }, { k: 0.85 }, { k: 1, fx: 'tile' }],
    shots: [{ t: 0, yaw: -0.3, h: 2.6, eye: 0.35 }, { t: 22, yaw: 0.4, h: 2.4, eye: 0.6 }, { t: 42, yaw: 0.5, h: 2.7, eye: 0.35, soft: true }, { t: 64, yaw: -0.55, h: 2.5, eye: 1.4, roll: 0.05 }, { t: 86, yaw: -0.2, h: 2.9, eye: 0.5, soft: true }, { t: 104, yaw: -0.75, h: 2.6, eye: 1.0, push: 0.3, drift: 0.5 }, { t: 136, yaw: 0.45, h: 2.7, eye: 0.6 }],
    cuts: ['head'],
  },
  // Jab, hook, ram; the lid comes off with an uppercut, and the palm cannon at arm's length. The cord is pulled till it catches, and all of it goes down one arm.
  ramjack: {
    name: 'Full Head of Steam',
    acts: [{ t: 0, slot: 'light', k: 0 }, { t: 20, slot: 'light2', k: 1 }, { t: 32, slot: 'heavy', k: 2 }, { t: 47, slot: 'light3', k: 3 }, { t: 66, slot: 'special1', k: 4, in: -0.12 }, { t: 88, keys: 'cord' }, { t: 114, slot: 'heavy', k: 5, high: 0.45 }],
    way: [{ t: 0, gap: 1.05 }, { t: 52, gap: 0.9 }, { t: 72, gap: 1.05 }, { t: 90, gap: 2.1 }, { t: 119, gap: 2.35 }],
    takes: [{ t: 18, at: 'head', to: 'dazed', ease: 8 }, { t: 30, at: 'twist', to: 'dazed', ease: 8, yaw: [-0.3, 0] }, { t: 42, at: 'body', to: 'buckle', x: 0.15, ease: 10 }, { t: 60, at: 'lift', to: 'stagger', x: 0.15, high: 0.4, up: 0.05, ease: 14, tip: [-0.2, 0] }, { t: 80, at: 'body', to: 'dazed', x: 1.5, high: 0.3, up: 0, dur: 16, hold: 14, ease: 16, tip: [-0.1, 0] }],
    beats: [{ k: 0.45 }, { k: 0.55 }, { k: 0.75 }, { k: 0.8 }, { k: 0.95, fx: 'cannon' }, { k: 1, fx: 'cannon' }],
    shots: [{ t: 0, yaw: -0.3, h: 2.6, eye: 0.7 }, { t: 18, yaw: 0.4, h: 2.2, eye: 0.8 }, { t: 42, yaw: 0.55, h: 2.3, eye: 0.5, soft: true }, { t: 60, yaw: -0.45, h: 2.6, eye: 0.4 }, { t: 80, yaw: -0.15, h: 3.0, eye: 0.6, soft: true }, { t: 92, yaw: 0.6, h: 2.1, eye: 0.7, on: 0, tight: true, push: 0.35 }, { t: 114, yaw: -0.3, h: 2.8, eye: 0.6, push: 0.4 }, { t: 128, yaw: 0.4, h: 2.8, eye: 0.6 }],
    cuts: ['head'],
  },
  // Jab, cross, the hook to the body, the uppercut, the hook upstairs. He steps back, lowers his hands and lets them stand there. One right hand.
  strait: {
    name: 'The Long Count',
    acts: [{ t: 0, slot: 'light', k: 0 }, { t: 20, slot: 'heavy', k: 1, high: 0.4 }, { t: 32, slot: 'light2', k: 2, low: 0.2 }, { t: 47, slot: 'light3', k: 3, low: 0.18 }, { t: 65, slot: 'light2', k: 4 }, { t: 86, keys: 'count' }, { t: 114, slot: 'heavy', k: 5, high: 0.45 }],
    way: [{ t: 0, gap: 1.05 }, { t: 52, gap: 0.88 }, { t: 72, gap: 0.95 }, { t: 96, gap: 1.55 }, { t: 116, gap: 1.5 }],
    takes: [{ t: 18, at: 'head', to: 'dazed', ease: 7 }, { t: 30, at: 'head', to: 'stagger', ease: 8 }, { t: 42, at: 'body', to: 'buckle', ease: 10 }, { t: 60, at: 'head', to: 'stagger', high: 0.12, dur: 10, ease: 12, tip: [-0.15, 0] }, { t: 80, at: 'twist', to: 'dazed', hold: 7, ease: 22, yaw: [-0.8, 0] }],
    beats: [{ k: 0.45 }, { k: 0.65 }, { k: 0.7 }, { k: 0.85 }, { k: 0.8 }, { k: 1 }],
    shots: [{ t: 0, yaw: -0.35, h: 2.5, eye: 1.1 }, { t: 30, yaw: 0.45, h: 2.1, eye: 0.9 }, { t: 60, yaw: 0.6, h: 2.2, eye: 0.5, soft: true }, { t: 80, yaw: -0.5, h: 2.2, eye: 1.3, roll: 0.05 }, { t: 92, yaw: 0.75, h: 2.3, eye: 1.0, push: 0.35, drift: -0.15 }, { t: 128, yaw: -0.35, h: 2.6, eye: 0.7 }],
    cuts: ['head'],
  },
  // The wide arc; the head of it dragged up under them; caught on the backswing and thrown down. He asks the sky, and it answers; then he goes up to fetch the rest.
  thunderhead: {
    name: 'Weather Closes In',
    acts: [{ t: 0, slot: 'heavy', k: 0 }, { t: 32, slot: 'heavy2', k: 1 }, { t: 56, slot: 'light3', k: 2 }, { t: 78, keys: 'ask', k: 3, gap: 1.5 }, { t: 98, keys: 'storm', k: 4, high: 0.75 }],
    way: [{ t: 0, gap: 1.8 }, { t: 40, gap: 1.6 }, { t: 60, gap: 1.6 }, { t: 88, gap: 1.5 }, { t: 122, gap: 2.0, up: 0 }, { t: 138, gap: 1.75, up: 1.35 }, { t: 146, up: 0 }],
    takes: [{ t: 26, at: 'head', to: 'dazed', x: 0.15 }, { t: 48, at: 'lift', to: 'launched', x: 0.15, up: 0.3, high: 0.5, tip: [-0.1, -0.5] }, { t: 70, at: 'arched', to: 'down', x: 0.3, hold: 2, ease: 10, up: 0, dur: 11 }, { t: 94, at: 'arched', to: 'kneel', x: 0.3, hold: 9, ease: 18, high: 0.3, up: 0, dur: 18 }],
    beats: [{ k: 0.75, fx: 'bolt' }, { k: 0.8 }, { k: 0.85, fx: 'bolt' }, { k: 1, fx: 'strike' }, { k: 1, fx: 'strike' }],
    shots: [{ t: 0, yaw: -0.4, h: 2.9, eye: 0.7 }, { t: 26, yaw: 0.35, h: 2.7, eye: 0.6 }, { t: 48, yaw: 0.5, h: 3.0, eye: 0.35, soft: true }, { t: 70, yaw: -0.5, h: 2.8, eye: 1.4 }, { t: 88, yaw: 0.1, h: 3.4, eye: 0.35 }, { t: 112, yaw: 0.6, h: 3.4, eye: 0.35, drift: -0.3 }, { t: 146, yaw: 0.35, h: 3.0, eye: 0.6 }],
    cuts: ['head'],
  },
  // Toe, heel, both boots off the bar. The hook goes round them and up over a beam; hand over hand; and then she jumps, and there is only one way for the line to go.
  highwire: {
    name: 'No Net',
    acts: [{ t: 0, slot: 'light', k: 0 }, { t: 24, slot: 'light3', k: 1 }, { t: 45, slot: 'heavy', k: 2 }, { t: 65, slot: 'special1', k: 3, gap: 2.0 }, { t: 88, keys: 'hoist', k: 4, gap: 1.35 }],
    way: [{ t: 0, gap: 1.3 }, { t: 52, gap: 1.3 }, { t: 72, gap: 1.9 }, { t: 92, gap: 1.7 }, { t: 112, gap: 1.35 }, { t: 116, up: 0 }, { t: 124, gap: 1.35, up: 0.7 }, { t: 132, up: 0 }],
    takes: [{ t: 20, at: 'body', to: 'dazed' }, { t: 38, at: 'twist', to: 'dazed', yaw: [0.5, 0] }, { t: 58, at: 'body', to: 'stagger', x: 0.45, ease: 12 }, { t: 80, at: 'body', to: 'pulled', x: 0.45, ease: 10, dur: 8 }, { t: 92, at: 'pulled', to: 'arched', hold: 2, ease: 16, x: 0.2, up: 0.85, dur: 26, tip: [0, -0.3] }],
    beats: [{ k: 0.5 }, { k: 0.75 }, { k: 0.85 }, { k: 0.6, fx: 'line' }, { k: 1, cut: true, fx: 'line' }],
    shots: [{ t: 0, yaw: -0.3, h: 2.6, eye: 0.6 }, { t: 20, yaw: 0.4, h: 2.4, eye: 0.7 }, { t: 58, yaw: -0.4, h: 2.8, eye: 0.6 }, { t: 80, yaw: -0.6, h: 2.8, eye: 1.0, drift: 0.2, soft: true }, { t: 96, yaw: 0.35, h: 3.5, eye: 0.35, push: 0.3, drift: -0.15 }, { t: 132, yaw: 0.2, h: 3.4, eye: 0.5 }],
    cuts: ['half'],
  },
};

export const finalePlan = (key: FinaleKey): FinalePlan => PLANS[key];

/** The ticks a hero's blows land on. */
export const finaleHits = (id: FighterId): number[] => MOVES[id].finisher.hitTicks!;

/** What the hero is doing on tick `t`. */
export function actAt(p: FinalePlan, t: number): number { let n = 0; while (n < p.acts.length - 1 && t >= p.acts[n + 1].t) n++; return n; }

/** An ordinary move inside the sequence runs on its own clock: its tick on tick `t`. It is hurried (or drawn out) up to the blow and goes at its own pace after it. */
export function slotTick(id: FighterId, a: Act, hits: number[], t: number): number {
  const m = MOVES[id][a.slot!], s = Math.max(1, m.hitTicks?.[0] ?? m.startup), h = a.k !== undefined ? hits[a.k] : a.h ?? a.t + s;
  return t < h ? s * Math.max(0, t - a.t) / Math.max(1, h - a.t) : s + t - h;
}

const smooth = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

/** Where the rival is, and what becomes of them, on tick `t`. */
export interface Suffering { n: number; w: number; x: number; up: number; yaw: number; tip: number; since: number }
export function suffering(p: FinalePlan, t: number, last: number, out: Suffering): Suffering {
  const T = p.takes;
  let n = -1;
  while (n < T.length - 1 && t > T[n + 1].t) n++;
  out.n = n; out.w = out.x = out.up = out.yaw = out.tip = out.since = 0;
  if (n < 0) return out;
  const a = T[n], b = T[n - 1], q = out.since = t - a.t, end = (T[n + 1]?.t ?? last) - a.t, u = Math.min(1, q / Math.max(1, a.dur ?? end)), v = 1 - (1 - u) * (1 - u);
  const hold = a.hold ?? 4;
  out.w = smooth((q - hold) / Math.max(1, a.ease ?? end * 0.6));
  const x0 = b?.x ?? 0, y0 = b?.up ?? 0;
  out.x = x0 + ((a.x ?? 0) - x0) * v;
  out.up = Math.max(0, y0 + ((a.up ?? 0) - y0) * u + 4 * (a.high ?? 0) * u * (1 - u));
  const w = smooth(q / Math.max(1, end));
  if (a.yaw) out.yaw = a.yaw[0] + (a.yaw[1] - a.yaw[0]) * w;
  if (a.tip) out.tip = a.tip[0] + (a.tip[1] - a.tip[0]) * w;
  return out;
}

/**
 * A sequence takes more floor than a blow does: near a wall both of them drift inwards while it goes on, so that nobody
 * is drawn inside it. Metres to move both on tick `t`; the rival stands at `x`, `f` is the way the hero faces, `wall` how far out a body can be.
 */
export function drift(p: FinalePlan, hits: number[], t: number, x: number, f: number, wall: number): number {
  let near = 0.8, past = 0; // (how far the hero gets on this side of them, and how far either gets on the other)
  for (const w of p.way) if (w.gap !== undefined) { near = Math.max(near, w.gap); past = Math.max(past, -w.gap); }
  for (const a of p.acts) if (a.gap !== undefined) past = Math.max(past, -a.gap);
  for (const k of p.takes) past = Math.max(past, k.x ?? 0);
  const right = f > 0 ? past : near, left = f > 0 ? near : past, to = Math.max(left - wall, Math.min(wall - right, x)) - x;
  return to * smooth((t - hits[0]) / Math.max(1, hits[hits.length - 3] - hits[0]));
}

/** The camera's place on tick `t`. */
export function shotAt(p: FinalePlan, t: number): number { let n = 0; while (n < p.shots.length - 1 && t > p.shots[n + 1].t) n++; return n; }
