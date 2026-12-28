import { describe, expect, it } from 'vitest';
import { DuelSim, hurtSpan } from '../src/games/duel/sim/duel';
import { CAST, castAt, castFar, CUTS, MOVES, MOVE_DATA, PROJ, STORM } from '../src/games/duel/sim/moves';
import { BLAST, GRAB, HAZARD, PROP_RETURN, STAGE_PROPS, THROW_FAST, THROW_LOB } from '../src/games/duel/sim/props';
import { END_HAZARDS, END_ID, END_REST, END_SPEED, endOf } from '../src/games/duel/sim/ends';
import { cpuInput, newCpuMemory } from '../src/games/duel/sim/ai';
import { beginner, computer, meanRound, playAll, playMatch, useTable, winTable, MECHANICS, type Batch, type Hands } from '../src/games/duel/sim/bench';
import { SKILLS } from '../src/games/duel/sim/persona';
import { FIGHTERS, FIGHTER_GROUPS, moveKey, OUTFITS, packPick, ROSTER, unpackPick, type FighterId } from '../src/games/duel/config/fighters';
import { STAGE_LIST } from '../src/games/duel/config/stages';
import {
  MAX_GAP, MAX_METER, MOVE_SLOTS, NO_INPUT, STAGE_HALF, packInput,
  type DuelEvent, type FighterInput, type FighterState, type ProjectileKind, type StageProp,
} from '../src/games/duel/sim/types';

const ANIMS = ['jab', 'strike', 'kick', 'sweep', 'uppercut', 'overhead', 'lunge', 'spin', 'slam', 'cast', 'throw', 'airkick', 'dive', 'flurry', 'vanish', 'crown',
  'slash', 'stab', 'toss', 'eyebeam', 'tether', 'summon', 'blast', 'rise', 'salvo',
  'cross', 'hook', 'backfist', 'elbow', 'palm', 'shoulder', 'headbutt', 'knee', 'frontkick', 'roundhouse', 'spinkick', 'axekick', 'flyknee', 'slide', 'leap',
  'butt', 'arc', 'arcback', 'scoop', 'crossram', 'vaultkick', 'polevault', 'barswing', 'anchor', 'overswing', 'cradle'];
const idx = (id: FighterId) => FIGHTERS.findIndex((f) => f.id === id);
const I = (o: Partial<FighterInput>): FighterInput => ({ ...NO_INPUT, ...o });

/** A sim already past the intro, both fighters idle. */
function fight(a: FighterId | number, b: FighterId | number, opts: { roundsToWin?: number; roundSeconds?: number; seed?: number; stage?: number; practice?: boolean } = {}) {
  const sim = new DuelSim({
    fighters: [typeof a === 'number' ? a : idx(a), typeof b === 'number' ? b : idx(b)],
    roundsToWin: opts.roundsToWin ?? 2, roundSeconds: opts.roundSeconds ?? 99, seed: opts.seed ?? 1, stage: opts.stage, practice: opts.practice,
  });
  let n = 0;
  while (sim.state.phase !== 'fight') { sim.step([NO_INPUT, NO_INPUT]); if (++n > 500) throw new Error('no fight'); }
  return sim;
}

/** Put the two fighters `gap` metres apart around the centre, facing each other. */
function place(sim: DuelSim, gap: number) {
  const [a, b] = sim.state.fighters as [FighterState, FighterState];
  a.x = -gap / 2; b.x = gap / 2; a.facing = 1; b.facing = -1;
}

/** Bare walls: the hazards at both ends have gone off and are not back for as long as a test lasts. */
function bare(sim: DuelSim) { sim.state.ends = [1e6, 1e6]; return sim; }

/** Step `n` ticks with fixed inputs (or a function of the tick); collect the events. */
function run(sim: DuelSim, n: number, i0: FighterInput | ((t: number) => FighterInput) = NO_INPUT, i1: FighterInput | ((t: number) => FighterInput) = NO_INPUT) {
  const ev: DuelEvent[] = [];
  for (let t = 0; t < n; t++) ev.push(...sim.step([typeof i0 === 'function' ? i0(t) : i0, typeof i1 === 'function' ? i1(t) : i1]));
  return ev;
}
/** Press a button for one tick, holding `hold` the whole time. */
const tap = (press: Partial<FighterInput>, hold: Partial<FighterInput> = {}) => (t: number) => I(t === 0 ? { ...hold, ...press } : hold);
const hits = (ev: DuelEvent[], by?: 0 | 1) => ev.filter((e): e is Extract<DuelEvent, { type: 'hit' }> => e.type === 'hit' && (by === undefined || e.by === by));

function cpuMatch(a: number, b: number, seed: number, skill = 0.7, roundSeconds = 99) {
  const sim = new DuelSim({ fighters: [a, b], roundsToWin: 2, roundSeconds, seed, stage: (seed + a + b) % 4 });
  const m0 = newCpuMemory(seed * 7 + 1), m1 = newCpuMemory(seed * 13 + 5);
  let ticks = 0, maxAbsX = 0, maxGap = 0, lasted = 0;
  /** Ticks each round's fight lasted. */
  const rounds: number[] = [];
  while (sim.state.phase !== 'matchEnd' && ticks < 60 * 60 * 10) {
    const fighting = sim.state.phase === 'fight';
    sim.step([cpuInput(sim.state, 0, skill, m0), cpuInput(sim.state, 1, skill, m1)]);
    if (fighting) { lasted++; if ((sim.state.phase as string) !== 'fight') { rounds.push(lasted); lasted = 0; } }
    const [f0, f1] = sim.state.fighters;
    maxAbsX = Math.max(maxAbsX, Math.abs(f0.x), Math.abs(f1.x));
    maxGap = Math.max(maxGap, Math.abs(f0.x - f1.x));
    ticks++;
  }
  return { sim, ticks, maxAbsX, maxGap, rounds };
}

describe('extended roster', () => {
  it('keeps saved outfits compatible and maps every studio choice into a match', async () => {
    const { getPart, setPart } = await import('../src/platform/ui/looks');
    for (let fighter = 0; fighter < ROSTER.length; fighter++) {
      for (let outfit = 0; outfit < OUTFITS.length; outfit++) {
        const pick = { fighter, outfit };
        const packed = packPick(pick);
        if (fighter < 8) expect(packed).toBe(fighter + 8 * outfit);
        expect(unpackPick(packed, 0)).toEqual(pick);
        expect(getPart(packed, FIGHTER_GROUPS, 0)).toBe(fighter);
        expect(getPart(packed, FIGHTER_GROUPS, 1)).toBe(outfit);
        expect(setPart(setPart(63, FIGHTER_GROUPS, 0, fighter), FIGHTER_GROUPS, 1, outfit)).toBe(packed);
      }
    }
  });

  it('plays and restores all four additional fighters in either seat', () => {
    expect(ROSTER.slice(8).map(f => f.name)).toEqual(['Strait', 'Quip', 'Raze', 'Kiln']);
    for (const pair of [[8, 9], [9, 10], [10, 11], [11, 8]]) {
      const sim = fight(pair[0], pair[1]);
      place(sim, 6);
      run(sim, 5, tap({ special: true }), tap({ heavy: true }));
      const bytes = sim.save();
      expect(sim.state.fighters.map(f => f.fighter)).toEqual(pair);
      expect(sim.state.fighters[0].move).toBe('special1');
      sim.load(bytes);
      expect(sim.state.fighters.map(f => f.fighter)).toEqual(pair);
      run(sim, 90);
      expect(sim.state.fighters.every(f => Number.isFinite(f.x + f.y + f.health))).toBe(true);
    }
  });
});

describe('determinism and snapshots', () => {
  it('the same inputs give the same bytes', () => {
    const a = cpuMatch(1, 3, 42, 0.8);
    const b = cpuMatch(1, 3, 42, 0.8);
    expect(a.ticks).toBe(b.ticks);
    expect(Array.from(a.sim.save())).toEqual(Array.from(b.sim.save()));
  });

  it('save/load mid-fight continues bit-identically', () => {
    for (const [fa, fb] of [[4, 2], [5, 0], [1, 3]]) {
      const sim = new DuelSim({ fighters: [fa, fb], roundsToWin: 2, roundSeconds: 60, seed: 9 });
      const m0 = newCpuMemory(3), m1 = newCpuMemory(4);
      for (let t = 0; t < 1500; t++) sim.step([cpuInput(sim.state, 0, 0.9, m0), cpuInput(sim.state, 1, 0.9, m1)]);
      const snap = sim.save();
      // load(save()) changes nothing
      sim.load(snap);
      expect(Array.from(sim.save())).toEqual(Array.from(snap));
      const inputs: [FighterInput, FighterInput][] = [];
      const evA: DuelEvent[] = [];
      for (let t = 0; t < 2500; t++) {
        const inp: [FighterInput, FighterInput] = [cpuInput(sim.state, 0, 0.9, m0), cpuInput(sim.state, 1, 0.9, m1)];
        inputs.push(inp);
        evA.push(...sim.step(inp));
      }
      const other = new DuelSim({ fighters: [fa, fb], roundsToWin: 2, roundSeconds: 60, seed: 1234 });
      other.load(snap);
      const evB: DuelEvent[] = [];
      for (const inp of inputs) evB.push(...other.step(inp));
      expect(Array.from(other.save())).toEqual(Array.from(sim.save()));
      expect(evB).toEqual(evA);
      expect(other.state).toEqual(sim.state);
    }
  });

  it('a snapshot taken during hit-stop with a buffered press restores the press', () => {
    const a = fight('ironroot', 'zephyra');
    place(a, 1.0);
    run(a, 6, tap({ light: true }));
    expect(a.state.hitstop).toBeGreaterThan(0);
    a.step([I({ heavy: true }), NO_INPUT]); // buffered during hit-stop
    const snap = a.save();
    const b = fight('ironroot', 'zephyra');
    b.load(snap);
    const ea = run(a, 40), eb = run(b, 40);
    expect(eb).toEqual(ea);
    expect(hits(ea, 0).length).toBe(1); // the heavy came out of the buffer
  });
});

describe('move data', () => {
  it('a strike lands on a body in the air only where the body is: nothing under drawn-up feet or a body laid out in flight is hit', () => {
    for (const f of FIGHTERS) for (const slot of ['light', 'heavy', 'crouchLight', 'crouchHeavy'] as const) for (const state of ['jump', 'launched'] as const) for (let y = 0.1; y < 3; y += 0.2) {
      const sim = fight(f.id, 'helia'), press = { light: slot.endsWith('ight'), heavy: slot.endsWith('eavy'), down: slot.startsWith('crouch') };
      place(sim, 1);
      const b = sim.state.fighters[1], box = MOVE_DATA[f.id][slot].box;
      let struck = false;
      for (let t = 0; t < 24 && !struck; t++) {
        Object.assign(b, { state, y, vy: 0, vx: 0, x: 0.5 });
        struck = hits(sim.step([tap(press, { down: press.down })(t), NO_INPUT]), 0).length > 0;
      }
      const [low] = hurtSpan({ ...b, state, y });
      if (Math.abs(low - box.hi) < 0.05) continue; // (a hair either way)
      expect(low).toBeGreaterThan(y < 0.6 ? y - 1e-9 : y);
      expect(struck, `${f.id}.${slot} at ${y.toFixed(1)} (${state})`).toBe(low < box.hi);
    }
  });

  it('covers every fighter and slot with sane numbers', () => {
    for (const f of FIGHTERS) {
      const set = MOVES[f.id];
      expect(set).toBeDefined();
      for (const slot of MOVE_SLOTS) {
        const m = set[slot];
        expect(m, `${f.id}.${slot}`).toBeDefined();
        expect(m.name.length).toBeGreaterThan(0);
        expect(ANIMS).toContain(m.anim);
        expect(m.startup).toBeGreaterThanOrEqual(2);
        expect(m.active).toBeGreaterThanOrEqual(1);
        expect(m.recovery).toBeGreaterThanOrEqual(4);
        expect(m.reach).toBeGreaterThan(0);
        expect(['low', 'mid', 'high']).toContain(m.level);
      }
      expect(set.light.startup).toBeGreaterThanOrEqual(3);
      expect(set.light.startup).toBeLessThanOrEqual(5);
      expect(set.light.damage).toBeGreaterThanOrEqual(26);
      expect(set.light.damage).toBeLessThanOrEqual(35);
      expect(set.heavy.startup).toBeGreaterThanOrEqual(9);
      expect(set.heavy.startup).toBeLessThanOrEqual(14);
      expect(set.heavy.damage).toBeGreaterThanOrEqual(55);
      expect(set.heavy.damage).toBeLessThanOrEqual(75);
      for (const s of ['special1', 'special2'] as const) {
        expect(set[s].damage, `${f.id}.${s}`).toBeGreaterThanOrEqual(30);
        expect(set[s].damage, `${f.id}.${s}`).toBeLessThanOrEqual(100);
        expect(set[s].recharge, `${f.id}.${s}`).toBeGreaterThanOrEqual(90);
        expect(set[s].recharge, `${f.id}.${s}`).toBeLessThanOrEqual(210);
      }
      // A Crown Art is worth a fifth to a quarter of a standard bar, never a round.
      expect(set.crownArt.damage).toBeGreaterThanOrEqual(200);
      expect(set.crownArt.damage).toBeLessThanOrEqual(240);
      expect(set.finisher.hitTicks!.length).toBeGreaterThanOrEqual(3);
      expect(set.finisher.startup + set.finisher.active + set.finisher.recovery).toBeGreaterThanOrEqual(110);
      for (const s of ['throw', 'backThrow'] as const) {
        const m = set[s];
        expect(m.anim).toBe('throw');
        expect(['slam', 'toss', 'suplex', 'shoulder', 'knees', 'spin']).toContain(m.throwStyle);
        expect(m.releaseTick).toBeGreaterThan(m.startup + 6);
        expect(m.releaseTick).toBeLessThan(m.startup + m.active + m.recovery);
        expect(m.damage).toBeGreaterThanOrEqual(90);
        expect(m.damage).toBeLessThanOrEqual(120);
        if (m.throwStyle === 'knees') expect(m.hitTicks!.length).toBe(3);
      }
      expect(set.forwardHeavy.startup).toBeGreaterThanOrEqual(22);
      expect(set.forwardHeavy.startup).toBeLessThanOrEqual(26);
      for (const slot of MOVE_SLOTS) {
        const m = set[slot], n = MOVE_DATA[f.id][slot].hits.length;
        if (slot !== 'throw' && slot !== 'backThrow') { expect(m.throwStyle).toBeUndefined(); expect(m.releaseTick).toBeUndefined(); }
        if (n > 1) expect(m.hitTicks!.length, `${f.id}.${slot}`).toBe(n);
        for (const [k, t] of (m.hitTicks ?? []).entries()) {
          expect(t).toBeGreaterThanOrEqual(m.startup);
          if (k) expect(t).toBeGreaterThan(m.hitTicks![k - 1]);
          expect(t).toBeLessThan(m.throwStyle ? m.releaseTick! + 1 : m.startup + m.active);
        }
      }
      expect(set.crouchHeavy.anim === 'sweep' || set.crouchHeavy.anim === 'uppercut').toBe(true);
    }
    const anims = (slot: 'special1' | 'special2' | 'crownArt') => FIGHTERS.map((f) => MOVES[f.id][slot].anim);
    expect(anims('special1')).toEqual(['summon', 'toss', 'eyebeam', 'stab', 'tether', 'blast', 'summon', 'anchor']);
    expect(anims('special2')).toEqual(['lunge', 'dive', 'rise', 'vanish', 'cast', 'flurry', 'polevault', 'overswing']);
    expect(MOVES.ramjack.crownArt.anim).toBe('salvo');
    expect(FIGHTERS.map((f) => MOVES[f.id].special1.projectile)).toEqual(['boulder', 'knife', 'beam', undefined, 'tether', 'blast', 'bolt', 'hook']);
    expect(FIGHTERS.map((f) => MOVES[f.id].crownArt.projectile)).toEqual(['spike', undefined, 'beam', undefined, 'hive', 'rocket', 'storm', 'hook']);
    expect(MOVES.tessel.special2.projectile).toBe('swarm');
    // The specials carry the names on the fighters' cards, and no two normals share one.
    const names = FIGHTERS.flatMap((f) => MOVE_SLOTS.map((slot) => MOVES[f.id][slot].name));
    expect(new Set(names).size).toBe(names.length);
    for (const f of FIGHTERS) for (const slot of ['special1', 'special2', 'crownArt'] as const) expect(MOVES[f.id][slot].name).toBe(f[slot].name);
  });
});

describe('movement', () => {
  it('starts in place, walls hold, nobody walks through, the gap stays camera-sized', () => {
    const sim = fight('foldwalker', 'ramjack');
    const [a, b] = sim.state.fighters;
    expect(a.x).toBe(-2.5); expect(a.facing).toBe(1);
    expect(b.x).toBe(2.5); expect(b.facing).toBe(-1);
    // Walk into each other for 4 s.
    for (let t = 0; t < 240; t++) {
      sim.step([I({ x: 1 }), I({ x: -1 })]);
      expect(a.x).toBeLessThan(b.x);
      expect(b.x - a.x).toBeGreaterThan(0.8);
    }
    // Both walk away: walls and the camera gap.
    for (let t = 0; t < 600; t++) {
      sim.step([I({ x: -1 }), I({ x: 1 })]);
      expect(Math.abs(a.x)).toBeLessThanOrEqual(STAGE_HALF);
      expect(Math.abs(b.x)).toBeLessThanOrEqual(STAGE_HALF);
      expect(b.x - a.x).toBeLessThanOrEqual(MAX_GAP + 1e-9);
    }
    // One walks into the wall for a long time.
    run(sim, 600, I({ x: 1 }), I({ x: 1 }));
    expect(b.x).toBe(STAGE_HALF);
    expect(a.facing).toBe(1);
  });

  it('turns to face the rival after a cross-up jump; walk speeds differ per fighter', () => {
    const sim = fight('zephyra', 'ironroot');
    place(sim, 1.2);
    run(sim, 60, (t) => I(t < 2 ? { up: true, x: 1 } : {}));
    const [a, b] = sim.state.fighters;
    expect(a.x).toBeGreaterThan(b.x); // jumped over
    expect(a.facing).toBe(-1);
    expect(b.facing).toBe(1);
    const s2 = fight('zephyra', 'ironroot');
    const [p, q] = s2.state.fighters;
    const p0 = p.x, q0 = q.x;
    run(s2, 30, I({ x: -1 }), I({ x: 1 }));
    expect(p0 - p.x).toBeGreaterThan(q.x - q0); // Zephyra is faster than Ironroot
  });

  it('double-tap forward dashes, double-tap back backdashes', () => {
    const sim = fight('helia', 'tessel');
    const seq = (dir: -1 | 1) => (t: number) => I(t === 0 || t === 2 ? { x: dir } : {});
    let ev = run(sim, 4, seq(1));
    expect(ev.some((e) => e.type === 'dash' && e.who === 0)).toBe(true);
    expect(sim.state.fighters[0].state).toBe('dash');
    run(sim, 30);
    ev = run(sim, 4, seq(-1));
    expect(sim.state.fighters[0].state).toBe('backdash');
  });
});

describe('guarding', () => {
  function blockedBy(attackerSlot: 'light' | 'crouchLight' | 'airHeavy', crouch: boolean) {
    const sim = fight('helia', 'foldwalker');
    place(sim, 1.0);
    const guard = I({ block: true, down: crouch });
    run(sim, 10, NO_INPUT, guard); // up early: a guard, not a parry
    let ev: DuelEvent[];
    if (attackerSlot === 'airHeavy') {
      const a = sim.state.fighters[0];
      a.state = 'jump'; a.y = 1.0; a.vy = 0;
      ev = run(sim, 30, tap({ heavy: true }), guard);
    } else {
      ev = run(sim, 30, tap({ light: true, down: attackerSlot === 'crouchLight' }), guard);
    }
    const h = hits(ev, 0);
    expect(h.length, attackerSlot).toBe(1);
    return h[0].blocked;
  }
  it('standing guard stops mid and high, not low', () => {
    expect(blockedBy('light', false)).toBe(true);
    expect(blockedBy('airHeavy', false)).toBe(true);
    expect(blockedBy('crouchLight', false)).toBe(false);
  });
  it('crouching guard stops low and mid, not high', () => {
    expect(blockedBy('light', true)).toBe(true);
    expect(blockedBy('crouchLight', true)).toBe(true);
    expect(blockedBy('airHeavy', true)).toBe(false);
  });
  it('blocked normals do no damage, blocked specials chip a little', () => {
    const sim = fight('foldwalker', 'ironroot');
    place(sim, 1.0);
    const b = sim.state.fighters[1];
    const before = b.health;
    run(sim, 10, NO_INPUT, I({ block: true }));
    run(sim, 30, tap({ light: true }), I({ block: true }));
    expect(b.health).toBe(before);
    place(sim, 2.5);
    const ev = run(sim, 60, tap({ special: true }), I({ block: true }));
    const h = hits(ev, 0);
    expect(h.length).toBe(1);
    expect(h[0].blocked).toBe(true);
    expect(h[0].damage).toBeGreaterThan(0);
    expect(h[0].damage).toBeLessThan(MOVES.foldwalker.special1.damage * 0.3);
    expect(b.health).toBe(before - h[0].damage);
  });
  it('a throw beats a guard; a jump avoids it', () => {
    const sim = fight('ramjack', 'zephyra');
    place(sim, 0.9);
    const b = sim.state.fighters[1];
    const ev = run(sim, 120, tap({ heavy: true, x: 1 }), I({ block: true }));
    expect(ev.some((e) => e.type === 'throw' && e.by === 0)).toBe(true);
    expect(b.health).toBe(b.maxHealth - MOVES.ramjack.throw.damage);
    expect(ev.some((e) => e.type === 'knockdown' && e.who === 1)).toBe(true);

    const s2 = fight('ramjack', 'zephyra');
    place(s2, 0.9);
    const ev2 = run(s2, 60, (t) => I(t === 2 ? { heavy: true, x: 1 } : {}), (t) => I(t < 2 ? { up: true } : {}));
    expect(ev2.some((e) => e.type === 'throw')).toBe(false);
    expect(s2.state.fighters[1].health).toBe(s2.state.fighters[1].maxHealth);
  });
});

describe('attacks', () => {
  it('a light hit does damage, hit-stop and hitstun', () => {
    const sim = fight('ironroot', 'helia');
    place(sim, 1.0);
    const b = sim.state.fighters[1];
    const ev = run(sim, 6, tap({ light: true }));
    expect(ev.some((e) => e.type === 'swing' && e.slot === 'light')).toBe(true);
    const h = hits(ev, 0);
    expect(h.length).toBe(1);
    expect(h[0].damage).toBe(MOVES.ironroot.light.damage);
    expect(h[0].blocked).toBe(false);
    expect(b.health).toBe(b.maxHealth - MOVES.ironroot.light.damage);
    expect(b.state).toBe('hit');
    expect(sim.state.hitstop).toBeGreaterThan(0);
    expect(h[0].x).toBeGreaterThan(sim.state.fighters[0].x);
    expect(h[0].x).toBeLessThan(b.x + 0.5);
    expect(h[0].y).toBeGreaterThan(0.5);
  });

  it('light cancels into heavy for a scaled two-hit combo; it cannot be held forever', () => {
    const sim = fight('tessel', 'ramjack');
    place(sim, 1.0);
    const b = sim.state.fighters[1];
    const ev = run(sim, 60, (t) => I(t === 0 ? { light: true } : t === 8 ? { heavy: true } : {}));
    const h = hits(ev, 0);
    expect(h.length).toBe(2);
    expect(sim.state.fighters[0].combo).toBe(0); // combo over once Ramjack recovered
    expect(h[1].damage).toBe(Math.round(MOVES.tessel.heavy.damage * 0.9));
    expect(b.health).toBe(b.maxHealth - h[0].damage - h[1].damage);
    // Mashing light forever does not keep the rival stuck: pushback carries them out.
    const s2 = fight('zephyra', 'foldwalker');
    place(s2, 0.9);
    const e2 = run(s2, 240, (t) => I({ light: t % 2 === 0 }));
    expect(hits(e2, 0).filter((e) => !e.blocked).length).toBeLessThan(8);
  });

  it('meter fills by hitting; the Crown Art spends all of it and does its full damage', () => {
    for (const f of FIGHTERS) {
      const sim = fight(f.id, 'ironroot');
      const [a, b] = sim.state.fighters;
      place(sim, 1.2);
      run(sim, 20, tap({ light: true }));
      expect(a.meter, f.id).toBeGreaterThan(0);
      expect(b.meter, f.id).toBeGreaterThan(0);
      run(sim, 60);
      place(sim, 1.4);
      // Not full: down + Special is just a special.
      a.meter = MAX_METER - 1;
      let ev = run(sim, 2, tap({ special: true, down: true }));
      expect(ev.some((e) => e.type === 'crownArt'), f.id).toBe(false);
      run(sim, 150);
      place(sim, 1.4);
      a.meter = MAX_METER;
      b.health = b.maxHealth;
      ev = run(sim, 330, tap({ special: true, down: true }));
      expect(ev.some((e) => e.type === 'crownArt' && e.by === 0), f.id).toBe(true);
      expect(ev.some((e) => e.type === 'swing' && e.slot === 'crownArt'), f.id).toBe(true);
      expect(a.meter, f.id).toBeLessThan(20);
      const dealt = hits(ev, 0).reduce((s, e) => s + e.damage, 0);
      expect(dealt, f.id).toBe(MOVES[f.id].crownArt.damage);
    }
  });
});

const kinds = (sim: DuelSim, kind: ProjectileKind) => sim.state.projectiles.filter((p) => p.kind === kind);
const count = (ev: DuelEvent[], type: DuelEvent['type']) => ev.filter((e) => e.type === type).length;
const impacts = (ev: DuelEvent[], kind: ProjectileKind) => ev.filter((e): e is Extract<DuelEvent, { type: 'impact' }> => e.type === 'impact' && e.kind === kind);
/** Hang fighter `i` in the air, falling from the top of a jump. */
function airborne(sim: DuelSim, i: 0 | 1, y: number, hover = 0) {
  Object.assign(sim.state.fighters[i], { state: 'jump', y, vy: 0, stateTicks: 5, airUsed: 0, hover });
}

