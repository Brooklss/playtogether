import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIGHTERS, FIGHTER_GROUPS, OUTFITS, ROSTER, unpackPick } from '../src/games/duel/config/fighters';
import { STAGE_LIST } from '../src/games/duel/config/stages';
import {
  CIRCUIT_ROUNDS, CROWN_OUTFIT, CROWNHOLDERS, FINAL_ROUNDS, RECORD_KEY, SEASONS, addRun, boutOf, boutsWon, clockText, crownholderOf, edgesOf, endRun, endingOf, finalStage, finishBout, isChampion,
  lampsOf, newRun, newUnlocks, nextOutfit, outfitLock, outfitOpen, pairLine, progressOf, progressText, readRecord, recordOf, retryBout, seasonOpen, skillOf, stillToWin, tally, type CircuitRecord, type CircuitRun, type Season,
} from '../src/games/duel/ladder';
import { DuelSim } from '../src/games/duel/sim/duel';
import { computer } from '../src/games/duel/sim/bench';
import { MAX_HEALTH, NO_INPUT, type DuelEvent, type DuelOptions } from '../src/games/duel/sim/types';
import { loadGameData, saveGameData } from '../src/platform/storage';
import { getPart, setMain, setPart } from '../src/platform/ui/looks';
import duel from '../src/games/duel/index';

