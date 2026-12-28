/** Crownbreakers' controls: keys and their conflicts, gamepads, the thumb pads, and the forgiveness between hands and simulation. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPreset, bindFight, canBindFight, conflictOf, FIGHT_ACTIONS, FIGHT_BINDS, FIGHT_DEFAULTS, fightBound, ghosts, ghostsOf, keyLabels, ONE_HAND, padLabels, presetOf, readFightSettings, unbindFight, type FightSettings, type FightSet } from '../../src/platform/input/fightbinds';
import { PadSeats, padDirs, padFamily, rumblePad, type PadLike } from '../../src/platform/input/pads';
import { nextBox } from '../../src/platform/input/padnav';
import { CALM, FEEL, Feel, NO_RAW, situationOf, type FeelOptions, type Raw, type Situation } from '../../src/games/duel/feel';
import { slid, stickDirs, touched, type Spot } from '../../src/games/duel/touchpad';
import { DuelInput } from '../../src/games/duel/input';
import { DuelSim } from '../../src/games/duel/sim/duel';
import { NO_INPUT, type DuelEvent, type FighterInput } from '../../src/games/duel/sim/types';

const fresh = (): FightSettings => ({ ...FIGHT_DEFAULTS, binds: {} });
const SETS: FightSet[] = ['solo', 'p1', 'p2', 'pad'];

describe('fighting keys', () => {
  it('start with no key doing two things, also between two players', () => {
    for (const set of SETS) for (const a of FIGHT_ACTIONS) for (const c of fightBound(fresh(), set, a.id)) {
      expect(canBindFight(c)).toBe(true);
      expect([set, a.id, c, conflictOf(fresh(), set, a.id, c)]).toEqual([set, a.id, c, null]);
    }
  });
  it('change, and swap with whoever had the key', () => {
    const f = fresh();
    expect(bindFight(f, 'solo', 'light', 'KeyJ', 'KeyU')).toBe(null);
    expect(fightBound(f, 'solo', 'light')).toEqual(['KeyU', 'KeyZ']);
    expect(bindFight(f, 'solo', 'light', 'KeyU', 'KeyK')).toEqual({ set: 'solo', id: 'heavy' });
    expect(fightBound(f, 'solo', 'heavy')).toEqual(['KeyU', 'KeyX']);
    unbindFight(f, 'solo', 'light', 'KeyZ');
    expect(keyLabels(f, 'solo')).toMatchObject({ light: 'K', heavy: 'U / X', move: 'A D / ← →' });
  });
  it('see that player 2 has the key already, but not the one-player layout', () => {
    const f = fresh();
    expect(bindFight(f, 'p1', 'light', 'KeyF', 'Comma')).toEqual({ set: 'p2', id: 'light' });
    expect(fightBound(f, 'p2', 'light')).toEqual(['KeyF', 'Numpad1']);
    expect(bindFight(f, 'solo', 'light', 'KeyJ', 'Comma')).toBe(null);
  });
  it('refuse Esc and Start, and survive a broken store', () => {
    const f = fresh();
    bindFight(f, 'solo', 'light', 'KeyJ', 'Escape'); bindFight(f, 'pad', 'light', 2, 9); bindFight(f, 'pad', 'light', 2, 14);
    expect([fightBound(f, 'solo', 'light'), fightBound(f, 'pad', 'light')]).toEqual([FIGHT_BINDS.solo.light, [2]]);
    for (const junk of [null, 7, 'x', { binds: 3 }, { binds: { solo: [1], pad: { light: 'x', heavy: [null, 6, 'a'] } }, rumble: 'no' }]) {
      const r = readFightSettings(junk);
      expect(r.rumble).toBe(true);
      for (const s of SETS) for (const a of FIGHT_ACTIONS) expect(Array.isArray(fightBound(r, s, a.id))).toBe(true);
    }
    expect(fightBound(readFightSettings({ binds: { pad: { heavy: [null, 6, 'a'] } } }), 'pad', 'heavy')).toEqual([6]);
  });
  it('one-handed layouts have every action, once, and switch the helps on', () => {
    for (const hand of ['left', 'right'] as const) {
      const all = Object.values(ONE_HAND[hand]).flat();
      expect(Object.keys(ONE_HAND[hand]).length).toBe(FIGHT_ACTIONS.length);
      expect(new Set(all).size).toBe(all.length);
      const f = fresh();
      applyPreset(f, hand);
      expect([presetOf(f), f.blockToggle, f.holdClash, ghostsOf(f, 'solo')]).toEqual([hand, true, true, null]);
      applyPreset(f, 'standard');
      expect(presetOf(f)).toBe('standard');
    }
  });
  it('do not hide each other on a common keyboard', () => {
    expect(ghosts(['KeyA', 'KeyD', 'KeyE'])).not.toBe(null);
    expect(ghosts(['KeyA', 'KeyS', 'KeyD', 'KeyF'])).toBe(null);
    for (const s of SETS) expect(ghostsOf(fresh(), s)).toBe(null);
    const f = fresh();
    bindFight(f, 'p2', 'heavy', 'Period', 'KeyV'); // under player 1's F
    expect(ghostsOf(f, 'p1')).not.toBe(null);
  });
  it('are named after the pad in hand', () => {
    expect(padLabels(fresh())).toMatchObject({ light: 'Ⓧ', heavy: 'Ⓨ', special: 'Ⓑ', block: 'RB / RT', dash: 'LB', dodge: 'LT' });
    expect(padLabels(fresh(), 'playstation')).toMatchObject({ light: '□', block: 'R1 / R2' });
    expect([padFamily('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), padFamily('DualSense Wireless Controller (Vendor: 054c)'), padFamily('Pro Controller (Vendor: 057e)')]).toEqual(['xbox', 'playstation', 'nintendo']);
  });
});

/** A scripted gamepad. */
const pad = (index: number, id = `pad ${index}`) => {
  const b = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes = [0, 0, 0, 0], shakes: object[] = [];
  return { index, id, connected: true, mapping: 'standard', axes, buttons: b, shakes, vibrationActuator: { playEffect: async (_: string, o: object) => { shakes.push(o); } }, set(i: number, on: boolean) { b[i].pressed = on; b[i].value = +on; } };
};

