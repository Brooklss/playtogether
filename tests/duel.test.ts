import { describe, expect, it } from 'vitest';
import { DuelSim } from '../src/games/duel/sim/duel';
import { MOVES } from '../src/games/duel/sim/moves';
import { cpuInput, newCpuMemory } from '../src/games/duel/sim/ai';
import { FIGHTERS, type FighterId } from '../src/games/duel/config/fighters';
import {
  MAX_GAP, MAX_METER, MOVE_SLOTS, NO_INPUT, STAGE_HALF,
  type DuelEvent, type FighterInput, type FighterState,
} from '../src/games/duel/sim/types';

const ANIMS = ['jab', 'strike', 'kick', 'sweep', 'uppercut', 'overhead', 'lunge', 'spin', 'slam', 'cast', 'throw', 'airkick', 'dive', 'flurry', 'vanish', 'crown'];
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
      expect(set.crownArt.anim).toBe('crown');
      expect(set.throw.anim).toBe('throw');
      expect(set.crouchHeavy.anim === 'sweep' || set.crouchHeavy.anim === 'uppercut').toBe(true);
    }
    expect(MOVES.ironroot.special1.projectile).toBe('ring');
    expect(MOVES.helia.special1.projectile).toBe('orb');
    expect(MOVES.helia.crownArt.projectile).toBe('glass');
    expect(MOVES.tessel.special1.projectile).toBe('swarm');
    expect(MOVES.tessel.special2.projectile).toBe('smoke');
    expect(MOVES.tessel.crownArt.projectile).toBe('hive');
    expect(MOVES.ramjack.special1.projectile).toBe('case');
    expect(MOVES.foldwalker.special2.anim).toBe('vanish');
    expect(MOVES.zephyra.special2.anim).toBe('dive');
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
    expect(p0 - p.x).toBeGreaterThan(q.x - q0); // Saffi is faster than Bram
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
    const ev = run(sim, 50, tap({ special: true }), I({ block: true }));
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
    expect(sim.state.fighters[0].combo).toBe(0); // combo over once Gantry recovered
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
      ev = run(sim, 240, tap({ special: true, down: true }));
      expect(ev.some((e) => e.type === 'crownArt' && e.by === 0), f.id).toBe(true);
      expect(ev.some((e) => e.type === 'swing' && e.slot === 'crownArt'), f.id).toBe(true);
      expect(a.meter, f.id).toBeLessThan(20);
      const dealt = hits(ev, 0).reduce((s, e) => s + e.damage, 0);
      expect(dealt, f.id).toBe(MOVES[f.id].crownArt.damage);
    }
  });
});

