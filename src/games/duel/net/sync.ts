/**
 * Keeping two copies of one fight together over a network. No DOM, no clock,
 * no transport: the game shell (game.ts) and the tests (tests/duel-online.test.ts)
 * both drive these two classes, one `step` or `update` per tick.
 *
 * `HostSync` runs the real fight. It steps with its own buttons and the guest's
 * buttons for that tick, writes down every event with a number and a tick, and
 * repeats each event in every snapshot until the guest says it has it.
 *
 * `GuestSync` runs its own copy a little ahead of the host (about one round
 * trip), so that its buttons reach the host in time and its fighter answers at
 * once. A snapshot replaces the copy, which then runs again up to now with the
 * buttons it remembers. Two rules keep that from showing:
 *
 *  1. Events. The host's list is the truth: each entry is presented exactly
 *     once. The guest may present one early, when its own copy gets there first;
 *     the host's entry then settles it instead of being presented again. One that
 *     the guest did not foresee is presented when it arrives.
 *  2. Decisions wait. What cannot be taken back (the blow that ends a round, who
 *     wins a clash…, see `mustWait`) is never foreseen: the copy stands still on
 *     the tick before it, for at most a round trip, until the host has decided.
 */
import type { BinReader, BinWriter } from '../../../platform/net/codec';
import type { DuelSim } from '../sim/duel';
import { GRAB } from '../sim/props';
import { unpackInput, type DuelEvent, type DuelState, type FighterStateName } from '../sim/types';
import { after16, checkOf, packState, readSnapshot, unpackState, writeInputs, writeSnapshot, type InputPacket, type Stamped } from './protocol';

const RING = 256;
/** Ticks an event stays on the host's list, confirmed or not. */
const KEEP = 240;
/** A guest that has said nothing yet (it just came in) is told what happened this many ticks back at most. */
const CATCH_UP = 45;
/** …and shows only those of the last few. */
const JUST_NOW = 8;
/** Somebody who only watches confirms nothing: they get each event for this many ticks. */
const WATCH = 20;
/** Snapshots remembered on both sides to build the next ones on, in ticks back. */
const BASES = 120;
/** Every so many ticks a snapshot stands on its own, whatever the guest says it has. */
const WHOLE = 60;
/** An event that reaches the guest later than this is old news (its connection was gone): no sound, no sparks. */
const STALE = 90;
/** A foreseen event and the host's are the same one if they are at most this many ticks apart. */
const SAME = 10;
/** The guest never runs further ahead than this. */
const MAX_LEAD = 30;
/** Ticks past its place the guest goes on without hearing from the host; then it waits. */
const PATIENCE = 15;
/** Buttons (all but left and right). */
const BUTTONS = 0xfc;

/** States a fighter bursts out of. */
const HELD: FighterStateName[] = ['hit', 'launched', 'wallBounce', 'pulled'];

export class HostSync {
  /** Steps taken in this match. */
  tick = 0;
  /** The inputs of the last step, packed. */
  used: [number, number] = [0, 0];
  /** The very first state of the match: both sides have it without sending it. */
  readonly start: Uint8Array;

  /** The guest's buttons by tick: which tick each slot holds, and the buttons. */
  private at = new Int32Array(RING).fill(-1);
  private buttons = new Uint8Array(RING);
  /** What was used for the guest in each tick. */
  private usedFor = new Uint8Array(RING);
  private newest = -1;
  private held = 0;
  /** Buttons pressed and let go in ticks that arrived too late: they count in the next step. */
  private missed = 0;
  private slack = 127;

  private log: Stamped[] = [];
  private seq = 0;
  /** What the guest has: the next event it waits for (-1 = never heard from it), and its newest snapshot. */
  private next = -1;
  private has = 0;
  private heard = -1;
  private sent: { tick: number; bytes: Uint8Array }[] = [];
  private whole = -WHOLE;

  /** `from`: carry on with a match already under way (the old host left). */
  constructor(readonly sim: DuelSim, from?: { start: Uint8Array; tick: number }) { this.start = from?.start ?? sim.save(); this.tick = from?.tick ?? 0; }

