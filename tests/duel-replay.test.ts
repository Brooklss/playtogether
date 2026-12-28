/** The knockout replay (view/replay.ts): what it shows, and that the match never notices. */
import { describe, expect, it } from 'vitest';
import { BinReader, BinWriter } from '../src/platform/net/codec';
import { readInputs } from '../src/games/duel/net/protocol';
import { GuestSync, HostSync, keyOf } from '../src/games/duel/net/sync';
import { DuelSim } from '../src/games/duel/sim/duel';
import { unpackInput, type DuelEvent, type DuelOptions } from '../src/games/duel/sim/types';
import { HOLD_AT, REPLAY_TICKS, ReplayTape, SlowClock, WIPE, type ReplayFrame } from '../src/games/duel/view/replay';
import { Wire, digest, monkey, rng } from './duel/netharness';

const options = (seed: number, roundsToWin = 2): DuelOptions => ({ fighters: [seed % 7, (seed * 3 + 1) % 7], roundsToWin, roundSeconds: 60, seed, stage: seed % 4 });

/** A whole match with one tape or none: every save, every event, and what the replays showed. */
function play(seed: number, taped: boolean, skipAfter = -1) {
  const sim = new DuelSim(options(seed)), tape = taped ? new ReplayTape(sim.options) : null, a = monkey(seed * 5 + 1, 0), b = monkey(seed * 5 + 2, 1);
  const saves: string[] = [], events: string[] = [], shows: { round: number; ticks: number; frames: ReplayFrame[]; ticksSeen: number[]; events: DuelEvent[]; covered: boolean }[] = [];
  let show: (typeof shows)[number] | null = null, after = 0;
  for (let n = 0; n < 60 * 400 && after < 30; n++) {
    if (tape?.hold(sim.state, !!show && skipAfter >= 0 && show.ticks >= skipAfter)) {
      const before = Buffer.from(sim.save()).toString('base64');
      if (!show) { show = { round: sim.state.round, ticks: 0, frames: [], ticksSeen: [], events: [], covered: tape.wipe === WIPE / 2 }; shows.push(show); }
      show.ticks++;
      const f = tape.frame();
      if (f) { show.frames.push({ ...f, shot: { ...f.shot } }); show.ticksSeen.push(f.state.tick); show.events.push(...f.events); }
      expect(Buffer.from(sim.save()).toString('base64')).toBe(before);
      continue;
    }
    show = null;
    const list = sim.step([unpackInput(a(sim.state)), unpackInput(b(sim.state))]);
    for (const e of list) { tape?.note(e, sim.state.tick); events.push(`${sim.state.tick} ${JSON.stringify(e)}`); }
    tape?.record(sim);
    saves.push(Buffer.from(sim.save()).toString('base64'));
    if (sim.state.phase === 'matchEnd') after++;
  }
  expect(sim.state.phase).toBe('matchEnd');
  return { saves, events, shows };
}

describe('the tape', () => {
  it('recording and replaying never change the match or its events', () => {
    let seen = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const plain = play(seed, false), taped = play(seed, true);
      expect(taped.saves).toEqual(plain.saves);
      expect(taped.events).toEqual(plain.events);
      seen += taped.shows.length;
    }
    expect(seen).toBeGreaterThan(4);
  });

  it('shows every knockout once, for the same fixed time, with its blow in slow motion', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const { shows, events } = play(seed, true);
      expect(new Set(shows.map((s) => s.round)).size).toBe(shows.length);
      for (const s of shows) {
        const final = s.frames.some((f) => f.shot.last);
        expect(s.covered).toBe(true); // the cut is behind the wipe
        expect(s.ticks).toBe(final ? REPLAY_TICKS.match : REPLAY_TICKS.round);
        expect(s.frames.length).toBe(s.ticks);
        // Forwards all the time, with every event of what is shown, and only those.
        for (let i = 1; i < s.ticksSeen.length; i++) if (s.frames[i].shot.clip === s.frames[i - 1].shot.clip) expect(s.ticksSeen[i] - s.ticksSeen[i - 1]).toBeGreaterThanOrEqual(0);
        expect(s.events.filter((e) => e.type === 'ko').length).toBeGreaterThanOrEqual(1);
        for (const e of s.events) expect(events.some((x) => x.endsWith(JSON.stringify(e)))).toBe(true);
        const blow = s.frames.filter((f) => Math.abs(f.shot.since) < 3 && f.state.hitstop === 0);
        for (const f of blow) expect(f.pace).toBeLessThan(0.62);
      }
    }
  });

  it('lets go soon after a press', () => {
    const { shows } = play(2, true, 30);
    for (const s of shows) expect(s.ticks).toBeLessThanOrEqual(30 + WIPE / 2 + 1);
    expect(play(2, true, 30).saves).toEqual(play(2, false).saves);
  });

  it('slows the clock for a moment and gives the time back to nobody', () => {
    const c = new SlowClock();
    expect(c.step(false)).toBe(true);
    expect(c.start(0.5, 0.35)).toBe(true); expect(c.start(0.5, 0.35)).toBe(false);
    let steps = 0;
    for (let i = 0; i < 30; i++) if (c.step(false)) steps++;
    expect(steps).toBeGreaterThan(10); expect(steps).toBeLessThan(20);
    for (let i = 0; i < 10; i++) expect(c.step(false)).toBe(true);
  });
});

