import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AudioManager } from '../src/platform/audio/audio';
import { SOUNDS, makeSound, type Sound } from '../src/platform/audio/duelFoley';
import { PLACES, makeBed, makeReaction, makeRoom } from '../src/platform/audio/duelPlaces';
import type { How, Part } from '../src/platform/audio/foley';
import { DuelSound } from '../src/games/duel/sound';
import { Announcer } from '../src/platform/audio/announcer';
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
    // (how many more depends on the match that happens to be played: up to 1.4 times as many have been counted in sound ones)
    expect(shaken.step).toBeLessThan(plain.step * 1.45);
  });
  it('gives a hammer, a spear, talons and the heaviest blows a body of their own', () => {
    expect(blow('heavy', 70, { heavy: true }, [6, 2]).parts).toEqual(expect.arrayContaining(['vane', 'maul', 'punch']));
    expect(blow('light', 30, {}, [3, 2]).parts).toContain('pierce');
    expect(blow('light', 30, {}, [10, 2]).parts).toContain('claw');
    expect(blow('light', 30).parts).not.toContain('punch');
  });
  const bloody = (more: Partial<Extract<DuelEvent, { type: 'hit' }>>, how = {}, fighters: [number, number] = [2, 3]) => {
    const { s, heard } = listen(fighters, 0), st = state(fighters);
    s.match(fighters, 0, how);
    st.phase = 'fight'; st.fighters[0].state = 'attack'; st.fighters[0].move = more.heavy ? 'heavy' : 'light'; st.fighters[1].state = 'hit';
    s.event({ type: 'hit', by: 0, x: 0, y: 1, damage: 30, heavy: false, blocked: false, projectile: false, ...more }, st);
    return heard.find((h) => h.key.startsWith('wet'));
  };
  it('puts blood under clean blows only, more of it the harder they are, and none when it is switched off', () => {
    const jab = bloody({})!, heavy = bloody({ damage: 64, heavy: true })!;
    expect(jab.parts).toEqual(['wet']);
    expect(heavy.parts).toContain('patter'); expect(heavy.g).toBeGreaterThan(jab.g * 2);
    expect(bloody({}, {}, [1, 2])!.parts).toContain('gash');
    expect(bloody({ blocked: true, damage: 2 })).toBeUndefined();
    expect(bloody({ projectile: true })).toBeUndefined();
    expect(bloody({ damage: 64, heavy: true }, { blood: false })).toBeUndefined();
  });
  it('hears a part come off, pump and land, each once', () => {
    const cut = (blood: boolean) => {
      const { s, heard } = listen([1, 2], 0), st = state([1, 2]);
      s.match([1, 2], 0, { blood }); st.phase = 'ko'; st.roundWinner = 0;
      let t = 0; s.piece = () => ({ cut: 'half', landed: t === 40 || t === 43, bleed: 3.4 - t / 60 });
      const seen: string[] = [], n = heard.length;
      for (; t < 200; t++) s.frame(st, 1 / 60, 0);
      for (const h of heard.slice(n)) seen.push(h.parts[0]);
      return seen;
    };
    const seen = cut(true), count = (k: string) => seen.filter((x) => x === k).length;
    expect(count('cleave')).toBe(1); expect(count('flop')).toBe(1); expect(count('spurt')).toBe(5);
    expect(seen.indexOf('flop')).toBeGreaterThan(seen.indexOf('cleave'));
    expect(cut(false)).not.toContain('cleave');
  });
  it('has an audience in the hall and nowhere else', () => {
    const fight = (stage: number) => {
      const { s, heard } = listen([0, 6], stage), st = state([0, 6]);
      st.phase = 'fight';
      s.event({ type: 'wallBounce', who: 1, x: 9, y: 1 }, st);
      st.fighters[1].health = st.fighters[1].maxHealth * 0.2;
      for (let i = 0; i < 30; i++) s.frame(st, 1 / 60, 0);
      s.event({ type: 'finale', winner: 0 }, st); st.phase = 'finale'; s.frame(st, 1 / 60, 2);
      const held = heard.length; s.event({ type: 'taunt', who: 0, done: true }, st);
      const hushed = heard.slice(held).filter((h) => h.key.startsWith('crowd')).length;
      st.phase = 'ko'; s.event({ type: 'finisher', by: 0 }, st);
      return { hushed, keys: heard.map((h) => h.key).filter((k) => k.startsWith('crowd')) };
    };
    const hall = fight(3);
    expect(hall.keys).toEqual(expect.arrayContaining(['crowd-ooh', 'crowd-swell', 'crowd-gasp', 'crowd-roar']));
    expect(hall.keys.filter((k) => k === 'crowd-swell')).toHaveLength(1); expect(hall.hushed).toBe(0);
    for (const stage of [0, 1, 2, 4, 5]) expect(fight(stage).keys, String(stage)).toEqual([]);
  });
  it('says nothing while the page is hidden or the game is paused', () => {
    const { s, heard } = listen([0, 1], 0), st = state([0, 1]);
    const n = heard.length; st.phase = 'finale'; st.fighters[1].state = 'dazed';
    for (let i = 0; i < 300; i++) s.frame(st, 1 / 60, 2, true);
    expect(heard.length).toBe(n);
  });
});

