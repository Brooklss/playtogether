/**
 * How time goes when a round ends on a blow: slow at once, slow for a beat, and
 * eased back to what it was. No drawing and no simulation here, so the tests can
 * run it as it is.
 *
 * Offline the shell steps the match by this clock (`BlowClock`): a tick of the
 * match is only ever put off to a later frame, never left out, doubled or
 * changed. Online nobody's clock may wait, so there the match runs on and the
 * view slows its own picture along the same curve (`blowPace`).
 */

/** Seconds of real time at `rate`, and seconds in which it eases back. */
export interface Beat { hold: number; back: number; rate: number }
/** The blow that ends the match, and the one that ends a round. */
export const LAST_BLOW: Beat = { hold: 0.5, back: 0.5, rate: 0.25 };
export const ROUND_BLOW: Beat = { hold: 0.26, back: 0.34, rate: 0.38 };

/** How fast things go `t` seconds after the freeze of the blow (1 = as always). */
export function blowPace(t: number, b: Beat): number {
  if (t < 0 || t >= b.hold + b.back) return 1;
  if (t < b.hold) return b.rate;
  const u = (t - b.hold) / b.back;
  return b.rate + (1 - b.rate) * u * u * (3 - 2 * u);
}
/** While the match hangs on the blow itself it is still enough already: the freeze takes the time it always takes. */
export const FROZEN = 1;

export class BlowClock {
  private beat: Beat | null = null;
  private t = 0; private saved = 0;
  /** How fast things go right now. */
  pace = 1;
  get on() { return !!this.beat; }
  start(b: Beat) { this.beat = b; this.t = 0; this.saved = 0; this.pace = b.rate; }
  stop() { this.beat = null; this.saved = 0; this.pace = 1; }
  /** Once per tick of real time: does the match take a step now? `frozen`: it hangs on a blow. */
  step(frozen: boolean): boolean {
    const b = this.beat;
    if (!b) return true;
    this.pace = frozen ? FROZEN : blowPace(this.t, b);
    if (!frozen && (this.t += 1 / 60) >= b.hold + b.back) { this.stop(); return true; }
    this.saved += this.pace;
    if (this.saved < 1) return false;
    this.saved -= 1;
    return true;
  }
}
