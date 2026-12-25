import { describe, expect, it } from 'vitest';
import { DuelSim } from '../src/games/duel/sim/duel';
import { MOVES, MOVE_DATA } from '../src/games/duel/sim/moves';
import { cpuInput, newCpuMemory } from '../src/games/duel/sim/ai';
import { FIGHTERS, type FighterId } from '../src/games/duel/config/fighters';
import {
  MAX_GAP, MAX_METER, MOVE_SLOTS, NO_INPUT, STAGE_HALF,
  type DuelEvent, type FighterInput, type FighterState, type ProjectileKind,
} from '../src/games/duel/sim/types';

const ANIMS = ['jab', 'strike', 'kick', 'sweep', 'uppercut', 'overhead', 'lunge', 'spin', 'slam', 'cast', 'throw', 'airkick', 'dive', 'flurry', 'vanish', 'crown',
  'slash', 'stab', 'toss', 'eyebeam', 'tether', 'summon', 'blast', 'rise', 'salvo'];
const idx = (id: FighterId) => FIGHTERS.findIndex((f) => f.id === id);
const I = (o: Partial<FighterInput>): FighterInput => ({ ...NO_INPUT, ...o });

/** A sim already past the intro, both fighters idle. */
function fight(a: FighterId | number, b: FighterId | number, opts: { roundsToWin?: number; roundSeconds?: number; seed?: number } = {}) {
  const sim = new DuelSim({
    fighters: [typeof a === 'number' ? a : idx(a), typeof b === 'number' ? b : idx(b)],
    roundsToWin: opts.roundsToWin ?? 2, roundSeconds: opts.roundSeconds ?? 99, seed: opts.seed ?? 1,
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

/** Step `n` ticks with fixed inputs (or a function of the tick); collect the events. */
function run(sim: DuelSim, n: number, i0: FighterInput | ((t: number) => FighterInput) = NO_INPUT, i1: FighterInput | ((t: number) => FighterInput) = NO_INPUT) {
  const ev: DuelEvent[] = [];
  for (let t = 0; t < n; t++) ev.push(...sim.step([typeof i0 === 'function' ? i0(t) : i0, typeof i1 === 'function' ? i1(t) : i1]));
  return ev;
}
/** Press a button for one tick, holding `hold` the whole time. */
const tap = (press: Partial<FighterInput>, hold: Partial<FighterInput> = {}) => (t: number) => I(t === 0 ? { ...hold, ...press } : hold);
const hits = (ev: DuelEvent[], by?: 0 | 1) => ev.filter((e): e is Extract<DuelEvent, { type: 'hit' }> => e.type === 'hit' && (by === undefined || e.by === by));

function cpuMatch(a: number, b: number, seed: number, skill = 0.7, roundSeconds = 60) {
  const sim = new DuelSim({ fighters: [a, b], roundsToWin: 2, roundSeconds, seed });
  const m0 = newCpuMemory(seed * 7 + 1), m1 = newCpuMemory(seed * 13 + 5);
  let ticks = 0, maxAbsX = 0, maxGap = 0;
  while (sim.state.phase !== 'matchEnd' && ticks < 60 * 60 * 10) {
    sim.step([cpuInput(sim.state, 0, skill, m0), cpuInput(sim.state, 1, skill, m1)]);
    const [f0, f1] = sim.state.fighters;
    maxAbsX = Math.max(maxAbsX, Math.abs(f0.x), Math.abs(f1.x));
    maxGap = Math.max(maxGap, Math.abs(f0.x - f1.x));
    ticks++;
  }
  return { sim, ticks, maxAbsX, maxGap };
}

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
      expect(set.light.startup).toBeGreaterThanOrEqual(4);
      expect(set.light.startup).toBeLessThanOrEqual(6);
      expect(set.light.damage).toBeGreaterThanOrEqual(35);
      expect(set.light.damage).toBeLessThanOrEqual(50);
      expect(set.heavy.startup).toBeGreaterThanOrEqual(9);
      expect(set.heavy.startup).toBeLessThanOrEqual(14);
      expect(set.heavy.damage).toBeGreaterThanOrEqual(80);
      expect(set.heavy.damage).toBeLessThanOrEqual(120);
      for (const s of ['special1', 'special2'] as const) {
        expect(set[s].damage, `${f.id}.${s}`).toBeGreaterThanOrEqual(50);
        expect(set[s].damage, `${f.id}.${s}`).toBeLessThanOrEqual(150);
      }
      expect(set.crownArt.damage).toBeGreaterThanOrEqual(280);
      expect(set.crownArt.damage).toBeLessThanOrEqual(360);
      expect(set.throw.anim).toBe('throw');
      expect(set.crouchHeavy.anim === 'sweep' || set.crouchHeavy.anim === 'uppercut').toBe(true);
    }
    const anims = (slot: 'special1' | 'special2' | 'crownArt') => FIGHTERS.map((f) => MOVES[f.id][slot].anim);
    expect(anims('special1')).toEqual(['summon', 'toss', 'eyebeam', 'stab', 'tether', 'blast']);
    expect(anims('special2')).toEqual(['lunge', 'dive', 'rise', 'vanish', 'cast', 'flurry']);
    expect(MOVES.ramjack.crownArt.anim).toBe('salvo');
    expect(FIGHTERS.map((f) => MOVES[f.id].special1.projectile)).toEqual(['boulder', 'knife', 'beam', undefined, 'tether', 'blast']);
    expect(FIGHTERS.map((f) => MOVES[f.id].crownArt.projectile)).toEqual(['spike', undefined, 'beam', undefined, 'hive', 'rocket']);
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
    expect(h[1].damage).toBe(Math.round(MOVES.tessel.heavy.damage * 0.85));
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
    // Nobody else can.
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

  it('Sunlance hits several times and shoves the rival back; it stops at them; she cannot move', () => {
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
    expect(b.x - bx).toBeGreaterThan(1.2);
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
    expect((b as FighterState & { stun: number }).stun).toBeGreaterThan(30);
    expect(sim.state.projectiles.length).toBe(0);
    expect(hits(ev, 0)[0].damage).toBeLessThanOrEqual(50);
    const more = run(sim, 60, (k) => I(k % 12 === 0 ? { light: true } : k % 12 === 6 ? { heavy: true } : {}));
    expect(hits(more, 0).filter((h) => !h.blocked).length).toBeGreaterThanOrEqual(2);
    expect(more.some((e) => e.type === 'hit' && e.damage > 60)).toBe(true);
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

    const s2 = fight('ramjack', 'helia');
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
    expect([...kindsSeen].sort()).toEqual(['beam', 'blast', 'boulder', 'hive', 'knife', 'rocket', 'spike', 'swarm', 'tether']);
    for (const st of ['hover', 'pulled', 'wallBounce', 'launched', 'down']) expect(statesSeen).toContain(st);
  }, 30000);
});

