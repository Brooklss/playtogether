/**
 * Between a player's fingers and the simulation: small mercies, so that the
 * move somebody meant comes out. It only ever changes *when* a button counts as
 * held, never the rules, and what leaves it is the same record of eight
 * buttons as before (that is all the network sees).
 */
import type { DuelState, FighterInput } from './sim/types';

/** Everything that can be held on a device. `dash`, `dodge`, `both`, `burst` are single buttons for things that otherwise take two presses. */
export interface Raw extends FighterInput { dash: boolean; dodge: boolean; both: boolean; burst: boolean }
export const NO_RAW: Raw = { x: 0, up: false, down: false, light: false, heavy: false, special: false, block: false, dash: false, dodge: false, both: false, burst: false };

/** In ticks of 1/60 s. */
export const FEEL = {
  /** The simulation takes two taps up to 12 ticks apart as a double tap; here is what each device gets. */
  simTap: 12,
  tap: { keys: 15, pad: 17, touch: 18 },
  /** A direction let go this shortly before Heavy or Special still counts with it. */
  dirAfter: 4,
  /** Heavy with no direction waits this long, standing free, for one that is on its way (or for Light). */
  heavyWait: 2,
  /** While being hit: Block and Special tapped one after the other, this far apart, still burst. */
  burst: 4,
  /** Held to shove in a clash: a press every so many ticks (7.5 a second, the pace of the hard computer). */
  shove: 8,
};

/** What the fighter is doing, as far as this file cares. */
export interface Situation { free: boolean; held: boolean; clash: boolean; facing: 1 | -1 }
export const CALM: Situation = { free: false, held: false, clash: false, facing: 1 };
const FREE = ['idle', 'walk', 'crouch'], HELD = ['hit', 'launched', 'wallBounce', 'pulled'];
export function situationOf(s: DuelState, side: 0 | 1): Situation {
  const f = s.fighters[side];
  return { free: s.phase === 'fight' && FREE.includes(f.state), held: HELD.includes(f.state), clash: f.state === 'clash', facing: f.facing };
}
export interface FeelOptions { tap: number; blockToggle: boolean; holdClash: boolean }

type Beat = { x?: -1 | 0 | 1; down?: boolean; plain?: boolean };
const NEVER = -999;

export class Feel {
  private t = 0;
  private was: Raw = NO_RAW;
  private sent: FighterInput = NO_RAW;
  // Taps of a direction: which one last, and when.
  private tapX = 0; private tapAt = NEVER; private downAt = NEVER;
  /** When x last changed as the simulation saw it, and when each direction was let go. */
  private edgeAt = NEVER; private offX: -1 | 0 | 1 = 0; private offXAt = NEVER; private offDownAt = NEVER;
  private offBlockAt = NEVER; private offSpecialAt = NEVER;
  /** Directions to play out over the next ticks: a dash or a dodge done for the player. */
  private beats: Beat[] = [];
  private waiting = 0; private lightAt = NEVER;
  private guard = false; private clashT = 0;

  /** Forget what was held (a pause, a new match). */
  reset() { this.was = this.sent = NO_RAW; this.beats = []; this.waiting = 0; this.guard = false; this.tapAt = this.downAt = this.offXAt = this.offDownAt = this.offBlockAt = this.offSpecialAt = NEVER; }

