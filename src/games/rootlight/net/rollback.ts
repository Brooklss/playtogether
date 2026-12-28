/**
 * Two computers, one world, no waiting for the network.
 *
 * Both run the whole game and send each other nothing but key presses. My own
 * keys count at once. For my friend's hero the computer guesses "still holding
 * the same keys"; when the real keys arrive and the guess was wrong, it goes
 * back to that moment and plays the few frames since then again, all within
 * one picture. So movement feels like a game on one computer even at 150 ms.
 */
import { BinReader, BinWriter } from '../../../platform/net/codec';
import { AIM, AIM_AT, KEY_MASK, type Ev, type HeroId, type SimEvent } from '../sim/defs';
import type { World } from '../sim/world';

const RING = 256;
/** My own keys wait this many frames; hides a good part of the corrections. */
const DELAY = 1;
/** Never run further ahead of my friend than this (then we wait for them). */
export const MAX_AHEAD = 18;
/** Most frames of keys in one message. */
const MAX_KEYS = 48;
const SEND_EVERY = 2;
const CHECK_EVERY = 90;
/** Shown only once they are certain, never as part of a guess. */
const SURE = new Set<SimEvent>(['death', 'respawn', 'reset', 'gate', 'chamber', 'done', 'seed', 'crack', 'bound', 'freed', 'crumble', 'grow', 'wither', 'spark', 'recall', 'call', 'hurt', 'heal', 'kill', 'target', 'light', 'burn', 'cut', 'rope', 'perch', 'burst']);
/** Frames an event may move when a stretch is played again and still be the same event. */
const SAME = 10;

export class Rollback {
  /** Next frame to be played. */
  frame = 0;
  /** All keys of my friend are known before this frame. */
  sure = 0;
  /** Frames we were stuck waiting. */
  waiting = 0;
  /** For the debug line and the tests. */
  stats = { redone: 0, back: 0, skipped: 0 };
  onMismatch: (() => void) | null = null;

  private mine = new Uint32Array(RING);
  private theirs = new Uint32Array(RING);
  private used = new Uint32Array(RING);
  private states: (Float64Array | null)[] = new Array(RING).fill(null);
  private events: Ev[][] = Array.from({ length: RING }, () => []);
  private fired = new Map<string, number>();
  private told = 0;
  private acked = 0;
  private lead = 0;
  private theirLead = 0;
  private sinceSkip = 0;
  private dirty = Infinity;
  private checks = new Map<number, number>();
  private myChecks = new Map<number, number>();

  constructor(readonly world: World, readonly me: HeroId, public epoch: number, private send: (bytes: Uint8Array) => void) {}

  /** Play one frame (or wait). Returns the events to show now. */
  update(keys: number): Ev[] {
    const out: Ev[] = [];
    this.redo(out);
    if (this.frame - this.sure >= MAX_AHEAD) {
      this.waiting++;
      if (this.waiting % SEND_EVERY === 0) this.post();
      this.tellSure(out);
      return out;
    }
    this.waiting = 0;
    // Whoever is ahead slows down a touch, so both see the same moment.
    this.sinceSkip++;
    if ((this.lead - this.theirLead) / 2 > 1.2 && this.sinceSkip > 9) {
      this.sinceSkip = 0; this.stats.skipped++; this.lead -= 1;
      if (this.frame % SEND_EVERY) this.post();
      this.tellSure(out);
      return out;
    }
    this.mine[(this.frame + DELAY) % RING] = keys;
    this.play(this.frame, out, false);
    this.frame++;
    if (this.frame % SEND_EVERY === 0) this.post();
    this.tellSure(out);
    return out;
  }

  /** Play one more frame, look at it, and take it back: what the picture is about to show. */
  peek(look: () => void) {
    const w = this.world, s = w.save(), me = this.mine[this.frame % RING], other = this.guess(this.frame);
    if (this.me === 0) w.step(me, other); else w.step(other, me);
    look(); w.load(s); w.events.length = 0;
  }

  /** My friend's keys for a frame, or the best guess. */
  private guess(f: number): number {
    if (f < this.sure) return this.theirs[f % RING];
    // Holding on to movement and aim is a good guess; power and reset presses are not repeated.
    return this.sure > 0 ? this.theirs[(this.sure - 1) % RING] & GUESS : 0;
  }