describe('Ironroot', () => {
  it('Rockfall drops where the rival stood; walking away escapes it; crouching does not guard it', () => {
    const sim = fight('ironroot', 'zephyra');
    place(sim, 6);
    const target = sim.state.fighters[1].x;
    let ev = run(sim, 16, tap({ special: true }));
    const [rock] = kinds(sim, 'boulder');
    expect(rock.x).toBe(target);
    expect(rock.y).toBeGreaterThan(5);
    ev = ev.concat(run(sim, 70, NO_INPUT, (t) => { expect(rock.x).toBe(target); return I(t < 30 ? { x: 1 } : {}); }));
    expect(hits(ev, 0).length).toBe(0);
    expect(impacts(ev, 'boulder')).toEqual([{ type: 'impact', kind: 'boulder', x: target, y: 0 }]);

    for (const guard of ['none', 'stand', 'crouch'] as const) {
      const s2 = fight('ironroot', 'zephyra');
      place(s2, 6);
      const e2 = run(s2, 90, tap({ special: true }), I(guard === 'none' ? {} : { block: true, down: guard === 'crouch' }));
      expect(hits(e2, 0).length).toBe(1);
      expect(hits(e2, 0)[0].blocked).toBe(guard === 'stand');
      expect(count(e2, 'knockdown')).toBe(guard === 'stand' ? 0 : 1);
      expect(impacts(e2, 'boulder').length).toBe(1);
    }
  });

  it('Landslide shrugs off one hit and bounces the rival off the wall', () => {
    const sim = fight('ironroot', 'zephyra');
    place(sim, 1.8);
    const [a] = sim.state.fighters;
    const ev = run(sim, 60, tap({ special: true, x: 1 }), (t) => I(t === 5 ? { light: true } : {}));
    expect(hits(ev, 1).length).toBe(1);
    expect(hits(ev, 1)[0].blocked).toBe(false);
    expect(hits(ev, 0).length).toBe(1); // the charge still landed
    expect(a.health).toBeLessThan(a.maxHealth);

    const s2 = fight('ironroot', 'zephyra');
    s2.state.fighters[0].x = 5; s2.state.fighters[1].x = 7;
    const e2 = run(s2, 60, tap({ special: true, x: 1 }));
    expect(count(e2, 'wallBounce')).toBe(1);
  });

  it('Aftershock: spikes burst from the floor in a row away from him, then a boulder', () => {
    const sim = fight('ironroot', 'zephyra');
    place(sim, 9);
    sim.state.fighters[0].meter = MAX_METER;
    // The rival jumps the row.
    const ev: DuelEvent[] = [];
    let tallest = 0;
    for (let t = 0; t < 200; t++) {
      if (t === 60) airborne(sim, 1, 5);
      ev.push(...sim.step([tap({ special: true, down: true })(t), NO_INPUT]));
      for (const p of kinds(sim, 'spike')) { tallest = Math.max(tallest, p.size); expect(p.y).toBe(0); }
    }
    const xs = ev.filter((e): e is Extract<DuelEvent, { type: 'projectile' }> => e.type === 'projectile' && e.kind === 'spike').map((e) => e.x);
    expect(xs.length).toBeGreaterThanOrEqual(7);
    for (let k = 1; k < xs.length; k++) expect(xs[k]).toBeGreaterThan(xs[k - 1] + 1);
    expect(tallest).toBeGreaterThan(1.5);
    expect(impacts(ev, 'spike').length).toBe(xs.length);
    expect(impacts(ev, 'boulder').length).toBe(1);

    const s2 = fight('ironroot', 'zephyra');
    place(s2, 4);
    s2.state.fighters[0].meter = MAX_METER;
    let popped = 0;
    const e2: DuelEvent[] = [];
    for (let t = 0; t < 160; t++) { e2.push(...s2.step([tap({ special: true, down: true })(t), NO_INPUT])); popped = Math.max(popped, s2.state.fighters[1].y); }
    expect(popped).toBeGreaterThan(1);
    expect(hits(e2, 0).length).toBe(2);
    expect(count(e2, 'groundBounce')).toBe(1);
  });
});

describe('Zephyra', () => {
  it('throws a knife straight on the ground and down at an angle from the air; it breaks on what it hits', () => {
    const sim = fight('zephyra', 'ramjack');
    place(sim, 6);
    run(sim, 12, tap({ special: true }));
    const [k] = kinds(sim, 'knife');
    expect(k.vy).toBe(0);
    expect(k.vx).toBeGreaterThan(12);
    const y = k.y;
    const ev = run(sim, 40);
    expect(k.y).toBe(y);
    expect(hits(ev, 0).length).toBe(1);

    const s2 = fight('zephyra', 'ramjack');
    place(s2, 9);
    airborne(s2, 0, 2.6);
    let e2 = run(s2, 13, tap({ special: true }));
    const [d] = kinds(s2, 'knife');
    expect(Math.atan2(-d.vy, d.vx) * 180 / Math.PI).toBeCloseTo(35, 1);
    e2 = e2.concat(run(s2, 40));
    expect(impacts(e2, 'knife').length).toBe(1);
    expect(impacts(e2, 'knife')[0].y).toBe(0);
    expect(hits(e2, 0).length).toBe(0);
    // Off the wall.
    const s3 = fight('zephyra', 'ramjack');
    s3.state.fighters[0].x = 4; s3.state.fighters[1].x = 2; s3.state.fighters[0].facing = 1;
    airborne(s3, 1, 20);
    Object.assign(s3.state.fighters[0], { x: 7 });
    s3.state.fighters[1].x = 9;
    const e3 = run(s3, 45, tap({ special: true }));
    expect(impacts(e3, 'knife').length).toBe(1);
    expect(impacts(e3, 'knife')[0].x).toBeGreaterThanOrEqual(STAGE_HALF);
  });

  it('Gale Dive crosses the screen; Hundred Cuts carries the rival up with her', () => {
    const s2 = fight('zephyra', 'ramjack');
    place(s2, 6);
    const x0 = s2.state.fighters[0].x;
    let peak = 0;
    for (let t = 0; t < 60; t++) {
      s2.step([I(t === 0 ? { special: true, x: 1 } : {}), NO_INPUT]);
      peak = Math.max(peak, s2.state.fighters[0].y);
    }
    expect(peak).toBeGreaterThan(1);
    expect(s2.state.fighters[0].x - x0).toBeGreaterThan(2.5);
    expect(MOVES.zephyra.special2.level).toBe('high');

    const sim = fight('zephyra', 'ramjack');
    place(sim, 3);
    sim.state.fighters[0].meter = MAX_METER;
    let up0 = 0, up1 = 0;
    for (let t = 0; t < 160; t++) {
      sim.step([tap({ special: true, down: true })(t), NO_INPUT]);
      up0 = Math.max(up0, sim.state.fighters[0].y); up1 = Math.max(up1, sim.state.fighters[1].y);
    }
    expect(up1).toBeGreaterThan(1.2);
    expect(up0).toBeGreaterThan(0.8);
  });
});

describe('Helia', () => {
  it('hovers while Up is held, for a limited time per jump, and drops when it is let go', () => {
    const hoverTicks = (hold: number) => {
      const sim = fight('helia', 'ironroot');
      place(sim, 8);
      let n = 0, ys: number[] = [];
      for (let t = 0; t < 240; t++) {
        sim.step([I({ up: t < hold }), NO_INPUT]);
        const f = sim.state.fighters[0];
        if (f.state === 'hover') { n++; ys.push(f.y); }
        if (n && f.y <= 0) break;
      }
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.01);
      expect(ys[0]).toBeGreaterThan(1.5);
      return n;
    };
    const full = hoverTicks(200);
    expect(full).toBeGreaterThanOrEqual(70);
    expect(full).toBeLessThanOrEqual(76);
    expect(hoverTicks(40)).toBeLessThan(30);
    // A ground fighter cannot hover.
    const sim = fight('zephyra', 'ironroot');
    run(sim, 60, () => { expect(sim.state.fighters[0].state).not.toBe('hover'); return I({ up: true }); });
  });

  it('drifts and attacks out of the hover', () => {
    const sim = fight('helia', 'ironroot');
    place(sim, 8);
    run(sim, 30, I({ up: true }));
    const f = sim.state.fighters[0];
    expect(f.state).toBe('hover');
    const x = f.x;
    run(sim, 20, I({ up: true, x: 1 }));
    expect(f.x).toBeGreaterThan(x + 0.3);
    expect(f.x).toBeLessThan(x + 1.2);
    run(sim, 1, I({ up: true, heavy: true }));
    expect(f.move).toBe('airHeavy');
  });

  it('Sunlance hits several times and shoves the rival back a little; it stops at them; she cannot move', () => {
    const sim = fight('helia', 'foldwalker');
    place(sim, 5);
    const [a, b] = sim.state.fighters;
    const ax = a.x, bx = b.x;
    const ev: DuelEvent[] = [];
    let seen = 0;
    for (let t = 0; t < 120; t++) {
      ev.push(...sim.step([I(t === 0 ? { special: true } : { x: 1 }), NO_INPUT]));
      const [p] = kinds(sim, 'beam');
      if (p) {
        seen++;
        expect(a.x).toBe(ax);
        expect(p.vy).toBe(0);
        expect(p.vx).toBeGreaterThan(0);
        expect(p.x + p.size).toBeLessThanOrEqual(b.x + 0.7);
        expect(p.y).toBeGreaterThan(1.3);
      }
    }
    expect(seen).toBeGreaterThanOrEqual(19);
    expect(hits(ev, 0).length).toBeGreaterThanOrEqual(3);
    expect(b.x - bx).toBeGreaterThan(0.3);
    expect(b.x - bx).toBeLessThan(1);
    // Nobody in the way: it runs to the wall.
    const s2 = fight('helia', 'foldwalker');
    place(s2, 6);
    airborne(s2, 1, 30);
    let longest = 0;
    for (let t = 0; t < 45; t++) { s2.step([tap({ special: true })(t), NO_INPUT]); for (const p of kinds(s2, 'beam')) longest = Math.max(longest, p.x + p.size); }
    expect(longest).toBeCloseTo(STAGE_HALF + 0.5, 5);
  });

  it('Sunlance from the air points down at 30 degrees and ends at the floor', () => {
    const sim = fight('helia', 'foldwalker');
    place(sim, 6);
    airborne(sim, 0, 2.2, 75);
    const ev = run(sim, 32, tap({ special: true }));
    const [p] = kinds(sim, 'beam');
    expect(Math.atan2(-p.vy, p.vx) * 180 / Math.PI).toBeCloseTo(30, 3);
    expect(sim.state.fighters[0].y).toBeCloseTo(2.2, 5);
    expect(p.y + p.vy * p.size).toBeGreaterThanOrEqual(-1e-9);
    expect(hits(ev.concat(run(sim, 20)), 0).length).toBeGreaterThanOrEqual(2);
  });

  it('Skyward launches the rival and leaves her hovering', () => {
    const sim = fight('helia', 'foldwalker');
    place(sim, 1);
    const ev = run(sim, 60, tap({ special: true, x: 1 }));
    expect(hits(ev, 0).length).toBe(1);
    expect(sim.state.fighters[0].state).toBe('hover');
    expect(sim.state.fighters[0].y).toBeGreaterThan(1.8);
    run(sim, 90);
    expect(sim.state.fighters[0].y).toBe(0);
    // Beats a jump-in on the way up.
    const s2 = fight('helia', 'ramjack');
    place(s2, 1.2);
    airborne(s2, 1, 1.4);
    const e2 = run(s2, 40, tap({ special: true, x: 1 }), tap({ heavy: true }));
    expect(hits(e2, 0).length).toBe(1);
    expect(hits(e2, 1).length).toBe(0);
  });

  it('High Noon sweeps the floor from above', () => {
    const sim = fight('helia', 'foldwalker');
    place(sim, 7);
    sim.state.fighters[0].meter = MAX_METER;
    let last = 0, top = 0;
    const ev: DuelEvent[] = [];
    for (let t = 0; t < 260; t++) {
      ev.push(...sim.step([tap({ special: true, down: true })(t), NO_INPUT]));
      top = Math.max(top, sim.state.fighters[0].y);
      const [p] = kinds(sim, 'beam');
      if (p && p.size > 0) { const x = p.x + p.vx * p.size; expect(x).toBeGreaterThan(last - 5); expect(p.vy).toBeLessThan(0); last = x; }
    }
    expect(top).toBeGreaterThan(3);
    expect(hits(ev, 0).length).toBe(5);
  });
});

describe('Foldwalker', () => {
  it('has the longest reach; Shortcut comes out behind the rival', () => {
    const sim = fight('foldwalker', 'ironroot');
    place(sim, 4.8);
    expect(hits(run(sim, 50, tap({ special: true })), 0).length).toBe(1);
    for (const f of FIGHTERS) if (f.id !== 'foldwalker') {
      expect(MOVES.foldwalker.light.reach).toBeGreaterThan(MOVES[f.id].light.reach);
      expect(MOVES.foldwalker.heavy.reach).toBeGreaterThan(MOVES[f.id].heavy.reach);
    }
    const s2 = fight('foldwalker', 'ironroot');
    place(s2, 3);
    const e2 = run(s2, 60, tap({ special: true, x: 1 }));
    const [a, b] = s2.state.fighters;
    expect(a.x).toBeGreaterThan(b.x);
    expect(a.facing).toBe(-1);
    expect(hits(e2, 0).length).toBe(1);
  });

  it('Blind Corner pins the rival, then strikes from both sides', () => {
    const sim = fight('foldwalker', 'ironroot');
    place(sim, 4);
    const [a, b] = sim.state.fighters;
    a.meter = MAX_METER;
    const sides = new Set<number>();
    const ev: DuelEvent[] = [];
    for (let t = 0; t < 200; t++) { const e = sim.step([tap({ special: true, down: true })(t), NO_INPUT]); if (hits(e, 0).length) sides.add(Math.sign(b.x - a.x)); ev.push(...e); }
    expect(hits(ev, 0).length).toBe(6);
    expect(sides.size).toBe(2);
  });
});

describe('Tessel', () => {
  it('Tether drags the rival to her and leaves them open to a combo', () => {
    const sim = fight('tessel', 'ironroot');
    place(sim, 5);
    const [a, b] = sim.state.fighters;
    const ev: DuelEvent[] = [];
    let pulled = 0, last = b.x, t = 0;
    for (; t < 90 && !(pulled && b.state === 'hit'); t++) {
      ev.push(...sim.step([tap({ special: true })(t), NO_INPUT]));
      if (b.state === 'pulled') {
        pulled++;
        expect(b.x).toBeLessThanOrEqual(last);
        if (pulled > 1) expect(kinds(sim, 'tether')[0].x).toBe(b.x);
      }
      last = b.x;
    }
    expect(pulled).toBeGreaterThan(8);
    expect(b.state).toBe('hit');
    expect(b.x - a.x).toBeLessThan(1.3);
    expect((b as FighterState & { stun: number }).stun).toBeGreaterThan(24);
    expect(sim.state.projectiles.length).toBe(0);
    expect(hits(ev, 0)[0].damage).toBeLessThanOrEqual(50);
    const more = run(sim, 60, (k) => I(k % 12 === 0 ? { light: true } : k % 12 === 6 ? { heavy: true } : {}));
    expect(hits(more, 0).filter((h) => !h.blocked).length).toBeGreaterThanOrEqual(2);
    expect(more.some((e) => e.type === 'hit' && e.damage > 40)).toBe(true);
  });

  it('Tether does nothing much when guarded, jumped or out of range, and only one is out at a time', () => {
    const s1 = fight('tessel', 'ironroot');
    place(s1, 4);
    let ev = run(s1, 60, tap({ special: true }), () => { expect(s1.state.fighters[1].state).not.toBe('pulled'); return I({ block: true }); });
    expect(hits(ev, 0).map((h) => h.blocked)).toEqual([true]);
    expect(s1.state.fighters[1].x).toBeGreaterThan(2);

    const s2 = fight('tessel', 'ironroot');
    place(s2, 4);
    airborne(s2, 1, 3.2);
    s2.state.fighters[1].vy = 6;
    ev = run(s2, 34, tap({ special: true }));
    expect(hits(ev, 0).length).toBe(0);
    expect(s2.state.fighters[0].state).toBe('attack'); // still recovering: punishable

    const s3 = fight('tessel', 'ironroot');
    place(s3, 8);
    let far = 0, most = 0;
    ev = [];
    for (let t = 0; t < 60; t++) {
      ev.push(...s3.step([I({ special: t % 2 === 0 }), NO_INPUT]));
      const list = kinds(s3, 'tether');
      most = Math.max(most, list.length);
      for (const p of list) far = Math.max(far, p.x - s3.state.fighters[0].x);
    }
    expect(hits(ev, 0).length).toBe(0);
    expect(most).toBe(1);
    expect(far).toBeGreaterThan(5);
    expect(far).toBeLessThan(6.5);
  });

  it('a hit on her lets the hauled rival go', () => {
    const sim = fight('tessel', 'ironroot');
    place(sim, 5);
    const [a, b] = sim.state.fighters;
    for (let t = 0; t < 60 && b.state !== 'pulled'; t++) sim.step([tap({ special: true })(t), NO_INPUT]);
    run(sim, sim.state.hitstop + 2);
    Object.assign(a, { state: 'hit', move: null, stun: 20 });
    run(sim, 3);
    expect(b.state).toBe('idle');
    expect(sim.state.projectiles.length).toBe(0);
  });

  it('Tile Swarm steers after the rival; Full Mosaic holds them while the wall crosses', () => {
    const sim = fight('tessel', 'helia');
    place(sim, 5);
    run(sim, 18, tap({ special: true, x: 1 }));
    const [swarm] = kinds(sim, 'swarm');
    expect(swarm.vx).toBeGreaterThan(0);
    sim.state.fighters[1].x = -6;
    run(sim, 50);
    expect(swarm.vx).toBeLessThan(0);

    const s3 = fight('tessel', 'helia');
    place(s3, 8);
    s3.state.fighters[0].meter = MAX_METER;
    const bx = s3.state.fighters[1].x;
    let held = 0;
    const ev: DuelEvent[] = [];
    for (let t = 0; t < 240; t++) {
      ev.push(...s3.step([tap({ special: true, down: true })(t), I({ x: 1 })]));
      if (s3.state.fighters[1].state === 'pulled') { held++; expect(Math.abs(s3.state.fighters[1].x - bx)).toBeLessThan(2.5); }
    }
    expect(held).toBeGreaterThan(30);
    expect(hits(ev, 0).reduce((n, h) => n + h.damage, 0)).toBe(MOVES.tessel.crownArt.damage);
  });
});

describe('Ramjack', () => {
  it('uses a short jet hover and fires a descending shot from it', () => {
    const sim = fight('ramjack', 'ironroot');
    place(sim, 8);
    const f = sim.state.fighters[0];
    let hovering = 0;
    const thrust = I({ up: true });
    sim.step([thrust, NO_INPUT]);
    for (let t = 0; t < 90 && f.y > 0; t++) {
      if (f.state === 'hover') hovering++;
      sim.step([thrust, NO_INPUT]);
    }
    expect(f.y).toBe(0);
    expect(hovering).toBe(32);
    const air = fight('ramjack', 'ironroot');
    place(air, 8);
    run(air, 28, I({ up: true }));
    expect(air.state.fighters[0].state).toBe('hover');
    run(air, MOVES.ramjack.special1.startup + 2, tap({ special: true }, { up: true }));
    const shot = kinds(air, 'blast')[0];
    expect(shot.vx).toBeGreaterThan(0);
    expect(shot.vy).toBeLessThan(0);
  });

  it('Palm Cannon is fast and one at a time; Pile Driver hits four times and ends in a wall bounce at the edge', () => {
    const sim = fight('ramjack', 'helia');
    place(sim, 9);
    let most = 0;
    const ev: DuelEvent[] = [];
    for (let t = 0; t < 45; t++) {
      ev.push(...sim.step([I({ special: t % 2 === 0 }), NO_INPUT]));
      const list = kinds(sim, 'blast');
      most = Math.max(most, list.length);
      for (const p of list) expect(p.vx).toBeGreaterThan(14);
    }
    expect(most).toBe(1);
    expect(hits(ev, 0).length).toBe(1);

    const s2 = bare(fight('ramjack', 'helia'));
    s2.state.fighters[0].x = 5.6; s2.state.fighters[1].x = 6.8;
    const e2 = run(s2, 90, tap({ special: true, x: 1 }));
    expect(hits(e2, 0).length).toBe(4);
    expect(count(e2, 'wallBounce')).toBe(1);
  });

  it('Rocket Salvo: six rockets arc up from his back and come down on the rival; he cannot be stopped', () => {
    const sim = fight('ramjack', 'helia');
    place(sim, 7);
    sim.state.fighters[0].meter = MAX_METER;
    const x = sim.state.fighters[1].x;
    const ev: DuelEvent[] = [];
    let top = 0;
    for (let t = 0; t < 200; t++) {
      ev.push(...sim.step([tap({ special: true, down: true })(t), I({ block: true })]));
      for (const p of kinds(sim, 'rocket')) top = Math.max(top, p.y);
    }
    expect(ev.filter((e) => e.type === 'projectile' && e.kind === 'rocket').length).toBe(6);
    expect(top).toBeGreaterThan(3.5);
    const land = impacts(ev, 'rocket');
    expect(land.length).toBe(6);
    for (const e of land) expect(Math.abs(e.x - x)).toBeLessThan(1.8);
    expect(hits(ev, 0).length).toBeGreaterThanOrEqual(4);

    const s3 = fight('ramjack', 'helia');
    place(s3, 1.4);
    s3.state.fighters[0].meter = MAX_METER;
    const e3 = run(s3, 260, tap({ special: true, down: true }), (t) => I(t === 30 ? { light: true } : {}));
    expect(hits(e3, 1).length).toBe(1);
    expect(hits(e3, 0).reduce((n, e) => n + e.damage, 0)).toBe(MOVES.ramjack.crownArt.damage);
  });
});

describe('Thunderhead', () => {
  const shots = (ev: DuelEvent[], kind: ProjectileKind) => ev.filter((e): e is Extract<DuelEvent, { type: 'projectile' }> => e.type === 'projectile' && e.kind === kind);
  const S = MOVES.thunderhead.special1.startup, DELAY = PROJ.bolt.delay!;

  it('Call Down marks where the rival stands, builds for a while, then strikes that spot', () => {
    const sim = fight('thunderhead', 'ironroot');
    place(sim, 6);
    const b = sim.state.fighters[1], x = b.x;
    const ev = run(sim, S + 1, tap({ special: true }));
    const [mark] = kinds(sim, 'bolt');
    expect(shots(ev, 'bolt')).toEqual([{ type: 'projectile', owner: 0, kind: 'bolt', x, y: 0 }]);
    let size = mark.size, waited = 0;
    while (!impacts(ev, 'bolt').length) {
      ev.push(...run(sim, 1));
      expect(mark.x).toBe(x);
      expect(mark.size).toBeGreaterThan(size);
      size = mark.size;
      if (++waited > 100) throw new Error('never struck');
    }
    expect(waited).toBeGreaterThanOrEqual(DELAY - 2);
    expect(size).toBe(1);
    expect(impacts(ev, 'bolt')).toEqual([{ type: 'impact', kind: 'bolt', x, y: 0 }]);
    expect(hits(ev, 0).map((h) => h.damage)).toEqual([PROJ.bolt.dmg]);
    expect(b.state).toBe('launched');
  });

  it('even the slowest rival walks off the mark either way; standing or crouching guards it; jumping does not help', () => {
    for (const x of [1, -1] as const) {
      const sim = fight('thunderhead', 'ironroot');
      place(sim, 6);
      const ev = run(sim, 110, tap({ special: true }), (t) => I(t > S + 8 && t < S + DELAY + 6 ? { x } : {}));
      expect(impacts(ev, 'bolt').length).toBe(1);
      expect(hits(ev, 0).length).toBe(0);
    }
    for (const down of [false, true]) {
      const sim = fight('thunderhead', 'ironroot');
      place(sim, 6);
      const ev = run(sim, 110, tap({ special: true }), I({ block: true, down }));
      expect(hits(ev, 0).map((h) => [h.blocked, h.damage])).toEqual([[true, Math.round(PROJ.bolt.dmg * PROJ.bolt.chip)]]);
    }
    const sim = fight('thunderhead', 'ironroot');
    place(sim, 6);
    const ev = run(sim, 110, tap({ special: true }), (t) => I({ up: t === S + DELAY - 12 }));
    expect(hits(ev, 0).map((h) => h.blocked)).toEqual([false]);
  });

  it('Call Down: the thrown hammer strikes a rival in its way once, out where it is; far off or in the air it misses; a guard holds', () => {
    const { dmg } = MOVE_DATA.thunderhead.special1.cast!, flight = S + CAST.ticks;
    for (const gap of [1.2, 2.5, 4]) {
      const sim = fight('thunderhead', 'helia');
      place(sim, gap);
      const [a, b] = sim.state.fighters, ax = a.x, bx = b.x;
      let at = -1;
      for (let t = 0; t < flight && at < 0; t++) {
        const [h] = hits(sim.step([tap({ special: true })(t), NO_INPUT]), 0);
        if (!h) continue;
        at = t;
        expect(h.damage).toBe(dmg);
        // The hammer is at the rival's body on that very tick, at the height it is drawn at.
        const p = castAt(t - S + 1, castFar(gap)), [y0, y1] = hurtSpan(b);
        expect(Math.abs(ax + p.x - bx)).toBeLessThan(1.2);
        expect(p.y + CAST.half).toBeGreaterThan(y0);
        expect(p.y - CAST.half).toBeLessThan(y1);
        expect(b.state).toBe('hit');
        expect(b.vx).toBeGreaterThan(0);
      }
      expect(at, `${gap} m`).toBeGreaterThanOrEqual(S);
      expect(hits(run(sim, flight + 6 - at), 0).length).toBe(0);
      expect(kinds(sim, 'bolt').length).toBe(1);
    }
    const far = fight('thunderhead', 'helia');
    place(far, 7);
    expect(hits(run(far, flight, tap({ special: true })), 0).length).toBe(0);
    const over = fight('thunderhead', 'helia');
    place(over, 3);
    expect(hits(run(over, flight, tap({ special: true }), (t) => I({ up: t === 4 })), 0).length).toBe(0);
    const held = fight('thunderhead', 'helia');
    place(held, 3);
    expect(hits(run(held, flight, tap({ special: true }), I({ block: true })), 0).map((h) => h.blocked)).toEqual([true]);
    // Saved in the middle of the flight, it goes on the same.
    const one = fight('thunderhead', 'helia'), two = fight('thunderhead', 'helia');
    place(one, 4);
    run(one, S + 2, tap({ special: true }));
    two.load(one.save());
    expect(run(two, 60)).toEqual(run(one, 60));
    expect(two.save()).toEqual(one.save());
  });

  it('only one mark at a time', () => {
    const sim = fight('thunderhead', 'ironroot');
    place(sim, 6);
    const ev = run(sim, S + DELAY, (t) => I({ special: t % 4 === 0 }), I({ x: 1 }));
    expect(shots(ev, 'bolt').length).toBe(1);
  });

  it('Storm Leap passes over a low attack and a shot, and comes down on the rival, near or far', () => {
    // A sweep swung under him.
    const low = fight('thunderhead', 'helia');
    place(low, 1.7);
    const e1 = run(low, 60, tap({ special: true, x: 1 }), (t) => I(t === 8 ? { heavy: true, down: true } : {}));
    expect(swings(e1, 1)).toEqual(['crouchHeavy']);
    expect(hits(e1, 1).length).toBe(0);
    expect(hits(e1, 0).length).toBe(1);
    // The same sweep finds him if he stays on the floor.
    const stay = fight('thunderhead', 'helia');
    place(stay, 1.7);
    expect(hits(run(stay, 40, NO_INPUT, tap({ heavy: true, down: true })), 1).length).toBe(1);
    // A palm bolt crosses beneath him.
    const shot = fight('thunderhead', 'ramjack');
    place(shot, 4);
    const e2 = run(shot, 80, tap({ special: true, x: 1 }), (t) => I(t === 2 ? { special: true } : {}));
    expect(shots(e2, 'blast').length).toBe(1);
    expect(hits(e2, 1).length).toBe(0);
    expect(hits(e2, 0).length).toBe(1);
    for (const gap of [1.2, 2.5, 4, 5]) {
      const sim = fight('thunderhead', 'helia');
      place(sim, gap);
      let top = 0;
      const ev: DuelEvent[] = [];
      for (let t = 0; t < 70; t++) { ev.push(...sim.step([tap({ special: true, x: 1 })(t), NO_INPUT])); top = Math.max(top, sim.state.fighters[0].y); }
      expect(top).toBeGreaterThan(1.4);
      expect(hits(ev, 0).map((h) => h.damage), `${gap} m`).toEqual([MOVES.thunderhead.special2.damage]);
    }
  });

  it('The Herd Arrives: he is free while the bolts come one after another; full damage unguarded, chip when guarded', () => {
    const open = (guard: (t: number) => FighterInput) => {
      const sim = fight('thunderhead', 'ironroot');
      place(sim, 6);
      sim.state.fighters[0].meter = MAX_METER;
      const ev: DuelEvent[] = [];
      let walked = false, stormFor = 0;
      for (let t = 0; t < 420; t++) {
        ev.push(...sim.step([I(t === 0 ? { special: true, down: true } : { x: t > 100 && t < 130 ? -1 : 0 }), guard(t)]));
        const up = kinds(sim, 'storm').length > 0;
        if (up) stormFor++;
        if (up && sim.state.fighters[0].state === 'walk') walked = true;
      }
      return { ev, walked, stormFor, sim };
    };
    const hit = open(() => NO_INPUT);
    expect(hit.walked).toBe(true);
    expect(hit.stormFor).toBeGreaterThan(180);
    expect(hit.sim.state.projectiles.length).toBe(0);
    expect(shots(hit.ev, 'bolt').length).toBe(STORM.count);
    expect(impacts(hit.ev, 'bolt').length).toBe(STORM.count);
    expect(hits(hit.ev, 0).length).toBe(STORM.count);
    expect(hits(hit.ev, 0).reduce((n, h) => n + h.damage, 0)).toBe(MOVES.thunderhead.crownArt.damage);
    expect(count(hit.ev, 'knockdown')).toBe(1); // only the last one floors them

    const held = open(() => I({ block: true }));
    expect(hits(held.ev, 0).length).toBe(STORM.count);
    expect(hits(held.ev, 0).every((h) => h.blocked && h.damage > 0)).toBe(true);

    // Each can be guarded on its own: eat the first, block the rest.
    const late = open((t) => I({ block: t > 95 }));
    expect(hits(late.ev, 0).map((h) => h.blocked)).toEqual([false, true, true, true, true, true]);

    // Walking does not shake the marks off, but a well-timed dodge does.
    const walk = open((t) => I({ x: t % 80 < 40 ? 1 : -1 }));
    expect(hits(walk.ev, 0).length).toBeGreaterThanOrEqual(4);
  });

  it('save and load are exact with a mark waiting and with the storm up', () => {
    for (const down of [false, true]) {
      const ref = fight('thunderhead', 'tessel');
      place(ref, 5);
      ref.state.fighters[0].meter = MAX_METER;
      run(ref, down ? 90 : S + 12, tap({ special: true, down }));
      expect(kinds(ref, 'bolt').length).toBe(1);
      expect(kinds(ref, 'storm').length).toBe(down ? 1 : 0);
      const copy = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 5 });
      copy.load(ref.save());
      const act = (t: number) => I({ x: t % 50 < 25 ? 1 : -1, light: t % 17 === 0 }), foe = (t: number) => I({ block: t % 60 > 30 });
      for (let t = 0; t < 300; t++) expect(copy.step([act(t), foe(t)])).toEqual(ref.step([act(t), foe(t)]));
      expect(Array.from(copy.save())).toEqual(Array.from(ref.save()));
    }
  });

  it('the third swing of the light string discharges a shock', () => {
    const sim = fight('thunderhead', 'helia');
    place(sim, 0.95);
    const ev = run(sim, 90, (t) => I({ light: t % 3 === 0 && t < 40 }));
    expect(swings(ev).slice(0, 3)).toEqual(['light', 'light2', 'light3']);
    expect(hits(ev, 0).length).toBeGreaterThanOrEqual(4);
  });
});

