import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AudioManager } from '../src/platform/audio/audio';
import { SOUNDS, makeSound, type Sound } from '../src/platform/audio/duelFoley';
import { PLACES, makeBed, makeReaction, makeRoom } from '../src/platform/audio/duelPlaces';
import type { How, Part } from '../src/platform/audio/foley';
import { DuelSound } from '../src/games/duel/sound';
import { cpuInput, newCpuMemory } from '../src/games/duel/sim/ai';
import { DuelSim } from '../src/games/duel/sim/duel';
import type { DuelEvent, DuelState } from '../src/games/duel/sim/types';

const top = (d: Float32Array) => { let p = 0; for (const v of d) { if (!Number.isFinite(v)) return NaN; p = Math.max(p, Math.abs(v)); } return p; };

describe('the sounds of a fight', () => {
  it('are all whole: finite, not silent, not clipped', () => {
    for (const [name, s] of Object.entries(SOUNDS as Record<string, Sound>)) for (const k of new Set([0, s.takes - 1])) {
      const p = top(makeSound(name, k));
      expect(p, name).toBeGreaterThan(0.3); expect(p, name).toBeLessThanOrEqual(0.951);
    }
  });
  it('come out the same on every machine, and every take differs', () => {
    const bytes = (take: number) => Buffer.from(makeSound('fist', take).buffer).toString('base64');
    expect(bytes(0)).toBe(bytes(0));
    expect(bytes(0)).not.toBe(bytes(1));
  });
  it('have a bed and a room for every place', () => {
    for (const p of PLACES) { if (p !== 'hall') for (const ch of makeBed(p, 0)) expect(top(ch), p).toBeGreaterThan(0.1); for (const ch of makeRoom(p, 44100)) expect(top(ch), p).toBeGreaterThan(0.001); }
    expect(top(makeReaction('ooh', 0)[0])).toBeGreaterThan(0.3);
  });
});

describe('the driver', () => {
  beforeAll(() => { vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} }); });
  /** A driver whose mixer only writes down what it is told. */
  const listen = (fighters: [number, number], stage: number) => {
    const audio = { ctx: null, muffleMusic() {}, duckMusic() {} } as unknown as AudioManager, s = new DuelSound(audio), heard: { parts: string[]; g: number; key: string }[] = [];
    s.mix.play = (parts: Part[], how: How = {}) => { heard.push({ parts: parts.map((p) => p.s), g: how.g ?? 1, key: how.key ?? '' }); return null; };
    s.match(fighters, stage); s.enter();
    return { s, heard };
  };
  const state = (fighters: [number, number]) => new DuelSim({ fighters, roundsToWin: 2, roundSeconds: 99, seed: 1, stage: 0 }).state;
  const blow = (move: DuelState['fighters'][0]['move'], damage: number, more: Partial<Extract<DuelEvent, { type: 'hit' }>> = {}, fighters: [number, number] = [2, 3]) => {
    const { s, heard } = listen(fighters, 0), st = state(fighters);
    st.phase = 'fight'; st.fighters[0].state = 'attack'; st.fighters[0].move = move; st.fighters[1].state = more.blocked ? 'block' : 'hit';
    s.event({ type: 'hit', by: 0, x: 0, y: 1, damage, heavy: false, blocked: false, projectile: false, ...more }, st);
    return heard[0];
  };

  it('makes heavier blows louder and fuller, and blocked ones quieter and duller', () => {
    const jab = blow('light', 28), heavy = blow('heavy', 56, { heavy: true }), blocked = blow('heavy', 0, { heavy: true, blocked: true });
    expect(heavy.g).toBeGreaterThan(jab.g * 1.3);
    expect(jab.parts).not.toContain('sub'); expect(heavy.parts).toContain('sub');
    expect(blocked.g).toBeLessThan(heavy.g * 0.75); expect(blocked.parts[0]).toBe('guardHeavy');
    expect(blow('light', 28, { counter: true }).parts).toContain('counter');
  });
  it('hears what struck and what it met', () => {
    expect(blow('light', 30, {}, [0, 5]).parts).toEqual(['thudS', 'stone', 'plate']);
    expect(blow('light', 30, {}, [1, 2]).parts).toEqual(['thudS', 'cut', 'cloth']);
    expect(blow('heavy', 67, { heavy: true }, [6, 2]).parts).toContain('vane');
    expect(blow('light', 31, {}, [5, 2]).parts).toContain('piston');
  });
  it('plays a swing, a landing and a step once when the state is corrected backwards', () => {
    const fighters: [number, number] = [0, 6], opts = { fighters, roundsToWin: 1, roundSeconds: 60, seed: 4, stage: 2 };
    const count = (jitter: boolean) => {
      const sim = new DuelSim(opts), old = new DuelSim(opts), a = [newCpuMemory(1), newCpuMemory(2)], { s, heard } = listen(fighters, 2), past: Uint8Array[] = [];
      for (let i = 0; i < 60 * 40; i++) {
        for (const e of sim.step([cpuInput(sim.state, 0, 0.8, a[0]), cpuInput(sim.state, 1, 0.8, a[1])])) s.event(e, sim.state);
        past.push(sim.save());
        // Now and then the picture is a few ticks behind, as after a correction.
        const back = jitter && i % 7 === 3 && i > 10; if (back) old.load(past[past.length - 4]);
        s.frame(back ? old.state : sim.state, 1 / 60, 0);
      }
      const n = (k: string) => heard.filter((h) => h.key.startsWith(k)).length;
      return { air: n('air'), land: n('land'), step: n('step') };
    };
    const plain = count(false), shaken = count(true);
    expect(plain.air).toBeGreaterThan(5); expect(plain.step).toBeGreaterThan(5);
    expect(shaken.land).toBe(plain.land);
    expect(shaken.air).toBeLessThanOrEqual(plain.air); expect(shaken.air).toBeGreaterThan(plain.air * 0.85);
    expect(shaken.step).toBeLessThan(plain.step * 1.35);
  });
  it('says nothing while the page is hidden or the game is paused', () => {
    const { s, heard } = listen([0, 1], 0), st = state([0, 1]);
    const n = heard.length; st.phase = 'finale'; st.fighters[1].state = 'dazed';
    for (let i = 0; i < 300; i++) s.frame(st, 1 / 60, 2, true);
    expect(heard.length).toBe(n);
  });
});
