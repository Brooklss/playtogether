/** Kindred Skies for the player who joined: is it as smooth as for the host? */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FakeHeroView, FakeInput, now, Pair, Quiet, shake, type Line } from './skies/online';
vi.mock('../src/games/skies/input', () => ({ SkiesInput: FakeInput, wantsTouch: () => false }));
vi.mock('../src/games/skies/view/heroes', () => ({ HeroView: FakeHeroView, HERO_COLORS: { 0: '#f00', 1: '#0ff' } }));
vi.mock('../src/games/skies/view/level', () => ({ LevelView: Quiet }));
vi.mock('../src/games/skies/view/boss', () => ({ BossView: Quiet }));
vi.mock('../src/games/skies/view/camera', () => ({ FollowCam: Quiet }));
vi.mock('../src/games/skies/view/fx', () => ({ Fx: Quiet }));
vi.mock('../src/games/skies/view/hud', () => ({ SkiesHud: Quiet }));
import { SkiesGame } from '../src/games/skies/game';
import { CHAPTER1 } from '../src/games/skies/sim/chapter1';

beforeAll(() => { vi.spyOn(performance, 'now').mockImplementation(now); });
afterAll(() => { vi.restoreAllMocks(); });

const LINES: [string, Line][] = [
  ['no delay', { rtt: 0 }],
  ['80 ms, direct', { rtt: 80, jitter: 30, loss: 0.02 }],
  ['200 ms, direct', { rtt: 200, jitter: 80, loss: 0.05 }],
  ['200 ms over the relay (16 a second)', { rtt: 200, jitter: 80, loss: 0.02, gap: 62 }],
];
async function pair(line: Line, hostHero = '0') {
  const p = new Pair(SkiesGame, line);
  await p.start(hostHero);
  return p;
}
const bodies = CHAPTER1.bodies;

