import { describe, expect, it } from 'vitest';
import { LEVELS, MISSIONS } from '../src/games/rootlight/levels';
import { Rollback, hash, stateToText, textToState } from '../src/games/rootlight/net/rollback';
import { World } from '../src/games/rootlight/sim/world';
import solutions from './rootlight/solutions.json';
import { unpack } from './rootlight/solver';

import { AIM, AIM_AT, ATTACK, JUMP, L, R, SKILL, U } from '../src/games/rootlight/sim/defs';
import { RootInput } from '../src/games/rootlight/input';

const SOL = solutions as Record<string, string>;

describe('Rootlight levels', () => {
  it('has four missions with three levels of four rooms', () => {
    expect(MISSIONS.length).toBe(4);
    for (const m of MISSIONS) { expect(m.levels.length).toBe(3); for (const l of m.levels) expect(l.chambers.length).toBe(4); }
  });
  for (const def of LEVELS) it(`${def.id} "${def.name}" can be finished with the recorded keys`, () => {
    const w = new World(def);
    for (const [a, b] of unpack(SOL[def.id])) w.step(a, b);
    expect(w.done).toBeGreaterThan(0);
  });
  it('gives every room a glowseed, a hint, and every level something to say', () => {
    for (const l of LEVELS) for (const c of l.chambers) { expect(c.hint, l.id).toBeTruthy(); expect(c.map, l.id).toContain('*'); }
    for (const l of LEVELS) expect(l.chambers.some((c) => c.say?.['[']), l.id).toBe(true);
  });
});

const L_R = [1, 2];
describe('Rootlight state', () => {
  it('continues exactly the same after saving and loading', () => {
    for (const id of ['1-3', '2-2', '4-3']) {
      const def = LEVELS.find((l) => l.id === id)!, keys = unpack(SOL[id]);
      const a = new World(def), b = new World(def);
      keys.forEach(([x, y], i) => {
        a.step(x, y);
        // b forgets everything and gets it back every few frames.
        if (i % 7 === 0) { const s = textToState(stateToText(b.save())); b.step(L_R[i % 2], 16); b.load(s); }
        b.step(x, y);
        if (i % 50 === 0) expect(hash(b.save())).toBe(hash(a.save()));
      });
      expect(b.done).toBeGreaterThan(0);
    }
  });
});

/** Two computers with a bad connection between them. */
function play(id: string, delay: (i: number) => number, lose: (i: number) => boolean) {
  const def = LEVELS.find((l) => l.id === id)!, keys = unpack(SOL[id]);
  const wa = new World(def), wb = new World(def), line: { at: number; to: number; data: Uint8Array }[] = [];
  let now = 0, sent = 0, mismatch = 0;
  const post = (to: number) => (data: Uint8Array) => { const i = sent++; if (!lose(i)) line.push({ at: now + delay(i), to, data }); };
  const a = new Rollback(wa, 0, 3, post(1)), b = new Rollback(wb, 1, 3, post(0));
  a.onMismatch = b.onMismatch = () => { mismatch++; };
  const seen: [string[], string[]] = [[], []];
  // Keys belong to the frame they were recorded for, not to a time.
  const key = (r: Rollback, side: 0 | 1) => keys[r.frame + 1]?.[side] ?? 0;
  for (; now < keys.length * 2 && Math.min(a.sure, b.sure, a.frame, b.frame) < keys.length + 20; now++) {
    for (let i = line.length - 1; i >= 0; i--) if (line[i].at <= now) { const m = line.splice(i, 1)[0]; (m.to ? b : a).receive(m.data, 100); }
    for (const e of a.update(key(a, 0))) seen[0].push(e.type);
    if (now >= 9) for (const e of b.update(key(b, 1))) seen[1].push(e.type); // starts later
  }
  return { wa, wb, a, b, mismatch, seen, now, n: keys.length };
}