  private play(f: number, out: Ev[], again: boolean) {
    const w = this.world, i = f % RING, other = this.guess(f), me = this.mine[i];
    this.states[i] = w.save();
    this.used[i] = other;
    if (this.me === 0) w.step(me, other); else w.step(other, me);
    const list = (this.events[i] = w.events.slice());
    for (const e of list) {
      if (SURE.has(e.type)) continue;
      const k = `${e.type}:${e.id}`, last = this.fired.get(k);
      if (again && last !== undefined && last - f <= SAME && f - last <= SAME) continue;
      this.fired.set(k, f);
      out.push(e);
    }
  }

  private redo(out: Ev[]) {
    const from = this.dirty;
    this.dirty = Infinity;
    if (from >= this.frame) return;
    const s = this.states[from % RING];
    if (!s) return;
    this.world.load(s);
    this.stats.back++;
    this.stats.redone += this.frame - from;
    for (let f = from; f < this.frame; f++) this.play(f, out, true);
  }

  /** Events that wait for certainty. */
  private tellSure(out: Ev[]) {
    const end = Math.min(this.sure, this.frame);
    for (; this.told < end; this.told++) {
      for (const e of this.events[this.told % RING]) if (SURE.has(e.type)) out.push(e);
      if (this.told % CHECK_EVERY === 0) this.check(this.told);
    }
  }

  // ------------------------------------------------------------------ are we still in the same world?

  private check(f: number) {
    const s = this.states[f % RING];
    if (!s) return;
    this.myChecks.set(f, hash(s));
    this.compare(f);
    this.myChecks.delete(f - CHECK_EVERY * 6);
    this.checks.delete(f - CHECK_EVERY * 6);
  }
  private compare(f: number) {
    const a = this.myChecks.get(f), b = this.checks.get(f);
    if (a !== undefined && b !== undefined && a !== b) this.onMismatch?.();
  }

  // ------------------------------------------------------------------ messages

  private post() {
    const last = this.frame + DELAY; // keys known up to here (exclusive)
    const n = Math.min(MAX_KEYS, last - this.acked);
    const b = new BinWriter(40 + n * 3);
    b.u8(this.epoch & 255).u32(last).u32(this.sure).u32(this.frame).i8(clamp(this.lead)).u8(n);
    for (let f = last - n; f < last; f++) { const k = this.mine[f % RING]; b.u16(k & 65535).u8(k >>> 16); }
    let c = -1;
    for (const f of this.myChecks.keys()) c = Math.max(c, f);
    b.u32(c + 1).u32(c >= 0 ? this.myChecks.get(c)! : 0);
    this.send(b.finish());
  }

  receive(bytes: Uint8Array) {
    if (bytes.byteLength < 24) return;
    const r = new BinReader(bytes);
    if (r.u8() !== (this.epoch & 255)) return;
    const last = r.u32(), ack = r.u32(), theirFrame = r.u32(), theirLead = r.i8(), n = r.u8();
    if (n > MAX_KEYS || r.remaining < n * 3 + 8 || last > this.frame + RING / 2) return;
    this.acked = Math.max(this.acked, Math.min(ack, this.frame + DELAY));
    this.theirLead = theirLead;
    // The message was on its way for a while. Both of us overrate our lead by that same time, so it cancels out
    // when the leads are compared. (Subtracting the ping did not: only the guest knows it, so the guest ran ahead.)
    const ahead = this.frame - theirFrame;
    this.lead += (ahead - this.lead) * 0.12;
    for (let f = last - n; f < last; f++) {
      const k = (r.u16() | (r.u8() << 16)) & KEY_MASK;
      if (f !== this.sure) continue; // known already, or a hole that a later message fills
      const i = f % RING;
      this.theirs[i] = k;
      this.sure++;
      if (f < this.frame && this.used[i] !== k) this.dirty = Math.min(this.dirty, f);
    }
    const c = r.u32(), h = r.u32();
    if (c > 0) { this.checks.set(c - 1, h); this.compare(c - 1); }
  }
}

const GUESS = 0b1010111111 | AIM | (255 << AIM_AT);
const clamp = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));

/** Short number that is (almost certainly) different for different states. */
export function hash(s: Float64Array): number {
  const u = new Uint32Array(s.buffer, s.byteOffset, s.length * 2);
  let h = 2166136261;
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619);
  return h >>> 0;
}

export function stateToText(s: Float64Array): string {
  const b = new Uint8Array(s.buffer, s.byteOffset, s.byteLength);
  let t = '';
  for (let i = 0; i < b.length; i++) t += String.fromCharCode(b[i]);
  return btoa(t);
}
export function textToState(t: string): Float64Array {
  const s = atob(t), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new Float64Array(b.buffer);
}