  /** Another guest takes the seat: nothing known about it. */
  newGuest() {
    this.at.fill(-1); this.newest = -1; this.held = 0; this.missed = 0; this.slack = 127;
    this.next = -1; this.has = 0; this.heard = -1; this.sent = []; this.whole = -WHOLE;
  }

  /** The guest's buttons for the coming step; if they are late, the last ones known. */
  guestInput(): number {
    const i = this.tick & (RING - 1);
    if (this.at[i] === this.tick) this.held = this.buttons[i];
    else if (this.newest >= 0 && this.newest < this.tick) this.held = this.buttons[this.newest & (RING - 1)];
    this.slack = Math.min(this.slack, this.newest - this.tick);
    const v = this.held | this.missed;
    this.missed = 0;
    this.usedFor[i] = v;
    return v;
  }

  step(inputs: [number, number]): DuelEvent[] {
    this.used = inputs;
    const events = this.sim.step([unpackInput(inputs[0]), unpackInput(inputs[1])]);
    for (const e of events) this.log.push({ seq: this.seq++ & 0xffff, tick: this.tick, e });
    this.tick++;
    while (this.log.length && this.tick - this.log[0].tick > KEEP) this.log.shift();
    return events;
  }

  receive(p: InputPacket) {
    // Nonsense far ahead would overwrite slots we still need.
    if (p.newest > this.tick + RING / 2) return;
    let late = 0;
    p.inputs.forEach((v, k) => {
      const t = p.newest - k, i = t & (RING - 1);
      if (t < 0 || t <= this.tick - RING / 2 || this.at[i] === t) return;
      if (t < this.tick && t > this.tick - 20) late |= v & ~this.usedFor[i];
      this.at[i] = t;
      this.buttons[i] = v;
    });
    if (p.newest > this.newest) this.newest = p.newest;
    this.missed |= late & BUTTONS;
    if (p.newest < this.heard) return; // overtaken: what it says about snapshots is old
    this.heard = p.newest;
    this.has = p.snap;
    if (this.next < 0 || after16(p.next, this.next)) this.next = p.next;
    while (this.log.length && this.next >= 0 && after16(this.next, this.log[0].seq) && this.tick - this.log[0].tick > WATCH) this.log.shift();
  }

  /** `shared`: others are watching, who do not have the same snapshots as the guest. */
  snapshot(w: BinWriter, shared = false): Uint8Array {
    const bytes = this.sim.save(), tick = this.tick;
    let base = this.start, baseAge = 0;
    if (!shared && this.has > 0 && tick - this.whole < WHOLE) {
      const b = this.sent.find((s) => s.tick === this.has);
      if (b && tick > b.tick && tick - b.tick < 255) { base = b.bytes; baseAge = tick - b.tick; }
    }
    if (!baseAge) this.whole = tick;
    if (this.sent[this.sent.length - 1]?.tick !== tick) this.sent.push({ tick, bytes });
    while (tick - this.sent[0].tick > BASES) this.sent.shift();
    const events = this.log.filter((s) => {
      const age = tick - s.tick;
      if (this.next < 0) return age <= CATCH_UP;
      return !after16(this.next, s.seq) || (shared && age <= WATCH);
    });
    const out = writeSnapshot(w, { tick, used: this.used, ahead: Math.max(-99, this.newest - tick), slack: Math.max(-99, this.slack), events, check: checkOf(bytes), baseAge, state: packState(bytes, base) });
    this.slack = 127;
    return out;
  }
}

/** One thing the guest presented before the host said so. */
interface Early { key: string; tick: number; run: number; e: DuelEvent }