describe('Highwire', () => {
  const A = MOVES.highwire.special1, S = MOVES.highwire.special2;

  it('Anchor hooks a rival on the floor and takes her in to them, boots first, near or far', () => {
    for (const gap of [1.5, 3, 4.5, 5.5]) {
      const sim = fight('highwire', 'ironroot');
      place(sim, gap);
      const [a, b] = sim.state.fighters, bx = b.x;
      let up = 0, far = 0, free = -1, stun = -1;
      const ev: DuelEvent[] = [];
      for (let t = 0; t < 110; t++) {
        const e = sim.step([tap({ special: true })(t), NO_INPUT]);
        ev.push(...e);
        if (b.state === 'pulled') { up = Math.max(up, a.y); far = Math.max(far, Math.abs(b.x - bx)); }
        if (hits(e, 0).length && !e.some((q) => q.type === 'hit' && q.projectile)) stun = t;
        if (stun >= 0 && free < 0 && a.state === 'idle') free = t;
        if (free === t) expect(b.state, `${gap} m`).toBe('hit'); // she is free first
      }
      expect(hits(ev, 0).map((h) => h.projectile), `${gap} m`).toEqual([true, false]);
      expect(far, `${gap} m`).toBeLessThan(0.05); // they stay where they are; she does the travelling
      if (gap > 2) expect(up, `${gap} m`).toBeGreaterThan(0.2);
      expect(Math.abs(b.x - a.x), `${gap} m`).toBeLessThan(2.6);
      expect(ev.some((e) => e.type === 'projectile' && e.kind === 'hook')).toBe(true);
    }
  });

  it('a light rival in the air is reeled down to her instead; a heavy one is not', () => {
    for (const [id, comes] of [['zephyra', true], ['ironroot', false]] as const) {
      const sim = fight('highwire', id);
      place(sim, 3.6);
      const [a, b] = sim.state.fighters;
      const ax = a.x;
      let moved = 0, rx = b.x;
      for (let t = 0; t < 70; t++) {
        if (t === A.startup) airborne(sim, 1, 1.4);
        sim.step([tap({ special: true })(t), NO_INPUT]);
        if (b.state === 'pulled') { moved = Math.max(moved, Math.abs(a.x - ax)); rx = b.x; }
      }
      if (comes) { expect(moved).toBeLessThan(0.1); expect(Math.abs(rx - ax)).toBeLessThan(1.8); } else expect(moved).toBeGreaterThan(1);
    }
  });

  it('guarded, or out of reach, the hook leaves her standing there', () => {
    const guarded = fight('highwire', 'helia');
    place(guarded, 3);
    run(guarded, 10, NO_INPUT, I({ block: true }));
    const ev = run(guarded, 60, tap({ special: true }), I({ block: true }));
    expect(hits(ev, 0).map((h) => h.blocked)).toEqual([true]);
    const sim = fight('highwire', 'helia');
    place(sim, 7);
    const x = sim.state.fighters[0].x;
    expect(hits(run(sim, 60, tap({ special: true })), 0)).toEqual([]);
    expect(Math.abs(sim.state.fighters[0].x - x)).toBeLessThan(0.05);
    expect(A.recovery).toBeGreaterThanOrEqual(24); // time to walk over and say so
  });

  it('a hit on her on the way in lets the rival go', () => {
    const sim = fight('highwire', 'helia');
    place(sim, 5);
    const [a, b] = sim.state.fighters;
    for (let t = 0; b.state !== 'pulled'; t++) { if (t > 60) throw new Error('never caught'); sim.step([tap({ special: true })(t), NO_INPUT]); }
    run(sim, 10);
    Object.assign(a, { state: 'hit', move: null, stun: 20, stateTicks: 0 });
    run(sim, 3);
    expect(b.state).not.toBe('pulled');
    expect(kinds(sim, 'hook')).toEqual([]);
  });

  it('Swing goes over their head and kicks them from the other side; it is the way out of a corner', () => {
    for (const [gap, at] of [[1, 0], [2.5, 0], [4.5, 0], [1, -8.4]] as const) {
      const sim = fight('highwire', 'ironroot');
      place(sim, gap);
      const [a, b] = sim.state.fighters;
      a.x += at; b.x += at;
      const side = Math.sign(b.x - a.x);
      let over = 9;
      const ev: DuelEvent[] = [];
      for (let t = 0; t < 75; t++) {
        ev.push(...sim.step([tap({ special: true, x: 1 })(t), NO_INPUT]));
        if (Math.abs(a.x - b.x) < 0.25 && a.state === 'attack' && !hits(ev, 0).length) over = Math.min(over, a.y);
      }
      expect(Math.sign(b.x - a.x), `${gap} m`).toBe(-side);
      expect(hits(ev, 0).map((h) => h.damage), `${gap} m`).toEqual([S.damage]);
      expect(over, `${gap} m`).toBeGreaterThan(1.5);
    }
    // No room behind a rival in the corner: down in front of them.
    const sim = fight('highwire', 'ironroot');
    place(sim, 2);
    const [a, b] = sim.state.fighters;
    a.x += STAGE_HALF - b.x; b.x = STAGE_HALF;
    expect(hits(run(sim, 75, tap({ special: true, x: 1 })), 0).length).toBe(1);
    expect(b.x).toBeGreaterThan(a.x);
  });

  it("Cat's Cradle: three swings through a held rival, one from each side in turn; guarded or missed, only the hook", () => {
    for (const [gap, at] of [[1.4, 0], [6, 0], [3, 7.5], [3, -7.5]] as const) {
      const sim = bare(fight('highwire', 'ironroot'));
      place(sim, gap);
      const [a, b] = sim.state.fighters;
      a.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, a.x + at)); b.x = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, b.x + at));
      a.meter = MAX_METER;
      const sides: number[] = [];
      let dealt = 0;
      for (let t = 0; t < 260; t++) {
        const e = sim.step([tap({ special: true, down: true })(t), NO_INPUT]);
        for (const h of hits(e, 0)) { dealt += h.damage; if (!h.projectile) sides.push(a.facing); }
        expect(Math.abs(a.x)).toBeLessThanOrEqual(STAGE_HALF);
      }
      expect(dealt, `${gap} m at ${at}`).toBe(MOVES.highwire.crownArt.damage);
      expect(sides, `${gap} m at ${at}`).toEqual([sides[0], -sides[0], sides[0]]);
      expect(a.y).toBe(0);
    }
    for (const guard of [true, false]) {
      const sim = fight('highwire', 'ironroot');
      place(sim, guard ? 3 : 1.5);
      const [a, b] = sim.state.fighters;
      if (!guard) b.x = a.x - 1.5; // behind her
      a.meter = MAX_METER;
      if (guard) run(sim, 10, NO_INPUT, I({ block: true }));
      else a.facing = 1;
      const ev = run(sim, 150, tap({ special: true, down: true }), I({ block: guard }));
      if (guard) expect(hits(ev, 0).map((h) => h.blocked)).toEqual([true]);
      expect(a.state).toBe('idle');
    }
  });

  it('kicks off the edge of the stage once per jump; nobody else does', () => {
    const go = (id: FighterId) => {
      const sim = fight(id, 'ironroot');
      place(sim, 4);
      const [a, b] = sim.state.fighters;
      a.x = -STAGE_HALF; b.x = -STAGE_HALF + 6;
      const ev = [...run(sim, 14, I({ up: true })), ...run(sim, 24, I({ up: true, x: 1 }))];
      return { jumps: count(ev, 'jump'), x: a.x };
    };
    const her = go('highwire');
    expect(her.jumps).toBeGreaterThanOrEqual(2);
    expect(her.x).toBeGreaterThan(-STAGE_HALF + 2);
    expect(go('zephyra').jumps).toBe(1);
  });
});

describe('guests', () => {
  const [STRAIT, QUIP, RAZE, KILN] = [8, 9, 10, 11];
  const guests = ROSTER.slice(8), of1 = (n: number) => MOVE_DATA[moveKey(ROSTER[n])];
  const dealt = (ev: DuelEvent[], by: 0 | 1 = 0) => hits(ev, by).reduce((n, h) => n + h.damage, 0);

  it('each has two powers and a Crown Art of their own, named the same everywhere, within the range of the eight', () => {
    const range = (v: (id: FighterId) => number) => { const all = FIGHTERS.map((f) => v(f.id)); return [Math.min(...all), Math.max(...all)]; };
    const [d0, d1] = range((id) => MOVES[id].crownArt.damage), taken = new Set(FIGHTERS.flatMap((f) => MOVE_SLOTS.map((slot) => MOVES[f.id][slot].name)));
    for (const f of guests) {
      const set = MOVES[moveKey(f)];
      for (const slot of MOVE_SLOTS) {
        const m = set[slot], data = MOVE_DATA[moveKey(f)][slot];
        expect(ANIMS, `${f.name} ${slot}`).toContain(m.anim);
        expect(m.name.length).toBeGreaterThan(2);
        for (const v of [m.startup, m.active, m.recovery]) { expect(Number.isInteger(v)).toBe(true); expect(v).toBeGreaterThan(0); }
        if (m.hitTicks) expect(m.hitTicks.length === (data.chain?.slams ?? data.hits).length || !!m.throwStyle || slot === 'finisher', `${f.name} ${slot}`).toBe(true);
      }
      for (const slot of ['special1', 'special2', 'crownArt'] as const) {
        expect(set[slot].name).toBe(f[slot].name);
        expect(set[slot].name).not.toBe(MOVES[f.id][slot].name);
      }
      for (const slot of ['special1', 'special2'] as const) { expect(set[slot].recharge).toBeGreaterThanOrEqual(100); expect(set[slot].recharge).toBeLessThanOrEqual(210); if (!MOVE_DATA[moveKey(f)][slot].feint) { expect(set[slot].damage).toBeGreaterThanOrEqual(48); expect(set[slot].damage).toBeLessThanOrEqual(100); } }
      expect(set.crownArt.damage).toBeGreaterThanOrEqual(d0 - 15); expect(set.crownArt.damage).toBeLessThanOrEqual(d1);
      expect(set.crownArt.damage).toBeLessThanOrEqual(240);
      // The finisher keeps the ticks of the sequence that is drawn for it.
      expect(set.finisher.hitTicks).toEqual(MOVES[f.id].finisher.hitTicks);
    }
    const names = guests.flatMap((f) => MOVE_SLOTS.map((slot) => MOVES[moveKey(f)][slot].name));
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => taken.has(n))).toEqual([]);
  });

  it('Closing Argument, Tough Crowd and Every Facet land whole on a standing rival, near and far as they reach, and are stopped by a guard', () => {
    for (const [n, gaps] of [[STRAIT, [1, 2, 3]], [QUIP, [1.5, 4, 7]], [RAZE, [1, 2, 3.5]]] as const) for (const gap of gaps) for (const at of [0, 8.9]) for (const guard of [false, true]) {
      const sim = bare(fight(n, 'foldwalker')), [a, b] = sim.state.fighters, tag = `${ROSTER[n].name} from ${gap} at ${at}${guard ? ' guarded' : ''}`;
      place(sim, gap);
      if (at) { b.x = at; a.x = at - gap; }
      a.meter = MAX_METER;
      const ev = run(sim, 190, tap({ special: true, down: true }), I({ block: guard }));
      const whole = MOVES[moveKey(ROSTER[n])].crownArt.damage;
      if (guard) { expect(dealt(ev), tag).toBeLessThan(whole * 0.2); expect(b.state, tag).toBe('block'); }
      else { expect(Math.abs(dealt(ev) - whole), tag).toBeLessThan(9); expect(count(ev, 'knockdown'), tag).toBeGreaterThanOrEqual(1); }
      expect(a.state, tag).toBe('idle');
    }
  });

  it('Short Answer: a strike or a shot that lands on the stance is mostly shrugged off and answered; nothing comes of it otherwise', () => {
    const A = of1(STRAIT).special1, w = A.answer!;
    for (const foe of FIGHTERS.keys()) for (const press of [{ light: true }, { heavy: true }, { light: true, down: true }]) {
      const sim = fight(STRAIT, foe), [a, b] = sim.state.fighters, slot = press.light ? (press.down ? 'crouchLight' : 'light') : 'heavy', tag = `${FIGHTERS[foe].id} ${slot}`;
      place(sim, 1.05);
      const S = MOVES[FIGHTERS[foe].id][slot].startup, first = Math.max(0, S - 8), late = Math.max(0, 8 - S);
      const ev = run(sim, 60, (t) => I({ special: t === first }), (t) => I(t === late ? press : {}));
      const his = hits(ev, 1), mine = hits(ev, 0), raw = MOVE_DATA[FIGHTERS[foe].id][slot].hits[0];
      expect(his.length, tag).toBe(1);
      expect([his[0].blocked, his[0].damage], tag).toEqual([true, Math.round(raw * w.take)]);
      expect(mine.length, tag).toBe(1);
      expect([mine[0].blocked, mine[0].damage], tag).toEqual([false, A.hits[0]]);
      expect(a.health, tag).toBe(a.maxHealth - Math.round(raw * w.take));
      expect(['launched', 'wallBounce', 'down', 'getup', 'idle'], tag).toContain(b.state);
    }
    // A shot is taken the same way, but whoever threw it is far off.
    const shot = fight(STRAIT, 'ramjack');
    place(shot, 5);
    const ev = run(shot, 70, (t) => I({ special: t === 20 }), tap({ special: true }));
    expect(hits(ev, 1).map((h) => [h.blocked, h.damage])).toEqual([[true, Math.round(PROJ.blast.dmg * w.take)]]);
    expect(hits(ev, 0)).toEqual([]);
    // Nobody strikes: he gives it up, and never throws the punch.
    const none = fight(STRAIT, 'helia');
    place(none, 1.05);
    const e2 = run(none, w.end + 4, tap({ special: true }));
    expect(hits(e2)).toEqual([]);
    expect(none.state.fighters[0].state).toBe('idle');
    // Too late, and it is just a hit; a throw and a guard break go through it at any time.
    const open = fight(STRAIT, 'helia');
    place(open, 1.05);
    expect(hits(run(open, 40, tap({ special: true }), (t) => I({ light: t === w.to })), 1).map((h) => h.blocked)).toEqual([false]);
    const grabbed = fight(STRAIT, 'helia');
    place(grabbed, 1);
    expect(count(run(grabbed, 30, tap({ special: true }), (t) => I(t === 2 ? { heavy: true, x: -1 } : {})), 'throw')).toBe(1);
    const broken = fight(STRAIT, 'helia');
    place(broken, 1.4);
    const S = MOVES.helia.forwardHeavy.startup;
    const e3 = run(broken, S + 10, (t) => I({ special: t === S - 10 }), (t) => I(t === 0 ? { heavy: true, x: -1 } : {}));
    expect(hits(e3, 1).map((h) => h.blocked)).toEqual([false]);
    // It cannot kill him: a blow on the stance leaves him one point at the least.
    const thin = fight(STRAIT, 'ironroot');
    place(thin, 1.05);
    thin.state.fighters[0].health = 3;
    run(thin, 60, tap({ special: true }), tap({ light: true }));
    expect(thin.state.fighters[0].health).toBeGreaterThan(0);
  });

  it('Rent Day: three to the body, the last folds the rival up long enough for one more', () => {
    const sim = fight(STRAIT, 'foldwalker'), b = sim.state.fighters[1];
    place(sim, 1.6);
    const ev = run(sim, 45, tap({ special: true, x: 1 }));
    expect(hits(ev, 0).length).toBe(3);
    expect([b.state, b.reel]).toEqual(['hit', 'crumple']);
    const more = run(sim, 40, (t) => I({ light: t % 3 === 0 }));
    expect(hits(more, 0)[0]?.blocked).toBe(false);
    expect(sim.state.fighters[0].combo).toBeGreaterThanOrEqual(4);
  });

  it('Callback goes out, turns round, cuts again on the way back and is caught', () => {
    const sim = fight(QUIP, 'foldwalker'), a = sim.state.fighters[0];
    place(sim, 3);
    let far = 0, last = 0, turned = false;
    const ev = run(sim, 60, tap({ special: true }));
    expect(hits(ev, 0).map((h) => h.damage)).toEqual([CUTS[0].dmg]);
    for (let t = 0; t < 120 && sim.state.projectiles.length; t++) { ev.push(...run(sim, 1)); for (const p of sim.state.projectiles) { far = Math.max(far, p.x); if (p.vx < 0) turned = true; last = p.x; } }
    expect(hits(ev, 0).length).toBe(2);
    expect(turned).toBe(true);
    // Missed: all the way out and home to the hand, and no second one until it is.
    const miss = fight(QUIP, 'foldwalker'), m = miss.state.fighters[0];
    place(miss, 10.5);
    run(miss, 12, tap({ special: true }));
    let n = 0; far = -99;
    while (miss.state.projectiles.length && n++ < 200) { far = Math.max(far, miss.state.projectiles[0].x); last = miss.state.projectiles[0].x; run(miss, 1); }
    expect(far - m.x).toBeGreaterThan(5); expect(far - m.x).toBeLessThan(7);
    expect(Math.abs(last - m.x)).toBeLessThan(0.5);
    expect(n).toBeGreaterThan(70); expect(n).toBeLessThan(110);
    expect(a.health).toBe(a.maxHealth);
    // The edge of the stage turns it round too; from the air it is thrown down and stays down.
    const edge = fight(QUIP, 'foldwalker');
    edge.state.fighters[0].x = 7; edge.state.fighters[1].x = 1;
    edge.state.fighters[0].facing = 1; edge.state.fighters[1].x = 8.9;
    edge.state.fighters[1].y = 3; Object.assign(edge.state.fighters[1], { state: 'jump', vy: 6 });
    let out = 0; run(edge, 11, tap({ special: true }));
    for (let t = 0; t < 100 && edge.state.projectiles.length; t++) { out = Math.max(out, edge.state.projectiles[0].x); run(edge, 1); }
    expect(out).toBeLessThanOrEqual(STAGE_HALF + 0.5);
    const air = fight(QUIP, 'foldwalker');
    place(air, 8);
    run(air, 14, I({ up: true }));
    const e2 = run(air, 90, tap({ special: true }));
    expect(count(e2, 'impact')).toBe(1);
  });

  it('Made You Look: no knife, no hit; anything cuts it short at once, or the bow pays a little meter', () => {
    const F = of1(QUIP).special2.feint!, m = MOVES.quip.special2;
    expect(m.anim).toBe(MOVES.quip.special1.anim); // it has to look like the real one
    const sim = fight(QUIP, 'helia'), a = sim.state.fighters[0];
    place(sim, 4);
    const ev = run(sim, m.startup + m.active + m.recovery + 2, tap({ special: true, x: 1 }));
    expect([count(ev, 'projectile'), hits(ev).length]).toEqual([0, 0]);
    expect(a.meter).toBeCloseTo(F.meter, 0);
    expect(a.state).toBe('idle');
    for (const [press, state, move] of [[{ light: true }, 'attack', 'light'], [{ special: true }, 'attack', 'special1'], [{ up: true }, 'jump', null]] as const) {
      const cut = fight(QUIP, 'helia'), f = cut.state.fighters[0];
      place(cut, 2);
      run(cut, F.from + 4, tap({ special: true, x: 1 }), NO_INPUT);
      run(cut, 1, I(press));
      expect([f.state, f.move], JSON.stringify(press)).toEqual([state, move]);
      expect(f.meter).toBe(0);
    }
  });

  it('Icebreaker rakes twice and lifts the rival; Through the Seam comes out behind them, or stops short of the wall', () => {
    const sim = fight(RAZE, 'foldwalker'), b = sim.state.fighters[1];
    place(sim, 1.3);
    const ev = run(sim, 40, tap({ special: true }));
    expect(hits(ev, 0).length).toBe(2);
    expect(b.y).toBeGreaterThan(0.5);
    for (const foe of [1, 0]) for (const gap of [1, 2, 3.2]) for (const guard of [false, true]) {
      const s = fight(RAZE, foe), [x, y] = s.state.fighters, tag = `${FIGHTERS[foe].id} ${gap} ${guard}`;
      place(s, gap);
      const e = run(s, 70, tap({ special: true, x: 1 }), I({ block: guard }));
      expect(hits(e, 0).map((h) => h.blocked), tag).toEqual([guard]);
      expect(x.x, tag).toBeGreaterThan(y.x);
      expect([x.facing, y.facing], tag).toEqual([-1, 1]);
    }
    const wall = fight(RAZE, 'foldwalker'), [x, y] = wall.state.fighters;
    y.x = STAGE_HALF; x.x = STAGE_HALF - 2.5;
    expect(hits(run(wall, 70, tap({ special: true, x: 1 })), 0).length).toBe(1);
    expect(x.x).toBeLessThan(y.x);
    // Out of range it is a run that hits nobody; and a shot passes him by.
    const far = fight(RAZE, 'ramjack');
    place(far, 7);
    const e2 = run(far, 60, (t) => I(t === 18 ? { special: true, x: 1 } : {}), tap({ special: true }));
    expect(hits(e2, 1)).toEqual([]);
  });

  it('Hearthquake runs along the floor: over a jump, under a standing guard, not a crouching one', () => {
    const go = (gap: number, his: (t: number) => FighterInput) => { const sim = fight(KILN, 'foldwalker'); place(sim, gap); return { ev: run(sim, 60, tap({ special: true }), his), b: sim.state.fighters[1] }; };
    for (const gap of [1.8, 3, 5, 6.5]) {
      const hit = go(gap, () => NO_INPUT);
      expect(hits(hit.ev, 0).map((h) => h.damage), `${gap}`).toEqual([CUTS[1].dmg]);
      expect(hits(go(gap, () => I({ block: true })).ev, 0).map((h) => h.blocked), `${gap}`).toEqual([false]);
      expect(hits(go(gap, () => I({ block: true, down: true })).ev, 0).map((h) => h.blocked), `${gap}`).toEqual([true]);
    }
    expect(hits(go(3, (t) => I({ up: t > 10 && t < 14 })).ev, 0)).toEqual([]);
  });

  it('Load Bearer goes on through two hits', () => {
    const sim = fight(KILN, 'zephyra'), [a, b] = sim.state.fighters;
    place(sim, 1.2);
    const ev = run(sim, 60, tap({ special: true, x: 1 }), (t) => I({ light: t === 1 || t === 14 }));
    expect(hits(ev, 1).length).toBe(2);
    expect(hits(ev, 0).length).toBeGreaterThanOrEqual(1);
    expect(a.health).toBeLessThan(a.maxHealth);
    expect(b.health).toBeLessThanOrEqual(b.maxHealth - 80);
  });

  it('Fired Again: the chain takes a rival behind a guard as well as one without, and each slam is harder than the last', () => {
    const C = of1(KILN).crownArt, c = C.chain!, S = C.def.startup;
    const go = (o: { gap?: number; at?: number; health?: number; foe?: number; before?: number }, his: (t: number) => FighterInput = () => NO_INPUT) => {
      const sim = fight(KILN, o.foe ?? 3), [k, r] = sim.state.fighters;
      place(sim, o.gap ?? 1.6);
      if (o.at) { r.x = o.at; k.x = o.at - Math.sign(o.at) * (o.gap ?? 1.6); k.facing = Math.sign(o.at) as 1 | -1; r.facing = -k.facing as 1 | -1; }
      k.meter = MAX_METER; k.health = k.maxHealth * (o.health ?? 1);
      const ev: DuelEvent[] = [], heights: number[] = [], sides = new Set<number>();
      let most = 0;
      for (let t = 0; t < 300; t++) {
        const x = r.x, e = sim.step([I({ special: t === 0, down: t === 0 }), his(t)]);
        ev.push(...e);
        if (r.state === 'thrown') { if (r.stateTicks > 8) most = Math.max(most, Math.abs(r.x - x)); if (hits(e, 0).length) { heights.push(r.y); sides.add(Math.sign(r.x - k.x)); } }
        expect(Math.abs(r.x)).toBeLessThanOrEqual(STAGE_HALF); expect(Math.abs(k.x)).toBeLessThanOrEqual(STAGE_HALF);
      }
      return { sim, ev, k, r, heights, sides, most, dmg: hits(ev, 0).map((h) => h.damage) };
    };
    const rising = (d: number[]) => d.every((v, i) => !i || v > d[i - 1]);
    for (const his of [() => NO_INPUT, () => I({ block: true }), () => I({ block: true, down: true })]) for (const o of [{ gap: 1 }, { gap: 1.6 }, { gap: 2.4 }, { at: 8.9 }, { at: -8.9 }, { foe: 0 }, { foe: 1 }]) {
      const q = go(o, his), tag = JSON.stringify(o);
      expect(q.dmg, tag).toEqual(c.slams.filter((x) => !x.extra).map((x) => x.dmg));
      expect(q.dmg.length, tag).toBe(4);
      expect(rising(q.dmg), tag).toBe(true);
      expect(q.dmg.reduce((n, v) => n + v, 0), tag).toBe(C.def.damage);
      expect(count(q.ev, 'throw'), tag).toBe(1);
      expect(count(q.ev, 'groundBounce'), tag).toBe(4);
      for (const y of q.heights) expect(y, tag).toBe(0); // on the floor each time
      expect([...q.sides].sort(), tag).toEqual([-1, 1]); // in front of him and behind
      expect(q.most, tag).toBeLessThan(0.6); // swung, never jumped from place to place
      expect(q.r.health, tag).toBe(q.r.maxHealth - C.def.damage);
      expect([q.k.state, q.k.meter], tag).toEqual(['idle', 0]);
    }
    // Under a third of his health: one more, still rising, still no more than any Crown Art may do.
    const low = go({ health: 0.3 }), most = Math.max(...FIGHTERS.map((f) => MOVES[f.id].crownArt.damage));
    expect(low.dmg).toEqual(c.slams.map((x) => x.low));
    expect(low.dmg.length).toBe(5);
    expect(rising(low.dmg)).toBe(true);
    const all = low.dmg.reduce((n, v) => n + v, 0);
    expect(all).toBeGreaterThan(C.def.damage); expect(all).toBeLessThanOrEqual(240); expect(all - most).toBeLessThan(10);
    expect(go({ health: 0.4 }).dmg.length).toBe(4);
    // A jump, a dodge or two steps back, and he stands there open for longer than most strikes take.
    for (const his of [(t: number) => I({ up: t > 24 && t < 40 }), (t: number) => I({ down: t === 33 || t === 36 })]) {
      const q = go({}, his);
      expect([count(q.ev, 'throw'), q.dmg.length]).toEqual([0, 0]);
      expect(q.r.health).toBe(q.r.maxHealth);
    }
    expect(go({ gap: 4.2 }).dmg).toEqual([]);
    const miss = fight(KILN, 'helia');
    place(miss, 5);
    miss.state.fighters[0].meter = MAX_METER;
    run(miss, 24 + S + c.whiff - 2, tap({ special: true, down: true }));
    expect(miss.state.fighters[0].move).toBe('crownArt');
    run(miss, 4);
    expect(miss.state.fighters[0].state).toBe('idle');
    // Heavy does not break it (it is no ordinary throw), and nobody is finished before the last of it.
    expect(count(go({}, (t) => I({ heavy: t % 2 === 0 && t > 44 })).ev, 'throwEscape')).toBe(0);
    const thin = fight(KILN, 'foldwalker'), [k, r] = thin.state.fighters;
    place(thin, 1.6);
    k.meter = MAX_METER; r.health = 20;
    const ev = run(thin, 200, tap({ special: true, down: true }));
    expect(hits(ev, 0).length).toBe(4);
    expect(count(ev, 'ko')).toBe(1);
    // Out of a string that hit, it holds them as they reel, for a little less.
    const after = fight(KILN, 'foldwalker'), [p, v] = after.state.fighters;
    place(after, 1.2);
    p.meter = MAX_METER;
    const e2 = run(after, 260, (t) => I(t === 0 ? { heavy: true } : t === 24 ? { special: true, down: true } : {}));
    expect(swings(e2)).toEqual(['heavy', 'crownArt']);
    expect(hits(e2, 0).length).toBe(5);
    expect(v.health).toBeLessThan(v.maxHealth - 200);
  });

  it('save and load are exact from any tick of every one of their powers, struck or not', () => {
    for (let n = 8; n < 12; n++) for (const press of [{ special: true }, { special: true, x: 1 as const }, { special: true, down: true }]) for (const gap of [1.1, 3]) {
      const long = n === KILN && press.down ? 230 : 140;
      const make = () => { const sim = fight(n, 'ramjack'); place(sim, gap); sim.state.fighters[0].meter = MAX_METER; if (long > 140) sim.state.fighters[0].health *= 0.3; return sim; };
      const mine = tap(press), his = (t: number) => I({ light: t === 2 || t === 40, special: t === 25 });
      const ref = make(), snaps: Uint8Array[] = [], events: DuelEvent[][] = [];
      for (let t = 0; t < long; t++) { snaps.push(ref.save()); events.push(ref.step([mine(t), his(t)])); }
      const end = Array.from(ref.save());
      for (let t = 1; t < long; t += 6) {
        const other = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 77 });
        other.load(snaps[t]);
        expect(Array.from(other.save())).toEqual(Array.from(snaps[t]));
        for (let k = t; k < long; k++) expect(other.step([mine(k), his(k)])).toEqual(events[k]);
        expect(Array.from(other.save())).toEqual(end);
      }
    }
  }, 30000);
});