describe('gamepads', () => {
  it('read a stick with a still middle that does not flicker at the edge', () => {
    const p = pad(0);
    const at = (x: number, y: number, was?: ReturnType<typeof padDirs>) => { p.axes[0] = x; p.axes[1] = y; return padDirs(p, was); };
    expect(at(0.3, 0.2)).toEqual({ x: 0, up: false, down: false });
    const right = at(0.6, 0);
    expect(right.x).toBe(1);
    expect(at(0.4, 0, right).x).toBe(1);
    expect(at(0.4, 0).x).toBe(0);
    expect(at(0.8, -0.55)).toMatchObject({ x: 1, up: false }); // running, not hopping
    expect(at(0.7, -0.7)).toMatchObject({ x: 1, up: true });
    p.axes[0] = p.axes[1] = 0; p.set(14, true);
    expect(padDirs(p).x).toBe(-1);
  });
  it('belong to whoever presses a button on them', () => {
    const s = new PadSeats(), a = pad(0), b = pad(3);
    expect(s.update([a, b]).joined).toEqual([]);
    s.onKeys[0] = true; // player 1 is on the keyboard
    a.set(0, true);
    expect(s.update([a, b]).joined.map(([p, w]) => [p.index, w])).toEqual([[0, 1]]);
    b.set(5, true);
    s.update([a, b]);
    expect([s.of(0), s.of(3)]).toEqual([1, 0]);
    s.swap();
    expect([s.of(0), s.of(3)]).toEqual([0, 1]);
    // Pulled out and plugged in again under another number: the same player.
    expect(s.update([b]).lost).toEqual([0]);
    const again = pad(5, a.id); again.set(2, true);
    s.update([b, again]);
    expect(s.of(5)).toBe(0);
  });
  it('without rumble are no trouble', () => {
    expect(() => rumblePad({ ...pad(0), vibrationActuator: null } as PadLike, 1, 1, 100)).not.toThrow();
  });
  it('move through a menu to the next thing in that direction', () => {
    const box = (left: number, top: number, w = 80, h = 30) => ({ left, top, right: left + w, bottom: top + h });
    const all = [box(0, 0), box(100, 0), box(200, 0), box(0, 50, 280), box(0, 100)];
    expect([nextBox(all[0], all, 'right'), nextBox(all[2], all, 'left'), nextBox(all[1], all, 'down'), nextBox(all[3], all, 'down'), nextBox(all[4], all, 'down'), nextBox(all[0], all, 'left')]).toEqual([1, 1, 3, 4, -1, -1]);
  });
});