export class GuestSync {
  /** The tick my next buttons are for. The copy is there too, unless it is waiting for a decision. */
  tick = 0;
  /** False until the first snapshot. */
  started = false;
  /** For measuring (and the tests). */
  readonly stats = {
    snapshots: 0,
    /** Snapshots after which a fighter stood elsewhere, or was doing something else, than foreseen. */
    corrected: 0,
    /** Of those: a fighter stood more than 2 cm off, more than 25 cm off; the furthest, in metres. */
    off: 0, farOff: 0, furthest: 0,
    /** Events presented before the host's word, on the host's word, and early ones the host never confirmed. */
    early: 0, told: 0, wrong: {} as Record<string, number>, stale: 0,
    /** Ticks the copy stood still for a decision. */
    waited: 0,
  };
  readonly start: Uint8Array;
  private simTick = 0;
  private at = new Int32Array(RING).fill(-1);
  private buttons = new Uint8Array(RING);
  private mine = 0;
  private guess: [number, number] = [0, 0];
  private snap = -1;
  private hostNewest = -1;
  private next = -1;
  /** The host's clock, smoothed: its tick now, as far as the latest snapshots tell. */
  private hostTick = 0;
  /** Ticks added to the lead because my buttons came too close to being late. */
  private extra = 0;
  private patience = 0;
  private waiting = false;
  private run = 0;
  private early: Early[] = [];
  private bases: { tick: number; bytes: Uint8Array }[] = [];
  /** What the latest snapshot itself says: enough to be sure of some decisions. */
  private sure: { finishing: boolean; states: [FighterStateName, FighterStateName] } = { finishing: false, states: ['idle', 'idle'] };
  /** What is still left on screen of the last corrections, in metres: x and y of both. */
  private off = [0, 0, 0, 0];
  private clash = 0;
  private shownTick = 0;

  /** `side`: mine, or -1 to only watch. `present` gets each event once, while the copy stands at its tick or close to it. */
  constructor(readonly sim: DuelSim, readonly side: 0 | 1 | -1, private present: (e: DuelEvent, tick: number) => void, start?: Uint8Array) { this.start = start ?? sim.save(); }

  /** Steps the copy has taken. */
  get steps() { return this.simTick; }

  /** Where I should be, in ticks ahead of the host's clock as I see it. */
  private lead(rttTicks: number) { return this.side < 0 ? 0 : Math.max(2, Math.min(MAX_LEAD, Math.round(rttTicks + 2 + this.extra))); }

  /** One tick with my buttons. `rttTicks`: round trip to the host. */
  update(mine: number, rttTicks: number) {
    if (!this.started) return;
    this.hostTick++;
    if (this.patience > 0) this.patience--;
    const lead = this.lead(rttTicks), drift = this.tick - (Math.round(this.hostTick) + lead);
    // Clocks drift apart: skip a step or take an extra one.
    let steps = drift > 3 ? 0 : drift < -3 ? 2 : 1;
    if (this.tick - this.snap >= lead + PATIENCE) steps = 0; // no word from the host
    this.mine = mine;
    for (; steps > 0; steps--) {
      const i = this.tick & (RING - 1);
      this.at[i] = this.tick; this.buttons[i] = mine;
      this.tick++;
      this.catchUp();
    }
    if (this.waiting) this.stats.waited++;
    for (let i = 0; i < 4; i++) this.off[i] = Math.abs(this.off[i]) < 0.004 ? 0 : this.off[i] * 0.82;
    this.clash += (this.sim.state.clash - this.clash) * (this.sim.state.clashTicks > 0 ? 0.25 : 1);
  }

  /** What to send to the host now: my buttons of every tick it has not confirmed. */
  packet(serial: number): Uint8Array | null {
    if (!this.started || this.side < 0 || this.tick < 1) return null;
    const newest = this.tick - 1, inputs: number[] = [];
    for (let t = newest; t >= 0 && inputs.length < 40 && (inputs.length < 4 || t > this.hostNewest); t--) {
      const i = t & (RING - 1);
      if (this.at[i] !== t) break;
      inputs.push(this.buttons[i]);
    }
    return inputs.length ? writeInputs({ serial, newest, inputs, snap: Math.max(0, this.snap), next: Math.max(0, this.next) }) : null;
  }

