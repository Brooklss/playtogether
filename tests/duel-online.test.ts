/**
 * Crownbreakers between two computers. The first half plays whole matches over
 * bad lines with the netcode alone (tests/duel/netharness.ts); the second half
 * runs whole game instances in a room and lets people come and go
 * (tests/duel/peers.ts).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BinReader, BinWriter } from '../src/platform/net/codec';
import { packState, readEvent, readInputs, unpackState, writeEvent, writeInputs } from '../src/games/duel/net/protocol';
import { GuestSync, HostSync, keyOf } from '../src/games/duel/net/sync';
import { DuelSim } from '../src/games/duel/sim/duel';
import { NO_INPUT, packInput, type DuelEvent, type DuelState } from '../src/games/duel/sim/types';
import { digest, playMatch, rng, type Line, type Seen } from './duel/netharness';
import { World, type Peer } from './duel/peers';

vi.mock('../src/games/duel/view/stage', async () => (await import('./duel/peers')).drawing.stage((await import('../src/games/duel/config/stages')).STAGE_LIST));
vi.mock('../src/games/duel/view/hud', async () => (await import('./duel/peers')).drawing.hud());
vi.mock('../src/games/duel/view/selectset', async () => (await import('./duel/peers')).drawing.selectset());
vi.mock('../src/games/duel/view/select', async () => (await import('./duel/peers')).drawing.select());
vi.mock('../src/games/duel/view/versus', async () => (await import('./duel/peers')).drawing.versus());
vi.mock('../src/games/duel/view/heroes', async () => (await import('./duel/peers')).drawing.heroes());
vi.mock('../src/games/duel/view/practice', async () => (await import('./duel/peers')).drawing.practice());
vi.mock('../src/games/duel/view/hudladder', () => ({ LadderCards: class { open = false; close() {} press() {} ladder() {} final() {} end() {} } }));
vi.mock('../src/games/duel/view/moments', () => ({ STRUCK: 12, RUNG: 73 }));
vi.mock('../src/games/duel/sound', async () => (await import('./duel/peers')).drawing.sound());

const I = (o: Partial<typeof NO_INPUT>) => packInput({ ...NO_INPUT, ...o });

describe('the wire', () => {
  it('writes every event of real fights and reads it back', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 4; seed++) {
      for (const { e } of playMatch({ seed, delay: 0 }).hostSeen) {
        seen.add(e.type);
        const w = new BinWriter(); writeEvent(w, e);
        const r = new BinReader(w.finish()), back = readEvent(r) as unknown as Record<string, unknown>;
        expect(r.remaining).toBe(0);
        for (const [k, v] of Object.entries(e)) if (typeof v === 'number') expect(Math.abs((back[k] as number) - v)).toBeLessThanOrEqual(k === 'damage' ? 0.051 : 0.0051); else expect(back[k]).toBe(v);
      }
    }
    expect(seen.size).toBeGreaterThan(22);
  });

  it('tells a guest which end of the stage has gone off', () => {
    for (const end of [0, 1]) {
      const w = new BinWriter(), e = { type: 'hazard' as const, id: 100 + end, x: end ? 9 : -9, stage: 'active' as const };
      writeEvent(w, e);
      expect(readEvent(new BinReader(w.finish()))).toEqual(e);
    }
  });

  it('sends a state as its difference to any other, exactly', () => {
    const r = rng(5);
    for (let k = 0; k < 200; k++) {
      const base = Uint8Array.from({ length: Math.floor(r() * 900) }, () => (r() < 0.5 ? 0 : r() * 256));
      const next = Uint8Array.from({ length: Math.floor(r() * 900) }, (_, i) => (r() < 0.8 ? base[i] ?? 0 : r() * 256));
      expect(unpackState(new BinReader(packState(next, base)), base)).toEqual(next);
    }
  });

  it('input packets survive the trip, and nonsense is refused', () => {
    const p = { serial: 9, newest: 70000, snap: 69990, next: 65535, inputs: [1, 2, 200] };
    expect(readInputs(writeInputs(p))).toEqual(p);
    expect(readInputs(new Uint8Array(3))).toBeNull();
  });
});

// ------------------------------------------------------------------ whole matches

const LINES: [string, Line][] = [
  ['a perfect line', { delay: 0 }],
  ['5% loss, no delay', { delay: 0, loss: 0.05 }],
  ['80 ms round trip', { delay: 40, jitter: 10 }],
  ['80 ms each way, 5% loss, packets overtaking each other', { delay: 80, jitter: 40, loss: 0.05 }],
  ['200 ms each way, 5% loss', { delay: 200, jitter: 20, loss: 0.05 }],
  ['hiccups: every 3 s nothing gets through for a quarter of a second', { delay: 40, loss: 0.02, bursts: [3000, 250] }],
];

/** Pair every host event with one the guest saw: same kind, in the same order, about the same time. */
function pair(host: Seen[], guest: Seen[], within: number) {
  const left = guest.map((g) => ({ ...g, key: keyOf(g.e) })), missed: Seen[] = [], late: number[] = [];
  for (const h of host) {
    const key = keyOf(h.e), i = left.findIndex((g) => g.key === key && Math.abs(g.tick - h.tick) <= within);
    if (i < 0) missed.push(h); else { late.push(left[i].at - h.at); left.splice(i, 1); }
  }
  return { missed, extra: left, late };
}
/** What must never be seen when it did not happen. */
const DECISIONS = new Set<DuelEvent['type']>(['clash', 'clashEnd', 'finale', 'finisher', 'ko', 'timeUp', 'roundEnd', 'matchEnd', 'round', 'fight', 'guardBreak', 'propGrab', 'throwEscape', 'burst']);