describe('fighters do what their cards say', () => {
  it('Bram: Toll rolls a ring along the floor (a low); the Charge shrugs off one hit', () => {
    const sim = fight('ironroot', 'foldwalker');
    place(sim, 4);
    const ev = run(sim, 20, tap({ special: true }));
    expect(ev.some((e) => e.type === 'special' && e.slot === 'special1')).toBe(true);
    const ring = sim.state.projectiles.find((p) => p.kind === 'ring')!;
    expect(ring).toBeDefined();
    expect(ring.y).toBeLessThan(0.5);
    expect(ring.vx).toBeGreaterThan(0);
    const e2 = run(sim, 60, NO_INPUT, I({ block: true }));
    expect(hits(e2, 0)[0].blocked).toBe(false); // standing guard does not stop a low

    const s2 = fight('ironroot', 'zephyra');
    place(s2, 1.8);
    const [a] = s2.state.fighters;
    const e3 = run(s2, 60, (t) => I(t === 0 ? { special: true, x: 1 } : {}), (t) => I(t === 6 ? { light: true } : {}));
    const saffiHit = hits(e3, 1);
    expect(saffiHit.length).toBe(1);
    expect(saffiHit[0].blocked).toBe(false);
    expect(hits(e3, 0).length).toBe(1); // Bram's charge still landed
    expect(a.health).toBeLessThan(a.maxHealth);
  });

  it('Saffi: Updraft rises and beats a jump-in; Kite Dive crosses the screen feet first', () => {
    const sim = fight('zephyra', 'ramjack');
    place(sim, 2.6);
    const [a, b] = sim.state.fighters;
    // Gantry jumps in; Saffi answers on the way down.
    let ev = run(sim, 22, NO_INPUT, (t) => I(t < 2 ? { up: true, x: -1 } : {}));
    ev = ev.concat(run(sim, 60, tap({ special: true })));
    expect(hits(ev, 0).length).toBeGreaterThanOrEqual(1);
    expect(hits(ev, 1).length).toBe(0);
    expect(['launched', 'down', 'getup']).toContain(b.state);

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
    expect(a).toBeDefined();
  });

  it('Odalys: a slow orb, a short burst with a big push, a five-part glass stream', () => {
    const sim = fight('helia', 'foldwalker');
    place(sim, 6);
    run(sim, 20, tap({ special: true }));
    const orb = sim.state.projectiles.find((p) => p.kind === 'orb')!;
    expect(orb).toBeDefined();
    expect(Math.abs(orb.vx)).toBeLessThan(4);
    // Only one orb at a time.
    run(sim, 40);
    run(sim, 30, tap({ special: true }));
    expect(sim.state.projectiles.filter((p) => p.kind === 'orb').length).toBe(1);

    const pushOf = (slot: 'light' | 'special2') => {
      const s = fight('helia', 'foldwalker');
      place(s, 1.2);
      run(s, 60, tap(slot === 'light' ? { light: true } : { special: true, x: 1 }), I({ block: true }));
      return s.state.fighters[1].x - s.state.fighters[0].x;
    };
    expect(pushOf('special2')).toBeGreaterThan(pushOf('light') + 0.5);

    const s3 = fight('helia', 'foldwalker');
    place(s3, 5);
    s3.state.fighters[0].meter = MAX_METER;
    const ev = run(s3, 120, tap({ special: true, down: true }));
    expect(ev.filter((e) => e.type === 'projectile' && e.kind === 'glass').length).toBe(5);
  });

  it('Quill: Meridian reaches across half the stage; Fold the Map comes out behind the rival', () => {
    const sim = fight('foldwalker', 'ironroot');
    place(sim, 3.2);
    const ev = run(sim, 40, tap({ special: true }));
    expect(hits(ev, 0).length).toBe(1);
    expect(MOVES.foldwalker.heavy.reach).toBeGreaterThan(MOVES.ironroot.heavy.reach);

    const s2 = fight('foldwalker', 'ironroot');
    place(s2, 3);
    const e2 = run(s2, 60, tap({ special: true, x: 1 }));
    const [a, b] = s2.state.fighters;
    expect(a.x).toBeGreaterThan(b.x);
    expect(a.facing).toBe(-1);
    expect(hits(e2, 0).length).toBe(1);
  });

  it('Ysolde: the swarm steers after the rival; Smoke Step leaves a lingering puff; the hive crosses the stage', () => {
    const sim = fight('tessel', 'helia');
    place(sim, 5);
    run(sim, 18, tap({ special: true }));
    const swarm = sim.state.projectiles.find((p) => p.kind === 'swarm')!;
    expect(swarm.vx).toBeGreaterThan(0);
    // Move the rival behind Ysolde: the bees turn round.
    sim.state.fighters[1].x = -6;
    run(sim, 50);
    expect(swarm.vx).toBeLessThan(0);

    const s2 = fight('tessel', 'helia');
    place(s2, 3);
    const x0 = s2.state.fighters[0].x;
    run(s2, 40, tap({ special: true, x: 1 }));
    const smoke = s2.state.projectiles.find((p) => p.kind === 'smoke')!;
    expect(smoke).toBeDefined();
    expect(smoke.vx).toBe(0);
    expect(s2.state.fighters[0].x).toBeLessThan(x0 - 1);
    expect(Math.abs(smoke.x - x0)).toBeLessThan(0.6);

    const s3 = fight('tessel', 'helia');
    place(s3, 7);
    s3.state.fighters[0].meter = MAX_METER;
    run(s3, 50, tap({ special: true, down: true }));
    const hive = s3.state.projectiles.find((p) => p.kind === 'hive')!;
    expect(hive).toBeDefined();
    expect(hive.vx).toBeGreaterThan(0);
  });

  it('Gantry: the suitcase arcs and lands; Piston hits four times; Express Service cannot be stopped', () => {
    const sim = fight('ramjack', 'helia');
    place(sim, 8);
    run(sim, 18, tap({ special: true }));
    const c = sim.state.projectiles.find((p) => p.kind === 'case')!;
    expect(c.vy).toBeGreaterThan(0);
    let top = 0;
    for (let t = 0; t < 120 && sim.state.projectiles.some((p) => p.kind === 'case'); t++) { sim.step([NO_INPUT, NO_INPUT]); top = Math.max(top, c.y); }
    expect(top).toBeGreaterThan(3);
    expect(sim.state.projectiles.some((p) => p.kind === 'case')).toBe(false);

    const s2 = fight('ramjack', 'helia');
    place(s2, 1.2);
    const e2 = run(s2, 70, tap({ special: true, x: 1 }));
    expect(hits(e2, 0).length).toBe(4);

    const s3 = fight('ramjack', 'helia');
    place(s3, 3);
    s3.state.fighters[0].meter = MAX_METER;
    const e3 = run(s3, 200, tap({ special: true, down: true }), (t) => I(t === 40 ? { light: true } : {}));
    expect(hits(e3, 0).reduce((s, e) => s + e.damage, 0)).toBe(MOVES.ramjack.crownArt.damage);
  });

  it('two opposing projectiles cancel each other', () => {
    const sim = fight('helia', 'tessel');
    place(sim, 7);
    const ev = run(sim, 200, tap({ special: true }), tap({ special: true }));
    expect(ev.filter((e) => e.type === 'projectile').length).toBe(2);
    expect(hits(ev).length).toBe(0);
    expect(sim.state.projectiles.length).toBe(0);
  });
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

  it('every pairing finishes, nobody leaves the stage, and no pairing is one-sided', () => {
    const n = FIGHTERS.length;
    const SEEDS = 5;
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
      expect(rate, `${FIGHTERS[a].id} v ${FIGHTERS[b].id}`).toBeGreaterThan(0.05);
      expect(rate, `${FIGHTERS[a].id} v ${FIGHTERS[b].id}`).toBeLessThan(0.95);
    }
  }, 120000);
});