describe('guests in the computer\'s hands', () => {
  it('uses all of their powers, lands them, and wins its share', () => {
    for (let n = 8; n < 12; n++) {
      const used: Record<string, number> = {}, landed: Record<string, number> = {};
      let won = 0, played = 0;
      for (let foe = 0; foe < ROSTER.length; foe++) for (let k = 0; foe !== n && k < 12; k++) {
        const side = (k % 2) as 0 | 1, seed = 500 + k * 77 + n * 13 + foe;
        let slot = '';
        const r = playMatch(side ? [foe, n] : [n, foe], [computer(0.6, seed * 3 + 1), computer(0.6, seed * 5 + 2)], {
          seed, stage: k, watch: (_, ev) => { for (const e of ev) { if (e.type === 'swing' && e.by === side) slot = e.slot; if (e.type === 'hit' && e.by === side && !e.blocked) landed[slot] = (landed[slot] ?? 0) + 1; } },
        });
        expect(r.winner).not.toBe(-1);
        for (const s in r.moves[side]) used[s] = (used[s] ?? 0) + r.moves[side][s];
        played++;
        if (r.winner === side) won++;
      }
      const name = ROSTER[n].name;
      // Between 30 and 70 of a hundred. (Kiln, with a tenth more health than the others, wins about 53 of a hundred over 264 matches.)
      expect(won / played, name).toBeGreaterThanOrEqual(0.3);
      expect(won / played, name).toBeLessThanOrEqual(0.7);
      for (const slot of ['special1', 'special2', 'crownArt'] as const) {
        expect(used[slot] / played, `${name} ${slot}`).toBeGreaterThan(1);
        if (!MOVE_DATA[moveKey(ROSTER[n])][slot].feint) expect(landed[slot] / played, `${name} ${slot}`).toBeGreaterThan(0.3);
      }
    }
  }, 120000);
});

describe('weight', () => {
  it('a wall bounce opens the rival to one more hit and happens once per combo', () => {
    const sim = fight('ironroot', 'zephyra');
    const [a, b] = sim.state.fighters;
    a.x = 6.9; b.x = 8.3;
    const ev: DuelEvent[] = [];
    let bounced = false;
    for (let t = 0; t < 50 && !bounced; t++) { ev.push(...sim.step([tap({ heavy: true })(t), NO_INPUT])); bounced = b.state === 'wallBounce'; }
    expect(bounced).toBe(true);
    expect(b.vx).toBeLessThan(0);
    expect(b.vy).toBeGreaterThan(0);
    // Another heavy while they are in the air: it connects, but the wall does not bounce them again.
    a.x = b.x - 1; a.state = 'idle'; a.move = null;
    const e2 = run(sim, 60, tap({ heavy: true }));
    expect(hits(e2, 0).length).toBe(1);
    expect(count(ev.concat(e2), 'wallBounce')).toBe(1);
    expect(count(e2, 'knockdown')).toBe(1);
    // A new combo may bounce again.
    run(sim, 120);
    a.x = 6.9; b.x = 8.3;
    expect(count(run(sim, 40, tap({ heavy: true })), 'wallBounce')).toBe(1);
  });

  it('an overhead slams an airborne rival into the floor, and they bounce once', () => {
    const sim = fight('ironroot', 'zephyra');
    const slam = () => {
      place(sim, 1);
      airborne(sim, 0, 1.6);
      Object.assign(sim.state.fighters[1], { state: 'launched', y: 1.4, vy: 1, vx: 0 });
      return run(sim, 30, tap({ heavy: true }));
    };
    const ev = slam();
    expect(hits(ev, 0).length).toBe(1);
    expect(count(ev, 'groundBounce')).toBe(1);
    expect(sim.state.fighters[1].y).toBeGreaterThan(0);
    const e2 = slam();
    expect(hits(e2, 0).length).toBe(1);
    expect(count(e2, 'groundBounce')).toBe(0);
    expect(count(e2, 'knockdown')).toBe(1);
  });

  it('heavy bodies are launched lower and land sooner than light ones; crown hits freeze longest', () => {
    const launch = (id: FighterId) => {
      const sim = fight('zephyra', id);
      place(sim, 0.95);
      let top = 0, air = 0;
      for (let t = 0; t < 90; t++) {
        const frozen = sim.state.hitstop > 0;
        sim.step([tap({ heavy: true, down: true })(t), NO_INPUT]);
        const f = sim.state.fighters[1];
        top = Math.max(top, f.y);
        if (f.y > 0 && !frozen) air++;
      }
      return { top, air };
    };
    const light = launch('zephyra'), heavy = launch('ironroot');
    expect(light.top).toBeGreaterThan(heavy.top * 1.2);
    expect(light.air).toBeGreaterThan(heavy.air);
    for (const f of FIGHTERS) {
      const set = MOVE_DATA[f.id];
      expect(set.heavy.stop).toBeGreaterThan(set.light.stop);
    }
    const freeze = (press: Partial<FighterInput>) => {
      const sim = fight('foldwalker', 'helia');
      place(sim, 1.4);
      sim.state.fighters[0].meter = MAX_METER;
      let most = 0;
      for (let t = 0; t < 200; t++) { const e = sim.step([tap(press)(t), NO_INPUT]); if (hits(e, 0).length) most = Math.max(most, sim.state.hitstop); }
      return most;
    };
    expect(freeze({ special: true, down: true })).toBeGreaterThan(freeze({ heavy: true }) * 1.8);
  });

  it('a dash covers real ground', () => {
    for (const f of FIGHTERS) {
      const sim = fight(f.id, 'helia');
      place(sim, 8);
      const x = sim.state.fighters[0].x;
      run(sim, 20, (t) => I(t === 0 || t === 2 ? { x: 1 } : {}));
      expect(sim.state.fighters[0].x - x, f.id).toBeGreaterThan(1.6);
    }
  });
});

describe('projectiles against each other', () => {
  it('equal shots cancel; a beam burns through a shot; nothing small stops a boulder', () => {
    const sim = fight('ramjack', 'tessel');
    place(sim, 7);
    let ev = run(sim, 200, tap({ special: true }), tap({ special: true, x: -1 }));
    expect(ev.filter((e) => e.type === 'projectile').length).toBe(2);
    expect(hits(ev).length).toBe(0);
    expect(sim.state.projectiles.length).toBe(0);

    const s2 = fight('helia', 'tessel');
    place(s2, 7);
    ev = run(s2, 120, tap({ special: true }), tap({ special: true, x: -1 }));
    expect(hits(ev, 1).length).toBe(0);
    expect(hits(ev, 0).length).toBeGreaterThan(0);

    const s3 = fight('ironroot', 'tessel');
    place(s3, 5);
    ev = run(s3, 120, tap({ special: true }), tap({ special: true, x: -1 }));
    expect(impacts(ev, 'boulder').length).toBe(1);
  });
});

describe('snapshots of every power', () => {
  it('continue bit-identically from any tick, with every projectile and state in flight', () => {
    const cases: [FighterId, Partial<FighterInput>, number][] = [
      ['ironroot', { special: true }, 5], ['ironroot', { special: true, down: true }, 5], ['ironroot', { special: true, x: 1 }, 2],
      ['zephyra', { special: true }, 5], ['zephyra', { special: true, down: true }, 2.5], ['zephyra', { special: true, x: 1 }, 4],
      ['helia', { special: true }, 5], ['helia', { special: true, down: true }, 5], ['helia', { special: true, x: 1 }, 1], ['helia', { up: true }, 5],
      ['foldwalker', { special: true, down: true }, 3], ['foldwalker', { special: true, x: 1 }, 3],
      ['tessel', { special: true }, 5], ['tessel', { special: true, down: true }, 6], ['tessel', { special: true, x: 1 }, 5],
      ['ramjack', { special: true }, 6], ['ramjack', { special: true, down: true }, 6], ['ramjack', { special: true, x: 1 }, 1.3],
      ['thunderhead', { special: true }, 5], ['thunderhead', { special: true, down: true }, 5], ['thunderhead', { special: true, x: 1 }, 3.5],
      ['highwire', { special: true }, 4.5], ['highwire', { special: true, down: true }, 5], ['highwire', { special: true, x: 1 }, 2.5],
    ];
    const kindsSeen = new Set<string>(), statesSeen = new Set<string>();
    const make = (id: FighterId, gap: number) => {
      const sim = fight(id, 'zephyra');
      place(sim, gap);
      // Next to the wall, so the big hits bounce.
      for (const f of sim.state.fighters) f.x += 8.6 - gap / 2;
      sim.state.fighters[0].meter = MAX_METER;
      return sim;
    };
    for (const [id, press, gap] of cases) {
      const input = press.up ? () => I({ up: true }) : tap(press);
      const ref = make(id, gap);
      const snaps: Uint8Array[] = [];
      const events: DuelEvent[][] = [];
      for (let t = 0; t < 170; t++) {
        snaps.push(ref.save());
        events.push(ref.step([input(t), NO_INPUT]));
        for (const p of ref.state.projectiles) kindsSeen.add(p.kind);
        for (const f of ref.state.fighters) statesSeen.add(f.state);
      }
      const end = Array.from(ref.save());
      for (let t = 1; t < 170; t += 7) {
        const other = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 77 });
        other.load(snaps[t]);
        expect(Array.from(other.save())).toEqual(Array.from(snaps[t]));
        for (let k = t; k < 170; k++) expect(other.step([input(k), NO_INPUT])).toEqual(events[k]);
        expect(Array.from(other.save())).toEqual(end);
      }
    }
    expect([...kindsSeen].sort()).toEqual(['beam', 'blast', 'bolt', 'boulder', 'hive', 'hook', 'knife', 'rocket', 'spike', 'storm', 'swarm', 'tether']);
    for (const st of ['hover', 'pulled', 'wallBounce', 'launched', 'down']) expect(statesSeen).toContain(st);
  }, 30000);
});

type Priv = FighterState & { stun: number; juggle: number; taken: number };
const priv = (sim: DuelSim, i: 0 | 1) => sim.state.fighters[i] as Priv;
const parries = (ev: DuelEvent[]) => ev.filter((e): e is Extract<DuelEvent, { type: 'parry' }> => e.type === 'parry');
const swings = (ev: DuelEvent[], by: 0 | 1 = 0) => ev.filter((e): e is Extract<DuelEvent, { type: 'swing' }> => e.type === 'swing' && e.by === by).map((e) => e.slot);

/**
 * Tap a route of buttons, each as soon as the one before has landed:
 * L, H, 1 = Special, 2 = toward + Special, F = toward + Light, U = down +
 * Heavy, J = jump after them; steps in between if they are out of reach. Stops when the
 * rival recovers. Returns the damage and what came out.
 */
function combo(sim: DuelSim, route: string) {
  const [a, b] = sim.state.fighters;
  const ev: DuelEvent[] = [];
  let k = 0, dealt = 0, dropped = false;
  for (let t = 0; t < 400; t++) {
    const want = route[k] ?? '';
    const c = want === 'J' || t % 2 === 0 ? want : '';
    const dir = (b.x > a.x ? 1 : -1) as 1 | -1;
    const was = priv(sim, 1).taken;
    const e = sim.step([I({ light: c === 'L' || c === 'F', heavy: c === 'H' || c === 'U', special: c === '1' || c === '2', up: c === 'J', down: c === 'U',
      x: c === '2' || c === 'F' || (!c && want && was && a.state !== 'attack' && a.y <= 0 && Math.abs(b.x - a.x) > 1.05) ? dir : 0 }), NO_INPUT]);
    if (swings(e).length || (c === 'J' && e.some((x) => x.type === 'jump' && x.who === 0))) k++;
    ev.push(...e);
    if (priv(sim, 1).taken < was) { dropped = k < route.length; break; }
    for (const h of hits(e, 0)) dealt += h.damage;
  }
  return { ev, dealt, dropped, slots: swings(ev) };
}

describe('strings', () => {
  it('light, light, light and heavy, heavy come out for every hero, on hit and on block, from relaxed or mashed presses', () => {
    for (const f of FIGHTERS) for (const guard of [false, true]) for (const every of guard ? [2, 5, 9] : [2, 5, 9, 14, 18]) {
      const go = (press: Partial<FighterInput>) => {
        const sim = fight(f.id, 'helia');
        place(sim, 0.95);
        const g = I({ block: guard });
        run(sim, 10, NO_INPUT, g);
        return run(sim, 90, (t) => I(t % every === 0 ? press : {}), g);
      };
      const l = go({ light: true }), h = go({ heavy: true });
      expect(swings(l).slice(0, 3), `${f.id} every ${every}`).toEqual(['light', 'light2', 'light3']);
      expect(swings(h).slice(0, 2), `${f.id} every ${every}`).toEqual(['heavy', 'heavy2']);
      expect(hits(l, 0)[0].blocked).toBe(guard);
      expect(hits(l, 0).length).toBeGreaterThanOrEqual(guard ? 2 : 3);
    }
  });

  it('routes: light and light2 into heavy, heavies into a special, any hit into a Crown Art', () => {
    const route = (r: string) => { const sim = fight('ironroot', 'helia'); place(sim, 0.95); return combo(sim, r); };
    expect(route('LHH2').slots).toEqual(['light', 'heavy', 'heavy2', 'special2']);
    expect(route('LLHH2').slots).toEqual(['light', 'light2', 'heavy', 'heavy2', 'special2']);
    expect(route('LLH2').slots).toEqual(['light', 'light2', 'heavy', 'special2']);
    expect(route('FL').slots).toEqual(['forwardLight', 'light2']);
    for (const f of FIGHTERS) for (const r of ['L', 'LL', 'LLL', 'H', 'HH']) {
      const sim = fight(f.id, 'helia');
      place(sim, 0.95);
      const last = { L: 'light', LL: 'light2', LLL: 'light3', H: 'heavy', HH: 'heavy2' }[r];
      sim.state.fighters[0].meter = MAX_METER;
      let k = 0, crown = false;
      for (let t = 0; t < 120 && !crown; t++) {
        const a = sim.state.fighters[0];
        const now = a.move === last && k >= r.length;
        const c = now ? '' : r[k] ?? '';
        const e = sim.step([I(t % 2 ? {} : now ? { special: true, down: true } : { light: c === 'L', heavy: c === 'H' }), NO_INPUT]);
        if (swings(e).length) k++;
        crown = e.some((x) => x.type === 'crownArt');
      }
      expect(crown, `${f.id} ${r}`).toBe(true);
      expect(['hit', 'launched', 'wallBounce'], `${f.id} ${r}`).toContain(sim.state.fighters[1].state);
    }
  });

  it('a press is kept for about twelve ticks; a whiffed string goes on only late in the recovery', () => {
    const m = MOVES.helia.light, end = m.startup + m.active + m.recovery;
    const whiff = (at: number) => {
      const sim = fight('helia', 'ironroot');
      place(sim, 6);
      const ev: string[] = [];
      let when = -1;
      for (let t = 0; t < 40; t++) { const s = swings(sim.step([I(t === 0 || t === at ? { light: true } : {}), NO_INPUT])); if (s.length && t) when = t; ev.push(...s); }
      return { ev, when };
    };
    expect(whiff(end - 3).ev).toEqual(['light', 'light2']);
    const early = whiff(5);
    expect(early.ev).toEqual(['light', 'light2']);
    expect(early.when).toBeGreaterThanOrEqual(m.startup + m.active + m.recovery * 0.4);
    expect(whiff(end + 4).ev).toEqual(['light', 'light']); // too late: a new string
  });

  it('every ender does something: the third light and the second heavy per hero', () => {
    const after = (id: FighterId, route: string, atWall = false) => {
      const sim = fight(id, 'helia');
      place(sim, 0.95);
      if (atWall) for (const f of sim.state.fighters) f.x += 6;
      const side = Math.sign(sim.state.fighters[1].x - sim.state.fighters[0].x);
      let k = 0, peak = 0, crumple = 0;
      const ev: DuelEvent[] = [];
      for (let t = 0; t < 170; t++) {
        const e = sim.step([I(t % 2 === 0 && k < route.length ? { light: route[k] === 'L', heavy: route[k] === 'H' } : {}), NO_INPUT]);
        if (swings(e).length) k++;
        ev.push(...e);
        const b = sim.state.fighters[1];
        peak = Math.max(peak, b.y);
        if (b.reel === 'crumple' && !sim.state.hitstop) crumple++;
      }
      const [a, b] = sim.state.fighters;
      return { ev, peak, crumple, down: count(ev, 'knockdown'), wall: count(ev, 'wallBounce'), floor: count(ev, 'groundBounce'), crossed: Math.sign(b.x - a.x) !== side };
    };
    const iron = after('ironroot', 'LLL');
    expect(iron.crumple).toBeGreaterThan(35);
    expect(iron.down).toBe(0);
    expect(after('ironroot', 'HH').floor).toBe(1);
    expect(after('zephyra', 'LLL').peak).toBeGreaterThan(1.5);
    expect(after('zephyra', 'HH').down).toBe(1);
    expect(after('helia', 'LLL').peak).toBeGreaterThan(1.5);
    expect(after('helia', 'HH', true).wall).toBe(1);
    expect(after('foldwalker', 'LLL').down).toBe(1);
    expect(after('foldwalker', 'HH').floor).toBe(1);
    expect(after('tessel', 'LLL').down).toBe(1);
    const flip = after('tessel', 'HH');
    expect(flip.crossed).toBe(true);
    expect(flip.peak).toBeGreaterThan(1.2);
    expect(after('ramjack', 'LLL').peak).toBeGreaterThan(1.5);
    expect(after('ramjack', 'HH', true).wall).toBe(1);
    expect(after('thunderhead', 'LLL').down).toBe(1);
    expect(after('thunderhead', 'HH').peak).toBeGreaterThan(1.8);
    expect(after('highwire', 'LLL').down).toBe(1);
    expect(after('highwire', 'HH').peak).toBeGreaterThan(1.5);
  });

  it("each hero's good combo without meter takes 18-30% of a bar, and long ones pay less and less", () => {
    const full: Record<FighterId, string> = { ironroot: 'LHH2H', zephyra: 'LH2H', helia: 'LU2', foldwalker: 'LLHH1', tessel: 'LHHJLHH', ramjack: 'LUJH2', thunderhead: 'LHH2H', highwire: 'LH1LHH' };
    for (const f of FIGHTERS) {
      const sim = fight(f.id, 'helia');
      place(sim, 1);
      const c = combo(sim, full[f.id]);
      expect(c.dropped, f.id).toBe(false);
      expect(c.slots.length, f.id).toBe(full[f.id].replace('J', '').length);
      expect(c.dealt / 1000, f.id).toBeGreaterThanOrEqual(0.18);
      expect(c.dealt / 1000, f.id).toBeLessThanOrEqual(0.3);
    }
    const sim = fight('ironroot', 'helia');
    const at = (taken: number) => { const b = priv(sim, 1); place(sim, 1); b.health = b.maxHealth; Object.assign(b, { state: 'hit', stun: 30, taken }); const [h] = hits(run(sim, 8, tap({ light: true })), 0); run(sim, 60); return h.damage; };
    const d = [0, 1, 2, 4, 6, 9].map(at);
    for (let k = 1; k < d.length; k++) expect(d[k]).toBeLessThan(d[k - 1]);
    expect(d[1]).toBeGreaterThanOrEqual(d[0] * 0.85);
    expect(d[5]).toBeLessThan(d[0] * 0.25);
  });
});