describe('a match over a bad line', () => {
  for (const [name, line] of LINES) {
    it(name, () => {
      let hits = 0, wrongHits = 0;
      for (let seed = 1; seed <= 3; seed++) {
        const m = playMatch({ ...line, seed: seed * 10 + 3, guestSide: seed === 3 ? 0 : 1, clock: seed === 2 ? 1.003 : 1 });
        const h = m.host.sim.state, g = m.guest.sim.state;
        expect(h.phase).toBe('matchEnd');
        expect(m.wrongStates).toBe(0);
        expect(m.guest.stats.snapshots).toBeGreaterThan(m.host.tick * 0.35); // (30 a second, less what got lost)
        // The same end of the same match.
        expect([g.phase, g.matchWinner, g.round, ...g.fighters.map((f) => [f.wins, f.health])]).toEqual([h.phase, h.matchWinner, h.round, ...h.fighters.map((f) => [f.wins, f.health])]);
        // Everything that happened was seen once.
        const p = pair(m.hostSeen, m.guestSeen, 40);
        expect(p.missed.map((x) => `${keyOf(x.e)}@${x.tick}`)).toEqual([]);
        expect(p.extra.filter((x) => DECISIONS.has(x.e.type)).map((x) => `${keyOf(x.e)}@${x.tick}`)).toEqual([]);
        // The guest's screen: time never runs backwards, and nobody is seen in a round's end that was taken back.
        for (let i = 1; i < m.drawn.length; i++) expect(m.drawn[i].tick).toBeGreaterThanOrEqual(m.drawn[i - 1].tick);
        const order = m.drawn.map((d) => d.phase).filter((v, i, a) => v !== a[i - 1]).join(' ').replace(/^intro /, '');
        const truth = [...m.truth.values()].map((v) => (JSON.parse(v) as string[])[1]).filter((v, i, a) => v !== a[i - 1]).join(' ').replace(/^intro /, '');
        expect(order).toBe(truth);
        hits += m.hostSeen.filter((x) => x.e.type === 'hit').length; wrongHits += p.extra.filter((x) => x.e.type === 'hit').length;
        // Compact: the whole of it in a few KB a second.
        expect(m.down.bytes / m.seconds).toBeLessThan(9000);
        expect(m.up.bytes / m.seconds).toBeLessThan(3500);
      }
      // Blows shown early that never landed: few, whatever two madmen press.
      expect(wrongHits / hits).toBeLessThan(line.delay <= 40 ? 0.15 : line.delay <= 80 ? 0.25 : 0.6);
    });
  }

  it('the same seed gives the same match, whatever the line does to the guest', () => {
    const a = playMatch({ seed: 4, delay: 60, loss: 0.1, maxTicks: 1500 }), b = playMatch({ seed: 4, delay: 60, loss: 0.1, maxTicks: 1500 });
    expect(digest(a.host.sim.state)).toBe(digest(b.host.sim.state));
    expect(a.guestSeen.map((x) => x.e)).toEqual(b.guestSeen.map((x) => x.e));
  });
});

