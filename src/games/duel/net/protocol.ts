/**
 * Crownbreakers on the wire: what the host's snapshots and the guest's input
 * packets look like, byte by byte. No timing or prediction here (see sync.ts).
 *
 * Both kinds travel on the platform's fast channel, where a packet may be lost
 * or overtaken by a newer one, so each says everything that still matters:
 *
 *  - snapshot (host → everybody): the match, the host's tick, the inputs it used
 *    last, how early the guest's inputs arrive, every event the guest has not
 *    confirmed yet, and the whole simulation state. The state is sent as its
 *    difference to one the guest is known to have (`packState`).
 *  - input (guest → host): the guest's buttons for every tick the host has not
 *    confirmed yet, and what the guest has received so far.
 */
import { BinReader, BinWriter } from '../../../platform/net/codec';
import { MOVE_SLOTS, type DuelEvent, type ProjectileKind } from '../sim/types';

export const SNAP_VERSION = 3;

// ------------------------------------------------------------------ events

const KINDS: ProjectileKind[] = ['boulder', 'spike', 'knife', 'beam', 'tether', 'swarm', 'hive', 'blast', 'rocket', 'bolt', 'storm', 'hook'];

/** How a field is written: a small number, a position (cm), a damage value (tenths), a yes/no, or a word from a list. */
type Field = 'small' | 'pos' | 'amount' | 'flag' | readonly string[];
const STAGES = ['warning', 'active'] as const;
const at = { x: 'pos', y: 'pos' } as const;

type Fields<E> = { [K in Exclude<keyof E, 'type'>]-?: Field };
type Layout = { [T in DuelEvent['type']]: Fields<Extract<DuelEvent, { type: T }>> };
/** Every event there is: the compiler complains here when a new one (or a new field) is missing. */
const LAYOUT: Layout = {
  hit: { by: 'small', ...at, damage: 'amount', heavy: 'flag', blocked: 'flag', projectile: 'flag', counter: 'flag' },
  parry: { by: 'small', ...at },
  guardBreak: { who: 'small', ...at },
  dodge: { who: 'small', x: 'pos' },
  clash: at,
  clashEnd: { winner: 'small', ...at },
  burst: { who: 'small', ...at },
  taunt: { who: 'small', done: 'flag' },
  throwEscape: { who: 'small', ...at },
  notReady: { who: 'small', slot: MOVE_SLOTS },
  propGrab: { who: 'small', id: 'small' },
  propThrow: { who: 'small', id: 'small' },
  propKick: { who: 'small', id: 'small', ...at },
  propBreak: { id: 'small', ...at, explosion: 'flag' },
  hazard: { id: 'small', x: 'pos', stage: STAGES },
  finale: { winner: 'small' },
  finisher: { by: 'small' },
  swing: { by: 'small', slot: MOVE_SLOTS },
  special: { by: 'small', slot: MOVE_SLOTS },
  crownArt: { by: 'small' },
  throw: { by: 'small' },
  projectile: { owner: 'small', kind: KINDS, ...at },
  jump: { who: 'small', x: 'pos' },
  land: { who: 'small', x: 'pos' },
  dash: { who: 'small', x: 'pos' },
  knockdown: { who: 'small', x: 'pos' },
  wallBounce: { who: 'small', ...at },
  groundBounce: { who: 'small', ...at },
  impact: { kind: KINDS, ...at },
  round: { n: 'small' },
  fight: {},
  ko: { loser: 'small' },
  timeUp: {},
  roundEnd: { winner: 'small', perfect: 'flag' },
  matchEnd: { winner: 'small' },
};
/** Sorted, so both sides number them the same whatever order the table is written in. */
const TYPES = (Object.keys(LAYOUT) as DuelEvent['type'][]).sort();
const FIELDS = TYPES.map((t) => Object.entries(LAYOUT[t]) as [string, Field][]);

export function writeEvent(w: BinWriter, e: DuelEvent) {
  const t = TYPES.indexOf(e.type), v = e as unknown as Record<string, number | string | boolean | undefined>;
  w.u8(t);
  let flags = 0, n = 0;
  for (const [k, f] of FIELDS[t]) {
    if (f === 'flag') { if (v[k]) flags |= 1 << n; n++; }
    else if (f === 'small') w.u8(v[k] as number);
    else if (f === 'pos') w.qi16(v[k] as number, 0.01);
    else if (f === 'amount') w.q16(v[k] as number, 0.1);
    else w.u8(Math.max(0, f.indexOf(v[k] as string)));
  }
  if (n) w.u8(flags);
}

export function readEvent(r: BinReader): DuelEvent {
  const t = r.u8(), fields = FIELDS[t];
  if (!fields) throw new Error('unknown event');
  const e: Record<string, unknown> = { type: TYPES[t] };
  for (const [k, f] of fields) {
    if (f === 'flag') continue;
    e[k] = f === 'small' ? r.u8() : f === 'pos' ? r.qi16(0.01) : f === 'amount' ? r.q16(0.1) : f[r.u8()];
  }
  const names = fields.filter(([, f]) => f === 'flag');
  if (names.length) { const flags = r.u8(); names.forEach(([k], i) => { e[k] = !!(flags & (1 << i)); }); }
  return e as unknown as DuelEvent;
}