describe('online', () => {
  for (const [name, delay, jitter, loss] of [['a good line', 20, 5, 0], ['a bad one', 90, 40, 0.05]] as const) it(`both wait the same time and stay together over ${name}`, () => {
    let shown = 0;
    for (let seed = 1; seed <= 2; seed++) {
      const o = options(seed), line = { delay, jitter, loss }, r = rng(seed + 99), up = new Wire(line, r), down = new Wire(line, r);
      const host = new HostSync(new DuelSim(o)), told: DuelEvent[] = [], heard: DuelEvent[] = [], tapes = [new ReplayTape(o), new ReplayTape(o)];
      const guest = new GuestSync(new DuelSim(o), 1, (e, t) => { heard.push(e); tapes[1].note(e, t + 1); });
      const a = monkey(seed * 31, 0), b = monkey(seed * 17, 1), held = [[0], [0]], frames = [0, 0], was = [false, false], truth = new Map<number, string>();
      let after = 0;
      for (let now = 0, n = 0; n < 60 * 300 && after < 60; n++, now += 1000 / 60) {
        for (const p of up.receive(now)) { const q = readInputs(p); if (q) host.receive(q); }
        const count = (i: number, on: boolean) => { if (on) { if (!was[i]) held[i].push(0); held[i][held[i].length - 1]++; if (tapes[i].frame()) frames[i]++; } was[i] = on; return on; };
        if (!count(0, tapes[0].hold(host.sim.state))) {
          for (const e of host.step([a(host.sim.state), host.guestInput()])) { told.push(e); tapes[0].note(e, host.sim.state.tick); }
          tapes[0].record(host.sim); truth.set(host.sim.state.tick, digest(host.sim.state));
        }
        if (n % 2) down.send(now, host.snapshot(new BinWriter(512)));
        for (const p of down.receive(now)) guest.receive(new BinReader(p));
        if (!guest.started || !count(1, tapes[1].hold(guest.sim.state))) { guest.update(b(guest.sim.state), (2 * delay + jitter) / (1000 / 60)); if (guest.started) tapes[1].record(guest.sim, guest.shown()); }
        const p = guest.packet(0); if (p) up.send(now, p);
        if (host.sim.state.phase === 'matchEnd') after++;
      }
      expect(host.sim.state.phase).toBe('matchEnd');
      expect(held[1]).toEqual(held[0]);
      expect(frames[1]).toEqual(frames[0]);
      shown += held[0].length - 1;
      // What decides was told once, in order, and nothing twice.
      const main = (l: DuelEvent[]) => l.filter((e) => ['ko', 'finale', 'roundEnd', 'round', 'fight', 'matchEnd', 'timeUp'].includes(e.type)).map(keyOf);
      expect(main(heard)).toEqual(main(told));
      const g = guest.sim.state, h = host.sim.state;
      expect([g.phase, g.matchWinner, ...g.fighters.map((f) => f.wins)]).toEqual([h.phase, h.matchWinner, ...h.fighters.map((f) => f.wins)]);
    }
    expect(shown).toBeGreaterThan(2);
  });
  it('waits while nobody has control', () => expect(HOLD_AT).toBeLessThan(72));
});