describe('command strikes', () => {
  it('toward + Light steps in, a dash turns either button into the dash attack', () => {
    for (const f of FIGHTERS) {
      const sim = fight(f.id, 'helia');
      place(sim, MOVES[f.id].forwardLight.reach + 0.6);
      const x = sim.state.fighters[0].x;
      const ev = run(sim, 25, tap({ light: true, x: 1 }));
      expect(swings(ev)).toEqual(['forwardLight']);
      expect(hits(ev, 0).length, f.id).toBe(1);
      expect(sim.state.fighters[0].x - x).toBeGreaterThan(0.3);
      for (const b of ['light', 'heavy'] as const) {
        const s2 = fight(f.id, 'helia');
        place(s2, 2.8);
        const e2 = run(s2, 40, (t) => I(t === 0 || t === 2 ? { x: 1 } : t === 7 ? { [b]: true } : {}));
        expect(swings(e2)).toEqual(['dashAttack']);
        expect(hits(e2, 0).length, `${f.id} ${b}`).toBe(1);
      }
    }
  });

  it('forwardHeavy staggers a guard, standing or crouching; a jab beats it; an open rival just takes a hit', () => {
    for (const f of FIGHTERS) for (const down of [false, true]) {
      const sim = fight(f.id, 'helia');
      place(sim, 1.4);
      const b = priv(sim, 1);
      const ev = run(sim, MOVES[f.id].forwardHeavy.startup + 6, tap({ heavy: true, x: 1 }), I({ block: true, down }));
      expect(swings(ev)).toEqual(['forwardHeavy']);
      expect(count(ev, 'guardBreak'), f.id).toBe(1);
      expect(b.state).toBe('stagger');
      expect(b.maxHealth - b.health).toBeGreaterThan(0);
      expect(b.maxHealth - b.health).toBeLessThan(35);
      let n = 0;
      while (b.state === 'stagger') { if (!sim.state.hitstop) n++; sim.step([NO_INPUT, NO_INPUT]); }
      expect(n).toBeGreaterThanOrEqual(29);
      expect(n).toBeLessThanOrEqual(31);
      expect(b.reel).toBe('none');
    }
    const open = fight('ironroot', 'helia');
    place(open, 1.4);
    const e1 = run(open, 40, tap({ heavy: true, x: 1 }));
    expect(count(e1, 'guardBreak')).toBe(0);
    expect(open.state.fighters[1].state).not.toBe('stagger');
    const jab = fight('ironroot', 'helia');
    place(jab, 1.35);
    const e2 = run(jab, 40, tap({ heavy: true, x: 1 }), (t) => I(t === 10 ? { light: true } : {}));
    expect(hits(e2, 1).length).toBe(1);
    expect(hits(e2, 0).length).toBe(0);
  });

  it('a hit on a rival who is winding up is a counter hit: 20% more damage, longer stun', () => {
    const stun = (counter: boolean) => {
      const sim = fight('helia', 'ironroot');
      place(sim, 1);
      const ev = run(sim, 6, tap({ light: true }), counter ? tap({ heavy: true }) : NO_INPUT);
      const [h] = hits(ev, 0);
      expect(h.counter).toBe(counter ? true : undefined);
      return { dmg: h.damage, stun: priv(sim, 1).stun };
    };
    const plain = stun(false), counter = stun(true);
    expect(counter.dmg).toBe(Math.round(plain.dmg * 1.2));
    expect(counter.stun).toBeGreaterThanOrEqual(plain.stun + 6);
  });
});

describe('throws', () => {
  const styles = { ironroot: ['slam', 'suplex'], zephyra: ['spin', 'toss'], helia: ['knees', 'toss'], foldwalker: ['toss', 'spin'], tessel: ['spin', 'shoulder'], ramjack: ['shoulder', 'slam'], thunderhead: ['shoulder', 'toss'], highwire: ['toss', 'suplex'] };
  it('both throws of every hero: held smoothly, let go on releaseTick, full damage, sides swapped by the back throw', () => {
    for (const f of FIGHTERS) for (const back of [false, true]) for (const at of [0, 8.4, -8.4]) {
      const slot = back ? 'backThrow' : 'throw';
      const m = MOVES[f.id][slot];
      const tag = `${f.id} ${slot} at ${at}`;
      expect(m.throwStyle).toBe(styles[f.id][back ? 1 : 0]);
      const sim = bare(fight(f.id, 'helia'));
      place(sim, 1);
      const [a, b] = sim.state.fighters;
      a.x += at; b.x += at;
      const ev: DuelEvent[] = [];
      let held = 0, released = -1, top = 0, px = b.x, py = 0;
      for (let t = 0; t < 160; t++) {
        const frozen = sim.state.hitstop > 0;
        ev.push(...sim.step([tap({ heavy: true, x: back ? -1 : 1 })(t), NO_INPUT]));
        expect(Math.abs(b.x), tag).toBeLessThanOrEqual(STAGE_HALF);
        if (b.state === 'thrown') {
          held++;
          expect(Math.abs(b.x - px), tag).toBeLessThan(0.45); // no teleporting
          expect(Math.abs(b.y - py), tag).toBeLessThan(0.45);
          top = Math.max(top, b.y);
        } else if (held && released < 0) {
          released = a.stateTicks - (frozen ? 0 : 1);
          expect(['launched', 'wallBounce'], tag).toContain(b.state); // right at the wall it bounces at once
          expect(b.reel).not.toBe('none');
          expect(Math.sign(b.x - a.x), tag).toBe(back ? -1 : 1);
        }
        px = b.x; py = b.y;
      }
      expect(swings(ev)).toEqual([slot]);
      expect(count(ev, 'throw')).toBe(1);
      expect(released, tag).toBe(m.releaseTick);
      expect(hits(ev, 0).reduce((n, h) => n + h.damage, 0), tag).toBe(m.damage);
      expect(hits(ev, 0).length).toBe(m.hitTicks?.length ?? 1);
      expect(count(ev, 'knockdown'), tag).toBeGreaterThanOrEqual(1);
      if (m.throwStyle === 'slam' || m.throwStyle === 'suplex') { expect(top).toBeGreaterThan(1.1); expect(count(ev, 'groundBounce')).toBeGreaterThanOrEqual(1); }
    }
  });

  it('Heavy within six ticks of the grab breaks it: nobody hurt, both pushed apart; later is too late', () => {
    const attempt = (late: number) => {
      const sim = fight('ramjack', 'helia');
      place(sim, 1);
      const [a, b] = sim.state.fighters;
      const ev: DuelEvent[] = [];
      let since = -1;
      for (let t = 0; t < 90; t++) {
        // Ticks spent in the grab, not counting the freeze.
        const press = since === late && !sim.state.hitstop;
        ev.push(...sim.step([tap({ heavy: true, x: 1 })(t), I({ heavy: press })]));
        if (b.state === 'thrown') since = b.stateTicks;
        else if (since >= 0) since = 99;
      }
      return { sim, a, b, ev };
    };
    for (const late of [1, 6]) {
      const { a, b, ev } = attempt(late);
      expect(count(ev, 'throw')).toBe(1);
      expect(a.health).toBe(a.maxHealth);
      expect(b.health).toBe(b.maxHealth);
      expect(b.x - a.x).toBeGreaterThan(1.7);
      expect(b.y).toBe(0);
    }
    expect(attempt(7).b.health).toBeLessThan(attempt(7).b.maxHealth);
  });

  it('a grab that misses is over sooner than one that holds', () => {
    const sim = fight('helia', 'zephyra');
    place(sim, 1);
    const ev = run(sim, 45, tap({ heavy: true, x: 1 }), (t) => I(t < 2 ? { up: true, x: 1 } : {}));
    expect(swings(ev)).toEqual(['throw']);
    expect(count(ev, 'throw')).toBe(0);
    expect(sim.state.fighters[0].state).not.toBe('attack');
  });
});

describe('parry', () => {
  /** Rival (fighter 1) presses Block `before` ticks before a strike connects. */
  const attempt = (before: number, press: Partial<FighterInput> = { light: true }, startup = MOVES.ironroot.light.startup) => {
    const sim = fight('ironroot', 'zephyra');
    place(sim, 1);
    const wait = 12;
    const ev = run(sim, wait + startup + 1, (t) => I(t === wait ? press : {}), (t) => I({ block: t >= wait + startup - before }));
    return { sim, ev };
  };
  it('Block in the last six ticks turns a strike aside; earlier is a guard', () => {
    for (const b of [0, 3, 5]) {
      const { sim, ev } = attempt(b);
      const [a, r] = sim.state.fighters;
      expect(parries(ev).map((e) => e.by), `${b} before`).toEqual([1]);
      expect(hits(ev).length).toBe(0);
      expect(r.health).toBe(r.maxHealth);
      expect(r.state).toBe('parry');
      expect(a.state).toBe('stagger');
      expect(a.reel).toBe('head');
      let stagger = 0, parry = 0;
      for (let t = 0; t < 60; t++) { sim.step([NO_INPUT, NO_INPUT]); if (sim.state.hitstop) continue; if (a.state === 'stagger') stagger++; if (r.state === 'parry') parry++; }
      expect(stagger).toBeGreaterThanOrEqual(24);
      expect(stagger).toBeLessThanOrEqual(27);
      expect(parry).toBeLessThanOrEqual(9);
      expect(a.state).toBe('idle');
      expect(a.reel).toBe('none');
    }
    for (const b of [6, 12]) {
      const { ev } = attempt(b);
      expect(parries(ev).length).toBe(0);
      expect(hits(ev, 0)[0].blocked).toBe(true);
    }
    // A low strike and a guard-breaker are turned aside too, and the stagger is punished.
    expect(parries(attempt(3, { light: true, down: true }, MOVES.ironroot.crouchLight.startup).ev).length).toBe(1);
    const sim = fight('ironroot', 'zephyra');
    place(sim, 1.4);
    const S = MOVES.ironroot.forwardHeavy.startup;
    const ev = run(sim, 90, tap({ heavy: true, x: 1 }), (t) => I(t === S - 2 ? { block: true } : t > S + 2 && t < S + 30 && t % 2 ? { heavy: true } : {}));
    expect(parries(ev).length).toBe(1);
    expect(count(ev, 'guardBreak')).toBe(0);
    expect(hits(ev, 1).length).toBeGreaterThanOrEqual(1);
  });

  it('mashing Block does not work: the next window waits until the hands are still', () => {
    const go = (presses: number[]) => {
      const sim = fight('ironroot', 'zephyra');
      place(sim, 1);
      const S = MOVES.ironroot.light.startup, hit = 40;
      return run(sim, hit + 1, (t) => I(t === hit - S ? { light: true } : {}), (t) => I({ block: presses.includes(hit - t) }));
    };
    expect(parries(go([2])).length).toBe(1);
    expect(parries(go([2, 12])).length).toBe(0);
    expect(parries(go([2, 18])).length).toBe(1);
    expect(parries(go(Array.from({ length: 20 }, (_, k) => 2 * k))).length).toBe(0);
  });

  it('turns aside single shots, a tether included, but not beams', () => {
    for (const [id, single] of [['zephyra', true], ['ramjack', true], ['tessel', true], ['helia', false]] as const) {
      const sim = fight(id, 'foldwalker');
      place(sim, 4);
      const probe = fight(id, 'foldwalker');
      place(probe, 4);
      let land = 0;
      while (!hits(probe.step([tap({ special: true })(land), NO_INPUT]), 0).length) land++;
      const ev = run(sim, land + 25, tap({ special: true }), (t) => I({ block: t >= land - 2 }));
      expect(parries(ev).length, id).toBe(single ? 1 : 0);
      expect(sim.state.fighters[0].state, id).not.toBe('stagger');
      if (single) { expect(hits(ev).length).toBe(0); expect(sim.state.projectiles.length).toBe(0); }
      else expect(hits(ev, 0)[0].blocked).toBe(true);
    }
  });

  it('does nothing against a throw or a Crown Art', () => {
    for (const before of [0, 1, 2, 3, 4, 5]) {
      const sim = fight('ramjack', 'helia');
      place(sim, 1);
      const ev = run(sim, 60, tap({ heavy: true, x: 1 }), (t) => I({ block: t >= MOVES.ramjack.throw.startup - before }));
      expect(parries(ev).length).toBe(0);
      expect(count(ev, 'throw')).toBe(1);
      const s2 = fight('foldwalker', 'helia');
      place(s2, 2);
      s2.state.fighters[0].meter = MAX_METER;
      let land = -1;
      const probe = fight('foldwalker', 'helia');
      place(probe, 2);
      probe.state.fighters[0].meter = MAX_METER;
      for (let t = 0; land < 0; t++) if (hits(probe.step([tap({ special: true, down: true })(t), NO_INPUT]), 0).length) land = t;
      const e2 = run(s2, land + 1, tap({ special: true, down: true }), (t) => I({ block: t >= land - before }));
      expect(parries(e2).length).toBe(0);
      expect(hits(e2, 0).length).toBe(1);
    }
  });
});

describe('dodge', () => {
  const dodge = (at: number, x: -1 | 0 | 1 = 0) => (t: number) => I(t === at || t === at + 2 ? { down: true, x } : {});
  it('slips through a strike and past the rival, and only its tail can be hit', () => {
    const sim = fight('zephyra', 'ironroot');
    place(sim, 1);
    const [a, b] = sim.state.fighters;
    const x = a.x;
    // Ironroot's heavy lands on tick 13; the dodge starts on tick 10.
    const ev = run(sim, 45, dodge(8, 1), tap({ heavy: true }));
    expect(count(ev, 'dodge')).toBe(1);
    expect(hits(ev).length).toBe(0);
    expect(a.x).toBeGreaterThan(b.x);
    expect(a.x - x).toBeGreaterThan(1.4);
    expect(a.x - x).toBeLessThan(2.4);

    const free = fight('helia', 'ironroot');
    place(free, 6);
    const f = free.state.fighters[0];
    const x0 = f.x;
    let ticks = 0;
    for (let t = 0; t < 40; t++) { free.step([dodge(0, -1)(t), NO_INPUT]); if (f.state === 'dodge') ticks++; }
    expect(ticks).toBe(22);
    expect(x0 - f.x).toBeCloseTo(1.6, 1);
    const still = fight('helia', 'ironroot');
    run(still, 40, dodge(0));
    expect(still.state.fighters[0].x).toBe(-2.5);
  });

  it('cannot be touched for 14 ticks, then loses to a strike or a throw', () => {
    const S = MOVES.zephyra.light.startup, T = MOVES.zephyra.throw.startup;
    // The dodge starts on tick 2, so tick n of it is tick n + 2.
    const against = (press: Partial<FighterInput>, startup: number, n: number) => {
      const sim = fight('helia', 'zephyra');
      place(sim, 1);
      const at = n + 2 - startup;
      return run(sim, 60, dodge(at < 0 ? -at : 0), (t) => I(t === Math.max(0, at) ? press : {}));
    };
    for (const n of [0, 5, 12]) {
      expect(hits(against({ light: true }, S, n), 1).length, `strike at ${n}`).toBe(0);
      expect(count(against({ heavy: true, x: -1 }, T, n), 'throw'), `throw at ${n}`).toBe(0);
    }
    for (const n of [14, 18, 21]) {
      expect(hits(against({ light: true }, S, n), 1).length, `strike at ${n}`).toBe(1);
      expect(count(against({ heavy: true, x: -1 }, T, n), 'throw'), `throw at ${n}`).toBe(1);
    }
  });
});

describe('reactions', () => {
  it('reel says where the last hit landed and clears on recovery', () => {
    const reel = (id: FighterId, press: Partial<FighterInput>, opts: { gap?: number; counter?: boolean } = {}) => {
      const sim = fight(id, 'helia');
      place(sim, opts.gap ?? 1);
      const b = sim.state.fighters[1];
      expect(b.reel).toBe('none');
      const S = 60;
      for (let t = 0; t < S; t++) {
        const e = sim.step([tap(press)(t), I(opts.counter && t === 0 ? { heavy: true } : {})]);
        if (hits(e, 0).length) {
          const kind = b.reel;
          run(sim, 200);
          expect(b.state).toBe('idle');
          expect(b.reel).toBe('none');
          return kind;
        }
      }
      throw new Error('no hit');
    };
    expect(reel('ironroot', { light: true })).toBe('head');
    expect(reel('ironroot', { light: true, down: true })).toBe('legs');
    expect(reel('ironroot', { heavy: true, down: true })).toBe('lift');
    expect(reel('foldwalker', { light: true })).toBe('body');
    expect(reel('foldwalker', { heavy: true, down: true })).toBe('legs');
    expect(reel('helia', { heavy: true })).toBe('spin');
    expect(reel('tessel', { heavy: true })).toBe('head');
    expect(reel('tessel', { light: true })).toBe('body');
    expect(reel('zephyra', { special: true }, { gap: 4 })).toBe('body');
    // A light backfist only turns the head, unless it is a counter hit.
    for (const counter of [false, true]) {
      const sim = fight('tessel', 'ironroot');
      place(sim, 1);
      Object.assign(sim.state.fighters[0], { state: 'attack', move: 'light2', stateTicks: 0, hitMask: 0, contact: 0 });
      run(sim, MOVES.tessel.light2.startup + 1, NO_INPUT, counter ? tap({ heavy: true }) : NO_INPUT);
      expect(sim.state.fighters[1].reel).toBe(counter ? 'spin' : 'head');
    }
  });
});

describe('snapshots of close combat', () => {
  it('continue bit-identically from every tick of a string, throws, a parry, a stagger and a dodge', () => {
    const none = () => NO_INPUT;
    const mash = (b: Partial<FighterInput>) => (t: number) => I(t % 2 === 0 ? b : {});
    const cases: [FighterId, number, (t: number) => FighterInput, (t: number) => FighterInput][] = [
      ...FIGHTERS.flatMap((f): typeof cases => [
        [f.id, 1, mash({ light: true }), none], [f.id, 1, mash({ heavy: true }), none],
        [f.id, 1, tap({ heavy: true, x: 1 }), none], [f.id, 1, tap({ heavy: true, x: -1 }), none],
        [f.id, 1.4, tap({ heavy: true, x: 1 }), () => I({ block: true })],
      ]),
      ['ironroot', 1, tap({ light: true }), (t) => I({ block: t >= 2 })],
      ['ironroot', 1, tap({ heavy: true }), (t) => I(t === 8 || t === 10 ? { down: true, x: -1 } : {})],
      ['ramjack', 1, tap({ heavy: true, x: 1 }), (t) => I({ heavy: t === 8 })],
    ];
    const seen = new Set<string>(), reels = new Set<string>();
    for (const [id, gap, i0, i1] of cases) {
      const ref = fight(id, 'helia');
      place(ref, gap);
      const snaps: Uint8Array[] = [], events: DuelEvent[][] = [];
      const N = 110;
      for (let t = 0; t < N; t++) {
        snaps.push(ref.save());
        events.push(ref.step([i0(t), i1(t)]));
        for (const f of ref.state.fighters) { seen.add(f.state); reels.add(f.reel); if (f.move) seen.add(f.move); }
      }
      for (let t = 1; t < N; t += 5) {
        const other = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 77 });
        other.load(snaps[t]);
        expect(Array.from(other.save())).toEqual(Array.from(snaps[t]));
        for (let k = t; k < N; k++) expect(other.step([i0(k), i1(k)])).toEqual(events[k]);
        expect(other.state).toEqual(ref.state);
      }
    }
    for (const st of ['light3', 'heavy2', 'throw', 'backThrow', 'thrown', 'parry', 'stagger', 'dodge']) expect([...seen]).toContain(st);
    expect([...reels].sort()).toEqual(['body', 'crumple', 'head', 'lift', 'none', 'spin']);
  }, 30000);
});

describe('rounds', () => {
  it('counts the ticks of the entrance, so that the view can play it', () => {
    const sim = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 1 });
    for (let t = 1; t < 60; t++) { sim.step([NO_INPUT, NO_INPUT]); for (const f of sim.state.fighters) { expect(f.state).toBe('intro'); expect(f.stateTicks).toBe(t); } }
  });


  it('runs intro → fight → ko → roundEnd → … → matchEnd with the right events', () => {
    const sim = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 5 });
    const types: string[] = [];
    let ticks = 0;
    while (sim.state.phase !== 'matchEnd' && ticks < 5000) {
      const [a, b] = sim.state.fighters;
      if (sim.state.phase === 'fight') { b.health = Math.min(b.health, 1); a.x = b.x - 1; }
      for (const e of sim.step([I({ light: ticks % 2 === 0 }), NO_INPUT])) {
        types.push(e.type === 'round' ? `round${e.n}` : e.type === 'roundEnd' ? `roundEnd${e.winner}${e.perfect ? 'P' : ''}` : e.type);
      }
      if (sim.state.phase === 'intro' && sim.state.phaseTicks === 1) {
        expect(sim.state.fighters[1].health).toBe(sim.state.fighters[1].maxHealth);
        expect(sim.state.fighters[0].x).toBe(-2.5);
      }
      ticks++;
    }
    const flow = types.filter((t) => /^(round|fight|ko|roundEnd|matchEnd)/.test(t));
    expect(flow).toEqual(['round1', 'fight', 'ko', 'roundEnd0P', 'round2', 'fight', 'ko', 'roundEnd0P', 'matchEnd']);
    expect(sim.state.matchWinner).toBe(0);
    expect(sim.state.fighters[0].wins).toBe(2);
    expect(sim.state.fighters[0].state).toBe('win');
    expect(sim.state.fighters[0].meter).toBeGreaterThan(0); // meter carried over
    // ~1.5 s intro, ~1.2 s KO pause, ~2.5 s round end
    expect(ticks).toBeGreaterThan(2 * (80 + 60 + 140));
  });

  it('time up: more health wins; equal health is a draw that gives nobody a round', () => {
    const sim = fight('ironroot', 'zephyra', { roundSeconds: 3 });
    place(sim, 1.0);
    const ev = run(sim, 320, tap({ light: true }));
    expect(ev.some((e) => e.type === 'timeUp')).toBe(true);
    expect(ev.some((e) => e.type === 'ko')).toBe(false);
    const end = ev.find((e) => e.type === 'roundEnd') as Extract<DuelEvent, { type: 'roundEnd' }>;
    expect(end.winner).toBe(0);
    expect(sim.state.fighters[0].wins).toBe(1);

    const s2 = fight('ironroot', 'zephyra', { roundSeconds: 2 });
    const e2 = run(s2, 200);
    const end2 = e2.find((e) => e.type === 'roundEnd') as Extract<DuelEvent, { type: 'roundEnd' }>;
    expect(end2.winner).toBe(2);
    expect(s2.state.roundWinner).toBe(2);
    expect(s2.state.fighters[0].wins + s2.state.fighters[1].wins).toBe(0);
    run(s2, 200);
    expect(s2.state.round).toBe(2);
  });
});

// ------------------------------------------------------------------ the interactive systems

type Full = Priv & { contact: number; hitMask: number; airStr: number; burstUsed: number };
const full = (sim: DuelSim, i: 0 | 1) => sim.state.fighters[i] as Full;
type EventOf<T extends DuelEvent['type'], E = DuelEvent> = E extends { type: infer U } ? (T extends U ? E : never) : never;
const of = <T extends DuelEvent['type']>(ev: DuelEvent[], type: T) => ev.filter((e) => e.type === type) as unknown as EventOf<T>[];
/** Put a fighter straight into an attack, `left` ticks before it can first hit. */
function winding(sim: DuelSim, i: 0 | 1, move: 'heavy' | 'heavy2' | 'forwardHeavy' | 'dashAttack' | 'light', left: number) {
  const f = sim.state.fighters[i];
  Object.assign(f, { state: 'attack', move, stateTicks: MOVES[FIGHTERS[f.fighter].id][move].startup - left, hitMask: 0, contact: 0 });
}
const BOTH = { light: true, heavy: true };

describe('recharge', () => {
  it('a special goes quiet for its recharge, says so when pressed too soon (not too often), and comes back', () => {
    for (const f of FIGHTERS) for (const k of [0, 1] as const) {
      const slot = k ? 'special2' as const : 'special1' as const, tag = `${f.id} ${slot}`;
      const sim = fight(f.id, 'helia');
      place(sim, 8);
      const a = sim.state.fighters[0];
      const press = I({ special: true, x: k ? 1 : 0 });
      const need = MOVES[f.id][slot].recharge!;
      sim.step([press, NO_INPUT]);
      expect(a.move, tag).toBe(slot);
      expect(a.recharge[k], tag).toBe(need - 1);
      expect(a.recharge[1 - k], tag).toBe(0);
      // Mash it for a while, then wait for it.
      const ev = run(sim, 60, (t) => (t % 2 ? press : NO_INPUT));
      expect(swings(ev), tag).not.toContain(slot);
      const no = of(ev, 'notReady');
      expect(no.length, tag).toBeGreaterThanOrEqual(1);
      expect(no.length, tag).toBeLessThanOrEqual(4);
      expect(no.every((e) => e.who === 0), tag).toBe(true);
      expect(no.some((e) => e.slot === slot), tag).toBe(true); // (up in the air Helia is asking for the other one)
      for (let t = 0; a.recharge[k] > 0; t++) { if (t > 400) throw new Error('never ready'); run(sim, 1); }
      run(sim, 90);
      expect(swings(run(sim, 3, tap({ special: true, x: k ? a.facing : 0 }))), tag).toEqual([slot]);
    }
  });

  it('the other special and the rest of a string are not held up by it', () => {
    const sim = fight('ironroot', 'helia');
    place(sim, 1);
    const a = sim.state.fighters[0];
    a.recharge = [0, 100];
    const c = combo(sim, 'LLL');
    expect(c.slots).toEqual(['light', 'light2', 'light3']);
    run(sim, 90);
    a.recharge = [0, 100];
    expect(swings(run(sim, 3, tap({ special: true })))).toEqual(['special1']);
  });
});

describe('Crown Art damage', () => {
  it('never more than 24% of a standard bar, less at the end of a combo but at least 70% of it', () => {
    for (const f of FIGHTERS) for (const taken of [0, 1, 8]) {
      const sim = fight(f.id, 'ironroot');
      place(sim, 1.4);
      const [a, b] = sim.state.fighters;
      a.meter = MAX_METER;
      if (taken) Object.assign(b, { state: 'hit', stun: 90, taken });
      const dealt = hits(run(sim, 330, tap({ special: true, down: true })), 0).reduce((n, h) => n + h.damage, 0);
      const whole = MOVES[f.id].crownArt.damage, tag = `${f.id} after ${taken}`;
      expect(dealt, tag).toBeLessThanOrEqual(240);
      expect(dealt, tag).toBeGreaterThanOrEqual(taken ? whole * 0.62 : whole);
      if (taken) expect(dealt, tag).toBeLessThan(whole);
      if (taken === 8) expect(dealt, tag).toBeLessThanOrEqual(whole * 0.75);
    }
  });
});

