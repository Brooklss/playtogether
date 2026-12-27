/**
 * The knockout replay: a tape of the last seconds of the fight, and the clock
 * that plays it back in slow motion between the K.O. and the winner's pose.
 * No drawing here (that is DuelView's `film` and hudreplay.ts), so the tests
 * can run it as it is.
 *
 * How it stays out of the way of the match:
 *  - Recording only calls `save()` on the simulation and copies events that were
 *    presented anyway. Playing back happens in a second DuelSim that belongs to
 *    the tape. The live one is never loaded, stepped or changed from here.
 *  - While the replay runs, the match simply stands still at the same tick of the
 *    'ko' phase (HOLD_AT), when nobody has control. Both players' copies reach
 *    that tick by themselves and both wait the same fixed number of ticks, so
 *    online nothing has to be sent, and the host's clock is still the clock.
 *  - Events on the tape go to the picture only: not to sound, HUD, statistics or
 *    the network.
 */
import { DuelSim } from '../sim/duel';
import { NO_INPUT, type DuelEvent, type DuelOptions, type DuelState } from '../sim/types';

/** Tick of the 'ko' phase (72 long) at which the match waits for the replay. */
export const HOLD_AT = 68;
/** Ticks the broadcast wipe takes; the picture is covered in the middle of it. */
export const WIPE = 28;
/** Ticks the match stands still: after a round, and after the match. */
export const REPLAY_TICKS = { round: 216, match: 420 };
/** Ticks kept. The longest story: a finale nearly run out, its finisher, and the blow before it. */
const TAPE = 640;
/** Ticks before the K.O. of an ordinary round that are shown, and after it. */
const BEFORE = 92, AFTER = 46;

/** What the camera needs to know about the moment being replayed. */
export interface ReplayShot {
  /** Counts up with every cut: the camera starts afresh. */
  clip: number;
  /** 0…1 through this clip, in the time of whoever watches. */
  q: number;
  /** Ticks since the blow this clip is about (negative: before it). */
  since: number;
  /** Who takes the blow, and who wins (-1: a double knockout). */
  loser: 0 | 1; winner: -1 | 0 | 1;
  /** The last clip of a match ends on the winner. */
  last: boolean;
}
export interface ReplayFrame { state: DuelState; events: DuelEvent[]; /** How fast the picture runs: 1 = as it was. */ pace: number; shot: ReplayShot }

interface Clip { from: number; to: number; at: number; last: boolean }
interface Slot { tick: number; bytes: Uint8Array; frozen: boolean; phase: DuelState['phase']; finishing: boolean; /** What the screen showed besides the state: the rest of a network correction. */ off: number[] | null }

/** Did this end in a knockout, not on the clock? */
export const knockout = (s: DuelState) => s.phase === 'ko' && s.fighters.some((f) => f.health <= 0);
/** …and was it the last of the match? */
const decides = (s: DuelState, need: number) => (s.roundWinner === 0 || s.roundWinner === 1) && s.fighters[s.roundWinner].wins + 1 >= Math.max(1, need);

export class ReplayTape {
  /** The match stands still and the tape runs. */
  playing = false;
  /** Ticks into the wipe, -1 = none. It may outlast the replay by half its length. */
  wipe = -1;
  private sim: DuelSim;
  private slots: (Slot | undefined)[] = new Array(TAPE);
  private events: { tick: number; e: DuelEvent }[] = [];
  private newest = -1;
  /** The round whose knockout has been shown. */
  private shown = 0;
  private left = 0; private n = 0;
  private clips: Clip[] = [];
  /** For every tick of the replay: where on the tape (a fraction of a tick), and in which clip. */
  private map: Float64Array = new Float64Array(0); private clipOf: Uint8Array = new Uint8Array(0);
  private loser: 0 | 1 = 0; private winner: -1 | 0 | 1 = -1;
  private at = -1; private clip = -1; private heldAt = 0;

  constructor(private options: DuelOptions) { this.sim = new DuelSim(options); }

  // ---------------------------------------------------------------- recording

  /** After every tick of the match. `drawn`: the state as it is on screen, if that differs (online). */
  record(sim: DuelSim, drawn: DuelState = sim.state) {
    const s = sim.state, t = s.tick;
    if (this.options.practice || (s.phase !== 'fight' && s.phase !== 'finale' && s.phase !== 'ko') || (s.phase === 'ko' && s.phaseTicks > HOLD_AT)) return;
    const have = this.slots[t % TAPE];
    if (have?.tick === t && t === this.newest) return; // standing still
    const off = drawn === s ? null : [0, 1].flatMap((i) => [drawn.fighters[i].x - s.fighters[i].x, drawn.fighters[i].y - s.fighters[i].y]);
    this.slots[t % TAPE] = { tick: t, bytes: sim.save(), frozen: s.hitstop > 0, phase: s.phase, finishing: s.fighters.some((f) => f.move === 'finisher'), off };
    this.newest = t;
  }

