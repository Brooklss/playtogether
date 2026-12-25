/**
 * Two copies of one fight and a bad line between them, without a browser: the
 * host's `HostSync` and the guest's `GuestSync`, each with its own 60 Hz loop,
 * its own player pressing buttons at random, and a wire that delays, loses,
 * reorders and bunches packets. Everything is seeded: the same options give the
 * same match.
 */
import { BinReader, BinWriter } from '../../src/platform/net/codec';
import { GuestSync, HostSync } from '../../src/games/duel/net/sync';
import { readInputs } from '../../src/games/duel/net/protocol';
import { DuelSim } from '../../src/games/duel/sim/duel';
import { NO_INPUT, packInput, type DuelEvent, type DuelOptions, type DuelState, type FighterInput } from '../../src/games/duel/sim/types';

export function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A player who does a bit of everything, looking at their own screen: closes
 * in, strings, heavies, specials, guards, dodges, throws, picks things up,
 * mashes in a clash, bursts out of combos and wriggles out of throws.
 */
export function monkey(seed: number, me: 0 | 1) {
  const r = rng(seed);
  let plan: Partial<FighterInput>[] = [];
  const hold = (n: number, i: Partial<FighterInput>) => { for (let k = 0; k < n; k++) plan.push(i); };
  return (st: DuelState): number => {
    const f = st.fighters[me], o = st.fighters[1 - me], to = (Math.sign(o.x - f.x) || 1) as 1 | -1, away = -to as 1 | -1, gap = Math.abs(o.x - f.x);
    if (f.state === 'clash') { plan = []; return packInput({ ...NO_INPUT, light: r() < 0.5, heavy: r() < 0.3 }); }
    if (f.state === 'thrown' && r() < 0.3) { plan = []; hold(3, { heavy: true }); hold(1, {}); }
    if ((f.state === 'hit' || f.state === 'launched') && f.meter >= 50 && r() < 0.06) { plan = []; hold(3, { block: true, special: true }); hold(1, {}); }
    if (!plan.length) {
      const k = r();
      const prop = st.props.find((p) => p.kind === 'throwable' && p.state === 'idle' && Math.abs(p.x - f.x) < 1);
      if (st.phase === 'finale') { if (gap > 1.4) hold(6, { x: to }); else { hold(3, { light: true }); hold(2, {}); } }
      else if (f.holding >= 0 && k < 0.4) { hold(3, k < 0.2 ? { light: true } : { heavy: true }); hold(6, {}); }
      else if (prop && k < 0.3) { hold(3, { light: true, heavy: true }); hold(12, {}); }
      else if (gap > 2.2 && k < 0.55) hold(6 + Math.floor(r() * 14), { x: to });
      else if (gap > 2.2 && k < 0.65) { hold(2, { x: to }); hold(2, {}); hold(4, { x: to }); }
      else if (k < 0.35) for (let n = 1 + Math.floor(r() * 3); n > 0; n--) { hold(3, { light: true }); hold(5, {}); }
      else if (k < 0.5) { hold(3, { heavy: true, x: r() < 0.4 ? to : 0 }); hold(8, {}); }
      else if (k < 0.58) { hold(3, { special: true, x: r() < 0.5 ? to : 0 }); hold(6, {}); }
      else if (k < 0.62) { hold(3, { special: true, down: true }); hold(6, {}); }
      else if (k < 0.78) hold(6 + Math.floor(r() * 20), { block: true, down: r() < 0.4 });
      else if (k < 0.83) { hold(3, { up: true, x: to }); hold(10, {}); hold(3, r() < 0.5 ? { light: true } : { heavy: true }); }
      else if (k < 0.87) { hold(2, { down: true }); hold(2, {}); hold(2, { down: true, x: to }); }
      else if (k < 0.9) { hold(3, { light: true, heavy: true }); hold(4, {}); }
      else hold(4 + Math.floor(r() * 10), { x: r() < 0.6 ? away : to });
    }
    return packInput({ ...NO_INPUT, ...plan.shift() });
  };
}

export interface Line {
  /** One way, in ms. */
  delay: number;
  /** Extra, 0…jitter ms at random: packets overtake each other. */
  jitter?: number;
  /** 0…1 */
  loss?: number;
  /** Now and then nothing gets through for a while, then everything at once: [every, for] ms. */
  bursts?: [number, number];
}