describe('Rootlight controls', () => {
  /** Both heroes stand on the ground of the first room. */
  const start = () => { const w = new World(LEVELS[0]); for (let i = 0; i < 40; i++) w.step(0, 0); return w; };
  const at = (deg: number) => AIM | ((Math.round((deg / 180) * 128) & 255) << AIM_AT);

  it('shoots exactly where a free aim points, also while walking', () => {
    const w = start(), x = w.burr.x, dir = at(40);
    for (let i = 0; i < 26; i++) w.step(R | ATTACK | dir, 0);
    expect(w.burr.x - x).toBeGreaterThan(1);
    w.step(R | dir, 0);
    const s = w.room.shots[0];
    expect(s).toBeTruthy();
    expect((Math.atan2(s.vy, s.vx) * 180) / Math.PI).toBeGreaterThan(36);
    expect((Math.atan2(s.vy, s.vx) * 180) / Math.PI).toBeLessThan(42);
  });
  it('keeps running while Filo swings the sword', () => {
    const w = start(), x = w.filo.x;
    for (let i = 0; i < 24; i++) w.step(0, L | (i === 0 ? ATTACK : 0));
    const slow = w.filo.x; expect(slow).toBeLessThanOrEqual(x);
    const v = start(), y = v.filo.x; for (let i = 0; i < 30; i++) v.step(0, R); const mid = v.filo.x; expect(mid).toBeGreaterThan(y + 2);
    for (let i = 0; i < 20; i++) v.step(0, R | (i === 0 ? ATTACK : 0));
    expect(v.filo.x - mid).toBeGreaterThan(1.8);
  });
  it('remembers a jump and a dash that were pressed a moment too early', () => {
    const w = start(), y0 = w.filo.y;
    for (let i = 0; i < 12; i++) w.step(0, JUMP);
    for (let i = 0; i < 90 && (w.filo.vy > 0 || w.filo.y > y0 + 0.9); i++) w.step(0, 0);
    expect(w.filo.ground).toBe(false);
    w.step(0, JUMP); let up = false; for (let i = 0; i < 12; i++) { w.step(0, JUMP); up ||= w.filo.vy > 10; }
    expect(up).toBe(true);
    // The dash in the air is used up; pressed again just before landing it starts on the ground.
    for (let i = 0; i < 80; i++) w.step(0, 0);
    for (let i = 0; i < 12; i++) w.step(0, JUMP);
    w.step(0, R | SKILL); for (let i = 0; i < 90 && (w.filo.vy >= 0 || w.filo.y > y0 + 0.7); i++) w.step(0, 0);
    expect(w.filo.ground).toBe(false);
    const x = w.filo.x; w.step(0, R | SKILL); for (let i = 0; i < 24; i++) w.step(0, 0);
    expect(w.filo.x - x).toBeGreaterThan(2);
  });
  it('comes back on the last firm ground, not at the entrance', () => {
    const w = start(), x0 = w.burr.x;
    for (let i = 0; i < 40; i++) w.step(R, 0);
    for (let i = 0; i < 20; i++) w.step(0, 0);
    const x = w.burr.x; expect(x - x0).toBeGreaterThan(3); expect(w.burr.ground).toBe(true);
    w.burr.die(w); expect(w.burr.dead).toBeGreaterThan(0);
    for (let i = 0; i < 45; i++) w.step(0, 0);
    expect(w.burr.dead).toBe(0);
    expect(Math.abs(w.burr.x - x)).toBeLessThan(1.5);
  });
  it('reads keys the way fingers mean them', () => {
    const on = new Map<string, ((e: unknown) => void)[]>(), g = globalThis as unknown as Record<string, unknown>, was = [g.addEventListener, g.removeEventListener];
    g.addEventListener = (t: string, f: (e: unknown) => void) => on.set(t, [...(on.get(t) ?? []), f]); g.removeEventListener = () => {};
    try {
      const inp = new RootInput(), key = (t: string, code: string) => on.get(t)!.forEach((f) => f({ code, repeat: false, target: null, preventDefault() {} })), read = (up = true, bow = false) => { const k = inp.read('solo', up, bow); inp.next(); return k; };
      key('keydown', 'KeyA'); expect(read()).toBe(L);
      key('keydown', 'KeyD'); expect(read()).toBe(R); // the last one counts
      key('keyup', 'KeyD'); expect(read()).toBe(L);
      key('keyup', 'KeyA'); expect(read()).toBe(0);
      // "Up" jumps, but not while the bow is drawn.
      key('keydown', 'KeyW'); expect(read() & JUMP).toBe(JUMP);
      // Space on top of a held "up" is a jump of its own.
      key('keydown', 'Space'); expect(read() & JUMP).toBe(0); expect(read() & JUMP).toBe(JUMP);
      key('keyup', 'Space'); key('keyup', 'KeyW'); read();
      key('keydown', 'KeyJ'); key('keydown', 'KeyW'); expect(read(true, true)).toBe(ATTACK | U);
    } finally { [g.addEventListener, g.removeEventListener] = was; }
  });
});

