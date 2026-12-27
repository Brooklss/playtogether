import { describe, expect, it } from 'vitest';
import { FIGHTERS } from '../src/games/duel/config/fighters';
import { STAGE_LIST } from '../src/games/duel/config/stages';
import {
  CROWNHOLDERS, SKILL_FINAL, SKILL_FIRST, SKILL_LAST, addRun, boutOf, boutsWon, clockText, crownholderOf, edgeText, endRun, endingOf, finalStage, finishBout, isChampion,
  lampsOf, newRun, pairLine, readRecord, retryBout, skillOf, tally, type CircuitRun,
} from '../src/games/duel/ladder';
import { DuelSim } from '../src/games/duel/sim/duel';
import { computer } from '../src/games/duel/sim/bench';
import { MAX_HEALTH, NO_INPUT, type DuelEvent, type DuelOptions } from '../src/games/duel/sim/types';
import duel from '../src/games/duel/index';

const heroes = FIGHTERS.map((_, i) => i), seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 3);
const win = (r: CircuitRun) => finishBout(r, true, [2, 0]);
const lose = (r: CircuitRun) => finishBout(r, false, [1, 2]);

describe('Crown Circuit: the draw', () => {
  it('gives the same run for the same seed, and other runs for other seeds', () => {
    expect(newRun(2, 1, 99)).toEqual(newRun(2, 1, 99));
    expect(new Set(seeds.map((s) => newRun(0, 0, s).bouts.map((b) => b.rival).join())).size).toBeGreaterThan(10);
  });

  it('meets everybody else exactly once, then the Crownholder', () => {
    for (const hero of heroes) for (const seed of seeds) {
      const run = newRun(hero, 0, seed), before = run.bouts.slice(0, -1), final = run.bouts[run.bouts.length - 1], holder = crownholderOf(hero).rival;
      expect(before.map((b) => b.rival).sort((a, b) => a - b)).toEqual(heroes.filter((i) => i !== hero));
      expect(before.some((b) => b.final || b.boost)).toBe(false);
      expect([final.final, final.rival, final.stage]).toEqual([true, holder, finalStage()]);
      // Not the same face three or two bouts running.
      expect(before.slice(-2).some((b) => b.rival === holder)).toBe(false);
    }
  });

  it('changes the stage after every bout and keeps the Crown Hall for the final', () => {
    expect(STAGE_LIST[finalStage()].name).toBe('Crown Hall');
    for (const seed of seeds) {
      const stages = newRun(0, 0, seed).bouts.map((b) => b.stage);
      stages.forEach((s, i) => { expect(s).toBeGreaterThanOrEqual(0); expect(s).toBeLessThan(STAGE_LIST.length); if (i) expect(s).not.toBe(stages[i - 1]); });
      expect(new Set(stages).size).toBe(Math.min(STAGE_LIST.length, stages.length));
    }
  });

  it('starts gentle, never gets easier, and ends hard', () => {
    for (const n of [2, 6, 7, 11]) {
      const s = Array.from({ length: n }, (_, i) => skillOf(i, n));
      expect(s[0]).toBe(SKILL_FIRST); expect(s[n - 1]).toBe(SKILL_LAST);
      for (let i = 1; i < n; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    }
    const run = newRun(0, 0, 1);
    expect(boutOf({ ...run, at: run.bouts.length - 1 }).skill).toBe(SKILL_FINAL);
    expect([lampsOf(SKILL_FIRST), lampsOf(SKILL_FINAL)]).toEqual([1, 5]);
  });

  it('has a Crownholder, an edge in words, a line per pairing and an ending for every hero', () => {
    for (const [id, c] of Object.entries(CROWNHOLDERS)) { expect(FIGHTERS.some((f) => f.id === id)).toBe(true); expect(FIGHTERS.some((f) => f.id === c.rival)).toBe(true); }
    const lines = new Set<string>();
    for (const a of heroes) {
      const h = crownholderOf(a), run = newRun(a, 0, 5), b = run.bouts[run.bouts.length - 1];
      expect(h.rival).not.toBe(a); expect(FIGHTERS[h.rival]).toBeTruthy(); expect(h.line.length).toBeGreaterThan(20);
      expect(edgeText(b.boost)).toMatch(b.boost?.health ? /20% more health/ : /50% faster/);
      expect(endingOf(a).length).toBeGreaterThanOrEqual(3); expect(endingOf(a).length).toBeLessThanOrEqual(4);
      for (const c of heroes) if (c > a) { expect(pairLine(a, c)).toBe(pairLine(c, a)); lines.add(pairLine(a, c)); }
    }
    expect(lines.size).toBe((heroes.length * (heroes.length - 1)) / 2);
  });
});

describe('Crown Circuit: winning, losing, trying again', () => {
  it('leads from bout to bout to the crown', () => {
    const run = newRun(1, 0, 4);
    for (let i = 0; i < run.bouts.length - 1; i++) { expect(run.at).toBe(i); expect(win(run)).toBe('on'); }
    expect(boutOf(run).final).toBe(true);
    expect(win(run)).toBe('crowned');
    expect(boutsWon(run)).toBe(run.bouts.length);
    expect(win(run)).toBe('crowned'); // nothing after the end
    expect(boutsWon(run)).toBe(run.bouts.length);
  });

  it('allows one retry at every bout, and only one', () => {
    const run = newRun(1, 0, 4);
    for (let i = 0; i < 3; i++) {
      expect(retryBout(run)).toBe(false); // nothing lost yet
      expect(lose(run)).toBe('lost');
      expect(run.at).toBe(i);
      expect(retryBout(run)).toBe(true);
      expect(win(run)).toBe('on');
      expect(run.results[i]).toEqual({ won: true, score: [2, 0], tries: 2 });
    }
    lose(run); retryBout(run);
    expect(lose(run)).toBe('out');
    expect(retryBout(run)).toBe(false);
    expect(boutsWon(run)).toBe(3);
  });

  it('can be ended instead of trying again', () => {
    const run = newRun(1, 0, 4);
    lose(run); endRun(run);
    expect(run.state).toBe('out');
    expect(retryBout(run)).toBe(false);
  });

  it('counts time, rounds lost, combo and style for the hero, on either side', () => {
    const sim = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 1 });
    for (const side of [0, 1] as const) {
      const run = newRun(side, 0, 1), lost: DuelEvent = { type: 'roundEnd', winner: (1 - side) as 0 | 1, perfect: false }, st = structuredClone(sim.state) as typeof sim.state;
      tally(run, st, [], side);
      expect(run.stats.ticks).toBe(0); // the introduction is not fighting
      st.phase = 'fight'; st.fighters[side].combo = 7; st.fighters[side].style = 66; st.fighters[1 - side].combo = 20;
      tally(run, st, [lost], side);
      tally(run, st, [{ type: 'roundEnd', winner: side, perfect: false }, { type: 'roundEnd', winner: 2, perfect: false }], side);
      expect(run.stats).toEqual({ ticks: 2, roundsLost: 1, bestCombo: 7, style: 66 });
    }
    expect([clockText(0), clockText(60 * 61), clockText(60 * 600 + 59)]).toEqual(['0:00', '1:01', '10:00']);
  });
});