/** An event with the number the host gave it (they count up by one) and the tick it happened in. */
export interface Stamped { seq: number; tick: number; e: DuelEvent }

// ------------------------------------------------------------------ state

/** `bytes` as its difference to `base`: [length][how many bytes are the same][how many follow][those bytes]… */
export function packState(bytes: Uint8Array, base: Uint8Array): Uint8Array {
  const n = bytes.length, out = new BinWriter(256);
  const same = (i: number) => bytes[i] === (base[i] ?? 0);
  out.u16(n);
  let i = 0;
  while (i < n) {
    let skip = 0;
    while (i < n && skip < 255 && same(i)) { i++; skip++; }
    if (i >= n) break;
    let end = i;
    // One or two equal bytes in between cost less than starting over.
    while (end < n && end - i < 255 && !(same(end) && (end + 1 >= n || same(end + 1)) && (end + 2 >= n || same(end + 2)))) end++;
    out.u8(skip).u8(end - i);
    for (; i < end; i++) out.u8(bytes[i]);
  }
  return out.finish();
}

export const checkOf = (bytes: Uint8Array) => { let n = 0; for (const b of bytes) n = (n * 31 + b) & 0xffff; return (n ^ (n >> 8)) & 0xff; };

export function unpackState(r: BinReader, base: Uint8Array): Uint8Array {
  const n = r.u16(), out = new Uint8Array(n);
  out.set(base.subarray(0, n));
  let i = 0;
  while (r.remaining >= 2) {
    i += r.u8();
    for (let k = r.u8(); k > 0; k--) out[i++] = r.u8();
  }
  if (i > n) throw new Error('state too long');
  return out;
}

// ------------------------------------------------------------------ snapshots

/** The part of a snapshot after the match plan. */
export interface Snapshot {
  /** The state is the one after this many steps. */
  tick: number;
  /** The inputs of the last step, packed. */
  used: [number, number];
  /** Newest tick the host has the guest's buttons for, as steps ahead of `tick` (negative = late). */
  ahead: number;
  /** The smallest such lead since the snapshot before: how close the guest's buttons came to being late. */
  slack: number;
  events: Stamped[];
  /** Sum of the state's bytes: a guest that builds on something else notices. */
  check: number;
  /** How many ticks before `tick` the state this one is built on was; 0 = on the start of the match. */
  baseAge: number;
  state: Uint8Array;
}

const i8 = (v: number) => Math.max(-128, Math.min(127, Math.round(v)));

export function writeSnapshot(w: BinWriter, s: Snapshot): Uint8Array {
  w.u32(s.tick).u8(s.used[0]).u8(s.used[1]).i8(i8(s.ahead)).i8(i8(s.slack));
  const evs = s.events.slice(-255);
  w.u8(evs.length);
  if (evs.length) {
    w.u16(evs[0].seq & 0xffff);
    for (const v of evs) { w.u8(Math.min(255, s.tick - v.tick)); writeEvent(w, v.e); }
  }
  w.u8(s.check).u8(s.baseAge);
  for (const b of s.state) w.u8(b);
  return w.finish();
}

/** `state` comes back still packed; unpack it with the state it is built on. */
export function readSnapshot(r: BinReader): Omit<Snapshot, 'state'> {
  const tick = r.u32(), used: [number, number] = [r.u8(), r.u8()], ahead = r.i8(), slack = r.i8();
  const n = r.u8(), events: Stamped[] = [];
  if (n) {
    const first = r.u16();
    for (let i = 0; i < n; i++) { const t = tick - r.u8(); events.push({ seq: (first + i) & 0xffff, tick: t, e: readEvent(r) }); }
  }
  return { tick, used, ahead, slack, events, check: r.u8(), baseAge: r.u8() };
}

// ------------------------------------------------------------------ inputs

export interface InputPacket {
  serial: number;
  /** Tick of `inputs[0]`; the others are for the ticks before it, newest first. */
  newest: number;
  inputs: number[];
  /** Newest snapshot I have (its tick), 0 = none; and the number of the next event I am waiting for. */
  snap: number;
  next: number;
}

export function writeInputs(p: InputPacket): Uint8Array {
  const w = new BinWriter(16 + p.inputs.length);
  w.u8(p.serial).u32(p.newest).u32(p.snap).u16(p.next & 0xffff).u8(p.inputs.length);
  for (const v of p.inputs) w.u8(v);
  return w.finish();
}

export function readInputs(bytes: Uint8Array): InputPacket | null {
  if (bytes.length < 12) return null;
  const r = new BinReader(bytes);
  const serial = r.u8(), newest = r.u32(), snap = r.u32(), next = r.u16(), n = Math.min(r.u8(), r.remaining);
  return { serial, newest, snap, next, inputs: Array.from({ length: n }, () => r.u8()) };
}

/** Is number `a` after `b`? They wrap at 65536. */
export const after16 = (a: number, b: number) => { const d = (a - b) & 0xffff; return d > 0 && d < 0x8000; };
