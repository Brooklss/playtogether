/**
 * Small tools the HUD pieces share. One-shot movements run as Web Animations
 * (transform and opacity only), so restarting one never forces a layout the
 * way "remove the class, read offsetWidth, add the class" does; the size of
 * the window is remembered instead of read every frame.
 */
export const screenSize = { w: innerWidth, h: innerHeight };
addEventListener('resize', () => { screenSize.w = innerWidth; screenSize.h = innerHeight; });

export const calm = () => document.documentElement.classList.contains('motion-reduced');

const EASE = 'cubic-bezier(.2,.85,.25,1)';
/** Play a movement once, ending in the element's resting place. Skipped when motion is reduced. */
export function play(el: Element, frames: Keyframe[], duration: number, delay = 0, easing = EASE): Animation | null {
  if (calm()) return null;
  return el.animate(frames, { duration, delay, easing, fill: 'backwards' });
}
/** Slide in from behind an edge; the parent clips it. `dir` 1 = from the left. */
export const wipeIn = (el: Element, dir = 1, ms = 260, delay = 0) => play(el, [{ transform: `translateX(${-102 * dir}%)` }, { transform: 'none' }], ms, delay);
/** A band of light (or colour) that crosses its parent once and is gone again. */
export const sweep = (el: Element, dir = 1, ms = 420, delay = 0) => play(el, [{ transform: `translateX(${-110 * dir}%)`, opacity: 1 }, { transform: `translateX(${330 * dir}%)`, opacity: 1 }], ms, delay, 'linear');
export const pop = (el: Element, from = 1.35, ms = 180) => play(el, [{ transform: `scale(${from})` }, { transform: 'none' }], ms);
