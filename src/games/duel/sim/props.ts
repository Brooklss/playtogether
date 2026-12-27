/**
 * Stage objects: where each stage puts them and how they behave. Every layout
 * mirrors itself about the centre (one object at 0, or a pair), so neither
 * side is favoured. Units: metres, ticks, m/s. A prop's `y` is its underside.
 */
import type { PropKind, PropSkin } from './types';

export interface PropSpot { skin: PropSkin; kind: PropKind; x: number }

/** By stage, in the order of STAGE_LIST. */
export const STAGE_PROPS: PropSpot[][] = [
  // Halden Rooftops
  [{ skin: 'dish', kind: 'throwable', x: 0 }, { skin: 'steamvent', kind: 'hazard', x: -5 }, { skin: 'steamvent', kind: 'hazard', x: 5 }],
  // Broken Avenue
  [{ skin: 'barrel', kind: 'explosive', x: 0 }, { skin: 'cardoor', kind: 'throwable', x: -6 }, { skin: 'cardoor', kind: 'throwable', x: 6 }],
  // Reactor Core
  [{ skin: 'canister', kind: 'explosive', x: 0 }, { skin: 'coil', kind: 'hazard', x: -5.5 }, { skin: 'coil', kind: 'hazard', x: 5.5 }],
  // Crown Hall
  [{ skin: 'sparkjet', kind: 'hazard', x: 0 }, { skin: 'speaker', kind: 'throwable', x: -5.5 }, { skin: 'speaker', kind: 'throwable', x: 5.5 }],
  // Night Line
  [{ skin: 'fuelcan', kind: 'explosive', x: 0 }, { skin: 'livewire', kind: 'hazard', x: -5 }, { skin: 'livewire', kind: 'hazard', x: 5 }, { skin: 'strapbox', kind: 'throwable', x: -7.4 }, { skin: 'strapbox', kind: 'throwable', x: 7.4 }],
  // Greywater Docks
  [{ skin: 'gasbottle', kind: 'explosive', x: 0 }, { skin: 'lifering', kind: 'throwable', x: -4 }, { skin: 'lifering', kind: 'throwable', x: 4 }, { skin: 'breaker', kind: 'hazard', x: -6.6 }, { skin: 'breaker', kind: 'hazard', x: 6.6 }],
];

/** Half width and height of throwables and explosives. */
export const PROP_W = 0.4;
export const PROP_H = 0.9;
/** Ticks a used-up prop is gone before it comes back (once per round). */
export const PROP_RETURN = 900;

/** Picking up and throwing: how close to stand, the tick it leaves the floor / the hands, and how long each takes. */
export const GRAB = { range: 1.1, at: 8, pickup: 14, throwing: 22, walk: 0.7 };
/** Light: fast and straight. Heavy: a lob that comes down on the rival, `air` ticks later. */
export const THROW_FAST = { vx: 15, y: 1.0, dmg: 65, push: 5, stop: 11, hitstun: 24, blockstun: 15, chip: 0.1 };
export const THROW_LOB = { air: 42, gravity: 26, dmg: 90, vy: 5, vx: 5, stop: 15, blockstun: 18, chip: 0.1 };

/** Struck, it slides (`light` or `heavy` speed), slowing by `drag`, and goes off after `fuse` ticks or on the first fighter it meets. */
export const BLAST = {
  light: 9, heavy: 12.5, drag: 5, fuse: 90,
  /** Ticks during which it passes whoever struck it, and between two strikes. */
  own: 16, again: 12,
  /** Reach of the explosion from its centre, and the distance inside which a guard is lifted off its feet all the same. */
  radius: 1.9, close: 0.9, top: 2.4,
  dmg: 100, launch: 11.5, push: 6, stop: 18, blockstun: 20, chip: 0.12,
};

/** A hazard sleeps `gap` ticks (shrinking to `late` by the end of the round), warns, then fires. */
export const HAZARD = { gap: 660, late: 300, warning: 60, active: 40, reach: 0.9, top: 3, dmg: 62, launch: 10, push: 4, stop: 11, blockstun: 16, chip: 0.1 };