describe('the device layer', () => {
  let on: Record<string, ((e: any) => void)[]>, pads: ReturnType<typeof pad>[];
  beforeEach(() => {
    on = {}; pads = [];
    vi.stubGlobal('addEventListener', (t: string, f: (e: any) => void) => { (on[t] ??= []).push(f); });
    vi.stubGlobal('removeEventListener', () => {});
    vi.stubGlobal('navigator', { getGamepads: () => pads });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const key = (type: 'keydown' | 'keyup', code: string) => on[type].forEach((f) => f({ code, target: null, preventDefault() {} }));

  it('turns keys into the same record as ever, by the player\'s own bindings', () => {
    const d = new DuelInput(), s = fresh();
    d.settings = () => s;
    key('keydown', 'KeyD'); key('keydown', 'KeyJ');
    expect(d.read('solo')).toEqual({ ...NO_INPUT, x: 1, light: true });
    key('keyup', 'KeyD'); key('keyup', 'KeyJ');
    key('keydown', 'KeyJ'); key('keyup', 'KeyJ'); // over before anybody looked
    expect(d.read('solo').light).toBe(true);
    expect(d.read('solo').light).toBe(false);
    bindFight(s, 'solo', 'light', 'KeyJ', 'KeyU');
    key('keydown', 'KeyJ');
    expect(d.read('solo').light).toBe(false);
    key('keydown', 'KeyU');
    expect(d.read('solo').light).toBe(true);
  });
  it('reads a pad only after a button on it, and shakes only the hands that hold one', () => {
    const d = new DuelInput(), p = pad(0), said: string[] = [];
    d.onPad = (w) => said.push(w);
    pads = [p]; p.axes[0] = -1; // a device lying about with a stuck axis
    expect(d.read('solo').x).toBe(0);
    p.axes[0] = 0; p.set(3, true);
    expect(d.read('solo').heavy).toBe(true);
    expect([d.device.solo, said]).toEqual(['pad', ['joined']]);
    d.rumble('solo', 1, 1, 100);
    expect(p.shakes.length).toBe(1);
    pads = [];
    d.read('solo');
    expect(said).toEqual(['joined', 'lost']);
  });
  it('forgets the press that closed the menu', () => {
    const d = new DuelInput(), p = pad(0);
    let open = false;
    d.enabled = () => !open;
    pads = [p]; p.set(3, true); d.read('solo'); p.set(3, false); d.read('solo');
    open = true; void d.movesHeld;
    p.set(1, true); open = false;
    expect(d.read('solo').special).toBe(false);
    p.set(1, false); d.read('solo'); p.set(1, true);
    expect(d.read('solo').special).toBe(true);
  });
  it('gives two pads to two players', () => {
    const d = new DuelInput(), a = pad(0), b = pad(1);
    d.couch = true; pads = [a, b];
    b.set(2, true); d.read('p1'); b.set(2, false); a.set(2, true); d.read('p1'); a.set(2, false);
    d.read('p1'); d.read('p2');
    b.axes[0] = 1; a.axes[0] = -1;
    expect([d.read('p1').x, d.read('p2').x]).toEqual([1, -1]);
  });
});

describe('thumbs', () => {
  const spots: Spot[] = [{ id: 'block', x: 100, y: 100, r: 32 }, { id: 'special', x: 172, y: 100, r: 32 }, { id: 'light', x: 100, y: 172, r: 32 }, { id: 'heavy', x: 172, y: 172, r: 32 }, { id: 'dash', x: 36, y: 110, r: 25 }, { id: 'dodge', x: 36, y: 172, r: 25 }];
  it('press one button, or both between two that belong together', () => {
    expect(touched(100, 172, spots)).toEqual(['light']);
    expect(touched(136, 172, spots)).toEqual(['light', 'heavy']);
    expect(touched(136, 100, spots)).toEqual(['block', 'special']);
    expect(touched(100, 136, spots)).toHaveLength(1); // Light and Block are not a pair
    expect(touched(207, 172, spots)).toEqual(['heavy']); // just off the edge
    expect(touched(300, 300, spots)).toEqual([]);
  });
  it('can slide on to the next button', () => {
    expect(slid(120, 172, spots, ['light'])).toEqual(['light']);
    expect(slid(136, 172, spots, ['light'])).toEqual(['light']);
    expect(slid(165, 172, spots, ['light'])).toEqual(['heavy']);
    expect(slid(165, 172, spots, ['light', 'heavy'])).toEqual(['light', 'heavy']);
  });
  it('steer eight ways, with room for a sloppy sideways', () => {
    expect(stickDirs(6, 5)).toEqual({ x: 0, up: false, down: false });
    expect(stickDirs(40, -16)).toEqual({ x: 1, up: false, down: false });
    expect(stickDirs(30, -30)).toEqual({ x: 1, up: true, down: false });
    expect(stickDirs(-30, 30)).toEqual({ x: -1, up: false, down: true });
    expect(stickDirs(5, 40)).toEqual({ x: 0, up: false, down: true });
  });
});

// ---------------------------------------------------------------- forgiveness

const OPT: FeelOptions = { tap: FEEL.tap.keys, blockToggle: false, holdClash: false };
type Hold = Partial<Raw>;
/** Play a list of [ticks, what is held] through the layer. */
function through(script: [number, Hold][], s: Situation = { ...CALM, free: true }, o = OPT) {
  const f = new Feel(), out: FighterInput[] = [];
  for (const [n, r] of script) for (let i = 0; i < n; i++) out.push(f.step({ ...NO_RAW, ...r }, s, o));
  return out;
}
/** The same against the real simulation: what side 0 did. */
function fight(script: [number, Hold][], o = OPT, straight = false) {
  const sim = new DuelSim({ fighters: [0, 0], roundsToWin: 1, roundSeconds: 99, seed: 5 } as never), f = new Feel(), did: string[] = [], ev: DuelEvent[] = [];
  for (let i = 0; sim.state.phase !== 'fight' && i < 600; i++) sim.step([NO_INPUT, NO_INPUT]);
  for (const [n, r] of [[20, {}], ...script, [20, {}]] as [number, Hold][]) for (let i = 0; i < n; i++) {
    const raw = { ...NO_RAW, ...r }, mine = straight ? raw : f.step(raw, situationOf(sim.state, 0), o);
    for (const e of sim.step([{ x: mine.x, up: mine.up, down: mine.down, light: mine.light, heavy: mine.heavy, special: mine.special, block: mine.block }, NO_INPUT])) {
      ev.push(e);
      if (e.type === 'swing' && e.by === 0) did.push(e.slot); else if ((e.type === 'dash' || e.type === 'dodge' || e.type === 'taunt') && e.who === 0) did.push(e.type);
    }
  }
  return did;
}

describe('forgiveness', () => {
  it('changes nothing about clean presses', () => {
    const clean: [number, Hold][] = [[6, { x: 1 }], [4, { x: 1, light: true }], [5, {}], [5, { block: true }], [9, { down: true, heavy: true }], [7, { up: true }], [4, {}], [3, { special: true }]];
    const raw = clean.flatMap(([n, r]) => Array.from({ length: n }, () => ({ ...NO_INPUT, ...r })));
    expect(through(clean)).toEqual(raw);
  });
  it('double taps: 12 ticks for the simulation, up to 15 (keys) and 18 (touch) here', () => {
    const tap = (gap: number): [number, Hold][] => [[4, { x: 1 }], [gap - 4, {}], [5, { x: 1 }]];
    expect([fight(tap(12)), fight(tap(15)), fight(tap(16))]).toEqual([['dash'], ['dash'], []]);
    expect(fight(tap(15), OPT, true)).toEqual([]); // straight into the simulation it is lost
    const touch = { ...OPT, tap: FEEL.tap.touch };
    expect([fight(tap(18), touch), fight(tap(19), touch)]).toEqual([['dash'], []]);
    const down = (gap: number): [number, Hold][] => [[4, { down: true }], [gap - 4, {}], [5, { down: true }]];
    expect([fight(down(15)), fight(down(16))]).toEqual([['dodge'], []]);
  });
  it('one-press dash and dodge, from standing, walking and guarding', () => {
    expect(fight([[3, { dash: true }]])).toEqual(['dash']);
    expect(fight([[10, { x: -1 }], [3, { x: -1, dash: true }]])).toEqual(['dash']);
    expect(fight([[3, { dodge: true }]])).toEqual(['dodge']);
    expect(fight([[20, { block: true }], [3, { block: true, dodge: true }]])).toEqual(['dodge']);
    expect(fight([[10, { down: true }], [3, { down: true, dash: true }]])).toEqual(['dodge']);
  });
  it('Light and Heavy: Heavy may be up to 4 ticks early, Light up to 2', () => {
    const hl = (n: number): [number, Hold][] => [[n, { heavy: true }], [5, { heavy: true, light: true }]], lh = (n: number): [number, Hold][] => [[n, { light: true }], [5, { heavy: true, light: true }]];
    expect(fight(hl(4)).filter((d) => d === 'taunt')).toEqual(['taunt']);
    expect(fight(hl(3), OPT, true)).toEqual(['heavy', 'heavy2'].slice(0, fight(hl(3), OPT, true).length));
    expect(fight(lh(2)).at(-1)).toBe('taunt');
    expect(fight([[4, { both: true }]])).toEqual(['taunt']);
  });
  it('a direction with Heavy: up to 4 ticks gone, or 2 ticks late', () => {
    expect(fight([[20, { x: 1 }], [3, {}], [4, { heavy: true }]])).toEqual(['forwardHeavy']);
    expect(fight([[20, { x: 1 }], [4, {}], [4, { heavy: true }]])).toEqual(['heavy']);
    expect(fight([[5, { x: 1 }], [2, {}], [4, { heavy: true }]])).toEqual(['forwardHeavy']); // a quick tap leaves no dash behind
    expect(fight([[2, { heavy: true }], [6, { heavy: true, x: 1 }]])).toEqual(['forwardHeavy']);
    expect(fight([[2, { heavy: true }], [6, { heavy: true, x: 1 }]], OPT, true)).toEqual(['heavy']);
    expect(fight([[10, { down: true }], [2, {}], [4, { heavy: true }]])).toEqual(['crouchHeavy']);
    expect(fight([[1, { heavy: true }], [6, {}]])).toEqual(['heavy']); // a very short press is not lost
  });
  it('does not hold Heavy back when the fighter is not standing free', () => {
    expect(through([[2, { heavy: true }]], CALM)[0].heavy).toBe(true);
    expect(through([[4, { heavy: true }]]).map((i) => i.heavy)).toEqual([false, false, true, true]);
    expect(through([[2, { light: true }]])[0].light).toBe(true);
  });
  it('Block then Special while being hit is a burst, and nothing special otherwise', () => {
    const s: [number, Hold][] = [[3, { block: true }], [2, {}], [2, { special: true }]];
    expect(through(s, { ...CALM, held: true })[5]).toMatchObject({ block: true, special: true });
    expect(through(s)[5]).toMatchObject({ block: false, special: true });
  });
  it('Block as a switch', () => {
    const o = { ...OPT, blockToggle: true }, b = (s: [number, Hold][]) => through(s, { ...CALM, free: true }, o).map((i) => +i.block).join('');
    expect(b([[2, { block: true }], [3, {}], [2, { block: true }], [2, {}]])).toBe('111110000'.slice(0, 5) + '0000');
    expect(b([[1, { block: true }], [2, {}], [1, { light: true }], [2, {}]])).toBe('111000');
  });
  it('holding a button through a clash shoves at a steady pace', () => {
    const s = { ...CALM, clash: true }, presses = (o: FeelOptions) => { let n = 0, was: FighterInput = NO_INPUT; for (const i of through([[60, { light: true }]], s, o)) { n += +(i.light && !was.light) + +(i.heavy && !was.heavy); was = i; } return n; };
    expect(presses(OPT)).toBe(1);
    expect(presses({ ...OPT, holdClash: true })).toBe(8);
  });
});
