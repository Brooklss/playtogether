import { describe, expect, it } from 'vitest';
import { ROSTER, moveKey } from '../src/games/duel/config/fighters';
import { DuelSim } from '../src/games/duel/sim/duel';
import { MAX_HEALTH, NO_INPUT, type DuelOptions, type FighterState } from '../src/games/duel/sim/types';
import { BlowClock, LAST_BLOW, ROUND_BLOW, blowPace } from '../src/games/duel/view/lastblow';
import { buildPoses, newAnimInfo, targetPose } from '../src/games/duel/view/poses';
import { HOLD_AT } from '../src/games/duel/view/replay';
import { P, dimsFor, type Pose } from '../src/games/duel/view/rig';

describe('the last blow', () => {
  it('drops at once, stays slow for its beat, and eases back to normal', () => {
    for (const b of [LAST_BLOW, ROUND_BLOW]) {
      expect(blowPace(-0.01, b)).toBe(1);
      expect(blowPace(0, b)).toBe(b.rate); expect(blowPace(b.hold - 0.01, b)).toBe(b.rate);
      let last = b.rate;
      for (let t = b.hold; t < b.hold + b.back; t += 0.01) { const p = blowPace(t, b); expect(p).toBeGreaterThanOrEqual(last - 1e-9); expect(p).toBeLessThanOrEqual(1); last = p; }
      expect(last).toBeGreaterThan(0.95); expect(blowPace(b.hold + b.back, b)).toBe(1); expect(blowPace(99, b)).toBe(1);
    }
  });

  it('takes the time it says, and then keeps out of the way', () => {
    for (const b of [LAST_BLOW, ROUND_BLOW]) {
      const c = new BlowClock();
      expect(c.step(false)).toBe(true); expect(c.on).toBe(false);
      c.start(b);
      let frames = 0, steps = 0, held = 0;
      while (c.on) { frames++; if (c.step(false)) steps++; else held++; expect(frames).toBeLessThan(200); }
      expect(Math.abs(frames / 60 - b.hold - b.back)).toBeLessThan(0.04);
      expect(held).toBeGreaterThan(frames * 0.3); expect(steps).toBeGreaterThan(5);
      expect(c.pace).toBe(1);
      for (let i = 0; i < 100; i++) expect(c.step(i % 7 === 0)).toBe(true);
      // The freeze of the blow is not slowed, and does not use up the slow part.
      c.start(b);
      for (let i = 0; i < 34; i++) { expect(c.step(true)).toBe(true); expect(c.pace).toBe(1); }
      expect(c.step(false)).toBe(false); expect(c.pace).toBe(b.rate);
    }
  });

  it('leaves the match exactly as it would have been: no tick left out, doubled or changed', () => {
    const o: DuelOptions = { fighters: [0, 8], roundsToWin: 1, roundSeconds: 60, seed: 5, stage: 0 };
    const run = (slow: boolean) => {
      const sim = new DuelSim(o), clock = new BlowClock(), ticks: number[] = [], saves: string[] = [];
      while (sim.state.phase !== 'fight') sim.step([NO_INPUT, NO_INPUT]);
      let frames = 0, n = 0, waited = 0;
      while ((sim.state.phase as string) !== 'matchEnd' && frames++ < 6000) {
        if (!clock.step(sim.state.hitstop > 0)) { waited++; continue; }
        // (the buttons go by the match's own ticks, as a player's do who presses at the same moments of it)
        const hit = n++ % 9 < 2, walk = Math.abs(sim.state.fighters[0].x - sim.state.fighters[1].x) > 1 ? 1 : 0;
        if (sim.state.phase === 'fight' && n === 40) sim.state.fighters[1].health = 1;
        for (const e of sim.step([{ ...NO_INPUT, x: walk, light: hit }, NO_INPUT])) if (slow && e.type === 'ko') clock.start(LAST_BLOW);
        ticks.push(sim.state.tick); saves.push(Buffer.from(sim.save()).toString('base64'));
      }
      expect(sim.state.phase).toBe('matchEnd');
      return { ticks, saves, waited };
    };
    const plain = run(false), slowed = run(true);
    expect(plain.waited).toBe(0); expect(slowed.waited).toBeGreaterThan(20);
    for (let i = 1; i < slowed.ticks.length; i++) expect(slowed.ticks[i]).toBe(slowed.ticks[i - 1] + 1);
    expect(slowed.saves).toEqual(plain.saves);
  });

  it('is over before the replay begins, even after the longest freeze', () => {
    const c = new BlowClock(); c.start(LAST_BLOW);
    let ticks = 0;
    while (c.on) if (c.step(ticks < 34)) ticks++;
    expect(ticks).toBeLessThan(HOLD_AT);
  });
});