  /** Something was presented; `tick` is the state's tick right after it. */
  note(e: DuelEvent, tick: number) {
    if (this.options.practice) return;
    this.events.push({ tick, e });
    if (this.events.length > 1200) this.events.splice(0, 400);
  }

  private slot(t: number) { const s = this.slots[((t % TAPE) + TAPE) % TAPE]; return s && s.tick === t ? s : undefined; }

  // ---------------------------------------------------------------- the clock

  /**
   * Once per tick, before the match would step. True: it stands still this tick.
   * `skip`: somebody who plays alone has seen enough.
   */
  hold(live: DuelState, skip = false): boolean {
    if (this.wipe >= 0 && ++this.wipe >= WIPE) this.wipe = -1;
    if (this.playing) {
      // Online the host's word goes: if its match is well past this, so are we.
      if (live.phase !== 'ko' && live.tick > this.heldAt + 20) { this.stop(); return false; }
      if (skip && this.left > WIPE / 2) this.left = WIPE / 2;
      if (this.left === WIPE / 2) this.wipe = 0;
      this.n = Math.min(this.n + 1, this.map.length - 1);
      if (--this.left > 0) return true;
      this.playing = false;
      return false;
    }
    if (this.shown === live.round || this.options.practice || !knockout(live)) return false;
    // The wipe sets off a little earlier, so that the cut is hidden behind it.
    if (this.wipe < 0 && live.phaseTicks >= HOLD_AT - WIPE / 2) this.wipe = 0;
    if (live.phaseTicks < HOLD_AT) return false;
    this.begin(live);
    return true;
  }

  /** Nothing of it any more (another match, back to the line-up). */
  stop() { this.playing = false; this.left = 0; this.wipe = -1; }

  private begin(live: DuelState) {
    const final = decides(live, this.options.roundsToWin), total = final ? REPLAY_TICKS.match : REPLAY_TICKS.round, ko = live.tick - live.phaseTicks;
    this.shown = live.round; this.heldAt = live.tick;
    this.playing = true; this.left = total; this.n = 0; this.at = -1; this.clip = -1;
    this.wipe = WIPE / 2;
    this.winner = live.roundWinner === 0 || live.roundWinner === 1 ? live.roundWinner : -1;
    this.loser = this.winner === 0 ? 1 : this.winner === 1 ? 0 : live.fighters[0].health <= 0 ? 0 : 1;
    this.mend(ko);
    this.clips = final ? this.story(ko) : [{ from: ko - BEFORE, to: ko + AFTER, at: ko, last: false }];
    this.pace();
  }

  /** The end of a match in two clips: the blow that decided it, then the finisher. */
  private story(ko: number): Clip[] {
    let t = ko - 1, fin = -1;
    for (let s = this.slot(t); s && s.phase === 'finale'; s = this.slot(--t)) if (s.finishing) fin = s.tick;
    const blow = t + 1, from = fin >= 0 ? Math.max(fin - 8, ko - 210) : ko - 30;
    if (blow >= ko || !this.slot(blow - 20)) return [{ from: Math.max(blow, from), to: ko + 62, at: ko, last: true }];
    return [{ from: blow - 76, to: Math.min(blow + 24, from), at: blow, last: false }, { from, to: ko + 62, at: ko, last: true }];
  }

  /**
   * Online the guest's copy waits for the host's word on a knockout and then
   * jumps to where it should be: those ticks were never on screen. Nobody has a
   * say in them, so they can be worked out here.
   */
  private mend(ko: number) {
    const sim = this.sim;
    for (let t = Math.max(1, this.newest - TAPE + 2); t <= this.newest; t++) {
      if (this.slot(t)) continue;
      const last = this.slot(t - 1);
      if (!last) continue;
      sim.load(last.bytes); sim.step([NO_INPUT, NO_INPUT]);
      const s = sim.state;
      if (s.phase !== 'fight' && s.phase !== 'finale' && s.phase !== 'ko') return;
      this.slots[t % TAPE] = { tick: t, bytes: sim.save(), frozen: s.hitstop > 0, phase: t < ko && s.phase === 'ko' ? last.phase : s.phase, finishing: last.finishing, off: null };
    }
  }

