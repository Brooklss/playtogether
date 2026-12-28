/**
 * What waits at the two ends of a stage. Somebody driven hard into an end wall
 * sets off what stands there: it hurts them once more, does something to them
 * that a bare wall does not, and then needs time before it can go off again.
 * Both ends of a stage are the same, and so is what they do to either side.
 *
 * Only plain numbers here. Units: ticks, m/s, points of damage.
 */

/**
 * What it does to whoever is thrown into it:
 *
 *  shock  comes down on their feet at the wall, shaking, open for `stun` ticks
 *  blast  thrown high up in front of the wall: time for two more hits in the air
 *  hurl   flung back across the stage, over the head of whoever sent them there: hurts most, but the corner is lost
 *  floor  goes down and stays down `stun` ticks longer than from any other blow
 *  slam   struck into the floor by the wall and bounced off it, a moment later than one expects: one more hit
 *  wash   carried out of the corner, and lands on their feet, off balance for `stun` ticks
 */
export type EndKind = 'shock' | 'blast' | 'hurl' | 'floor' | 'slam' | 'wash';
export interface EndHazard {
  kind: EndKind;
  dmg: number;
  /** Freeze when it goes off. */
  stop: number;
  /** Speeds it sends them off with: away from the wall, and up. */
  vx: number;
  vy: number;
  stun: number;
  /** One line for the players: what it is and what it does. */
  hint: string;
}

/** By stage, in the order of STAGE_LIST. */
export const END_HAZARDS: EndHazard[] = [
  { kind: 'shock', dmg: 55, stop: 16, vx: 0.8, vy: -4, stun: 46, hint: 'The rail at each end is live: slam them into it and they stand there shaking.' },
  { kind: 'blast', dmg: 58, stop: 16, vx: 1.6, vy: 14, stun: 0, hint: 'Gas burns under the road blocks: slam them in and it throws them high.' },
  { kind: 'hurl', dmg: 74, stop: 18, vx: 10, vy: 7.5, stun: 0, hint: 'The mesh at each end is charged: slam them in and it hurls them back across the hall.' },
  { kind: 'floor', dmg: 66, stop: 17, vx: 1.2, vy: 3.5, stun: 26, hint: 'The crash barriers give way: slam them in and they stay down for longer.' },
  { kind: 'slam', dmg: 57, stop: 16, vx: 2, vy: -20, stun: 0, hint: 'The container doors are loose: slam them in and the doors beat them into the roof.' },
  { kind: 'wash', dmg: 54, stop: 15, vx: 6.5, vy: 4.5, stun: 34, hint: 'The sea waits behind the boxes: slam them in and it sweeps them out of the corner, off balance.' },
];

/**
 * Speed along the stage at which a body has to meet the wall, and it has to be off its feet: a blow that sends them flying,
 * a throw that lets go, a lost clash. A shove along the floor bounces them off the wall as ever, and no more.
 */
export const END_SPEED = 6.5;
/** Ticks until it can go off again. */
export const END_REST = 1080;

/** Ids of the two in 'hazard' events, out of the way of those of the stage objects. */
export const END_ID = 100;
/** Which end an event is about: -1 = left, 1 = right, 0 = it is about a stage object. */
export const endOf = (e: { id: number }): -1 | 0 | 1 => (e.id === END_ID ? -1 : e.id === END_ID + 1 ? 1 : 0);