  /** One tick: what the hands hold → what the fighter is told. */
  step(r: Raw, s: Situation, o: FeelOptions): FighterInput {
    const t = ++this.t, was = this.was;
    this.was = r;
    const heavyRaw = r.heavy || r.both, lightRaw = r.light || r.both, specialRaw = r.special || r.burst;
    const heavyEdge = heavyRaw && !(was.heavy || was.both), lightEdge = lightRaw && !(was.light || was.both), specialEdge = specialRaw && !(was.special || was.burst);
    let { x, up, down } = r, light = lightRaw, heavy = heavyRaw, special = specialRaw, block = r.block;

    if (s.clash) {
      this.waiting = 0; this.beats = []; this.guard = false;
      if (o.holdClash && (light || heavy)) {
        const k = Math.floor(this.clashT++ / FEEL.shove) % 2;
        light = k === 0; heavy = !light;
      } else this.clashT = 0;
      return this.out({ x, up, down, light, heavy, special, block });
    }
    this.clashT = 0;

    // Guard as a switch: any attack, jump or dash lowers it too.
    if (o.blockToggle) {
      if (r.block && !was.block) this.guard = !this.guard;
      else if (lightEdge || heavyEdge || (specialEdge && !s.held) || (r.up && !was.up) || r.dash || r.dodge) this.guard = false;
      block = this.guard;
    } else this.guard = false;
    block ||= r.burst;

    // Block and Special one after the other, in the middle of being hit.
    if (was.block && !r.block) this.offBlockAt = t;
    if ((was.special || was.burst) && !specialRaw) this.offSpecialAt = t;
    if (s.held && specialEdge && t - this.offBlockAt < FEEL.burst) block = true;
    if (s.held && r.block && !was.block && t - this.offSpecialAt < FEEL.burst) special = true;

    // One-press dash and dodge.
    if ((r.dash && !was.dash && r.down) || (r.dodge && !was.dodge)) this.beats = [...(this.sent.down ? [{ down: false, plain: true }] : []), { down: true, plain: true }, { down: false, plain: true }, { down: true, plain: true }];
    else if (r.dash && !was.dash) { const d = x || s.facing; this.beats = [...(this.sent.x === d ? [{ x: 0 as const, down: false, plain: true }] : []), { x: d, down: false, plain: true }, { x: 0, down: false, plain: true }, { x: d, down: false, plain: true }]; }

    // A second tap that comes a little late: play the pair again, close together.
    if (x && x !== was.x) {
      const age = t - this.tapAt;
      if (!this.beats.length && this.tapX === x && age > FEEL.simTap && age <= o.tap && !down && !up) { this.beats = [{ x }, { x: 0 }, { x }]; this.tapX = 0; }
      else { this.tapX = age <= FEEL.simTap && this.tapX === x ? 0 : x; this.tapAt = t; }
    }
    if (down && !was.down) {
      const age = t - this.downAt;
      if (!this.beats.length && age > FEEL.simTap && age <= o.tap && !block && !up) { this.beats = [{ down: true }, { down: false }, { down: true }]; this.downAt = NEVER; }
      else this.downAt = age <= FEEL.simTap ? NEVER : t;
    }
    const beat = this.beats.shift();
    if (beat) {
      // An attack during a repeated tap is worth more than the dash.
      if (!beat.plain && (lightEdge || heavyEdge || specialEdge)) this.beats = [];
      else {
        if (beat.x !== undefined) x = beat.x;
        if (beat.down !== undefined) down = beat.down;
        if (beat.plain) up = block = false;
      }
    }

    // A direction let go a moment before the button.
    if (was.x && r.x !== was.x) { this.offX = was.x; this.offXAt = t; }
    if (was.down && !r.down) this.offDownAt = t;
    if ((heavyEdge || specialEdge) && !beat && !up && !lightEdge && !light) {
      // (t - off = ticks without it, counting this one)
      if (!down && t - this.offDownAt < FEEL.dirAfter) down = true;
      // A special that is not ready is forgotten, and a dash would be left of it: not if this would be a second tap.
      if (!x && !down && t - this.offXAt < FEEL.dirAfter && (heavyEdge || t - this.edgeAt > FEEL.simTap)) x = this.offX;
    }

    // Heavy a moment before the direction, or before Light.
    if (lightEdge) this.lightAt = t;
    if (heavyEdge && s.free && !x && !down && !up && !beat && !light && t - this.lightAt > 3) this.waiting = FEEL.heavyWait + 1;
    if (this.waiting > 0) {
      this.waiting--;
      if (this.waiting > 0 && !x && !down && !up && !light && !special && s.free) heavy = false;
      else { heavy = true; this.waiting = 0; }
    }
    return this.out({ x, up, down, light, heavy, special, block });
  }

  private out(i: FighterInput): FighterInput {
    if (i.x && i.x !== this.sent.x) this.edgeAt = this.t;
    this.sent = i;
    return i;
  }
}