describe('cancel routes', () => {
  it('the third light and the second heavy go into a special when they hit, not when they are guarded', () => {
    for (const f of FIGHTERS) for (const [route, last] of [['LLL', 'light3'], ['HH', 'heavy2']] as const) for (const guard of [false, true]) {
      const sim = fight(f.id, 'helia');
      place(sim, 0.95);
      const a = full(sim, 0);
      const g = I({ block: guard });
      run(sim, 10, NO_INPUT, g);
      let cancelled = false, touched = 0;
      for (let t = 0; t < 110; t++) {
        // The tick the move runs out does not count: that special would be a fresh one.
        const on = a.move === last && a.stateTicks < MOVES[f.id][last].startup + MOVES[f.id][last].active + MOVES[f.id][last].recovery - 1;
        const e = sim.step([I(t % 2 ? {} : on ? { special: true } : { light: route[0] === 'L' && !touched, heavy: route[0] === 'H' && !touched }), g]);
        if (on && a.contact) touched = a.contact;
        if (on && swings(e).includes('special1')) cancelled = true;
        if (touched && a.move !== last) break;
      }
      const tag = `${f.id} ${last} guard ${guard}`;
      if (touched) { expect(touched, tag).toBe(guard ? 1 : 2); expect(cancelled, tag).toBe(!guard); }
      else expect(guard, tag).toBe(true); // pushed out of reach by the guard
    }
  });

  it('Up after any launcher follows the rival up: two air lights, an air heavy, one bounce off the floor and one more hit', () => {
    let seen = 0;
    for (const f of FIGHTERS) for (const slot of ['light3', 'heavy2', 'crouchHeavy'] as const) for (const foe of ['zephyra', 'ironroot'] as const) {
      if (!MOVE_DATA[f.id][slot].launch) continue;
      seen++;
      const sim = fight(f.id, foe);
      place(sim, 1);
      const a = full(sim, 0), b = sim.state.fighters[1];
      const button = slot === 'light3' ? { light: true } : { heavy: true };
      const ev: DuelEvent[] = [];
      let jumped = false;
      for (let t = 0; t < 220 && !count(ev, 'knockdown'); t++) {
        let i: Partial<FighterInput> = {};
        if (!jumped) i = a.move === slot && a.contact === 2 ? { up: true } : slot === 'crouchHeavy' ? (t ? {} : { down: true, heavy: true }) : t % 2 || a.move === slot ? {} : button;
        else if (a.y > 0) i = t % 2 ? {} : a.move === 'airLight' && a.airStr >= 2 ? { heavy: true } : { light: true };
        else if (b.y > 0) i = t % 2 ? { x: b.x > a.x ? 1 : -1 } : { light: true };
        const e = sim.step([I(i), NO_INPUT]);
        if (e.some((x) => x.type === 'jump')) jumped = true;
        ev.push(...e);
      }
      const tag = `${f.id} ${slot} v ${foe}`;
      expect(swings(ev).join(' '), tag).toContain(`${slot} airLight airLight airHeavy`);
      expect(count(ev, 'groundBounce'), tag).toBe(1);
      const at = ev.findIndex((e) => e.type === 'groundBounce');
      expect(hits(ev.slice(0, at), 0).length, tag).toBeGreaterThanOrEqual(4);
      expect(hits(ev.slice(at), 0).length, tag).toBeLessThanOrEqual(1);
    }
    expect(seen).toBeGreaterThanOrEqual(12);
    // A guarded launcher cannot be followed.
    const sim = fight('ramjack', 'helia');
    place(sim, 1);
    run(sim, 10, NO_INPUT, I({ block: true }));
    const ev = run(sim, 25, (t) => I(t === 0 ? { down: true, heavy: true } : t > 1 ? { up: true } : {}), I({ block: true }));
    expect(hits(ev, 0)[0].blocked).toBe(true);
    expect(count(ev, 'jump')).toBe(0);
  });

  it('a dash cuts a light short on hit and the string starts over, once per combo', () => {
    const sim = fight('helia', 'ironroot');
    place(sim, 1);
    const a = full(sim, 0), b = priv(sim, 1);
    const ev: DuelEvent[] = [];
    let taps = -1, dashes = 0;
    for (let t = 0; t < 90 && (t < 10 || b.taken); t++) {
      // Double tap forward whenever a light has just hit; Light the rest of the time.
      if (a.state === 'attack' && a.contact === 2 && taps < 0) taps = 0;
      const i = taps >= 0 && taps < 4 ? { x: (taps % 2 ? 0 : 1) as 0 | 1 } : { light: t % 2 === 0 };
      if (taps >= 0 && ++taps > 4) taps = -1;
      const e = sim.step([I(i), NO_INPUT]);
      dashes += count(e, 'dash');
      ev.push(...e);
    }
    expect(dashes).toBe(1);
    expect(swings(ev).slice(0, 4)).toEqual(['light', 'light', 'light2', 'light3']);
    expect(hits(ev, 0).length).toBeGreaterThanOrEqual(3);
  });

  it('a late press still goes on with the string', () => {
    const m = MOVES.helia.light, end = m.startup + m.active + m.recovery + MOVE_DATA.helia.light.stop;
    const late = (after: number) => { const sim = fight('helia', 'ironroot'); place(sim, 1); return swings(run(sim, end + after + 4, (t) => I(t === 0 || t === end + after ? { light: true } : {}))); };
    expect(late(4)).toEqual(['light', 'light2']);
    expect(late(12)).toEqual(['light', 'light2']);
    expect(late(30)).toEqual(['light', 'light']);
  });
});

describe('clash', () => {
  const lock = (o: { at?: number; left?: number; a?: FighterId; b?: FighterId } = {}) => {
    const sim = fight(o.a ?? 'helia', o.b ?? 'ironroot');
    place(sim, 1.2);
    for (const f of sim.state.fighters) f.x += o.at ?? 0;
    winding(sim, 0, 'heavy', 0);
    winding(sim, 1, 'heavy', o.left ?? 2);
    const ev = run(sim, 1);
    return { sim, ev, s: sim.state };
  };
  /** Mash: fighter 0 `p0` times and fighter 1 `p1` times, one press every other tick, once the freeze is over. */
  const mash = (sim: DuelSim, p0: number, p1: number) => {
    while (sim.state.hitstop) run(sim, 1);
    const ev: DuelEvent[] = [];
    for (let t = 0; t < 130 && !count(ev, 'clashEnd'); t++) ev.push(...sim.step([I({ light: t % 2 === 0 && t / 2 < p0 }), I({ heavy: t % 2 === 0 && t / 2 < p1 })]));
    return ev;
  };

  it('starts when two heavy blows are within two ticks of each other, whoever is first; otherwise the quicker one just hits', () => {
    for (const left of [0, 1, 2]) {
      const { s, ev } = lock({ left });
      expect(count(ev, 'clash'), `${left}`).toBe(1);
      expect(hits(ev).length).toBe(0);
      expect(s.fighters.map((f) => f.state)).toEqual(['clash', 'clash']);
      expect(s.fighters.map((f) => f.facing)).toEqual([1, -1]);
      expect(s.fighters[0].x).toBeLessThan(s.fighters[1].x);
      expect(s.clash).toBe(0);
      expect(s.clashTicks).toBeGreaterThan(80);
    }
    const slow = lock({ left: 3 });
    expect(count(slow.ev, 'clash')).toBe(0);
    expect(hits(slow.ev, 0).length).toBe(1);
    // A light does not lock with a heavy.
    const sim = fight('helia', 'ironroot');
    place(sim, 1);
    winding(sim, 0, 'light', 0); winding(sim, 1, 'heavy', 1);
    expect(count(run(sim, 1), 'clash')).toBe(0);
    for (const move of ['heavy2', 'forwardHeavy', 'dashAttack'] as const) {
      const s2 = fight('helia', 'ironroot');
      place(s2, 1);
      winding(s2, 0, move, 0); winding(s2, 1, move, 1);
      expect(count(run(s2, 1), 'clash'), move).toBe(1);
    }
  });

  it('each fresh press shoves, holding does not; enough of them win outright, the loser staggers and the winner is free', () => {
    const { sim, s } = lock();
    while (s.hitstop) run(sim, 1);
    run(sim, 1, I({ light: true }));
    const one = s.clash;
    expect(one).toBeGreaterThan(0);
    run(sim, 10, I({ light: true }));
    expect(s.clash).toBe(one);
    run(sim, 1, NO_INPUT, I({ light: true }));
    expect(s.clash).toBe(0);
    const [a, b] = s.fighters;
    const style = a.style;
    const ev = mash(sim, 20, 0);
    expect(of(ev, 'clashEnd').map((e) => e.winner)).toEqual([0]);
    expect(b.state).toBe('stagger');
    expect(a.state).toBe('idle');
    expect(a.style).toBeGreaterThan(style + 10);
    expect(a.meter).toBeGreaterThan(b.meter);
    expect([s.clash, s.clashTicks]).toEqual([0, 0]);
    const more = run(sim, 70, (t) => I({ x: b.x - a.x > 1.1 ? 1 : 0, light: b.x - a.x < 1.3 && t % 2 === 0 }));
    expect(hits(more, 0).length).toBeGreaterThan(0); // long enough to be punished
  });

  it('time decides a close one; the mirror result for the other side; near the wall the loser bounces off it; level parts them', () => {
    const late = lock();
    const ev = mash(late.sim, 4, 3);
    expect(of(ev, 'clashEnd').map((e) => e.winner)).toEqual([0]);
    const other = lock();
    expect(of(mash(other.sim, 0, 12), 'clashEnd').map((e) => e.winner)).toEqual([1]);
    expect(other.s.fighters[0].state).toBe('stagger');

    const wall = lock({ at: 7 });
    const e2 = mash(wall.sim, 12, 0).concat(run(wall.sim, 40));
    expect(count(e2, 'wallBounce')).toBe(1);

    const even = lock();
    const e3 = mash(even.sim, 0, 0);
    expect(of(e3, 'clashEnd').map((e) => e.winner)).toEqual([2]);
    const [a, b] = even.s.fighters;
    const gap = b.x - a.x;
    run(even.sim, 40);
    expect(b.x - a.x).toBeGreaterThan(gap + 1);
    expect([a.state, b.state]).toEqual(['idle', 'idle']);
    expect(a.health).toBe(a.maxHealth);
  });
});

describe('burst', () => {
  const beaten = (meter: number) => {
    const sim = fight('ironroot', 'zephyra');
    place(sim, 1);
    sim.state.fighters[1].meter = meter;
    const ev = run(sim, 12, tap({ light: true }));
    expect(sim.state.fighters[1].state).toBe('hit');
    return { sim, ev, a: sim.state.fighters[0], b: full(sim, 1) };
  };
  const BURST_KEYS = { block: true, special: true };

  it('costs 50 meter, sends the rival away unhurt, cannot be touched, and works once a round', () => {
    const { sim, a, b } = beaten(80);
    const meter = b.meter;
    let ev = run(sim, 1, NO_INPUT, I(BURST_KEYS));
    expect(of(ev, 'burst').map((e) => e.who)).toEqual([1]);
    expect(b.state).toBe('burst');
    expect(b.meter).toBeCloseTo(meter - 50, 6);
    let far = 0;
    ev = [];
    for (let t = 0; t < 40; t++) { ev.push(...sim.step([I({ light: t % 2 === 0 }), NO_INPUT])); far = Math.max(far, b.x - a.x); if (b.state === 'burst') expect(hits(ev, 0).length).toBe(0); }
    expect(far).toBeGreaterThan(2.5);
    expect(a.health).toBe(a.maxHealth);
    // Again in the same round: no.
    run(sim, 90);
    place(sim, 1);
    b.meter = 90;
    run(sim, 12, tap({ light: true }));
    expect(b.state).toBe('hit');
    expect(count(run(sim, 4, NO_INPUT, I(BURST_KEYS)), 'burst')).toBe(0);
  });

  it('needs the meter, both buttons, and somebody hitting you; works in the air', () => {
    expect(count(run(beaten(40).sim, 4, NO_INPUT, I(BURST_KEYS)), 'burst')).toBe(0);
    expect(count(run(beaten(80).sim, 4, NO_INPUT, I({ block: true })), 'burst')).toBe(0);
    const calm = fight('ironroot', 'zephyra');
    calm.state.fighters[1].meter = 90;
    expect(count(run(calm, 5, NO_INPUT, I(BURST_KEYS)), 'burst')).toBe(0);
    const sim = fight('ramjack', 'zephyra');
    place(sim, 1);
    const b = sim.state.fighters[1];
    b.meter = 90;
    run(sim, 30, tap({ heavy: true, down: true }));
    expect(b.state).toBe('launched');
    expect(count(run(sim, 3, NO_INPUT, I(BURST_KEYS)), 'burst')).toBe(1);
  });

  it('is refused in a throw and all through every Crown Art', () => {
    for (const f of FIGHTERS) {
      for (const press of [{ heavy: true, x: 1 as const }, { special: true, down: true }]) {
        const sim = fight(f.id, 'zephyra');
        place(sim, 1);
        const [a, b] = sim.state.fighters;
        a.meter = MAX_METER;
        const ev: DuelEvent[] = [];
        let tried = 0;
        const crown = 'special' in press;
        for (let t = 0; t < 330; t++) {
          b.meter = 90;
          const under = crown ? ['hit', 'launched', 'wallBounce', 'pulled'].includes(b.state) : b.state === 'thrown';
          if (under && t % 2) tried++;
          ev.push(...sim.step([tap(press)(t), I(under && t % 2 ? BURST_KEYS : {})]));
        }
        expect(tried, f.id).toBeGreaterThan(5);
        expect(count(ev, 'burst'), `${f.id} ${crown}`).toBe(0);
      }
    }
  });
});

describe('taunt and style', () => {
  it('Light + Heavy within two ticks shows off: 15 meter and style for finishing it', () => {
    for (const gap of [0, 1, 2]) for (const first of ['light', 'heavy'] as const) {
      const sim = fight('helia', 'ironroot');
      place(sim, 8);
      const a = sim.state.fighters[0], second = first === 'light' ? 'heavy' : 'light';
      const ev = run(sim, 60, (t) => I({ [first]: t === 0, [second]: t === gap }));
      expect(of(ev, 'taunt').map((e) => [e.who, e.done]), `${first} ${gap}`).toEqual([[0, false], [0, true]]);
      expect(a.meter).toBe(15);
      expect(a.style).toBeGreaterThan(18);
      expect(a.state).toBe('idle');
    }
    const sim = fight('helia', 'ironroot');
    place(sim, 8);
    expect(count(run(sim, 60, (t) => I({ light: t === 0, heavy: t === 4 })), 'taunt')).toBe(0);
  });

  it('leaves the fighter open the whole time and pays nothing when interrupted', () => {
    for (const at of [5, 30, 45]) {
      const sim = fight('helia', 'ironroot', { stage: 3 });
      place(sim, 1);
      const S = MOVES.ironroot.light.startup;
      const ev = run(sim, at + 2, tap(BOTH), (t) => I({ light: t === at - S, }));
      expect(hits(ev, 1).map((h) => h.blocked), `${at}`).toEqual([false]);
      expect(of(ev, 'taunt').map((e) => e.done)).toEqual([false]);
      expect(sim.state.fighters[0].meter).toBeLessThan(5);
    }
    // Guarding is no way out either.
    const sim = fight('helia', 'ironroot', { stage: 3 });
    place(sim, 1);
    expect(hits(run(sim, 30, (t) => I(t === 0 ? BOTH : { block: true }), (t) => I({ light: t === 15 })), 1)[0].blocked).toBe(false);
  });

  it('in the middle of a combo both buttons are just an attack', () => {
    const sim = fight('helia', 'ironroot');
    place(sim, 1);
    const ev = run(sim, 40, (t) => I(t % 6 === 0 ? BOTH : {}).light ? I(t === 0 ? { light: true } : BOTH) : NO_INPUT);
    expect(count(ev, 'taunt')).toBe(0);
    expect(hits(ev, 0).length).toBeGreaterThanOrEqual(2);
  });

  it('style climbs with different moves, drops with the same one, and fades', () => {
    const land = (moves: Partial<FighterInput>[]) => {
      const sim = fight('helia', 'ironroot');
      const [a, b] = sim.state.fighters;
      const seen: number[] = [];
      for (const m of moves) { place(sim, 1); b.health = b.maxHealth; run(sim, 100, tap(m)); seen.push(a.style); }
      return { sim, a, seen };
    };
    const L = { light: true }, varied = land([L, { light: true, down: true }, { heavy: true }, { heavy: true, down: true }]);
    for (let k = 1; k < 4; k++) expect(varied.seen[k]).toBeGreaterThan(varied.seen[k - 1]);
    const { a, sim } = varied;
    a.style = 60;
    place(sim, 1);
    const step = { light: true, x: a.facing };
    run(sim, 20, tap(step));
    expect(a.style).toBeGreaterThan(60);
    run(sim, 80);
    a.style = 60;
    place(sim, 1);
    run(sim, 20, tap(step));
    expect(a.style).toBeLessThan(50);
    const before = a.style;
    run(sim, 300);
    expect(a.style).toBeLessThan(before - 5);
    a.style = 0;
    run(sim, 10);
    expect(a.style).toBe(0);
  });

  it('meter comes in at 1x with no style and 1.5x with all of it', () => {
    const earn = (style: number) => { const sim = fight('helia', 'ironroot'); place(sim, 1); sim.state.fighters[0].style = style; const a = sim.state.fighters[0]; let n = 0; while (!a.meter && n++ < 20) sim.step([tap({ light: true })(n - 1), NO_INPUT]); return a.meter; };
    const base = earn(0);
    expect(base).toBeGreaterThan(0);
    expect(earn(100) / base).toBeCloseTo(1.5, 1);
    expect(earn(50) / base).toBeCloseTo(1.25, 1);
  });

  it('the third time running the same special does less, a shot or a strike alike, until something else is used', () => {
    for (const [id, press] of [['ramjack', { special: true }], ['foldwalker', { special: true }]] as [FighterId, Partial<FighterInput>][]) {
      const sim = fight(id, 'ironroot');
      const [a, b] = sim.state.fighters;
      const once = () => { place(sim, 3); a.recharge = [0, 0]; b.health = b.maxHealth; const d = hits(run(sim, 130, tap(press)), 0)[0].damage; return d; };
      const d = [once(), once(), once(), once()];
      expect(d[1], id).toBe(d[0]);
      expect(d[2], id).toBe(Math.round(d[0] * 0.6));
      expect(d[3], id).toBe(d[2]);
      place(sim, 6);
      run(sim, 60, tap({ light: true }));
      expect(once(), id).toBe(d[0]);
    }
  });
});

describe('stage objects', () => {
  const on = (stage: number, a: FighterId = 'helia', b: FighterId = 'ironroot') => fight(a, b, { stage });
  const prop = (sim: DuelSim, kind: StageProp['kind']) => sim.state.props.find((p) => p.kind === kind)!;
  const far = (sim: DuelSim) => { const [a, b] = sim.state.fighters; a.x = -3; b.x = 3; };
  const stagesWith = (kind: StageProp['kind']) => STAGE_PROPS.flatMap((l, k) => (l.some((p) => p.kind === kind) ? [k] : []));

  it('each stage has its own, mirrored about the centre', () => {
    expect(STAGE_PROPS.length).toBe(STAGE_LIST.length);
    const skins = [['dish', 'steamvent'], ['barrel', 'cardoor'], ['canister', 'coil'], ['sparkjet', 'speaker'], ['fuelcan', 'livewire', 'strapbox'], ['breaker', 'gasbottle', 'lifering']];
    for (let k = 0; k < STAGE_LIST.length; k++) {
      const { props } = on(k).state;
      expect([...new Set(props.map((p) => p.skin))].sort()).toEqual(skins[k]);
      for (const p of props) {
        expect(props.some((q) => q.skin === p.skin && q.kind === p.kind && q.x === (p.x === 0 ? 0 : -p.x)), p.skin).toBe(true);
        expect(p.state).toBe('idle');
        expect(p.reach > 0).toBe(p.kind === 'hazard');
      }
      expect(new Set(props.map((p) => p.id)).size).toBe(props.length);
    }
    expect(fight(0, 1).state.props.some((p) => p.skin === 'dish')).toBe(true); // stage 0 by default
    // Not a matter of who is player 1: mirrored fighters doing mirrored things stay mirrored.
    for (let k = 0; k < STAGE_LIST.length; k++) {
      const sim = on(k, 'helia', 'helia');
      const act = (t: number, d: 1 | -1) => I({ x: t % 90 < 50 ? d : -d as 1 | -1, light: t % 37 === 0, heavy: t % 53 === 0 });
      for (let t = 0; t < 700; t++) {
        sim.step([act(t, 1), act(t, -1)]);
        const [a, b] = sim.state.fighters;
        if (a.holding >= 0 || b.holding >= 0) break; // both reached for the one in the middle: a coin decides
        expect(a.x).toBeCloseTo(-b.x, 6);
        expect(a.health).toBe(b.health);
      }
    }
  });

  it('throwables: picked up, carried slowly, thrown straight or lobbed, broken, and back once later in the round', () => {
    expect(stagesWith('throwable')).toEqual([0, 1, 3, 4, 5]);
    for (const stage of stagesWith('throwable')) for (const button of ['light', 'heavy'] as const) {
      const sim = on(stage);
      const [a, b] = sim.state.fighters, p = prop(sim, 'throwable'), tag = `stage ${stage} ${button}`;
      const home = p.x;
      a.x = home - 0.6; b.x = home + 5;
      let ev = run(sim, 1, I(BOTH));
      expect(a.state, tag).toBe('grab');
      expect(count(ev, 'taunt')).toBe(0);
      ev = run(sim, GRAB.pickup + 2);
      expect(of(ev, 'propGrab')).toEqual([{ type: 'propGrab', who: 0, id: p.id }]);
      expect([a.holding, p.state, p.owner]).toEqual([p.id, 'held', 0]);
      expect(a.state).toBe('idle');
      const x = a.x;
      run(sim, 20, I({ x: 1 }));
      expect(p.x).toBeCloseTo(a.x + a.facing * 0.1, 6);
      expect(p.y).toBeGreaterThan(1.5);
      const laden = a.x - x;
      const free = on(stage); free.state.fighters[0].x = home - 0.6; free.state.fighters[1].x = home + 5;
      run(free, 20, I({ x: 1 }));
      expect(laden).toBeLessThan((free.state.fighters[0].x - home + 0.6) * 0.8);
      ev = run(sim, 80, tap({ [button]: true }));
      expect(swings(ev), tag).toEqual([]);
      expect(count(ev, 'propThrow'), tag).toBe(1);
      expect(hits(ev, 0).map((h) => h.damage), tag).toEqual([button === 'light' ? THROW_FAST.dmg : THROW_LOB.dmg]);
      expect(of(ev, 'propBreak').map((e) => e.explosion)).toEqual([false]);
      expect([a.holding, p.state, p.owner]).toEqual([-1, 'broken', -1]);
      expect(a.style).toBeGreaterThan(5);
      // Back once, at home, then never again.
      const back = () => { let n = 0; while (p.state === 'broken' && n < PROP_RETURN + 200) { sim.state.timer = 5000; a.x = -8; b.x = -4; run(sim, 1); n++; } return p.state; };
      expect(back(), tag).toBe('idle');
      expect([p.x, p.y]).toEqual([home, 0]);
      p.state = 'broken'; p.ticks = 0;
      expect(back(), tag).toBe('broken');
    }
  });

  it('a thrown object can be guarded; one that misses breaks on the wall; a hit makes the holder drop it', () => {
    const armed = () => {
      const sim = on(0);
      const [a, b] = sim.state.fighters;
      a.x = -0.5; b.x = 5;
      run(sim, GRAB.pickup + 3, tap(BOTH));
      expect(a.holding).toBeGreaterThanOrEqual(0);
      return { sim, a, b, p: prop(sim, 'throwable') };
    };
    const g = armed();
    run(g.sim, 10, NO_INPUT, I({ block: true }));
    const e1 = run(g.sim, 60, tap({ light: true }), I({ block: true }));
    expect(hits(e1, 0).map((h) => h.blocked)).toEqual([true]);
    expect(hits(e1, 0)[0].damage).toBeLessThan(10);
    const m = armed();
    airborne(m.sim, 1, 30);
    const e2 = run(m.sim, 60, tap({ light: true }));
    expect(hits(e2).length).toBe(0);
    expect(count(e2, 'propBreak')).toBe(1);
    const d = armed();
    d.b.x = d.a.x + 1;
    const e3 = run(d.sim, 40, NO_INPUT, tap({ light: true }));
    expect(hits(e3, 1).length).toBe(1);
    expect([d.a.holding, d.p.state, d.p.owner, d.p.y]).toEqual([-1, 'idle', -1, 0]);
    // Both reach for it on the same tick: one gets it, and not always the same one.
    const got = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const sim = fight('helia', 'helia', { seed });
      place(sim, 1.4);
      const ev = run(sim, 20, tap(BOTH), tap(BOTH));
      expect(count(ev, 'propGrab')).toBe(1);
      got.add(of(ev, 'propGrab')[0].who);
    }
    expect(got.size).toBe(2);
  });

  it('explosives: struck, they slide away and go off on the first fighter in the way, or when the fuse ends, and come back once', () => {
    expect(stagesWith('explosive')).toEqual([1, 2, 4, 5]);
    for (const stage of stagesWith('explosive')) {
      const sim = on(stage);
      const [a, b] = sim.state.fighters, p = prop(sim, 'explosive');
      a.x = -1; b.x = 4;
      let ev = run(sim, 90, tap({ light: true }));
      expect(of(ev, 'propKick').map((e) => e.who)).toEqual([0]);
      expect(of(ev, 'propBreak').map((e) => e.explosion)).toEqual([true]);
      expect(hits(ev, 0).map((h) => h.damage)).toEqual([BLAST.dmg]);
      expect(b.health).toBe(b.maxHealth - BLAST.dmg);
      expect(a.health).toBe(a.maxHealth); // well clear
      expect(p.state).toBe('broken');
      let n = 0;
      while (p.state === 'broken' && n++ < PROP_RETURN + 5) { sim.state.timer = 5000; run(sim, 1); }
      expect([p.state, p.x]).toEqual(['idle', 0]);

      // Nobody in the way: it lies there until the fuse runs out.
      const s2 = on(stage), q = prop(s2, 'explosive');
      s2.state.fighters[0].x = -1;
      airborne(s2, 1, 60);
      let slid = 0;
      ev = [];
      for (let t = 0; t < 130 && !count(ev, 'propBreak'); t++) { ev.push(...s2.step([tap({ light: true })(t), NO_INPUT])); if (q.state === 'flying') slid++; }
      expect(Math.abs(slid - BLAST.fuse)).toBeLessThanOrEqual(2);
      expect(q.x).toBeGreaterThan(3);
      expect(hits(ev).length).toBe(0);
    }
  });

  it('a blast spares nobody close by; a guard holds from a step away but not right on top of it', () => {
    const boom = (da: number, db: number, guard = false) => {
      const sim = on(1);
      const [a, b] = sim.state.fighters, p = prop(sim, 'explosive');
      a.x = da; b.x = db;
      run(sim, 10, NO_INPUT, I({ block: guard }));
      Object.assign(p, { state: 'flying', ticks: BLAST.fuse - 1, vx: 0, owner: 0, since: 0 });
      // Keep it from touching: the fuse does it.
      const ev = run(sim, 2, NO_INPUT, I({ block: guard }));
      expect(count(ev, 'propBreak')).toBe(1);
      return { a, b, ev };
    };
    const both = boom(-1.5, 1.5);
    expect(both.a.state).toBe('launched');
    expect(both.b.state).toBe('launched');
    const held = boom(-6, 1.5, true);
    expect(held.b.state).toBe('block');
    expect(held.b.maxHealth - held.b.health).toBeLessThan(20);
    const close = boom(-6, 0.7, true);
    expect(close.b.state).toBe('launched');
    expect(close.b.maxHealth - close.b.health).toBeLessThan(20);
  });

  it('a shot sets an explosive off too', () => {
    const sim = on(1, 'ramjack', 'ironroot');
    sim.state.fighters[0].x = -4; sim.state.fighters[1].x = 6;
    airborne(sim, 1, 40);
    expect(of(run(sim, 60, tap({ special: true })), 'propKick').map((e) => e.who)).toEqual([0]);
  });

  it('hazards warn for a second, then fire; the gaps shorten; a pair fires together', () => {
    expect(stagesWith('hazard')).toEqual([0, 2, 3, 4, 5]);
    for (const stage of stagesWith('hazard')) {
      const sim = on(stage);
      const n = sim.state.props.filter((p) => p.kind === 'hazard').length;
      const at: number[] = [], fired: number[] = [], ended: number[] = [];
      let was = 'idle';
      const p = prop(sim, 'hazard');
      for (let t = 0; sim.state.phase === 'fight'; t++) {
        far(sim);
        const ev = of(sim.step([NO_INPUT, NO_INPUT]), 'hazard');
        for (const st of ['warning', 'active'] as const) { const k = ev.filter((e) => e.stage === st).length; if (k) { expect(k).toBe(n); (st === 'warning' ? at : fired).push(t); } }
        if (was === 'active' && p.state === 'idle') ended.push(t);
        was = p.state;
      }
      expect(at.length).toBeGreaterThanOrEqual(6);
      for (let k = 0; k < fired.length; k++) expect(fired[k] - at[k]).toBe(HAZARD.warning);
      for (let k = 0; k < ended.length; k++) expect(ended[k] - fired[k]).toBe(HAZARD.active);
      const gaps = ended.slice(0, at.length - 1).map((t, k) => at[k + 1] - t);
      expect(gaps[0]).toBeGreaterThan(400);
      for (let k = 1; k < gaps.length; k++) expect(gaps[k]).toBeLessThan(gaps[k - 1]);
      for (const f of sim.state.fighters) expect(f.health).toBe(f.maxHealth);
    }
  });

  it('a hazard hurts whoever stands in it once, never during the warning; walking out or guarding is enough', () => {
    for (const stage of stagesWith('hazard')) for (const how of ['stand', 'guard', 'walk'] as const) {
      const sim = on(stage, 'helia', 'ironroot'); // Ironroot is the slowest there is
      const p = sim.state.props.filter((q) => q.kind === 'hazard').pop()!;
      const [a, b] = sim.state.fighters;
      a.x = p.x - 5; b.x = p.x;
      Object.assign(p, { state: 'idle', ticks: HAZARD.gap });
      const ev: DuelEvent[] = [];
      for (let t = 0; t < 120; t++) {
        const e = sim.step([NO_INPUT, I(how === 'guard' ? { block: true } : how === 'walk' && t > 25 && t < 60 ? { x: -1 } : {})]);
        if (p.state === 'warning') expect(hits(e).length).toBe(0);
        ev.push(...e);
      }
      const h = hits(ev), tag = `stage ${stage} ${how}`;
      expect(of(ev, 'hazard').filter((e) => e.id === p.id).map((e) => e.stage), tag).toEqual(['warning', 'active']);
      if (how === 'walk') { expect(h.length, tag).toBe(0); expect(b.health).toBe(b.maxHealth); }
      else {
        expect(h.map((x) => x.blocked), tag).toEqual([how === 'guard']);
        if (how === 'guard') expect(b.maxHealth - b.health).toBeLessThan(HAZARD.dmg * 0.2); else expect(b.health).toBe(b.maxHealth - HAZARD.dmg);
      }
      expect(a.health).toBe(a.maxHealth);
      expect(a.meter + a.style, tag).toBe(0); // no credit for the plumbing
    }
  });

  it('damage stays modest: 6-12% of a bar', () => {
    for (const d of [THROW_FAST.dmg, THROW_LOB.dmg, BLAST.dmg, HAZARD.dmg]) { expect(d).toBeGreaterThanOrEqual(60); expect(d).toBeLessThanOrEqual(120); }
  });
});

