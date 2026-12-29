/** A thumb on glass as eight directions: shared by the on-screen stick and the phone controller. */
import type { PadDirs } from './pads';

/** Pixels: the still middle, how much further up and down ask for, how far the thumb goes before the stick follows it. */
export const STICK_PX = { dead: 13, up: 22, down: 17, reach: 54 };

/** Eight directions from the thumb's distance to the middle. Sideways is widest and up narrowest: running never turns into a hop. */
export function stickDirs(dx: number, dy: number): PadDirs {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (Math.hypot(dx, dy) < STICK_PX.dead) return { x: 0, up: false, down: false };
  return {
    x: ax > 8 && ax > ay * 0.45 ? (dx < 0 ? -1 : 1) : 0,
    up: dy < 0 && ay > STICK_PX.up && ay > ax * 0.7,
    down: dy > 0 && ay > STICK_PX.down && ay > ax * 0.55,
  };
}