const heroes = FIGHTERS.map((_, i) => i), seeds = Array.from({ length: 40 }, (_, i) => i * 7919 + 3);
const everyone = ROSTER.map((_, i) => i), SKILL_FIRST = SEASONS[1].first, SKILL_LAST = SEASONS[1].last, SKILL_FINAL = SEASONS[1].final;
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
    expect(Object.keys(CROWNHOLDERS).sort()).toEqual(ROSTER.map((f) => f.variant ?? f.id).sort());
    for (const c of Object.values(CROWNHOLDERS)) expect(FIGHTERS.some((f) => f.id === c.rival)).toBe(true);
    const lines = new Set<string>();
    for (const a of heroes) {
      const h = crownholderOf(a), run = newRun(a, 0, 5), b = run.bouts[run.bouts.length - 1];
      expect(h.rival).not.toBe(a); expect(FIGHTERS[h.rival]).toBeTruthy(); expect(h.line.length).toBeGreaterThan(20);
      expect(edgesOf(b)).toEqual([`${Math.round((b.boost!.health! - 1) * 100)}% more health`, `Crown meter fills ${Math.round((b.boost!.meter! - 1) * 100)}% faster`, 'First to 3 rounds']);
      expect(edgesOf(run.bouts[0])).toEqual([]);
      expect(endingOf(a).length).toBeGreaterThanOrEqual(3); expect(endingOf(a).length).toBeLessThanOrEqual(4);
      for (const c of heroes) if (c > a) { expect(pairLine(a, c)).toBe(pairLine(c, a)); lines.add(pairLine(a, c)); }
    }
    expect(lines.size).toBe((heroes.length * (heroes.length - 1)) / 2);
  });

  it('introduces a rival, brings them up once half way, and puts them at the top', () => {
    const said = new Set<string>();
    for (const hero of everyone) {
      const foe = crownholderOf(hero);
      expect(foe.rival).not.toBe(hero);
      for (const text of [foe.before, foe.meet, foe.line]) { expect(text.length).toBeGreaterThan(20); said.add(text); }
      for (const seed of seeds) {
        const { bouts } = newRun(hero, 0, seed), first = bouts.findIndex((b) => b.first);
        expect(bouts.filter((b) => b.first)).toHaveLength(1);
        expect(first).toBe(Math.floor((bouts.length - 1) / 2));
        expect([bouts[first].rival, bouts[first].line, bouts[first].boost, bouts[first].final]).toEqual([foe.rival, foe.meet, null, false]);
        expect(bouts.flatMap((b, i) => (b.rival === foe.rival ? [i] : []))).toEqual([first, bouts.length - 1]);
      }
    }
    expect(said.size).toBe(everyone.length * 3);
  });

  it('makes a boss of the Crownholder: both edges, more rounds, the most skill, the Hall', () => {
    for (const season of [1, 2] as Season[]) for (const hero of everyone) {
      const { bouts } = newRun(hero, 0, 3, season), boss = bouts[bouts.length - 1], { strong, some } = SEASONS[season], other = crownholderOf(hero).edge === 'health' ? 'meter' : 'health', edge = crownholderOf(hero).edge;
      expect(boss.boost).toEqual({ [edge]: strong[edge], [other]: some[other] });
      expect(Math.min(boss.boost!.health!, boss.boost!.meter!)).toBeGreaterThan(1.1);
      expect([boss.rounds, boss.stage, boss.outfit]).toEqual([FINAL_ROUNDS, finalStage(), CROWN_OUTFIT]);
      for (const b of bouts.slice(0, -1)) { expect(b.rounds).toBe(CIRCUIT_ROUNDS); expect(b.boost).toBeNull(); expect(b.skill).toBeLessThan(boss.skill); }
    }
  });

  it('is harder in the second season from the first bout to the last, on the same way up', () => {
    const one = newRun(4, 0, 77), two = newRun(4, 0, 77, 2);
    expect(two.bouts.map((b) => [b.rival, b.stage])).toEqual(one.bouts.map((b) => [b.rival, b.stage]));
    two.bouts.forEach((b, i) => expect(b.skill).toBeGreaterThan(one.bouts[i].skill));
    const [a, b] = [one, two].map((r) => r.bouts[r.bouts.length - 1].boost!);
    expect(b.health!).toBeGreaterThan(a.health!); expect(b.meter!).toBeGreaterThan(a.meter!);
    expect(two.bouts[two.bouts.length - 1].skill).toBe(1);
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
    expect(record).toEqual({ v: 1, runs: 1, heroes: { [FIGHTERS[0].id]: { won: all, of: all, champion: true, ticks: 5000, roundsLost: 0, bestCombo: 9, style: 71 } }, second: {}, titles: ['spotless', 'knock'] });
    const empty = { v: 1, runs: 0, heroes: {}, second: {}, titles: [] };
    for (const bad of [null, undefined, 3, 'x', [], {}, { v: 2, runs: 4 }]) expect(readRecord(bad)).toEqual(empty);
    expect(readRecord({ v: 1, runs: -3, heroes: { helia: null, '<b>': {}, zephyra: { won: 'x', of: 7, champion: 'yes', ticks: NaN } } }))
      .toEqual({ ...empty, heroes: { zephyra: { won: 0, of: 7, champion: false, ticks: 0, roundsLost: 0, bestCombo: 0, style: 0 } } });
    expect(readRecord({ v: 1, runs: 2, heroes: 'x', second: [null], titles: ['knock', 'king of everything', 7, 'knock'] })).toEqual({ ...empty, runs: 2, titles: ['knock'] });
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

describe('Crown Circuit: what it unlocks', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const none = () => readRecord(null);
  /** A whole run to the crown, with a lost try at each bout in `stumbles`. */
  const crown = (hero: number, season: Season = 1, stumbles: number[] = []) => {
    const run = newRun(hero, 0, 8, season);
    while (run.state === 'on') { if (stumbles.includes(run.at)) { lose(run); retryBout(run); } win(run); }
    return run;
  };
  const top = newRun(0, 0, 8).bouts.length - 1;
  /** As the game saved it before there were seasons and titles. */
  const old = { v: 1, runs: 7, heroes: { helia: { won: 8, of: 8, champion: true, ticks: 30000, roundsLost: 5, bestCombo: 11, style: 80 }, kiln: { won: 3, of: 8, champion: false, ticks: 9000, roundsLost: 4, bestCombo: 6, style: 40 } } };
  const helia = ROSTER.findIndex((f) => f.id === 'helia'), kiln = ROSTER.findIndex((f) => f.variant === 'kiln');

  it('reads a save from before, and gives it what it had earned', () => {
    const r = readRecord(JSON.parse(JSON.stringify(old)));
    expect(r).toEqual({ ...old, second: {}, titles: [] });
    expect([isChampion(r, helia), outfitOpen(r, helia, CROWN_OUTFIT), seasonOpen(r)]).toEqual([true, true, true]);
    expect([isChampion(r, kiln), outfitOpen(r, kiln, CROWN_OUTFIT)]).toEqual([false, false]);
    const next = addRun(r, crown(kiln, 1, [0]));
    expect(next.record.heroes.helia).toEqual(old.heroes.helia); expect(next.record.runs).toBe(8);
    expect(progressOf(r)).toEqual({ crowns: 1, of: ROSTER.length, best: old.heroes.helia, titles: [] });
  });

  it('opens one outfit per hero with their first crown, and leaves everybody at least two before it', () => {
    const fresh = none(), after = addRun(fresh, crown(kiln, 1, [top])).record;
    for (const hero of everyone) {
      expect(OUTFITS.filter((_, o) => outfitOpen(fresh, hero, o)).length).toBeGreaterThanOrEqual(2);
      expect(outfitOpen(fresh, hero, 0)).toBe(true);
      expect(outfitLock(fresh, hero, CROWN_OUTFIT)).toContain(ROSTER[hero].name);
      expect(outfitOpen(after, hero, CROWN_OUTFIT)).toBe(hero === kiln);
    }
    // Through the open ones in both directions, without ever stopping at the locked one.
    for (const step of [1, -1] as const) {
      let o = 0; const seen = [0];
      while ((o = nextOutfit(fresh, helia, o, step)) !== 0) seen.push(o);
      expect(seen.sort()).toEqual(OUTFITS.map((_, i) => i).filter((i) => i !== CROWN_OUTFIT));
    }
    expect(nextOutfit(after, kiln, 0, 1)).toBe(CROWN_OUTFIT);
    // Almost there does not count.
    const run = newRun(helia, 0, 8); for (let i = 0; i < top; i++) win(run); lose(run); endRun(run);
    expect(outfitOpen(addRun(fresh, run).record, helia, CROWN_OUTFIT)).toBe(false);
  });

  it('gives a title for no bout lost, and one for the final at the first try', () => {
    const titles = (run: CircuitRun) => addRun(none(), run).record.titles;
    expect(titles(crown(0))).toEqual(['spotless', 'knock']);
    expect(titles(crown(0, 1, [2]))).toEqual(['knock']);
    expect(titles(crown(0, 1, [top]))).toEqual([]);
    const half = newRun(0, 0, 8); win(half); win(half);
    expect(titles(half)).toEqual([]);
    // Kept when a later run does not earn them again.
    expect(addRun(addRun(none(), crown(0)).record, crown(1, 1, [1, top])).record.titles).toEqual(['spotless', 'knock']);
  });

  it('opens the second season with the first crown, keeps its results apart, and has a title for it', () => {
    expect(seasonOpen(none())).toBe(false);
    const one = addRun(none(), crown(0, 1, [top])).record;
    expect(seasonOpen(one)).toBe(true);
    const two = addRun(one, crown(kiln, 2, [top])).record;
    expect(two.titles).toEqual(['twice']);
    expect(two.heroes).toEqual(one.heroes);
    expect([recordOf(two, kiln), recordOf(two, kiln, 2)?.champion, isChampion(two, kiln), outfitOpen(two, kiln, CROWN_OUTFIT)]).toEqual([undefined, true, true, true]);
    expect(readRecord(JSON.parse(JSON.stringify(two)))).toEqual(two);
  });

  it('tells what is new once, and what is left', () => {
    const a = none(), b = addRun(a, crown(kiln)).record, c = addRun(b, crown(kiln)).record, d = addRun(c, crown(helia, 2)).record;
    expect(newUnlocks(a, b, kiln).map((u) => u.name)).toEqual([OUTFITS[CROWN_OUTFIT].name, 'Second season', 'Spotless', 'One Knock']);
    expect(newUnlocks(b, c, kiln)).toEqual([]);
    expect(newUnlocks(c, d, helia).map((u) => u.name)).toEqual([OUTFITS[CROWN_OUTFIT].name, 'Twice Crowned']);
    expect([stillToWin(a, kiln).length, stillToWin(b, kiln).length, stillToWin(d, kiln)]).toEqual([4, 1, []]);
    const run = newRun(kiln, 0, 8); win(run);
    expect(newUnlocks(a, addRun(a, run).record, kiln)).toEqual([]);
    expect(progressText(a).short).toBe(`0/${ROSTER.length} · no run yet`);
    expect(progressText(d).text).toBe(`2/${ROSTER.length} crowns · best ${top + 1}/${top + 1} · 3 titles`);
  });

  it('locks outfits where they are chosen in the studio, and never what somebody else wears', () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(old), setItem: () => {} });
    const looks = duel.looks!, dressed = setPart(setPart(0, FIGHTER_GROUPS, 0, helia), FIGHTER_GROUPS, 1, CROWN_OUTFIT);
    expect(looks.locked!(dressed, 1, CROWN_OUTFIT)).toBeNull();
    expect(looks.locked!(setPart(0, FIGHTER_GROUPS, 0, kiln), 1, CROWN_OUTFIT)).toContain('Kiln');
    for (const i of everyone) expect(looks.locked!(0, 0, i)).toBeNull();
    // Another hero does not inherit it; picking the same one again takes nothing off.
    expect(getPart(setMain(dressed, looks, kiln), FIGHTER_GROUPS, 1)).toBe(0);
    expect(setMain(dressed, looks, helia)).toBe(dressed);
    const free = setPart(dressed, FIGHTER_GROUPS, 1, 2);
    expect(getPart(setMain(free, looks, kiln), FIGHTER_GROUPS, 1)).toBe(2);
    // What comes over the network is unpacked as it is.
    expect(unpackPick(setPart(setPart(0, FIGHTER_GROUPS, 0, kiln), FIGHTER_GROUPS, 1, CROWN_OUTFIT), 0)).toEqual({ fighter: kiln, outfit: CROWN_OUTFIT });
  });

  it('keeps the record while the page is open when the browser stores nothing', () => {
    const shut = () => { throw new Error('no storage'); };
    vi.stubGlobal('localStorage', { getItem: shut, setItem: shut });
    expect(readRecord(loadGameData('duel', RECORD_KEY))).toEqual(none());
    const { record } = addRun(none(), crown(1));
    saveGameData('duel', RECORD_KEY, record);
    expect(readRecord(loadGameData('duel', RECORD_KEY)) satisfies CircuitRecord).toEqual(record);
    // It works again: the next save goes there, and is what is read.
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
    saveGameData('duel', RECORD_KEY, none());
    expect(kept.size).toBe(1); expect(readRecord(loadGameData('duel', RECORD_KEY))).toEqual(none());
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

  it('makes the final harder to win than the same fight without the edge', () => {
    // Two equally good computers, one of them the Crownholder: how many finals the hero wins.
    const wins = (boss: boolean) => {
      let n = 0;
      for (const hero of heroes) for (const seed of [11, 12, 13]) {
        const { bouts } = newRun(hero, 0, seed), b = bouts[bouts.length - 1];
        const sim = new DuelSim({ fighters: [hero, b.rival], roundsToWin: boss ? b.rounds : CIRCUIT_ROUNDS, roundSeconds: 99, seed, stage: b.stage, boost: boss ? [null, b.boost] : undefined });
        const me = computer(b.skill, seed), cpu = computer(b.skill, seed + 50);
        for (let t = 0; sim.state.phase !== 'matchEnd' && t < 60 * 700; t++) sim.step([me(sim.state, 0), cpu(sim.state, 1)]);
        expect(sim.state.phase).toBe('matchEnd');
        if (sim.state.matchWinner === 0) n++;
      }
      return n;
    };
    const plain = wins(false), boss = wins(true);
    expect(boss).toBeLessThan(plain);
  });

  it('plays a whole run to an end', () => {
    const run = newRun(1, 0, 12);
    let bouts = 0;
    while (run.state === 'on' && bouts < 40) {
      const b = boutOf(run), sim = new DuelSim({ fighters: [run.hero, b.rival], roundsToWin: b.rounds, roundSeconds: 60, seed: 100 + bouts, stage: b.stage, boost: b.boost ? [null, b.boost] : undefined });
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