interface Packet { due: number; n: number; bytes: Uint8Array }
export class Wire {
  private flying: Packet[] = [];
  private n = 0;
  /** Fast channel, as the platform has it: a packet older than the last one delivered is dropped. */
  private last = -1;
  bytes = 0;
  packets = 0;
  constructor(private line: Line, private r: () => number) {}
  send(now: number, bytes: Uint8Array) {
    this.bytes += bytes.length; this.packets++;
    const l = this.line;
    this.n++;
    if (this.r() < (l.loss ?? 0)) return;
    let due = now + l.delay + this.r() * (l.jitter ?? 0);
    if (l.bursts) { const [every, len] = l.bursts, at = due % every; if (at < len) due += len - at; }
    this.flying.push({ due, n: this.n, bytes });
  }
  receive(now: number): Uint8Array[] {
    const got = this.flying.filter((p) => p.due <= now).sort((a, b) => a.due - b.due || a.n - b.n);
    if (!got.length) return [];
    this.flying = this.flying.filter((p) => p.due > now);
    return got.filter((p) => p.n > this.last && ((this.last = p.n), true)).map((p) => p.bytes);
  }
}

export interface Seen { e: DuelEvent; tick: number; at: number }
export interface MatchOptions extends Line { seed: number; duel?: Partial<DuelOptions>; maxTicks?: number; guestSide?: 0 | 1; /** The guest's loop runs this much faster (1.002) or slower. */ clock?: number }

export function playMatch(o: MatchOptions) {
  const r = rng(o.seed), line = rng(o.seed + 7919), side = o.guestSide ?? 1;
  const opts: DuelOptions = { fighters: [Math.floor(r() * 7), Math.floor(r() * 7)], roundsToWin: 1 + Math.floor(r() * 2), roundSeconds: 60, seed: o.seed, stage: o.seed % 4, ...o.duel };
  const up = new Wire(o, line), down = new Wire(o, line);
  const host = new HostSync(new DuelSim(opts));
  const hostSeen: Seen[] = [], guestSeen: Seen[] = [];
  let now = 0;
  const guest = new GuestSync(new DuelSim(opts), side, (e, tick) => guestSeen.push({ e, tick, at: now }));
  const hostPlayer = monkey(o.seed * 31 + 1, (1 - side) as 0 | 1), guestPlayer = monkey(o.seed * 17 + 5, side);
  /** The host's state after each tick, to compare with. */
  const truth = new Map<number, string>();
  /** Snapshots (every fifth is looked at) after which the guest did not have exactly the host's state of that tick. */
  let wrongStates = 0;
  let ahead = 0;
  const probe = new DuelSim(opts);
  /** Where the guest saw both fighters, tick by tick, as drawn. */
  const drawn: { tick: number; x: [number, number]; phase: string }[] = [];
  const max = o.maxTicks ?? 60 * 150, frame = 1000 / 60, guestFrame = frame / (o.clock ?? 1);
  let hostAt = 0, guestAt = 5.3, after = 0, snapTurn = 0;
  const rtt = () => (2 * o.delay + (o.jitter ?? 0)) / frame;
  while (host.tick < max && after < 90 + (2 * o.delay) / frame) {
    if (hostAt <= guestAt) {
      now = hostAt; hostAt += frame;
      for (const b of up.receive(now)) { const p = readInputs(b); if (p) host.receive(p); }
      const mine = hostPlayer(host.sim.state), theirs = host.guestInput(), t = host.tick;
      for (const e of host.step(side === 1 ? [mine, theirs] : [theirs, mine])) hostSeen.push({ e, tick: t, at: now });
      truth.set(host.tick, digest(host.sim.state));
      if (host.sim.state.phase === 'matchEnd') after++;
      if (++snapTurn % 2 === 0) down.send(now, host.snapshot(new BinWriter(512)));
    } else {
      now = guestAt; guestAt += guestFrame;
      for (const b of down.receive(now)) {
        if (!guest.receive(new BinReader(b)) || guest.stats.snapshots % 5) continue;
        const { bases } = guest as unknown as { bases: { tick: number; bytes: Uint8Array }[] }, last = bases[bases.length - 1];
        probe.load(last.bytes);
        if (digest(probe.state) !== truth.get(last.tick)) wrongStates++;
      }
      guest.update(guestPlayer(guest.sim.state), rtt());
      const p = guest.packet(0);
      if (p) up.send(now, p);
      if (guest.started) { const s = guest.shown(); ahead += guest.tick - host.tick; drawn.push({ tick: s.tick, x: [s.fighters[0].x, s.fighters[1].x], phase: s.phase }); }
    }
  }
  return { host, guest, hostSeen, guestSeen, truth, wrongStates, drawn, /** Ticks the guest runs ahead of the host, on average. */ ahead: ahead / Math.max(1, drawn.length), up, down, seconds: now / 1000, opts };
}

/** What matters of a state, to compare two of them. */
export function digest(s: DuelState) {
  return JSON.stringify([s.tick, s.phase, s.round, s.timer, s.roundWinner, s.matchWinner, s.fighters.map((f) => [f.x, f.y, f.health, f.meter, f.state, f.move, f.wins, f.holding]), s.props.map((p) => [p.id, p.state, p.owner, p.x])]);
}