  /** A snapshot, from after the match plan on. False if it was of no use. */
  receive(r: BinReader): boolean {
    const s = readSnapshot(r);
    if (s.tick <= this.snap) return false; // overtaken by a newer one
    const base = s.baseAge ? this.bases.find((b) => b.tick === s.tick - s.baseAge)?.bytes : this.start;
    if (!base) return false; // built on one I never got; the next whole one is less than a second away
    const bytes = unpackState(r, base), sim = this.sim, was = sim.state;
    if (checkOf(bytes) !== s.check) return false;
    const before = { tick: this.simTick, x: [was.fighters[0].x, was.fighters[1].x], y: [was.fighters[0].y, was.fighters[1].y], states: was.fighters.map((f) => `${f.state}${f.move}`), round: was.round };
    sim.load(bytes);
    this.stats.snapshots++;
    this.snap = s.tick;
    this.hostNewest = s.tick + s.ahead;
    this.bases.push({ tick: s.tick, bytes });
    while (s.tick - this.bases[0].tick > BASES) this.bases.shift();

    // The host's clock, smoothed so that one late packet does not jerk us around.
    if (!this.started || Math.abs(s.tick - this.hostTick) > 15) this.hostTick = s.tick;
    else this.hostTick += (s.tick - this.hostTick) * 0.1;
    if (this.started && s.slack < 100 && this.patience <= 0) {
      if (s.slack < 1) { this.extra = Math.min(12, this.extra + Math.min(3, 1 + (1 - s.slack) * 0.5)); this.patience = 30; } else if (s.slack > 3) this.extra = Math.max(-1, this.extra - 0.03);
    }
    this.guess = s.used;
    const st = sim.state;
    this.sure = { finishing: st.phase === 'finale' && st.fighters.some((f) => f.move === 'finisher'), states: [st.fighters[0].state, st.fighters[1].state] };

    const first = !this.started;
    this.started = true;
    this.simTick = s.tick;
    this.waiting = false;
    this.run++;
    for (const ev of s.events) {
      if (this.next >= 0 && after16(this.next, ev.seq)) continue;
      this.next = (ev.seq + 1) & 0xffff;
      // Coming in, only what is happening right now: not a second's worth of sparks at once.
      if (!first || s.tick - ev.tick <= JUST_NOW || ev.e.type === 'round') this.settle(ev, s.tick);
    }
    if (this.next < 0) this.next = 0;
    // Foreseen, but it never happened.
    this.early = this.early.filter((e) => {
      if (e.tick >= s.tick - SAME) return true;
      this.stats.wrong[e.e.type] = (this.stats.wrong[e.e.type] ?? 0) + 1;
      return false;
    });

    // Again up to now, with the buttons I pressed since.
    if (this.tick < s.tick || this.tick > s.tick + RING / 2) this.tick = s.tick;
    this.catchUp();
    if (first) { this.shownTick = 0; this.clash = st.clash; return true; }
    // Whoever stands elsewhere now glides there.
    let moved = 0;
    for (const i of [0, 1]) {
      const f = st.fighters[i], dx = before.x[i] - f.x, dy = before.y[i] - f.y, d = Math.hypot(dx, dy);
      if (st.round !== before.round || d > 2.2) { this.off[i * 2] = this.off[i * 2 + 1] = 0; continue; }
      if (this.simTick === before.tick) moved = Math.max(moved, d);
      this.off[i * 2] += dx; this.off[i * 2 + 1] += dy;
    }
    if (this.simTick === before.tick && (moved > 0.02 || st.fighters.some((f, i) => `${f.state}${f.move}` !== before.states[i]))) this.stats.corrected++;
    if (moved > 0.02) this.stats.off++;
    if (moved > 0.25) this.stats.farOff++;
    this.stats.furthest = Math.max(this.stats.furthest, moved);
    return true;
  }

  private catchUp() { while (!this.waiting && this.simTick < this.tick) this.foresee(); }

  /** One step of the copy with my buttons and a guess for the other side: they go on holding what they held. */
  private foresee() {
    const sim = this.sim, t = this.simTick, i = t & (RING - 1), [g0, g1] = this.guess, phase = sim.state.phase;
    const mine = this.at[i] === t ? this.buttons[i] : this.mine;
    const back = phase === 'fight' || phase === 'finale' ? sim.save() : null;
    const events = sim.step([unpackInput(this.side === 0 ? mine : g0), unpackInput(this.side === 1 ? mine : g1)]);
    if (back && events.some((e) => this.mustWait(e, sim.state))) { sim.load(back); this.waiting = true; return; }
    this.simTick++;
    for (const e of events) {
      const key = keyOf(e), known = this.early.find((x) => x.key === key && x.run < this.run && Math.abs(x.tick - t) <= SAME);
      if (known) { known.run = this.run; known.tick = t; continue; }
      this.early.push({ key, tick: t, run: this.run, e });
      this.stats.early++;
      this.present(e, t);
    }
  }