describe('Crown Circuit: what is saved', () => {
  const played = (hero: number, wins: number, over: boolean, stats = {}) => {
    const run = newRun(hero, 0, 8);
    for (let i = 0; i < wins; i++) win(run);
    if (over && run.state === 'on') { lose(run); endRun(run); }
    Object.assign(run.stats, stats);
    return run;
  };
  const all = newRun(0, 0, 1).bouts.length;

  it('survives storage, and anything unreadable starts empty', () => {
    const { record } = addRun(readRecord(null), played(0, all, true, { ticks: 5000, bestCombo: 9, style: 71.4 }));
    expect(readRecord(JSON.parse(JSON.stringify(record)))).toEqual(record);
    expect(record).toEqual({ v: 1, runs: 1, heroes: { [FIGHTERS[0].id]: { won: all, of: all, champion: true, ticks: 5000, roundsLost: 0, bestCombo: 9, style: 71 } } });
    const empty = { v: 1, runs: 0, heroes: {} };
    for (const bad of [null, undefined, 3, 'x', [], {}, { v: 2, runs: 4 }]) expect(readRecord(bad)).toEqual(empty);
    expect(readRecord({ v: 1, runs: -3, heroes: { helia: null, '<b>': {}, zephyra: { won: 'x', of: 7, champion: 'yes', ticks: NaN } } }))
      .toEqual({ v: 1, runs: 0, heroes: { zephyra: { won: 0, of: 7, champion: false, ticks: 0, roundsLost: 0, bestCombo: 0, style: 0 } } });
  });

  it('keeps the best run of each hero, and the mark for good', () => {
    let r = addRun(readRecord(null), played(0, 3, true)).record;
    expect(isChampion(r, 0)).toBe(false);
    r = addRun(r, played(0, all, true, { ticks: 9000, roundsLost: 4 })).record;
    expect(isChampion(r, 0)).toBe(true); expect(isChampion(r, 1)).toBe(false);
    const worse = addRun(r, played(0, 2, true));
    expect(worse.best).toBe(false); expect(worse.record.runs).toBe(3); expect(worse.record.heroes[FIGHTERS[0].id]).toEqual(r.heroes[FIGHTERS[0].id]);
    expect(addRun(r, played(0, all, true, { ticks: 9500, roundsLost: 3 })).best).toBe(true); // fewer rounds lost
    expect(addRun(r, played(0, all, true, { ticks: 8000, roundsLost: 4 })).best).toBe(true); // faster
    expect(addRun(r, played(0, all, true, { ticks: 9500, roundsLost: 4 })).best).toBe(false);
  });

  it('a run that is left half way counts for the best but not as completed', () => {
    const before = readRecord(null), run = played(2, 4, false), id = FIGHTERS[2].id;
    const half = addRun(before, run).record;
    expect([half.runs, half.heroes[id].won, half.heroes[id].champion]).toEqual([0, 4, false]);
    expect(before).toEqual(readRecord(null)); // the record from before the run is left alone
    lose(run); endRun(run);
    const end = addRun(before, run);
    expect([end.best, end.record.runs, end.record.heroes[id].won]).toEqual([true, 1, 4]);
  });
});

