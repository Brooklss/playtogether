/**
 * How long a hazard warns, how long a fuse burns, how far things reach: what
 * the view and the HUD need to draw a countdown that ends when the simulation
 * acts. The numbers are the simulation's own.
 */
import { CLASH_TICKS, FINALE_TICKS } from '../sim/duel';
import { END_REST } from '../sim/ends';
import { BLAST, GRAB, HAZARD } from '../sim/props';

export const PROP_TIMES = {
  /** Ticks a hazard warns before it fires. */
  warning: HAZARD.warning,
  /** And how long it goes on. */
  active: HAZARD.active,
  /** Ticks a struck barrel or canister slides before it blows up by itself. */
  fuse: BLAST.fuse,
  /** Metres its blast reaches. */
  blast: BLAST.radius,
  /** Metres from which an object can be picked up. */
  grabRange: GRAB.range,
  /** Ticks until the hazard at an end of the stage is ready again. */
  end: END_REST,
  /** Ticks a clash and the finale last. */
  clash: CLASH_TICKS,
  finale: FINALE_TICKS,
};