  /** Spread the ticks of each clip over its time: nearly as it was, then slow through the blow, then easing off. */
  private pace() {
    const map: number[] = [], of: number[] = [];
    this.clips = this.clips.filter((c) => {
      while (c.from < c.to && !this.slot(c.from)) c.from++;
      while (c.to > c.from && !this.slot(c.to)) c.to--;
      return c.to - c.from > 24;
    });
    // What each tick costs in time. The blow and what follows get theirs; the way up to it takes what is left.
    const cost = this.clips.map((c) => Array.from({ length: c.to - c.from }, (_, i) => {
      const t = c.from + i, d = t - c.at, w = d < -14 ? 1 : d < -4 ? 1 + 3.4 * (d + 14) / 10 : d < 10 ? 4.4 : d < 32 ? 4.4 - 2.8 * (d - 10) / 22 : 1.6;
      return { lead: d < -14, w: w * (this.slot(t)?.frozen ? 0.42 : 1) }; // (the freeze of a blow is long enough already)
    }));
    const sum = (lead: boolean) => cost.reduce((a, l) => a + l.reduce((x, y) => x + (y.lead === lead ? y.w : 0), 0), 0), slow = sum(false), way = sum(true), k = way ? (this.left - slow) / way : 0, fits = k > 0.4 && k < 2, all = this.left / (slow + way || 1);
    this.clips.forEach((c, i) => {
      const edge: number[] = [];
      let total = 0;
      for (const y of cost[i]) edge.push(total += y.w * (fits ? (y.lead ? k : 1) : all));
      const n = i === this.clips.length - 1 ? this.left - map.length : Math.round(total);
      for (let j = 0, x = 0; j < n; j++) {
        const want = total * j / n;
        while (x < edge.length - 1 && edge[x] <= want) x++;
        const before = x ? edge[x - 1] : 0;
        map.push(c.from + x + Math.min(0.999, (want - before) / (edge[x] - before))); of.push(i);
      }
    });
    this.map = Float64Array.from(map); this.clipOf = Uint8Array.from(of);
  }

  // ---------------------------------------------------------------- the picture

  /** What to draw now; null when there is nothing on the tape (somebody has only just come in). */
  frame(): ReplayFrame | null {
    if (!this.playing || !this.map.length) return null;
    const i = this.clipOf[this.n], c = this.clips[i], p = this.map[this.n], t = Math.floor(p), cut = i !== this.clip;
    if (cut) { this.clip = i; this.at = t - 1; }
    const events: DuelEvent[] = [];
    if (t !== this.at || cut) {
      const s = this.slot(t);
      if (s) {
        this.sim.load(s.bytes);
        if (s.off) this.sim.state.fighters.forEach((f, k) => { f.x += s.off![k * 2]; f.y = Math.max(0, f.y + s.off![k * 2 + 1]); });
      }
      for (const e of this.events) if (e.tick > this.at && e.tick <= t) events.push(e.e);
      this.at = t;
    }
    const next = this.n + 1 < this.map.length && this.clipOf[this.n + 1] === i ? this.map[this.n + 1] : p + 0.5;
    let a = this.n, b = this.n;
    while (a > 0 && this.clipOf[a - 1] === i) a--;
    while (b < this.map.length - 1 && this.clipOf[b + 1] === i) b++;
    return { state: this.sim.state, events, pace: Math.max(0.05, Math.min(3, next - p)), shot: { clip: i, q: (this.n - a) / Math.max(1, b - a), since: p - c.at, loser: this.loser, winner: this.winner, last: c.last } };
  }
}

// ------------------------------------------------------------------ slow motion

/**
 * Slows the simulation's clock for a moment, on this device only: for a match
 * nobody else is in. `step()` says whether the match moves this tick. The freeze
 * of the blow itself runs nearly at full speed; the slow part comes after it.
 */
export class SlowClock {
  private t = 0; private length = 0; private rate = 1; private saved = 0; private rest = 0;
  /** How fast things go right now. */
  pace = 1;
  /** `always`: even if the last time was only a moment ago. */
  start(seconds: number, rate: number, always = false) {
    if (!always && this.rest > 0) return false;
    this.t = this.length = seconds; this.rate = rate; this.rest = 3.5;
    return true;
  }
  stop() { this.t = 0; this.pace = 1; this.saved = 0; }
  step(frozen: boolean): boolean {
    this.rest = Math.max(0, this.rest - 1 / 60);
    if (this.t <= 0) { this.pace = 1; this.saved = 0; return true; }
    if (frozen) this.pace = 0.8;
    else {
      this.t -= 1 / 60;
      const k = 1 - this.t / this.length;
      this.pace = k < 0.55 ? this.rate : Math.min(1, this.rate + (1 - this.rate) * (k - 0.55) / 0.45);
    }
    this.saved += this.pace;
    if (this.saved < 1) return false;
    this.saved -= 1;
    return true;
  }
}