describe('Crown Circuit: the fight', () => {
  const start = (boost?: DuelOptions['boost']) => new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 60, seed: 5, boost });

  it('gives the holder exactly the edge that is on the card, and changes nothing without one', () => {
    const plain = start(), health = start([null, { health: 1.25 }]);
    expect(health.state.fighters[1].maxHealth).toBeCloseTo(MAX_HEALTH * FIGHTERS[1].health * 1.25, 6);
    expect(health.state.fighters[1].health).toBe(health.state.fighters[1].maxHealth);
    expect(health.state.fighters[0].maxHealth).toBe(plain.state.fighters[0].maxHealth);
    expect(start([null, null]).save()).toEqual(plain.save());
    expect(start([{}, {}]).save()).toEqual(plain.save());
    // The first meter earned in the same fight, with and without the factor.
    const first = (sim: DuelSim) => { const me = computer(1, 3); for (let t = 0; t < 4000; t++) { sim.step([NO_INPUT, me(sim.state, 1)]); if (sim.state.fighters[1].meter > 0) return sim.state.fighters[1].meter; } return 0; };
    const a = first(start()), b = first(start([null, { meter: 1.6 }]));
    expect(a).toBeGreaterThan(0); expect(b / a).toBeCloseTo(1.6, 6);
  });

  it('is deterministic with an edge, and across a save and load', () => {
    const run = () => { const sim = start([null, { health: 1.25, meter: 1.6 }]), a = computer(0.6, 1), b = computer(0.95, 2); for (let t = 0; t < 1500; t++) sim.step([a(sim.state, 0), b(sim.state, 1)]); return sim; };
    const one = run(), two = run();
    expect(one.save()).toEqual(two.save());
    const copy = start([null, { health: 1.25, meter: 1.6 }]);
    copy.load(one.save());
    for (let t = 0; t < 200; t++) { one.step([NO_INPUT, NO_INPUT]); copy.step([NO_INPUT, NO_INPUT]); }
    expect(copy.save()).toEqual(one.save());
  });

  it('plays a whole run to an end', () => {
    const run = newRun(1, 0, 12);
    let bouts = 0;
    while (run.state === 'on' && bouts < 40) {
      const b = boutOf(run), sim = new DuelSim({ fighters: [run.hero, b.rival], roundsToWin: 2, roundSeconds: 60, seed: 100 + bouts, stage: b.stage, boost: b.boost ? [null, b.boost] : undefined });
      const me = computer(0.9, bouts + 1), cpu = computer(b.skill, bouts + 50);
      for (let t = 0; sim.state.phase !== 'matchEnd' && t < 60 * 400; t++) { const inputs: Parameters<DuelSim['step']>[0] = [me(sim.state, 0), cpu(sim.state, 1)]; tally(run, sim.state, sim.step(inputs), 0); }
      expect(sim.state.phase).toBe('matchEnd');
      finishBout(run, sim.state.matchWinner === 0, [sim.state.fighters[0].wins, sim.state.fighters[1].wins]);
      retryBout(run);
      bouts++;
    }
    expect(['out', 'crowned']).toContain(run.state);
    expect(run.stats.ticks).toBeGreaterThan(60 * 20);
    expect(run.stats.bestCombo).toBeGreaterThan(1);
  });
});

describe('Crown Circuit: the way in', () => {
  it('is only offered to somebody playing solo', () => {
    const alone = duel.options.find((o) => o.key === 'alone');
    if (alone?.type !== 'select') throw new Error('no such option');
    expect(alone.default).toBe('cpu');
    expect(alone.choices.find((c) => c.value === 'circuit')?.solo).toBe(true);
    expect(duel.soloEntries?.some((e) => e.options.alone === 'circuit')).toBe(true);
    expect(duel.training?.options.alone).toBe('practice');
  });
});