// ------------------------------------------------------------------ the two halves by hand

/** A host and a guest without a line in between; `prepare` sets up the host's fight. */
function duo(prepare: (s: DuelState) => void = () => {}, side: 0 | 1 = 1, fighters: [number, number] = [0, 1]) {
  const opts = { fighters, roundsToWin: 1, roundSeconds: 60, seed: 3, stage: 0 };
  const host = new HostSync(new DuelSim(opts)), seen: DuelEvent[] = [], happened: DuelEvent[] = [];
  const guest = new GuestSync(new DuelSim(opts), side, (e) => seen.push(e));
  const step = (mine = 0) => { const theirs = host.guestInput(); happened.push(...host.step(side === 1 ? [mine, theirs] : [theirs, mine])); };
  const snap = () => guest.receive(new BinReader(host.snapshot(new BinWriter())));
  const tell = () => { const p = guest.packet(0); if (p) host.receive(readInputs(p)!); };
  while (host.sim.state.phase !== 'fight') step();
  prepare(host.sim.state);
  snap();
  seen.length = happened.length = 0;
  return { host, guest, seen, happened, step, snap, tell };
}
const types = (l: DuelEvent[], ...t: DuelEvent['type'][]) => l.filter((e) => t.includes(e.type)).map(keyOf);

describe('what the guest foresees and what waits for the host', () => {
  it('my own moves show at once, and the host\'s word on them changes nothing', () => {
    const d = duo();
    for (let i = 0; i < 6; i++) d.guest.update(I({ light: true }), 4);
    expect(types(d.seen, 'swing')).toEqual(['swing1light']);
    d.tell();
    for (let i = 0; i < 8; i++) { d.step(); d.snap(); }
    expect(types(d.happened, 'swing')).toEqual(['swing1light']);
    expect(types(d.seen, 'swing')).toEqual(['swing1light']);
  });

  it('a quick press that arrives too late still counts, once', () => {
    const d = duo();
    d.guest.update(0, 4); d.guest.update(I({ light: true }), 4); d.guest.update(0, 4); d.guest.update(0, 4);
    for (let i = 0; i < 9; i++) d.step(); // the host is past all of that
    d.tell(); d.tell();
    for (let i = 0; i < 40; i++) d.step();
    expect(types(d.happened, 'swing')).toEqual(['swing1light']);
  });

  it('the blow that wins the match is not shown before the host says so', () => {
    const d = duo((s) => { const [a, b] = s.fighters; a.x = -0.5; b.x = 0.5; a.health = 1; });
    for (let i = 0; i < 30; i++) d.guest.update(i < 3 ? I({ light: true }) : 0, 10);
    expect(d.guest.sim.state.phase).toBe('fight');
    expect(types(d.seen, 'finale', 'hit')).toEqual([]);
    d.tell();
    for (let i = 0; i < 20; i++) { d.step(); if (i % 2) d.snap(); }
    expect(d.host.sim.state.phase).toBe('finale');
    expect(d.guest.sim.state.phase).toBe('finale');
    expect(types(d.seen, 'finale', 'hit')).toEqual(['hit100', 'finale1']);
  });

  it('if the host saw that blow blocked, nothing has to be taken back', () => {
    const d = duo((s) => { const [a, b] = s.fighters; a.x = -0.5; b.x = 0.5; a.health = 5; });
    for (let i = 0; i < 14; i++) d.guest.update(i < 3 ? I({ light: true }) : 0, 10);
    d.tell();
    for (let i = 0; i < 20; i++) { d.step(I({ block: true })); if (i % 2) d.snap(); }
    expect(types(d.seen, 'finale', 'ko', 'hit', 'parry')).toEqual(types(d.happened, 'finale', 'ko', 'hit', 'parry'));
    expect(d.guest.sim.state.phase).toBe('fight');
  });

  it('two hands on one thing in the same tick: nobody has it until the host decides', () => {
    let guestGot = 0;
    for (let seed = 0; seed < 12; seed++) {
      const d = duo((s) => { const [a, b] = s.fighters; a.x = -0.6; b.x = 0.6; (s as unknown as { rng: number }).rng = seed * 7919 + 1; });
      const grab = I({ light: true, heavy: true });
      for (let i = 0; i < 12; i++) d.guest.update(i < 3 ? grab : 0, 10);
      expect(types(d.seen, 'propGrab')).toEqual([]);
      d.tell();
      for (let i = 0; i < 14; i++) { d.step(i < 3 ? grab : 0); if (i % 2) d.snap(); }
      const who = types(d.happened, 'propGrab');
      expect(who).toHaveLength(1);
      expect(types(d.seen, 'propGrab')).toEqual(who);
      expect(d.guest.sim.state.props.map((p) => p.owner)).toEqual(d.host.sim.state.props.map((p) => p.owner));
      if (who[0].startsWith('propGrab1')) guestGot++;
    }
    expect(guestGot).toBeGreaterThan(0);
    expect(guestGot).toBeLessThan(12);
  });

  it('a clash: both press, the meter is mine at once, the end is the host\'s', () => {
    const d = duo((s) => { const [a, b] = s.fighters; a.x = -0.7; b.x = 0.7; }, 1, [0, 0]);
    for (let i = 0; i < 24; i++) { d.step(i < 3 ? I({ heavy: true }) : 0); d.guest.update(i < 3 ? I({ heavy: true }) : 0, 4); d.tell(); if (i % 2) d.snap(); }
    expect(d.host.sim.state.clashTicks).toBeGreaterThan(0);
    for (let i = 0; i < 140; i++) { d.step(0); d.guest.update(i % 4 < 2 ? I({ light: true }) : 0, 4); d.tell(); if (i % 2) d.snap(); }
    expect(types(d.happened, 'clash', 'clashEnd')).toEqual(['clash', 'clashEnd1']);
    expect(types(d.seen, 'clash', 'clashEnd')).toEqual(['clash', 'clashEnd1']);
  });

  it('stops and waits when the host goes silent, and picks up again', () => {
    const d = duo();
    for (let i = 0; i < 300; i++) d.guest.update(I({ x: 1 }), 5);
    expect(d.guest.tick - d.host.tick).toBeLessThan(40);
    for (let i = 0; i < 300; i++) { d.step(); if (i % 2) d.snap(); d.guest.update(0, 5); d.tell(); }
    expect(d.guest.tick - d.host.tick).toBeLessThan(12);
    expect(d.guest.tick).toBeGreaterThan(d.host.tick);
  });

  it('refuses a state built on another match', () => {
    const d = duo();
    const other = new GuestSync(new DuelSim({ fighters: [2, 3], roundsToWin: 1, roundSeconds: 60, seed: 3 }), 1, () => {});
    expect(other.receive(new BinReader(d.host.snapshot(new BinWriter())))).toBe(false);
  });
});