describe('arriving and winning', () => {
  const state = (fighter: number, s: FighterState['state'], t: number): FighterState => ({ fighter, x: 0, y: 0, vx: 0, vy: 0, facing: 1, health: MAX_HEALTH, maxHealth: MAX_HEALTH, meter: 0, state: s, move: null, stateTicks: t, combo: 0, reel: 'none', recharge: [0, 0], style: 0, holding: -1, wins: 0 });
  const cast = ROSTER.map((f, i) => { const d = dimsFor(f.build), ps = buildPoses(f.id, d, moveKey(f)); return { f, i, d, ps }; });
  const react = { side: 1, heavy: 0, reel: 'none' as const, lying: false, tip: 0 };
  const at = (k: (typeof cast)[number], s: FighterState['state'], t: number, small = false, time = 3): Pose => {
    const info = Object.assign(newAnimInfo(), { small }), out = new Float32Array(60);
    targetPose(out, k.f.id, k.ps, k.d, state(k.i, s, t), undefined, time, 0, info, react);
    return out;
  };
  /** The largest difference in any field; whole turns of a dagger in the hand do not count. */
  const apart = (a: Pose, b: Pose) => Math.max(...Array.from(a, (v, i) => { const d = Math.abs(v - b[i]); return i === P.flL || i === P.flR ? Math.abs(d - Math.round(d)) : d; }));

  it('everybody is in their stance when the round begins, and somewhere else before it', () => {
    for (const k of cast) {
      const end = at(k, 'intro', 80);
      expect(apart(end, k.ps.stance), k.f.name).toBeLessThan(0.06);
      expect(Math.max(...[2, 14, 26, 38, 50, 58].map((t) => apart(at(k, 'intro', t), k.ps.stance))), k.f.name).toBeGreaterThan(0.8);
    }
  });

  it('nothing jumps on the way', () => {
    // (turns of the whole body and of a weapon in the hand may be quick; Helia and Highwire touch down in one tick)
    const spins = new Set<number>([P.yaw, P.tumble, P.flL, P.flR, P.spW, P.spP]);
    for (const k of cast) for (const small of [true, false]) {
      let last = at(k, 'win', 0, small);
      for (let t = 1; t < 200; t++) {
        const now = at(k, 'win', t, small);
        if (small) for (let i = 0; i < now.length; i++) if (!spins.has(i)) expect(Math.abs(now[i] - last[i]), `${k.f.name} ${t} field ${i}`).toBeLessThan(0.75);
        for (const v of now) expect(Number.isFinite(v)).toBe(true);
        last = now;
      }
    }
  });

  it('a round is worth a small gesture and a match a pose, and no two are the same', () => {
    const held = [true, false].map((small) => cast.map((k) => at(k, 'win', 170, small)));
    for (let i = 0; i < cast.length; i++) {
      expect(apart(held[0][i], held[1][i]), cast[i].f.name).toBeGreaterThan(0.3);
      for (const set of held) for (let j = 0; j < i; j++) expect(apart(set[i], set[j]), `${cast[i].f.name} / ${cast[j].f.name}`).toBeGreaterThan(0.3);
    }
  });
});