  /** The host's word on one event. */
  private settle(ev: Stamped, now: number) {
    const key = keyOf(ev.e), i = this.early.findIndex((x) => x.key === key && Math.abs(x.tick - ev.tick) <= SAME);
    if (i >= 0) { this.early.splice(i, 1); return; }
    if (now - ev.tick > STALE) { this.stats.stale++; return; }
    this.stats.told++;
    this.present(ev.e, ev.tick);
  }

  /** Is this for the host to say? `st` is the state right after it. */
  private mustWait(e: DuelEvent, st: DuelState): boolean {
    switch (e.type) {
      // The end of a round. A finisher the host has seen begin can only end one way.
      case 'finale': case 'timeUp': return true;
      case 'ko': case 'finisher': return !this.sure.finishing;
      // Both are pressing; I only know my half of it. (The lock itself starts with a freeze longer than most waits.)
      case 'clash': case 'clashEnd': return true;
      // They may let go of their guard, or hop out of my hands. (Held by them, I need to see it at once, to wriggle free.)
      case 'guardBreak': return true;
      case 'throw': return e.by === this.side;
      // Everything stops for it: only if nothing of theirs can still get in first.
      case 'crownArt': return st.fighters[1 - e.by].state === 'attack' || st.projectiles.some((p) => p.owner !== e.by);
      // Out of a combo or a grip: safe once the host has them in it.
      case 'burst': return !HELD.includes(this.sure.states[e.who]);
      case 'throwEscape': return this.sure.states[e.who] !== 'thrown';
      // Two hands on one thing.
      case 'propGrab': { const p = st.props.find((q) => q.id === e.id), r = st.fighters[1 - e.who]; return !!p && Math.abs(r.x - p.x) <= GRAB.range + 1; }
      default: return false;
    }
  }

  /** The state to draw: the copy, with what is left of the last corrections, and time never running backwards. */
  shown(): DuelState {
    const st = this.sim.state;
    this.shownTick = Math.max(this.shownTick, st.tick);
    if (this.shownTick === st.tick && !this.off.some((v) => v) && this.clash === st.clash) return st;
    const fighters = st.fighters.map((f, i) => ({ ...f, x: f.x + this.off[i * 2], y: Math.max(0, f.y + this.off[i * 2 + 1]) })) as DuelState['fighters'];
    return { ...st, tick: this.shownTick, clash: this.clash, fighters };
  }
}

/** What makes two events the same one. Details that a small correction changes (where, how much) are left out. */
export function keyOf(e: DuelEvent): string {
  switch (e.type) {
    case 'hit': return `hit${e.by}${e.blocked ? 1 : 0}${e.projectile ? 1 : 0}`;
    case 'swing': case 'special': return `${e.type}${e.by}${e.slot}`;
    case 'parry': case 'crownArt': case 'throw': case 'finisher': return `${e.type}${e.by}`;
    case 'projectile': return `pr${e.owner}${e.kind}`;
    case 'impact': return `im${e.kind}`;
    case 'round': return `round${e.n}`;
    case 'taunt': return `taunt${e.who}${e.done ? 1 : 0}`;
    case 'notReady': return `nr${e.who}${e.slot}`;
    case 'propGrab': case 'propThrow': case 'propKick': return `${e.type}${e.who}${e.id}`;
    case 'propBreak': return `pb${e.id}`;
    case 'hazard': return `hz${e.id}${e.stage}`;
    case 'ko': return `ko${e.loser}`;
    case 'finale': case 'roundEnd': case 'matchEnd': case 'clashEnd': return `${e.type}${e.winner}`;
    case 'clash': case 'fight': case 'timeUp': return e.type;
    default: return `${e.type}${e.who}`;
  }
}
