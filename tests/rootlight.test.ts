import { describe, expect, it } from 'vitest';
import { LEVELS, MISSIONS } from '../src/games/rootlight/levels';
import { Rollback, hash, stateToText, textToState } from '../src/games/rootlight/net/rollback';
import { World } from '../src/games/rootlight/sim/world';
import solutions from './rootlight/solutions.json';
import { unpack } from './rootlight/solver';

const SOL = solutions as Record<string, string>;

describe('Rootlight levels', () => {
  it('has four missions with three levels of three rooms', () => {
    expect(MISSIONS.length).toBe(4);
    for (const m of MISSIONS) { expect(m.levels.length).toBe(3); for (const l of m.levels) expect(l.chambers.length).toBe(3); }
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
const L_R = [1, 2];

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

describe('Rootlight online', () => {
  it('ends in the same world with 100 ms delay, jitter and lost messages', () => {
    let s = 7;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const r = play('1-1', () => 5 + Math.floor(rnd() * 4), () => rnd() < 0.08);
    expect(r.wa.done).toBeGreaterThan(0);
    expect(r.wb.done).toBeGreaterThan(0);
    expect(r.mismatch).toBe(0);
    expect(r.a.stats.back + r.b.stats.back).toBeGreaterThan(20);
    // Important moments are told exactly once, on both sides.
    for (const list of r.seen) { expect(list.filter((t) => t === 'done').length).toBe(1); expect(list.filter((t) => t === 'chamber').length).toBe(2); expect(list.filter((t) => t === 'death').length).toBe(0); }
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