for (const [name, line] of LINES) describe(`the player who joined, ${name}`, () => {
  it('moves in the same picture as the key press, and is where they think they are', async () => {
    const p = await pair(line), z = p.guest.look(1).z;
    p.guest.keys.my = 0.6;
    p.frame();
    expect(p.guest.look(1).z).toBeLessThan(z - 0.001);
    // Nobody pulls them back, and the host agrees once the line has caught up.
    const at: number[] = [];
    p.run(1.5, () => at.push(p.guest.look(1).z));
    expect(at.every((v, i) => !i || v <= at[i - 1] + 1e-9)).toBe(true);
    p.guest.keys.my = 0;
    p.run(1.5);
    expect(Math.abs(p.host.look(1).z - p.guest.look(1).z)).toBeLessThan(0.05);
  });

  it('sees the partner walk smoothly, not far behind', async () => {
    const p = await pair(line);
    p.host.keys.my = 0.5;
    p.run(0.8);
    const at: number[] = [];
    let behind = 0;
    p.run(1.4, () => { at.push(p.guest.look(0).z); behind = Math.max(behind, Math.abs(p.guest.look(0).z - p.host.g.heroes[0].z)); });
    // A step is 6 cm; steps may differ by a third of that.
    expect(shake(at).max).toBeLessThan(0.02);
    expect(behind / 3.6).toBeLessThan((line.rtt / 2 + (line.jitter ?? 0) + (line.gap ?? 0) + 160) / 1000);
  });

  it('sees platforms and the boss run evenly', async () => {
    const p = await pair(line), B = CHAPTER1.boss!, t: number[] = [], a: number[] = [];
    const stay = () => { for (const h of [0, 1] as const) p.put(h, B.pos[0] + 20, B.pos[1] + 9, B.pos[2]); };
    p.put(0, B.pos[0] + 10, B.pos[1] + 9, B.pos[2]);
    p.run(1, stay);
    p.host.g.world.boss.started = true;
    p.host.g.world.boss.phase = 'sweep';
    p.run(1, stay);
    p.run(3, () => { stay(); t.push(p.guest.g.world.motion[0].t); a.push(p.guest.g.world.boss.angle); });
    expect(shake(t).max).toBeLessThan(0.004);
    expect(shake(a).max).toBeLessThan(0.02);
    expect(a[a.length - 1] - a[0]).toBeGreaterThan(2);
    const late = p.host.g.world.boss.angle - p.guest.g.world.boss.angle;
    expect(late).toBeLessThan((line.rtt / 2 + (line.jitter ?? 0) + (line.gap ?? 0) + 40) / 1000);
  });

  it('freezes a platform where they see it, on both screens', async () => {
    const p = await pair(line), i = bodies.findIndex((b) => b.move && b.freezable);
    const mine = p.guest.g.world.bodies[i], his = p.host.g.world.bodies[i];
    p.put(1, mine.x, mine.top, mine.z);
    p.run(0.6);
    p.guest.keys.abilityPressed = true;
    p.frame();
    expect(mine.frozen).toBeGreaterThan(0);
    const x = mine.x;
    p.run(2, () => { expect(Math.abs(mine.x - x)).toBeLessThan(0.02); });
    expect(his.frozen).toBeGreaterThan(0);
    expect(Math.abs(his.x - x)).toBeLessThan(0.05);
    // And it goes on together afterwards.
    p.run(6);
    expect(mine.frozen).toBe(0);
    expect(Math.abs(mine.t - his.t)).toBeLessThan(0.35);
  });

  it('gets levers, plates and shards at once, and the host agrees', async () => {
    const p = await pair(line), g = p.guest.g.world, h = p.host.g.world;
    const plate = CHAPTER1.plates.find((q) => !q.heavy)!, lever = CHAPTER1.levers.find((l) => !l.once)!;
    p.put(1, ...plate.pos);
    p.frame();
    expect(g.signals.get(plate.signal)).toBe(true);
    p.run(1, () => expect(g.signals.get(plate.signal)).toBe(true));
    expect(h.signals.get(plate.signal)).toBe(true);

    p.put(1, ...lever.pos);
    p.run(0.3);
    p.guest.keys.abilityPressed = true;
    p.frame();
    expect(g.signals.get(lever.signal)).toBe(true);
    p.run(1, () => expect(g.signals.get(lever.signal)).toBe(true));
    expect(h.signals.get(lever.signal)).toBe(true);

    const [x, y, z] = CHAPTER1.shards[1];
    p.put(1, x, y - 0.8, z);
    p.frame();
    expect(g.shards[1]).toBe(true);
    p.run(1, () => expect(g.shards[1]).toBe(true));
    expect(h.shards[1]).toBe(true);
  });

  it('breaks cracked ground at once as Rook', async () => {
    const p = await pair(line, '1'), i = bodies.findIndex((b) => b.crack), floor = p.guest.g.world.bodies[i];
    p.put(0, floor.x, floor.top + 3, floor.z);
    p.frame();
    p.guest.keys.abilityPressed = true;
    for (let n = 0; n < 60 && !floor.broken; n++) p.frame();
    expect(floor.broken).toBe(true);
    let y = p.guest.look(0).y;
    const from = y;
    p.run(0.35, () => { expect(p.guest.look(0).y).toBeLessThanOrEqual(y + 1e-6); y = p.guest.look(0).y; });
    expect(y).toBeLessThan(from - 0.8);
    p.run(1);
    expect(p.host.g.world.bodies[i].broken).toBe(true);
    expect(floor.broken).toBe(true);
  });
});

it('a partner on a moving platform stands still on it', async () => {
  const p = await pair({ rtt: 200, jitter: 80, loss: 0.02, gap: 62 }), i = bodies.findIndex((b) => b.move && b.freezable);
  const his = p.host.g.world.bodies[i], mine = p.guest.g.world.bodies[i];
  p.put(0, his.x, his.top, his.z);
  p.run(1.5);
  p.run(2, () => {
    expect(Math.abs(p.guest.look(0).x - mine.x - (p.host.g.heroes[0].x - his.x))).toBeLessThan(0.05);
  });
});

it('a host that hangs for a second does not leave the other player out of step', async () => {
  const p = await pair({ rtt: 80, jitter: 20 });
  const real = p.host.game.update.bind(p.host.game);
  p.host.game.update = () => {};
  p.run(1);
  p.host.game.update = real;
  p.run(5);
  expect(Math.abs(p.guest.g.world.motion[0].t - p.host.g.world.motion[0].t)).toBeLessThan(0.15);
});