describe('Rootlight online', () => {
  it('sends free aim to the other computer unchanged', () => {
    const wa = new World(LEVELS[0]), wb = new World(LEVELS[0]), aim = AIM | (201 << AIM_AT);
    let bad = 0;
    const a: Rollback = new Rollback(wa, 0, 1, (d) => b.receive(d, 0)), b: Rollback = new Rollback(wb, 1, 1, (d) => a.receive(d, 0));
    a.onMismatch = b.onMismatch = () => { bad++; };
    for (let i = 0; i < 200; i++) { a.update(i % 60 < 30 ? R | ATTACK | aim : 0); b.update(i % 50 < 9 ? L | ATTACK | aim : 0); }
    for (let i = 0; i < 20; i++) { a.update(0); b.update(0); }
    expect(bad).toBe(0);
    expect(Math.min(a.sure, b.sure)).toBeGreaterThan(150);
    expect(wa.burr.ax).toBe(wb.burr.ax);
  });
  it('ends in the same world with 100 ms delay, jitter and lost messages', () => {
    let s = 7;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const r = play('1-1', () => 5 + Math.floor(rnd() * 4), () => rnd() < 0.08);
    expect(r.wa.done).toBeGreaterThan(0);
    expect(r.wb.done).toBeGreaterThan(0);
    expect(r.mismatch).toBe(0);
    expect(r.a.stats.back + r.b.stats.back).toBeGreaterThan(20);
    // Important moments are told exactly once, on both sides.
    for (const list of r.seen) { expect(list.filter((t) => t === 'done').length).toBe(1); expect(list.filter((t) => t === 'chamber').length).toBe(3); expect(list.filter((t) => t === 'death').length).toBe(0); }
    // And the game ran at nearly full speed all the time.
    expect(r.now).toBeLessThan(r.n * 1.08);
  });
  it('waits for a friend who is gone instead of running away', () => {
    const w = new World(LEVELS[0]), r = new Rollback(w, 0, 1, () => {});
    for (let i = 0; i < 200; i++) r.update(2);
    expect(r.frame).toBeLessThan(20);
    expect(r.waiting).toBeGreaterThan(100);
  });
  it('notices when the two worlds are not the same', () => {
    const wa = new World(LEVELS[0]), wb = new World(LEVELS[0]);
    let bad = 0;
    const a: Rollback = new Rollback(wa, 0, 1, (d) => b.receive(d, 0)), b: Rollback = new Rollback(wb, 1, 1, (d) => a.receive(d, 0));
    a.onMismatch = b.onMismatch = () => { bad++; };
    wb.burr.x += 0.001;
    for (let i = 0; i < 300; i++) { a.update(0); b.update(0); }
    expect(bad).toBeGreaterThan(0);
  });
});