// ------------------------------------------------------------------ people coming and going

describe('a room', () => {
  beforeAll(async () => { await import('../src/games/duel/game'); });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
    vi.stubGlobal('innerWidth', 1280); vi.stubGlobal('innerHeight', 720);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  /** Both in the same fight, both with working controls, and it goes on. */
  async function fightingTogether(w: World, host: Peer, guest: Peer) {
    await w.until(() => [host, guest].every((p) => p.game && !p.starting && p.g.at === 'fight' && p.g.sim) && host.g.plan.serial === guest.g.plan.serial && guest.state.tick > 60, 90, 'both to fight');
    expect(host.session.isHost).toBe(true);
    expect(guest.session.isHost).toBe(false);
    expect(host.g.ctrl).toContain('remote'); expect(host.g.ctrl).toContain('local');
    expect(guest.g.ctrl[guest.g.mySide]).toBe('local');
    expect(guest.g.mySide).toBe(1 - host.g.mySide);
    expect(guest.g.plan.fighters).toEqual(host.g.plan.fighters);
    expect(guest.g.plan.stage).toBe(host.g.plan.stage);
    await inStep(w, host, guest);
  }
  async function inStep(w: World, host: Peer, guest: Peer) {
    const t = host.state.tick;
    await w.run(2);
    expect(host.state.tick).toBeGreaterThan(t);
    // What the guest presses arrives: the host is using it.
    await w.until(() => guest.state.round === host.state.round && Math.abs(guest.state.tick - host.state.tick) < 30, 5, 'the guest to be with the host');
    expect((host.g.host as unknown as { newest: number }).newest).toBeGreaterThan(t);
  }
  /** Playing alone against the computer, and it goes on. */
  async function fightingAlone(w: World, p: Peer) {
    await w.until(() => !!p.game && !p.starting && p.g.at === 'fight' && !!p.g.host, 90, `${p.name} to fight the computer`);
    expect(p.session.isHost).toBe(true);
    expect([...p.g.ctrl].sort()).toEqual(['cpu', 'local']);
    const t = p.state.tick;
    await w.run(1);
    expect(p.state.tick).toBeGreaterThan(t);
  }
  const both = async (w: World, options = {}) => {
    const a = await w.host('Ann', options), b = await w.join('Bob');
    a.session.startGame();
    return [a, b];
  };
  const at = (p: Peer, where: string) => !!p.game && !p.starting && p.g.at === where;
  const POINTS: [string, (a: Peer, b: Peer) => boolean][] = [
    ['choosing fighters', (a, b) => at(a, 'select') && at(b, 'select')],
    ['choosing the stage', (a, b) => at(a, 'select') && at(b, 'select') && a.g.flow!.step === 'stage'],
    ['the introduction', (a, b) => at(a, 'show') && at(b, 'show')],
    ['the fight', (a, b) => at(a, 'fight') && at(b, 'fight') && b.g.sim.state.tick > 200],
    ['the result card', (a, b) => !!a.screen.card && !!b.screen.card],
  ];

  it('both see the knockout replay, and each knockout itself only once', async () => {
    const w = new World(30, 0.02), host = await w.host('Ada'), guest = await w.join('Ben');
    host.session.startGame();
    await fightingTogether(w, host, guest);
    await w.until(() => host.screen.states.some((s) => s.phase === 'matchEnd') && guest.screen.states.some((s) => s.phase === 'matchEnd'), 200, 'the match to end');
    const kos = (p: Peer) => p.screen.events.filter((e) => e.type === 'ko' || e.type === 'finale' || e.type === 'matchEnd').map((e) => keyOf(e));
    expect(kos(guest)).toEqual(kos(host));
    if (kos(host).some((k) => k.startsWith('ko'))) { expect(host.screen.replayed).toBe(420); expect(guest.screen.replayed).toBe(420); }
  });

  it('a match, a rematch and other fighters: the same for both, on a bad line', async () => {
    const w = new World(50, 0.05), [a, b] = await both(w);
    for (const again of ['first', 'rematch', 'change'] as const) {
      await fightingTogether(w, a, b);
      const serial = a.g.plan.serial;
      await w.until(() => !!a.screen.card && !!b.screen.card, 200, 'the end of the match');
      expect(b.state.matchWinner).toBe(a.state.matchWinner);
      expect(b.state.fighters.map((f) => [f.wins, f.health])).toEqual(a.state.fighters.map((f) => [f.wins, f.health]));
      expect(a.screen.card!.isHost).toBe(true); expect(b.screen.card!.isHost).toBe(false);
      const count = (p: Peer, t: DuelEvent['type']) => p.screen.events.filter((e) => e.type === t).length;
      for (const t of ['ko', 'roundEnd', 'matchEnd', 'finale', 'clash', 'clashEnd', 'fight'] as const) expect([t, count(b, t)]).toEqual([t, count(a, t)]);
      a.screen.events = []; b.screen.events = [];
      if (again === 'first') a.screen.card!.onRematch(); else if (again === 'rematch') a.screen.card!.onChange!(); else break;
      await w.until(() => a.g.at === 'fight' && a.g.plan.serial === ((serial + 1) & 255), 90, 'the next match');
    }
  });

  it('nobody presses anything: the clocks start the match', async () => {
    const w = new World(20), a = await w.host('Ann'), b = await w.join('Bob');
    a.eager = b.eager = false;
    a.session.startGame();
    await fightingTogether(w, a, b);
  });

  for (const [where, there] of POINTS) {
    it(`the guest leaves during ${where}`, async () => {
      const w = new World(20), [a, b] = await both(w);
      await w.until(() => there(a, b), 200, where);
      await b.leave();
      if (where === 'the result card') { await w.run(1); expect(a.screen.card?.isHost).toBe(true); a.screen.card!.onRematch(); }
      await fightingAlone(w, a);
    });
    it(`the host leaves during ${where}`, async () => {
      const w = new World(20), [a, b] = await both(w);
      await w.until(() => there(a, b), 200, where);
      await a.leave();
      await w.run(1);
      if (where === 'the result card') { expect(b.screen.card?.isHost).toBe(true); b.screen.card!.onChange!(); }
      await fightingAlone(w, b);
      // And the one who left comes back.
      const c = await w.join('Ann');
      await fightingTogether(w, b, c);
    });
    it(`the guest's page refreshes during ${where}`, async () => {
      const w = new World(20), [a, b] = await both(w);
      await w.until(() => there(a, b), 200, where);
      await b.leave();
      await w.run(0.3);
      await fightingTogether(w, a, await w.join('Bob'));
    });
    it(`a third comes in during ${where}, watches, and gets the free seat`, async () => {
      const w = new World(20), [a, b] = await both(w);
      await w.until(() => there(a, b), 200, where);
      const c = await w.join('Cat');
      if (where === 'the result card') a.screen.card!.onRematch();
      await fightingTogether(w, a, b);
      await w.until(() => at(c, 'fight') && c.g.plan.serial === a.g.plan.serial && c.state.tick > 60, 60, 'the third to see the fight');
      expect(c.g.watching).toBe(true);
      expect(c.g.ctrl).toEqual(['remote', 'remote']);
      expect(Math.abs(c.state.tick - a.state.tick)).toBeLessThan(20);
      await b.leave();
      await fightingTogether(w, a, c);
      expect(c.g.watching).toBe(false);
    });
  }

  it('opening the pause menu does not stop the fight for the other one', async () => {
    const w = new World(20), [a, b] = await both(w);
    await fightingTogether(w, a, b);
    for (const p of [a, b]) {
      const { input } = (p.game as unknown as { ctx: { input: { enabled: boolean } } }).ctx;
      input.enabled = false;
      await inStep(w, a, b);
      input.enabled = true;
    }
  });

  it('the host leaves with somebody watching: the guest hosts, the watcher plays', async () => {
    const w = new World(20), [a, b] = await both(w);
    await fightingTogether(w, a, b);
    const c = await w.join('Cat');
    await w.until(() => at(c, 'fight') && !!c.g.sim, 60, 'the third to see the fight');
    await a.leave();
    await fightingTogether(w, b, c);
  });

  it('a slow computer: the guest is still loading when everybody else is ready', async () => {
    const w = new World(20), a = await w.host('Ann'), b = await w.join('Bob', 30000);
    a.session.startGame();
    await fightingTogether(w, a, b);
  });

  it('a very slow computer: the fight has long begun', async () => {
    const w = new World(20), a = await w.host('Ann'), b = await w.join('Bob', 75000);
    a.session.startGame();
    await w.until(() => at(a, 'fight') && a.state.tick > 300, 100, 'the host to start');
    expect(b.starting).toBe(true);
    await fightingTogether(w, a, b);
  });

  it('the host leaves while the guest is still loading', async () => {
    const w = new World(20), a = await w.host('Ann'), b = await w.join('Bob', 8000);
    a.session.startGame();
    await w.until(() => at(a, 'select'), 20, 'the host to choose');
    await a.leave();
    await fightingAlone(w, b);
  });

  it('somebody comes in while the host is alone: against the computer, in practice, on the result card', async () => {
    for (const alone of ['cpu', 'practice']) {
      const w = new World(20), a = await w.host('Ann', { alone });
      a.session.startGame();
      await w.until(() => at(a, 'fight'), 90, 'the host to fight');
      await fightingTogether(w, a, await w.join('Bob'));
    }
    const w = new World(20), a = await w.host('Ann', { alone: 'practice' }, 3000);
    a.session.startGame();
    await w.run(0.2);
    await fightingTogether(w, a, await w.join('Bob')); // while the practice room was still loading
  });

  it('after many matches alone, a guest is still let in', async () => {
    const w = new World(20), a = await w.host('Ann');
    a.session.startGame();
    await fightingAlone(w, a);
    a.g.plan.serial = 200;
    await fightingTogether(w, a, await w.join('Bob'));
  });

  it('the connection breaks for both, each goes on alone, and they find each other again', async () => {
    const w = new World(20), [a, b] = await both(w);
    await fightingTogether(w, a, b);
    w.cut(b);
    await fightingAlone(w, a);
    await fightingAlone(w, b);
    a.g.plan.serial = (a.g.plan.serial + 5) & 255; // rematches, meanwhile
    w.mend(b);
    await w.until(() => a.session.isHost !== b.session.isHost, 10, 'one host');
    const [h, g] = a.session.isHost ? [a, b] : [b, a];
    await fightingTogether(w, h, g);
  });
});