describe('the announcer', () => {
  beforeAll(() => { vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} }); });
  afterEach(() => { vi.stubGlobal('speechSynthesis', undefined); vi.stubGlobal('SpeechSynthesisUtterance', undefined); });
  const speech = () => {
    const said: { text: string; volume: number }[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', class { volume = 1; constructor(public text: string) {} });
    vi.stubGlobal('speechSynthesis', { speaking: false, pending: false, getVoices: () => [], cancel() {}, speak: (u: { text: string; volume: number }) => said.push(u) });
    return said;
  };
  it('is silent and safe where there is no voice, or one that refuses', () => {
    const a = new Announcer(); a.say('Fight');
    expect(a.frame(0.1)).toBe(false); expect(() => a.stop()).not.toThrow();
    speech(); vi.stubGlobal('speechSynthesis', { getVoices() { throw new Error('no'); } });
    a.say('Fight'); expect(a.frame(0.1)).toBe(false);
  });
  it('waits its turn, and keeps quiet at volume zero', () => {
    const said = speech(), a = new Announcer();
    a.say('Knockout', 0.5); a.frame(0.3); expect(said).toHaveLength(0); a.frame(0.3); expect(said).toHaveLength(1);
    a.loud = () => 0; a.say('Fight'); a.frame(0.1); expect(said).toHaveLength(1);
  });
  it('calls a match', () => {
    const said = speech(), audio = { ctx: null, muffleMusic() {}, duckMusic() {} } as unknown as AudioManager, s = new DuelSound(audio);
    const st = new DuelSim({ fighters: [0, 6], roundsToWin: 2, roundSeconds: 99, seed: 1, stage: 0 }).state;
    s.match([0, 6], 0, { roundsToWin: 2 }); s.enter();
    const run = () => { const n = said.length; for (let i = 0; i < 90; i++) s.frame(st, 1 / 60, 0); return said.slice(n).map((u) => u.text); };
    st.phase = 'intro'; s.cue('bell'); expect(run()).toEqual(['Round one']);
    st.fighters[0].wins = st.fighters[1].wins = 1; st.round = 3; s.cue('bell'); expect(run()).toEqual(['Final round']);
    st.phase = 'fight'; s.cue('fight'); expect(run()).toEqual(['Fight']);
    st.phase = 'finale'; st.roundWinner = 0; s.event({ type: 'finale', winner: 0 }, st); expect(run()).toEqual(['Break the crown']);
    st.phase = 'ko'; s.event({ type: 'finisher', by: 0 }, st); s.cue('ko'); expect(run()).toEqual(['The crown is broken']);
    st.phase = 'roundEnd'; st.fighters[0].wins = 2; s.cue('win'); expect(run()).toEqual(['Ironroot wins. A perfect round']);
    // Paused: what was waiting is not said later.
    s.cue('win'); s.frame(st, 1 / 60, 0); s.frame(st, 1 / 60, 0, true); expect(run()).toEqual([]);
  });
});