describe('finale', () => {
  /** Fighter 0 lands the last hit of a round, having won `wins` already. */
  const last = (id: FighterId | number, wins: number, o: { practice?: boolean } = {}) => {
    const sim = fight(id, 'ironroot', o);
    place(sim, 1);
    sim.state.fighters[0].wins = wins;
    sim.state.fighters[1].health = 1;
    const ev = run(sim, 8, tap({ light: true }));
    return { sim, ev, a: sim.state.fighters[0], b: sim.state.fighters[1] };
  };

  it('only for the hit that wins the match', () => {
    const first = last('helia', 0);
    expect(first.sim.state.phase).toBe('ko');
    expect(count(first.ev, 'finale')).toBe(0);
    const { sim, ev, b } = last('helia', 1);
    expect(sim.state.phase).toBe('finale');
    expect(of(ev, 'finale')).toEqual([{ type: 'finale', winner: 0 }]);
    expect(count(ev, 'ko')).toBe(0);
    expect([b.health, b.state]).toEqual([1, 'dazed']);
  });

  it('every hero has a finisher that ends in the knockout; the loser can do nothing about it', () => {
    for (const f of FIGHTERS) {
      const { sim, a, b } = last(f.id, 1);
      const m = MOVES[f.id].finisher;
      const ev: DuelEvent[] = [];
      const at: number[] = [];
      const mash = (t: number) => I({ x: -1, up: t % 3 === 0, light: t % 2 === 0, block: t % 5 === 0 });
      for (let t = 0; t < 600 && sim.state.phase === 'finale'; t++) {
        const e = sim.step([I({ heavy: t > 20 && t % 2 === 0, x: Math.abs(a.x - b.x) > 2 ? 1 : 0 }), mash(t)]);
        if (hits(e, 0).length) at.push(a.stateTicks - 1);
        if (sim.state.phase === 'finale') expect(b.state, f.id).toBe('dazed');
        ev.push(...e);
      }
      expect(swings(ev), f.id).toEqual(['finisher']);
      expect(swings(ev, 1)).toEqual([]);
      expect(at, f.id).toEqual(m.hitTicks);
      expect(ev.slice(-2).map((e) => e.type), f.id).toEqual(['finisher', 'ko']);
      expect(b.health).toBe(0);
      expect(sim.state.phase).toBe('ko');
      const rest = run(sim, 400);
      expect(count(rest, 'matchEnd'), f.id).toBe(1);
      expect(sim.state.matchWinner).toBe(0);
      expect(a.wins).toBe(2);
    }
  });

  it('out of reach nothing happens; walking over works; left alone the winner ends it when the time is up', () => {
    const { sim, a, b } = last('helia', 1);
    while (a.state !== 'idle') run(sim, 1);
    a.x = b.x - 5;
    expect(swings(run(sim, 20, tap({ light: true })))).toEqual([]);
    const ev = run(sim, 100, (t) => I({ x: 1, light: t > 60 && t % 2 === 0 }));
    expect(swings(ev)).toEqual(['finisher']);

    // Nothing for three seconds; then over to the loser on foot, from wherever they stand, the finisher once it reaches, and the knockout.
    for (let i = 0; i < ROSTER.length; i++) for (const gap of [1.2, 4, 7, 10.8]) for (const side of [1, -1] as const) {
      const tag = `${ROSTER[i].name} from ${gap} m`, idle = last(i, 1), { a: w, b: l } = idle, reach = MOVES[moveKey(ROSTER[i])].finisher.reach;
      while (w.state !== 'idle') run(idle.sim, 1);
      w.x = -side * gap / 2; l.x = side * gap / 2;
      let n = 0, on = 0, began = -1;
      const e2: DuelEvent[] = [];
      while (idle.sim.state.phase === 'finale' && n++ < 700) {
        const x = w.x, d = Math.abs(l.x - x), e = run(idle.sim, 1);
        if (e.some((k) => k.type === 'swing')) {
          began = idle.sim.state.phaseTicks;
          expect(d, tag).toBeLessThanOrEqual(reach);
          expect(w.facing, tag).toBe(side);
        } else if (began < 0 && w.x !== x) {
          // On foot, and no faster than anybody moves.
          on++;
          expect(['walk', 'dash'], tag).toContain(w.state);
          expect(w.facing, tag).toBe(side);
          expect(Math.abs(w.x - x), tag).toBeLessThan(18 / 60);
        }
        e2.push(...e);
      }
      expect(began, tag).toBeGreaterThanOrEqual(180);
      expect(began, tag).toBeLessThan(290);
      if (gap > reach) expect(on, tag).toBeGreaterThan((gap - reach) / 18 * 60); else expect(on, tag).toBe(0);
      expect(n, tag).toBeLessThan(600);
      expect(swings(e2), tag).toEqual(['finisher']);
      expect(count(e2, 'finisher'), tag).toBe(1);
      expect(count(e2, 'ko'), tag).toBe(1);
      expect(count(run(idle.sim, 400), 'matchEnd'), tag).toBe(1);
      expect(l.state, tag).toBe('ko');
    }

    // A winner who cannot get there does not hold the match up: the loser falls over.
    const stuck = last('helia', 1);
    let n = 0;
    while (stuck.sim.state.phase === 'finale' && n++ < 700) { Object.assign(stuck.a, { y: 1, vy: 0, state: 'jump', move: null }); run(stuck.sim, 1); }
    expect(n).toBeLessThan(310);
    expect(stuck.sim.state.phase).toBe('ko');
  });

  it('not on a time-up, not when both fall, never in practice', () => {
    const late = fight('helia', 'ironroot', { roundSeconds: 1 });
    late.state.fighters[0].wins = 1;
    late.state.fighters[1].health -= 10;
    const ev = run(late, 400);
    expect(count(ev, 'timeUp')).toBe(1);
    expect(count(ev, 'finale')).toBe(0);
    expect(count(ev, 'matchEnd')).toBe(1);
    const two = fight('helia', 'helia');
    place(two, 1);
    for (const f of two.state.fighters) { f.wins = 1; f.health = 1; }
    const e2 = run(two, 8, tap({ light: true }), tap({ light: true }));
    expect(count(e2, 'ko')).toBe(2);
    expect(count(e2, 'finale')).toBe(0);
    const p = last('helia', 1, { practice: true });
    expect(p.sim.state.phase).toBe('fight');
    expect(count(p.ev, 'finale') + count(p.ev, 'ko')).toBe(0);
    expect(p.b.health).toBe(1);
  });
});

describe('practice', () => {
  it('no clock, no knockout, meter flows back, health after two quiet seconds, recharges a quarter as long, bursts again', () => {
    const sim = fight('ramjack', 'helia', { practice: true });
    const [a, b] = sim.state.fighters;
    const clock = sim.state.timer;
    place(sim, 1);
    b.health = 5;
    run(sim, 10, tap({ light: true }));
    expect(b.health).toBe(1);
    run(sim, 100);
    expect(b.health).toBe(1);
    (b as Full).burstUsed = 1;
    run(sim, 30);
    expect(b.health).toBe(b.maxHealth);
    expect((b as Full).burstUsed).toBe(0);
    expect(a.meter).toBe(MAX_METER);
    expect(sim.state.timer).toBe(clock);
    place(sim, 8);
    run(sim, 1, I({ special: true }));
    expect(a.recharge[0]).toBe(Math.ceil(MOVES.ramjack.special1.recharge! / 4) - 1);
    a.meter = MAX_METER;
    b.health = 50;
    place(sim, 3);
    const ev = run(sim, 100, tap({ special: true, down: true }, {}));
    expect(sim.state.phase).toBe('fight');
    expect(count(ev, 'ko')).toBe(0);
    run(sim, 60 * 120);
    expect(sim.state.phase).toBe('fight');
  });
});

describe('snapshots of the interactive systems', () => {
  it('continue bit-identically from the middle of each', () => {
    const none = () => NO_INPUT;
    const busy = (t: number) => I({ light: t % 7 === 0, heavy: t % 11 === 0, x: t % 40 < 20 ? 1 : -1 });
    const cases: { name: string; stage?: number; setup: (sim: DuelSim) => void; i0?: (t: number) => FighterInput; i1?: (t: number) => FighterInput; when: (sim: DuelSim) => boolean }[] = [
      { name: 'clash', setup: (s) => { place(s, 1.2); winding(s, 0, 'heavy', 0); winding(s, 1, 'heavy', 1); }, i0: (t) => I({ light: t % 4 === 0 }), i1: (t) => I({ heavy: t % 5 === 0 }), when: (s) => s.state.clashTicks > 0 && s.state.clash !== 0 },
      { name: 'burst', setup: (s) => { place(s, 1); s.state.fighters[1].meter = 90; }, i0: (t) => I({ light: t % 2 === 0 }), i1: (t) => I(t === 12 ? { block: true, special: true } : {}), when: (s) => s.state.fighters[1].state === 'burst' },
      { name: 'taunt', setup: (s) => place(s, 8), i0: tap(BOTH), i1: busy, when: (s) => s.state.fighters[0].state === 'taunt' },
      { name: 'grab', setup: (s) => { place(s, 5); s.state.fighters[0].x = -0.6; }, i0: tap(BOTH), i1: busy, when: (s) => s.state.fighters[0].state === 'grab' },
      { name: 'holding', setup: (s) => { place(s, 5); s.state.fighters[0].x = -0.6; }, i0: (t) => I(t === 0 ? BOTH : t < 50 ? { x: 1 } : { light: t === 60 }), i1: busy, when: (s) => s.state.fighters[0].holding >= 0 },
      { name: 'flying', setup: (s) => { s.state.fighters[0].x = -0.6; s.state.fighters[1].x = 6; }, i0: (t) => I(t === 0 ? BOTH : { heavy: t === 20 }), i1: none, when: (s) => s.state.props.some((p) => p.kind === 'throwable' && p.state === 'flying') },
      { name: 'sliding', stage: 1, setup: (s) => { s.state.fighters[0].x = -1; s.state.fighters[1].x = 6; }, i0: (t) => I({ light: t === 0 || t === 40 }), i1: none, when: (s) => s.state.props.some((p) => p.kind === 'explosive' && p.state === 'flying') },
      { name: 'hazard', stage: 2, setup: (s) => { s.state.fighters[0].x = 1; s.state.fighters[1].x = 5.5; for (const p of s.state.props) if (p.kind === 'hazard') p.ticks = 700; }, i0: busy, i1: none, when: (s) => s.state.props.some((p) => p.state === 'active') },
      { name: 'finale', setup: (s) => { place(s, 1); s.state.fighters[0].wins = 1; s.state.fighters[1].health = 1; }, i0: (t) => I({ light: t === 0 || t === 60 }), i1: busy, when: (s) => s.state.phase === 'finale' && s.state.fighters[0].move === null },
      { name: 'finisher', setup: (s) => { place(s, 1); s.state.fighters[0].wins = 1; s.state.fighters[1].health = 1; }, i0: (t) => I({ light: t === 0 || t === 60 }), i1: busy, when: (s) => s.state.fighters[0].move === 'finisher' },
    ];
    for (const c of cases) {
      const ref = fight('helia', 'ironroot', { stage: c.stage });
      c.setup(ref);
      const i0 = c.i0 ?? none, i1 = c.i1 ?? none, N = 300;
      const snaps: [number, Uint8Array][] = [], events: DuelEvent[][] = [];
      for (let t = 0; t < N; t++) {
        if (c.when(ref)) snaps.push([t, ref.save()]);
        events.push(ref.step([i0(t), i1(t)]));
      }
      expect(snaps.length, c.name).toBeGreaterThan(5);
      const end = Array.from(ref.save());
      for (const [t, snap] of snaps.filter((_, k) => k % 5 === 0 || k === snaps.length - 1)) {
        const other = new DuelSim({ fighters: [0, 1], roundsToWin: 2, roundSeconds: 99, seed: 77, stage: c.stage });
        other.load(snap);
        expect(Array.from(other.save()), c.name).toEqual(Array.from(snap));
        for (let k = t; k < N; k++) expect(other.step([i0(k), i1(k)]), `${c.name} ${t} ${k}`).toEqual(events[k]);
        expect(Array.from(other.save()), c.name).toEqual(end);
        expect(other.state).toEqual(ref.state);
      }
    }
  }, 60000);
});

describe('the ends of a stage', () => {
  const goesOff = (ev: DuelEvent[]) => ev.filter((e): e is Extract<DuelEvent, { type: 'hazard' }> => e.type === 'hazard' && endOf(e) !== 0);
  /** Fighter `by` has just sent the other one flying at the wall on `side` with `vx`. */
  function sent(stage: number, side: -1 | 1, by: 0 | 1 = 0, vx = 9, opts: { practice?: boolean } = {}) {
    const sim = fight('zephyra', 'helia', { stage, ...opts });
    throwAt(sim, side, by, vx);
    return sim;
  }
  function throwAt(sim: DuelSim, side: -1 | 1, by: 0 | 1, vx: number) {
    const a = sim.state.fighters[by], b = sim.state.fighters[1 - by];
    Object.assign(a, { x: side * 6, y: 0, vx: 0, vy: 0, state: 'idle', move: null });
    Object.assign(b, { x: side * 8.4, y: 1, vx: side * vx, vy: 2, state: 'launched', stateTicks: 0, wbArm: 1, wbUsed: 0, gbUsed: 0, kdOnLand: 1, taken: 0, juggle: 0 });
  }

  it('every stage has its own, with a reaction no other has, for about the damage of one heavy blow', () => {
    expect(END_HAZARDS.length).toBe(STAGE_LIST.length);
    expect(new Set(END_HAZARDS.map((h) => h.kind)).size).toBe(STAGE_LIST.length);
    for (const h of END_HAZARDS) { expect(h.dmg).toBeGreaterThanOrEqual(50); expect(h.dmg).toBeLessThanOrEqual(85); expect(h.hint.length).toBeGreaterThan(20); }
  });

  it('goes off once for a body that meets it hard enough, on either side, whoever threw it, for the same damage', () => {
    for (let stage = 0; stage < STAGE_LIST.length; stage++) for (const side of [-1, 1] as const) for (const by of [0, 1] as const) {
      const sim = sent(stage, side, by), him = sim.state.fighters[1 - by], tag = `${stage} ${side} ${by}`;
      const ev = run(sim, 150);
      expect(goesOff(ev).map((e) => [endOf(e), e.x, e.stage]), tag).toEqual([[side, side * STAGE_HALF, 'active']]);
      expect(hits(ev).map((h) => [h.by, h.damage]), tag).toEqual([[by, END_HAZARDS[stage].dmg]]);
      expect(him.health, tag).toBe(him.maxHealth - END_HAZARDS[stage].dmg);
      expect(count(ev, 'wallBounce'), tag).toBe(1);
      expect(sim.state.ends[side < 0 ? 0 : 1], tag).toBeGreaterThan(END_REST - 160);
      expect(sim.state.ends[side < 0 ? 1 : 0], tag).toBe(0);
      expect(['idle', 'getup', 'down'], tag).toContain(him.state);
    }
  });

  it('is the same thing mirrored at the other end', () => {
    for (let stage = 0; stage < STAGE_LIST.length; stage++) {
      const l = sent(stage, -1), r = sent(stage, 1);
      for (let t = 0; t < 120; t++) {
        l.step([NO_INPUT, NO_INPUT]); r.step([NO_INPUT, NO_INPUT]);
        const a = l.state.fighters[1], b = r.state.fighters[1];
        expect([-a.x, a.y, a.state, a.health], `${stage} ${t}`).toEqual([b.x, b.y, b.state, b.health]);
      }
    }
  });

  it('is not set off by a soft landing, by walking or being pushed into it, or while it is used up', () => {
    const soft = sent(0, 1, 0, END_SPEED - 0.5), ev = run(soft, 60);
    expect(count(ev, 'wallBounce')).toBe(1);
    expect(goesOff(ev)).toEqual([]);
    expect(soft.state.ends).toEqual([0, 0]);
    // A heavy that only shoves them along the floor: off the wall they come, but that is all.
    const shove = fight('ironroot', 'zephyra');
    shove.state.fighters[0].x = 6.9; shove.state.fighters[1].x = 8.3;
    const pushed = run(shove, 40, tap({ heavy: true }));
    expect(count(pushed, 'wallBounce')).toBe(1);
    expect(goesOff(pushed)).toEqual([]);
    const walk = fight('zephyra', 'helia');
    walk.state.fighters[0].x = 4; walk.state.fighters[1].x = 8;
    expect(goesOff(run(walk, 90, NO_INPUT, I({ x: 1 })))).toEqual([]);
    expect(walk.state.fighters[1].x).toBe(STAGE_HALF);

    const sim = sent(0, 1);
    expect(goesOff(run(sim, 150)).length).toBe(1);
    const health = sim.state.fighters[1].health;
    throwAt(sim, 1, 0, 9);
    const again = run(sim, 90);
    expect(count(again, 'wallBounce')).toBe(1); // a wall like any other
    expect(goesOff(again)).toEqual([]);
    expect(sim.state.fighters[1].health).toBe(health);
    // The one at the other end has not been touched.
    throwAt(sim, -1, 0, 9);
    expect(goesOff(run(sim, 90)).map(endOf)).toEqual([-1]);
  });

  it('comes back after its time, is ready again in a new round, and quickly in training', () => {
    const sim = sent(1, 1);
    while (!sim.state.ends[1]) sim.step([NO_INPUT, NO_INPUT]);
    expect(sim.state.ends[1]).toBeGreaterThan(END_REST - 3);
    let n = 0;
    while (sim.state.ends[1] > 0) { sim.step([NO_INPUT, NO_INPUT]); n++; }
    expect(n).toBeGreaterThan(END_REST - 5);
    expect(n).toBeLessThan(END_REST + 40);
    throwAt(sim, 1, 0, 9);
    expect(goesOff(run(sim, 60)).length).toBe(1);
    sim.state.fighters[1].health = 0;
    while (sim.state.round === 1) sim.step([NO_INPUT, NO_INPUT]);
    expect(sim.state.ends).toEqual([0, 0]);
    const tr = sent(1, 1, 0, 9, { practice: true });
    run(tr, 30);
    expect(tr.state.ends[1]).toBeGreaterThan(0);
    expect(tr.state.ends[1]).toBeLessThanOrEqual(END_REST / 4);
  });

  it('never takes the last of anybody, and stays out of a round that is over', () => {
    const sim = sent(2, 1);
    sim.state.fighters[1].health = 20;
    const ev = run(sim, 30);
    expect(goesOff(ev).length).toBe(1);
    expect(sim.state.fighters[1].health).toBe(1);
    expect(sim.state.phase).toBe('fight');
    const over = sent(2, 1);
    over.state.fighters[1].health = 0;
    expect(goesOff(run(over, 60))).toEqual([]);
  });

  it('is reached by real blows: a throw that lets go at the wall, a charge, a won clash of strength; and is part of the combo', () => {
    const thrown = fight('zephyra', 'helia', { stage: 3 });
    thrown.state.fighters[0].x = 7.6; thrown.state.fighters[1].x = 8.6;
    const ev = run(thrown, 120, tap({ heavy: true, x: 1 }));
    expect(count(ev, 'throw')).toBe(1);
    expect(goesOff(ev).length).toBe(1);
    expect(hits(ev, 0).length).toBe(2);
    expect(hits(ev, 0)[1].damage).toBeLessThan(END_HAZARDS[3].dmg); // scaled like a second hit
    const charge = fight('ironroot', 'zephyra', { stage: 4 });
    charge.state.fighters[0].x = 5; charge.state.fighters[1].x = 7;
    expect(goesOff(run(charge, 60, tap({ special: true, x: 1 }))).length).toBe(1);
  });

  it('leaves each its own opening', () => {
    /** What becomes of whoever is thrown into it, until they can act again. */
    const seen = STAGE_LIST.map((_, stage) => {
      const sim = sent(stage, 1), b = sim.state.fighters[1], went: string[] = [];
      let top = 0, down = 0, off = 0, open = 0, far = 9;
      for (let t = 0; t < 200; t++) {
        sim.step([NO_INPUT, NO_INPUT]);
        if (!sim.state.ends[1] || sim.state.hitstop > 0) continue;
        if (went[went.length - 1] !== b.state) went.push(b.state);
        if (b.state === 'idle') break;
        top = Math.max(top, b.y); far = Math.min(far, b.x);
        if (b.state === 'down') down++;
        if (b.state === 'stagger' && b.y <= 0) open++;
        if (b.y > 0) off++;
      }
      return { went, top, down, off, open, far };
    });
    const [shock, blast, hurl, floor, slam, wash] = seen;
    expect(shock.went).toEqual(['stagger', 'idle']); expect(shock.open).toBeGreaterThan(30); expect(shock.far).toBeGreaterThan(8);
    expect(blast.top).toBeGreaterThan(3); expect(blast.top).toBeGreaterThan(Math.max(hurl.top, floor.top, slam.top, wash.top)); expect(blast.off).toBeGreaterThan(45);
    expect(hurl.far).toBeLessThan(5);
    expect(floor.down).toBeGreaterThan(blast.down + 20);
    expect(slam.top).toBeGreaterThan(1); expect(slam.far).toBeGreaterThan(6);
    expect(wash.went).toEqual(['launched', 'stagger', 'idle']); expect(wash.far).toBeLessThan(7); expect(wash.open).toBeGreaterThan(20);
    // And whoever sent them there can do something about it: three seconds of walking in and swinging lands on all but the floored one (the one that is hurled away comes to those who kept their distance).
    for (let stage = 0; stage < STAGE_LIST.length; stage++) {
      const sim = sent(stage, 1), [a, b] = sim.state.fighters;
      a.x = END_HAZARDS[stage].kind === 'hurl' ? 4.4 : 7.2;
      let more = 0;
      for (let t = 0; t < 180 && b.state !== 'idle' && b.state !== 'down'; t++) {
        const d = b.x - a.x, open = sim.state.ends[1] > 0 && Math.abs(d) < 1.3 && b.y < 1.5;
        more += hits(sim.step([I({ x: Math.abs(d) > 1 ? Math.sign(d) as -1 | 1 : 0, light: open && t % 2 === 0 }), NO_INPUT]), 0).filter((h) => !h.projectile).length;
      }
      if (END_HAZARDS[stage].kind === 'floor') expect(more).toBe(0); else expect(more, END_HAZARDS[stage].kind).toBeGreaterThan(0);
    }
  });

  it('saves and loads in the middle of everything it does, and while it comes back', () => {
    for (let stage = 0; stage < STAGE_LIST.length; stage++) {
      const sim = sent(stage, 1), snaps: [number, Uint8Array][] = [], evs: DuelEvent[][] = [], N = 170;
      for (let t = 0; t < N; t++) { if (t % 6 === 0) snaps.push([t, sim.save()]); evs.push(sim.step([I({ x: 1, light: t % 9 === 0 }), NO_INPUT])); }
      expect(goesOff(evs.flat()).length).toBe(1);
      const end = Array.from(sim.save());
      expect(sim.state.ends[1]).toBeGreaterThan(0);
      for (const [t, snap] of snaps) {
        const other = new DuelSim({ fighters: [1, 2], roundsToWin: 2, roundSeconds: 99, seed: 5, stage });
        other.load(snap);
        expect(Array.from(other.save())).toEqual(Array.from(snap));
        for (let k = t; k < N; k++) expect(other.step([I({ x: 1, light: k % 9 === 0 }), NO_INPUT]), `${stage} ${t} ${k}`).toEqual(evs[k]);
        expect(Array.from(other.save())).toEqual(end);
        expect(other.state).toEqual(sim.state);
      }
    }
  });

  it('gets an event of its own, told apart from those of the objects', () => {
    expect([END_ID, END_ID + 1, 1, 7].map((id) => endOf({ id }))).toEqual([-1, 1, 0, 0]);
    for (const [stage, props] of STAGE_PROPS.entries()) expect(props.length, `${stage}`).toBeLessThan(END_ID);
  });

  it('the computer uses it: matches on every stage end as they should, with the hazards going off in them, but not all the time', () => {
    const rate: string[] = [];
    for (let stage = 0; stage < STAGE_LIST.length; stage++) {
      let off = 0, rounds = 0;
      const sides = [0, 0];
      for (let k = 0; k < 8; k++) {
        const r = playMatch([(k * 3 + stage) % ROSTER.length, (k * 5 + 1) % ROSTER.length], [computer(k % 2 ? 0.6 : 1, k + 1), computer(k % 2 ? 1 : 0.6, k + 50)], {
          seed: 40 + k, stage, watch: (_, ev) => { for (const e of goesOff(ev)) { off++; sides[endOf(e) < 0 ? 0 : 1]++; } },
        });
        expect(r.winner, `${stage} ${k}`).not.toBe(-1);
        rounds += r.rounds.length;
      }
      expect(off, STAGE_LIST[stage].name).toBeGreaterThan(0);
      expect(off / rounds, STAGE_LIST[stage].name).toBeLessThan(3);
      rate.push(`${END_HAZARDS[stage].kind} ${(off / rounds).toFixed(2)} (${sides.join(' left, ')} right)`);
    }
    console.log(`end hazards per round: ${rate.join('; ')}`);
  }, 120000);

  it('the computer prefers what sends a rival flying when a hazard is ready behind them, and keeps its own back off one', () => {
    /** Share of its openers that can send them into it, with the hazards ready or not. */
    const watch = (ready: boolean, mine: number, theirs: number) => {
      let good = 0, all = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const sim = fight(seed % FIGHTERS.length, 'helia', { seed }), cpu = computer(1, seed * 7), [a, b] = sim.state.fighters;
        if (!ready) bare(sim);
        a.x = mine; b.x = theirs;
        for (let t = 0; t < 260; t++) {
          if (Math.abs(b.x - theirs) > 0.4 && b.state === 'idle') b.x = theirs;
          const ev = sim.step([cpu(sim.state, 0), NO_INPUT]);
          for (const e of ev) if (e.type === 'swing' && e.by === 0 && !['light2', 'light3', 'heavy2', 'airLight', 'airHeavy'].includes(e.slot)) { all++; if (['dashAttack', 'forwardHeavy', 'throw', 'special2'].includes(e.slot)) good++; }
        }
      }
      return good / all;
    };
    const yes = watch(true, 3.2, 6.2), no = watch(false, 3.2, 6.2);
    console.log(`openers that send them flying: ${(yes * 100).toFixed(1)}% with it ready, ${(no * 100).toFixed(1)}% without`);
    expect(yes).toBeGreaterThan(no);
    /** Share of its time it spends right in front of the wall at its back, against somebody who fights. */
    const cornered = (ready: boolean) => {
      let near = 0, n = 0;
      for (let seed = 1; seed <= 120; seed++) {
        const sim = fight(seed % FIGHTERS.length, (seed * 3 + 1) % FIGHTERS.length, { seed }), cpus = [computer(1, seed * 7), computer(0.6, seed * 11)], [a, b] = sim.state.fighters;
        a.x = -6; b.x = -3;
        for (let t = 0; t < 400 && sim.state.phase === 'fight'; t++) {
          if (!ready) bare(sim); else sim.state.ends = [0, 0];
          sim.step([cpus[0](sim.state, 0), cpus[1](sim.state, 1)]);
          if (a.x < b.x && a.x < -6.4 && ['idle', 'walk', 'crouch', 'block', 'crouchBlock', 'dash', 'jump'].includes(a.state)) near++;
          n++;
        }
      }
      return near / n;
    };
    const near = cornered(true), nearNot = cornered(false);
    console.log(`time on its feet with its back right at the wall: ${(near * 100).toFixed(1)}% with the hazard ready, ${(nearNot * 100).toFixed(1)}% without`);
    expect(near).toBeLessThan(nearNot);
  }, 60000);
});