describe('rounds', () => {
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

  it('a strong CPU beats a weak one', () => {
    let strong = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const fa = seed % 6, fb = (seed + 2) % 6;
      for (const side of [0, 1] as const) {
        const sim = new DuelSim({ fighters: side === 0 ? [fa, fb] : [fb, fa], roundsToWin: 2, roundSeconds: 60, seed });
        const m0 = newCpuMemory(seed), m1 = newCpuMemory(seed + 100);
        while (sim.state.phase !== 'matchEnd') {
          sim.step([cpuInput(sim.state, 0, side === 0 ? 1 : 0, m0), cpuInput(sim.state, 1, side === 0 ? 0 : 1, m1)]);
        }
        if (sim.state.matchWinner === side) strong++;
      }
    }
    expect(strong).toBeGreaterThanOrEqual(9); // of 12
  });

  it('three skill levels are clearly apart', () => {
    const beats = (hi: number, lo: number) => {
      let won = 0;
      for (let seed = 1; seed <= 5; seed++) for (let a = 0; a < 6; a++) for (const side of [0, 1] as const) {
        const sim = new DuelSim({ fighters: [a, a], roundsToWin: 2, roundSeconds: 60, seed });
        const m0 = newCpuMemory(seed * 11 + a), m1 = newCpuMemory(seed * 17 + a);
        while (sim.state.phase !== 'matchEnd') sim.step([cpuInput(sim.state, 0, side ? lo : hi, m0), cpuInput(sim.state, 1, side ? hi : lo, m1)]);
        if (sim.state.matchWinner === side) won++;
      }
      return won / 60;
    };
    expect(beats(0.7, 0.3)).toBeGreaterThan(0.65);
    expect(beats(1, 0.7)).toBeGreaterThan(0.6);
  }, 60000);

  it('every pairing finishes, nobody leaves the stage, and no pairing is one-sided', () => {
    const n = FIGHTERS.length;
    const SEEDS = 20;
    const wins: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    const games: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let seed = 1; seed <= SEEDS; seed++) {
      const r = cpuMatch(a, b, seed);
      expect(r.sim.state.phase, `${a} v ${b} seed ${seed}`).toBe('matchEnd');
      expect(r.maxAbsX).toBeLessThanOrEqual(STAGE_HALF);
      expect(r.maxGap).toBeLessThanOrEqual(MAX_GAP + 1e-9);
      const w = r.sim.state.matchWinner;
      // Count each match for both fighters of the pairing, whichever side they started on.
      wins[a][b] += w === 0 ? 1 : 0;
      wins[b][a] += w === 1 ? 1 : 0;
      games[a][b]++;
      games[b][a]++;
    }
    const names = FIGHTERS.map((f) => f.id.padEnd(7));
    const lines = ['win % (row beats column), ' + 2 * SEEDS + ' matches per pairing', '        ' + names.join(' ')];
    for (let a = 0; a < n; a++) lines.push(names[a] + ' ' + wins[a].map((w, b) => (a === b ? '  -    ' : `${Math.round((100 * w) / games[a][b])}%`.padEnd(7))).join(' '));
    console.log(lines.join('\n'));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const rate = wins[a][b] / games[a][b];
      expect(rate, `${FIGHTERS[a].id} v ${FIGHTERS[b].id}`).toBeGreaterThanOrEqual(0.15);
      expect(rate, `${FIGHTERS[a].id} v ${FIGHTERS[b].id}`).toBeLessThanOrEqual(0.85);
    }
  }, 120000);
});