describe('CPU', () => {
  it('is deterministic per memory seed and only presses buttons it can release', () => {
    const sim = fight('foldwalker', 'tessel');
    const m = newCpuMemory(77), m2 = newCpuMemory(77);
    for (let t = 0; t < 600; t++) {
      const a = cpuInput(sim.state, 0, 0.6, m);
      const b = cpuInput(sim.state, 0, 0.6, m2);
      expect(b).toEqual(a);
      sim.step([a, cpuInput(sim.state, 1, 0.6, newCpuMemory(t))]);
    }
  });

  /** Every pairing at each skill of the menu, played once and used by several tests below. */
  const batches = new Map<number, { batch: Batch; bad: string[] }>();
  const SEEDS = 3;
  function played(skill: number) {
    const old = batches.get(skill);
    if (old) return old;
    const bad: string[] = [];
    const batch = playAll({
      seeds: SEEDS,
      hands: (_side, seed) => computer(skill, seed),
      each: (r, a, b, seed) => {
        const [f0, f1] = r.sim.state.fighters;
        if (r.winner < 0 || Math.abs(f0.x) > STAGE_HALF || Math.abs(f1.x) > STAGE_HALF || Math.abs(f0.x - f1.x) > MAX_GAP + 1e-9) bad.push(`${a} v ${b} seed ${seed}`);
      },
    });
    const made = { batch, bad };
    batches.set(skill, made);
    return made;
  }

  it('the same seeds play the same match, whatever else has been played', () => {
    const once = () => { const r = playMatch([2, 5], [computer(0.6, 31), computer(1, 32)], { seed: 8, stage: 1 }); return [r.ticks, Array.from(r.sim.save())]; };
    const first = once();
    playMatch([1, 1], [computer(1, 3), computer(0.25, 4)], { seed: 2 });
    expect(once()).toEqual(first);
  });

  it('never acts on anything about the rival, the shots or the stage before its reaction delay has passed', () => {
    let changed = 0;
    for (const [skill, hands] of SKILLS) {
      const soonest = hands.delay - hands.spread;
      expect(soonest).toBeGreaterThanOrEqual(9);
      const after: number[] = [];
      for (let seed = 1; seed <= 42; seed++) {
        const a = seed % 7, b = (seed * 3 + 1) % 7, mems = [newCpuMemory(seed), newCpuMemory(seed)];
        const sim = fight(a, b, { seed, stage: seed % 4 });
        const other = computer(0.6, seed + 500);
        const cut = 120 + seed * 9;
        let t = 0;
        for (; t < cut && sim.state.phase === 'fight'; t++) {
          const mine = cpuInput(sim.state, 0, skill, mems[0]);
          cpuInput(sim.state, 0, skill, mems[1]);
          sim.step([mine, other(sim.state, 1)]);
        }
        if (sim.state.phase !== 'fight') continue;
        // From here on one of the two looks at a different world: another rival, another shot, another stage.
        const world = structuredClone(sim.state) as typeof sim.state;
        let differs = -1;
        for (let k = 0; k < 90; k++) {
          const fake = structuredClone(sim.state) as typeof sim.state;
          Object.assign(fake.fighters[1], { x: -world.fighters[1].x, y: k % 40 / 20, state: k % 30 < 15 ? 'attack' : 'hit', move: k % 30 < 15 ? 'heavy' : null, stateTicks: k % 30, health: 1, meter: 100 });
          fake.projectiles = [{ id: 999, owner: 1, kind: 'blast', x: fake.fighters[0].x + 1.5, y: 1.2, vx: -17, vy: 0, ticks: k, size: 0 }];
          for (const p of fake.props) if (p.kind === 'hazard') Object.assign(p, { state: 'warning', ticks: 30, x: fake.fighters[0].x });
          fake.hitstop = k % 5;
          const x = cpuInput(sim.state, 0, skill, mems[0]), y = cpuInput(fake, 0, skill, mems[1]);
          if (packInput(x) !== packInput(y)) { differs = k; break; }
          sim.step([x, other(sim.state, 1)]);
          if (sim.state.phase !== 'fight') break;
        }
        if (differs >= 0) { changed++; after.push(differs); }
      }
      expect(Math.min(...after), `skill ${skill}`).toBeGreaterThanOrEqual(soonest);
      // And it does look: sooner or later the other world shows in its hands.
      expect(after.length).toBeGreaterThan(20);
    }
    expect(changed).toBeGreaterThan(75);
  });

  it('cannot see which buttons the rival holds', () => {
    // The simulation keeps the last input and the buffers next to the public state: scrambling them must not matter.
    const KEYS = ['prev', 'bufIn', 'bufL', 'bufH', 'bufS', 'tapX', 'tapAge', 'dashBuf', 'dodgeBuf', 'downAge', 'burstBuf', 'chord', 'parryT', 'parryCd'];
    for (const skill of [0.25, 0.6, 1]) {
      const sim = fight('zephyra', 'ramjack', { stage: 1 }), m = newCpuMemory(5), blind = newCpuMemory(5), other = computer(1, 9);
      for (let t = 0; t < 900 && sim.state.phase === 'fight'; t++) {
        const fake = structuredClone(sim.state);
        KEYS.forEach((k, i) => { (fake.fighters[1] as unknown as Record<string, number>)[k] = (t * 7 + i * 13) % 11; });
        const a = cpuInput(sim.state, 0, skill, m);
        if (packInput(cpuInput(fake, 0, skill, blind)) !== packInput(a)) throw new Error(`peeked at tick ${t}, skill ${skill}`);
        sim.step([a, other(sim.state, 1)]);
      }
    }
  });

  it('sits out the first moments when it takes over in the middle of a fight', () => {
    const sim = fight('ironroot', 'helia'), m = newCpuMemory(2);
    for (let t = 0; t < 8; t++) { const i = cpuInput(sim.state, 0, 1, m); expect(i).toEqual(NO_INPUT); sim.step([i, NO_INPUT]); }
  });

  it('every part of the game is used at normal and at hard; easy leaves the hard things out', () => {
    const easy = useTable(played(0.25).batch), normal = useTable(played(0.6).batch), hard = useTable(played(1).batch);
    const row = (n: Record<string, number>) => MECHANICS.map((k) => `${k} ${n[k].toFixed(2)}`).join(', ');
    console.log(`uses per match and fighter\neasy:   ${row(easy)}\nnormal: ${row(normal)}\nhard:   ${row(hard)}`);
    for (const [name, n] of [['normal', normal], ['hard', hard]] as const) {
      for (const k of MECHANICS) expect(n[k], `${name}: ${k}`).toBeGreaterThan(0.03);
      for (const k of ['strings', 'launchers', 'throws', 'parries', 'dodges', 'crownLanded', 'specials'] as const) expect(n[k], `${name}: ${k}`).toBeGreaterThan(0.7);
    }
    for (const k of ['strings', 'airStrings', 'parries', 'escapes', 'bursts', 'dodges'] as const) expect(hard[k], k).toBeGreaterThan(easy[k] * 1.25);
    for (const k of ['airStrings', 'escapes'] as const) expect(easy[k], k).toBeLessThan(0.15);
    for (const skill of [0.25, 0.6, 1]) {
      const all = played(skill).batch.moves;
      for (const slot of MOVE_SLOTS) expect(all.reduce((n, m) => n + (m[slot] ?? 0), 0), `${slot} at ${skill}`).toBeGreaterThan(0);
    }
  }, 600000);

  it('a round breathes: no long silences, no turtling, no standing about, and no hero leans on one move', () => {
    for (const skill of [0.25, 0.6, 1]) {
      const { batch: b } = played(skill);
      expect(b.lulls.reduce((n, v) => n + v, 0) / b.lulls.length / 60, 'average longest silence').toBeLessThan(5);
      expect(Math.max(...b.lulls) / 60, 'longest silence').toBeLessThan(10);
      FIGHTERS.forEach((f, i) => {
        expect(b.guarding[i] / b.matches[i], `${f.id} guards`).toBeLessThan(0.25);
        expect(b.still[i] / b.matches[i], `${f.id} stands`).toBeLessThan(0.25);
        const all = Object.values(b.moves[i]).reduce((n, v) => n + v, 0);
        for (const [slot, n] of Object.entries(b.moves[i])) expect(n / all, `${f.id} ${slot}`).toBeLessThan(0.3);
      });
    }
  }, 600000);

  it('each hero fights like themselves', () => {
    const { batch: b } = played(0.6);
    const id = (f: FighterId) => idx(f);
    const share = (f: FighterId, ...slots: string[]) => { const m = b.moves[id(f)]; return slots.reduce((n, s) => n + (m[s] ?? 0), 0) / Object.values(m).reduce((n, v) => n + v, 0); };
    const most = (v: (f: FighterId) => number, n: number) => FIGHTERS.map((f) => f.id).sort((x, y) => v(y) - v(x)).slice(0, n).sort();
    const air = (f: FighterId) => b.air[id(f)] / b.matches[id(f)];
    const far = (f: FighterId) => b.distance[id(f)] / b.matches[id(f)];
    expect(most(air, 2)).toEqual(['helia', 'zephyra']); // she flies, she darts
    expect(most((f) => b.used[id(f)].dashes, 1)).toEqual(['zephyra']);
    expect(most((f) => share(f, 'throw', 'backThrow'), 2)).toEqual(['ironroot', 'ramjack']); // the clinch
    expect(most((f) => share(f, 'forwardHeavy'), 2)).toEqual(['ironroot', 'ramjack']);
    expect(most(far, 3)).toContain('helia');
    expect(most(far, 3)).toContain('foldwalker');
    expect(far('helia')).toBeGreaterThan(far('ironroot') + 0.2);
    expect(most((f) => share(f, 'special1', 'special2'), 3)).toEqual(['foldwalker', 'helia', 'tessel']); // beam, spear and step, tether and tiles
    expect(most((f) => share(f, 'heavy', 'heavy2', 'crouchHeavy'), 2)).toEqual(['foldwalker', 'thunderhead']); // the long weapons
  }, 600000);

  it('an average round between equals at normal skill lasts 45 to 60 seconds', () => {
    const mean = meanRound(played(0.6).batch);
    console.log(`average round at normal skill: ${mean.toFixed(1)} s over ${played(0.6).batch.rounds.length} rounds`);
    expect(mean).toBeGreaterThanOrEqual(45);
    expect(mean).toBeLessThanOrEqual(60);
  }, 600000);

  it('every pairing finishes, nobody leaves the stage, and no pairing is one-sided at any skill', () => {
    for (const skill of [0.25, 0.6, 1]) {
      const { batch: b, bad } = played(skill);
      expect(bad).toEqual([]);
      // Six matches say little about a pairing that looks lopsided: play on, up to fifty, until it looks even or has had its chance.
      for (let x = 0; x < FIGHTERS.length; x++) for (let y = x + 1; y < FIGHTERS.length; y++) {
        for (let seed = 101; b.games[x][y] < 50 && Math.abs(b.wins[x][y] / b.games[x][y] - 0.5) > 0.15; seed++) for (const [l, r] of [[x, y], [y, x]]) {
          const m = playMatch([l, r], [computer(skill, seed * 7 + l), computer(skill, seed * 13 + r)], { seed, stage: (seed + l + r) % 4 });
          const w = m.winner === 0 ? l : r;
          b.wins[w][w === l ? r : l]++;
          b.games[l][r]++; b.games[r][l]++;
        }
      }
      console.log(`skill ${skill}: win % (row beats column), 6 to 50 matches per pairing\n${winTable(b)}`);
      for (let x = 0; x < FIGHTERS.length; x++) for (let y = x + 1; y < FIGHTERS.length; y++) {
        const rate = b.wins[x][y] / b.games[x][y];
        expect(rate, `${FIGHTERS[x].id} v ${FIGHTERS[y].id} at ${skill}`).toBeGreaterThanOrEqual(0.2);
        expect(rate, `${FIGHTERS[x].id} v ${FIGHTERS[y].id} at ${skill}`).toBeLessThanOrEqual(0.8);
      }
    }
  }, 600000);

  /** Share of matches the first player wins: every hero against itself and another, on both sides. */
  const wins = (first: (seed: number) => Hands, second: (seed: number) => Hands) => {
    let won = 0, all = 0;
    for (let a = 0; a < FIGHTERS.length; a++) for (const step of [0, 3]) for (const side of [0, 1] as const) {
      const c = (a + step) % FIGHTERS.length, seed = 1 + a * 9 + step * 2 + side, one = first(seed * 31), two = second(seed * 47);
      const r = playMatch(side ? [c, a] : [a, c], side ? [two, one] : [one, two], { seed, stage: seed % 4 });
      if (r.winner === side) won++;
      all++;
    }
    return won / all;
  };

  it('the skills are clearly apart', () => {
    expect(wins((s) => computer(0.6, s), (s) => computer(0.25, s))).toBeGreaterThan(0.8);
    expect(wins((s) => computer(1, s), (s) => computer(0.6, s))).toBeGreaterThan(0.7);
    expect(wins((s) => computer(1, s), (s) => computer(0.25, s))).toBeGreaterThan(0.95);
  }, 300000);

  it('somebody who has just learnt the keys wins most matches on easy, some on normal and hardly any on hard', () => {
    const rate = [0.25, 0.6, 1].map((skill) => wins((s) => beginner(s), (s) => computer(skill, s)));
    console.log(`beginner wins: easy ${Math.round(rate[0] * 100)}%, normal ${Math.round(rate[1] * 100)}%, hard ${Math.round(rate[2] * 100)}%`);
    expect(rate[0]).toBeGreaterThan(0.7);
    expect(rate[1]).toBeGreaterThan(0.1);
    expect(rate[1]).toBeLessThan(0.6);
    expect(rate[2]).toBeLessThan(0.15);
  }, 300000);

  it('easy leaves openings after its own attacks and lets most mistakes go; hard does neither', () => {
    /** Of a rival's heavies that hit nothing, the share answered with a clean hit before they have recovered; and how long it stands idle after a strike of its own. */
    const look = (skill: number) => {
      let hit = 0, missed = 0, idle = 0, strikes = 0;
      for (let seed = 1; seed <= 56; seed++) {
        const sim = fight(seed % 7, idx('ironroot'), { seed }), cpu = computer(skill, seed * 3);
        let was = '', since = 0, open = 0;
        for (let t = 0; t < 1200 && sim.state.phase === 'fight'; t++) {
          const [a, b] = sim.state.fighters, dist = Math.abs(a.x - b.x);
          // The rival swings from just too far away, every so often.
          const swing = t % 100 === 0 && dist > 1.9 && dist < 3 && b.state === 'idle';
          const ev = sim.step([cpu(sim.state, 0), I({ heavy: swing })]);
          if (swing) { missed++; open = 1; } else if (open) {
            open++;
            if (hits(ev, 1).length) { open = 0; missed--; } else if (hits(ev, 0).some((e) => !e.blocked)) { hit++; open = 0; } else if (open > 42) open = 0;
          }
          if (was === 'attack' && a.state !== 'attack') { strikes++; since = 1; }
          if (since) { if (a.state === 'idle') idle++; else since = 0; }
          was = a.state;
        }
      }
      return { punished: hit / missed, idle: idle / strikes };
    };
    const easy = look(0.25), hard = look(1);
    console.log(`misses punished: easy ${Math.round(easy.punished * 100)}%, hard ${Math.round(hard.punished * 100)}%; ticks standing open after a strike: easy ${easy.idle.toFixed(1)}, hard ${hard.idle.toFixed(1)}`);
    expect(easy.idle).toBeGreaterThan(8);
    expect(easy.idle).toBeGreaterThan(hard.idle * 2);
    expect(hard.punished).toBeGreaterThan(easy.punished + 0.1);
    expect(hard.punished).toBeGreaterThan(0.6);
  });

  it('somebody who sits behind a guard, high or low, gets it broken and gets thrown; a robot that repeats itself loses to hard', () => {
    for (const down of [false, true]) for (const skill of [0.25, 0.6, 1]) {
      let breaks = 0, throws = 0, won = 0;
      for (let a = 0; a < FIGHTERS.length; a++) {
        const r = playMatch([a, 3], [computer(skill, a * 5 + 2), () => I({ block: true, down })], { seed: a + 1 });
        breaks += r.used[0].breaks; throws += r.used[0].throws; won += r.winner === 0 ? 1 : 0;
      }
      expect(breaks).toBeGreaterThan(7);
      expect(throws).toBeGreaterThan(7);
      expect(won).toBe(FIGHTERS.length);
    }
    const jumper: Hands = (s, me) => {
      const f = s.fighters[me], d = s.fighters[1 - me].x - f.x, x = Math.sign(d) as -1 | 0 | 1;
      return f.y > 0 ? I({ heavy: f.vy < 0 && Math.abs(d) < 1.6 }) : I({ x, up: Math.abs(d) < 3 && s.tick % 30 < 3 });
    };
    const thrower: Hands = (s, me) => { const d = s.fighters[1 - me].x - s.fighters[me].x; return I({ x: Math.sign(d) as -1 | 0 | 1, heavy: Math.abs(d) < 1.1 && s.tick % 16 < 3 }); };
    const shooter: Hands = (s) => I({ special: s.tick % 20 < 2 });
    for (const robot of [jumper, thrower, shooter]) expect(wins(() => robot, (s) => computer(1, s))).toBeLessThan(0.2);
  }, 300000);

  it('learns: a hard opponent is hit less by the fourth of the same attack in a row than by the first; easy hardly notices', () => {
    /** Share of jumping heavies that connect, by how many came before them. */
    const landed = (skill: number) => {
      const early = [0, 0], late = [0, 0];
      for (let seed = 1; seed <= 42; seed++) {
        const sim = fight(seed % 7, idx('ramjack'), { seed, practice: true }), cpu = computer(skill, seed * 17);
        let n = 0, up = false, got = false;
        for (let t = 0; t < 2400 && n < 9; t++) {
          const [a, b] = sim.state.fighters, d = a.x - b.x, x = Math.sign(d) as -1 | 0 | 1;
          const ev = sim.step([cpu(sim.state, 0), b.y > 0 ? I({ heavy: b.vy < -1 && Math.abs(d) < 1.7 }) : I({ x, up: Math.abs(d) < 2.9 && t % 6 < 2 })]);
          if (ev.some((e) => e.type === 'swing' && e.by === 1 && e.slot === 'airHeavy')) { up = true; got = false; }
          if (up && hits(ev, 1).some((e) => !e.blocked)) got = true;
          if (up && sim.state.fighters[1].y <= 0) { up = false; const to = n < 3 ? early : late; to[1]++; if (got) to[0]++; n++; }
        }
      }
      return [early[0] / early[1], late[0] / late[1]];
    };
    const [first, later] = landed(1), [, easyLater] = landed(0.25);
    console.log(`jump-ins that land: hard ${Math.round(first * 100)}% of the first three, ${Math.round(later * 100)}% after that; easy ${Math.round(easyLater * 100)}% after the first three`);
    expect(later).toBeLessThan(first);
    expect(later).toBeLessThan(easyLater * 0.8);
  });

  it('mashes a clash at a human rate', () => {
    for (const [skill, lo, hi] of [[0.25, 2.5, 5], [0.6, 4, 7.5], [1, 5.5, 9.5]]) {
      const sim = fight('ironroot', 'ramjack'), m = newCpuMemory(3);
      let presses = 0, ticks = 0, held = 0;
      const [a, b] = sim.state.fighters;
      for (let t = 0; t < 300; t++) {
        Object.assign(a, { state: 'clash' }); Object.assign(b, { state: 'clash' });
        const s = structuredClone(sim.state);
        s.tick = 1000 + t;
        const i = cpuInput(s, 0, skill, m), now = (i.light ? 1 : 0) | (i.heavy ? 2 : 0);
        if (t > 60) { ticks++; if (now & ~held) presses++; }
        held = now;
      }
      const rate = presses / ticks * 60;
      expect(rate).toBeGreaterThan(lo);
      expect(rate).toBeLessThan(hi);
    }
  });

  it('ends a won match with the finisher', () => {
    const { used, matches } = played(1).batch;
    expect(used.reduce((n, u) => n + u.finishers, 0)).toBeGreaterThan(0.9 * matches.reduce((n, v) => n + v, 0) / 2);
  }, 600000);

  it("the training partner's three jobs work from its buttons alone: standing, holding a guard, and a heavy on a timer that can be parried and dodged", () => {
    // view/practice.ts drives the partner with plain inputs in a practice match; this is what its lesson counts on.
    const you = { block: (startup: number, t: number) => I({ block: t >= startup - 4 && t < startup + 2 }), dodge: (startup: number, t: number) => I({ down: t === startup - 8 || t === startup - 5 }) };
    for (const f of FIGHTERS) for (const how of ['block', 'dodge'] as const) {
      const sim = fight('zephyra', f.id, { practice: true });
      place(sim, 1.3);
      const S = MOVES[f.id].heavy.startup;
      const ev = run(sim, 60, (t) => you[how](S, t - 1), (t) => I({ heavy: t === 0 }));
      if (how === 'block') expect(count(ev, 'parry'), f.id).toBe(1);
      else { expect(count(ev, 'dodge'), f.id).toBe(1); expect(hits(ev, 1).length, f.id).toBe(0); }
    }
    const sim = fight('zephyra', 'helia', { practice: true });
    place(sim, 2);
    expect(count(run(sim, 60, (t) => I({ x: 1, heavy: t === 0 }), I({ block: true })), 'guardBreak')).toBe(1);
  });
});
