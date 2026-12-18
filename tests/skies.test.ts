import { describe, expect, it } from 'vitest';
import { CHAPTER1 } from '../src/games/skies/sim/chapter1';
import { Hero, NO_INPUT, SPECS, type HeroInput } from '../src/games/skies/sim/hero';
import { World } from '../src/games/skies/sim/world';
import type { HeroId, Vec3 } from '../src/games/skies/sim/types';

const DT = 1 / 60;

function setup() {
  const world = new World(CHAPTER1);
  const heroes = [new Hero(0), new Hero(1)] as const;
  const cp = CHAPTER1.checkpoints[0];
  heroes.forEach((h) => h.place(cp.spawn[h.id], cp.yaw));
  return { world, heroes };
}

function run(world: World, heroes: readonly Hero[], seconds: number, input: (h: Hero, t: number) => HeroInput = () => NO_INPUT, rules = true) {
  for (let t = 0; t < seconds; t += DT) {
    world.advance(DT);
    for (const h of heroes) {
      h.step(DT, input(h, t), world, () => ({ p: CHAPTER1.checkpoints[world.checkpoint].spawn[h.id], yaw: 0 }));
      for (const e of h.events) {
        if (e.type === 'pound') {
          const launches = world.pound(e.x, e.y, e.z, e.ground);
          for (const l of launches) for (const o of heroes) if (Math.hypot(o.x - l.target[0], o.z - l.target[2]) < 1.5 && Math.abs(o.y - l.target[1]) < 0.5) o.launch(l.power);
        }
        if (e.type === 'freeze') world.freezeAt(e.x, e.y, e.z);
        if (e.type === 'lever') world.toggleLever(e.id);
      }
      h.events.length = 0;
    }
    if (rules) world.rules(DT, heroes.map((h) => ({ id: h.id, x: h.x, y: h.y, z: h.z, alive: h.alive })));
  }
}

const press = (o: Partial<HeroInput>): HeroInput => ({ ...NO_INPUT, ...o });

function maxJumpHeight(id: HeroId) {
  // Simulate a held jump + double jump on flat ground.
  const world = new World({ ...CHAPTER1, bodies: [{ pos: [0, -1, 0], size: [40, 2, 40] }], boss: undefined, vents: [] });
  const h = new Hero(id);
  h.place([0, 0, 0], 0);
  let peak = 0;
  for (let t = 0; t < 2; t += DT) {
    world.advance(DT);
    const jumpPressed = Math.abs(t - 0.1) < DT / 2 || Math.abs(t - 0.45) < DT / 2;
    h.step(DT, press({ jump: true, jumpPressed }), world, () => ({ p: [0, 0, 0] as Vec3, yaw: 0 }));
    peak = Math.max(peak, h.y);
  }
  return peak;
}

describe('Kindred Skies', () => {
  it('heroes stand on solid ground at every checkpoint', () => {
    CHAPTER1.checkpoints.forEach((cp, i) => {
      const { world, heroes } = setup();
      world.checkpoint = i;
      heroes.forEach((h) => h.place(cp.spawn[h.id], cp.yaw));
      run(world, heroes, 1.5, () => NO_INPUT, false);
      for (const h of heroes) {
        expect(h.alive, `checkpoint ${i} hero ${h.id}`).toBe(true);
        expect(h.grounded, `checkpoint ${i} hero ${h.id} grounded`).toBe(true);
        expect(Math.abs(h.y - cp.spawn[h.id][1])).toBeLessThan(0.2);
      }
    });
  });

  it('jump heights match the level design (walls that need teamwork stay out of reach)', () => {
    const rook = maxJumpHeight(0), wren = maxJumpHeight(1);
    expect(rook).toBeGreaterThan(2.8);
    expect(rook).toBeLessThan(4);
    expect(wren).toBeGreaterThan(rook);
    expect(wren).toBeLessThan(5.5); // the cliff in "Weight & Wind" is 6 m
    expect(SPECS[0].radius).toBeGreaterThan(SPECS[1].radius);
  });

  it('the twin plates open the gate only with both heroes, and it stays open', () => {
    const { world, heroes } = setup();
    const [rook, wren] = heroes;
    rook.place([-5, 2, -45], 0);
    wren.place([0, 2, -40], 0);
    run(world, heroes, 1);
    const gate = world.bodies.find((b) => b.def.id === 'gate1')!;
    expect(gate.k).toBe(0);
    wren.place([5, 2, -45], 0);
    run(world, heroes, 3);
    expect(gate.k).toBe(1);
    rook.place([0, 2, -40], 0);
    wren.place([1, 2, -40], 0);
    run(world, heroes, 2);
    expect(gate.k).toBe(1);
  });

  it('only Rook is heavy enough for the heavy plate, which starts the vent that lifts a gliding Wren', () => {
    const { world, heroes } = setup();
    const [rook, wren] = heroes;
    rook.place([0, 2, -55], 0);
    wren.place([-6, 2, -58], 0);
    run(world, heroes, 0.5);
    expect(world.signals.get('vent1')).toBe(false);
    rook.place([-6, 2, -58], 0);
    wren.place([5, 2, -67.5], 0);
    let peak = 0;
    for (let i = 0; i < 180; i++) {
      const t = i * DT;
      run(world, heroes, DT, (h) => (h.id === 1 ? press({ jump: true, jumpPressed: i === 1 || i === 25 }) : NO_INPUT));
      peak = Math.max(peak, wren.y);
      void t;
    }
    expect(world.signals.get('vent1')).toBe(true);
    expect(peak).toBeGreaterThan(9); // above the 8 m cliff top
  });

  it("Wren's freeze stops the spinning plank", () => {
    const { world, heroes } = setup();
    const plank = world.bodies.find((b) => b.def.spin && b.def.style === 'brass')!;
    run(world, heroes, 1, () => NO_INPUT, false);
    expect(world.freezeAt(0, 9, -96)).toBeGreaterThan(0);
    const yaw = plank.yaw;
    run(world, heroes, 5, () => NO_INPUT, false);
    expect(plank.yaw).toBeCloseTo(yaw, 5);
    run(world, heroes, 2, () => NO_INPUT, false);
    expect(plank.yaw).not.toBeCloseTo(yaw, 2);
  });

  it('a hero standing on the spinning plank is carried around', () => {
    const { world, heroes } = setup();
    const [rook] = heroes;
    rook.place([0, 8.5, -100], 0);
    run(world, [rook], 1.5, () => NO_INPUT, false);
    expect(rook.grounded).toBe(true);
    expect(Math.hypot(rook.x - 0, rook.z + 100)).toBeGreaterThan(0.5);
    expect(rook.alive).toBe(true);
  });

  it("Rook's ground pound breaks cracked floors and launches Wren from the pad", () => {
    const { world, heroes } = setup();
    const [rook, wren] = heroes;
    // Tower roof.
    rook.place([0, 9.5, -186], 0);
    wren.place([4, 8, -186], 0);
    run(world, heroes, 1, (h) => (h.id === 0 ? press({ abilityPressed: true }) : NO_INPUT), false);
    expect(world.cracks.filter((b) => b.broken).length).toBeGreaterThanOrEqual(1);
    // Launch pad in the Gear Garden.
    const { world: w2, heroes: hs2 } = setup();
    hs2[0].place([-2, 10, -144], 0);
    hs2[1].place([5, 8, -145.5], 0);
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      run(w2, hs2, DT, (h) => (h.id === 0 && i === 2 ? press({ abilityPressed: true }) : NO_INPUT), false);
      peak = Math.max(peak, hs2[1].y);
    }
    expect(peak).toBeGreaterThan(13.5 + 0.5); // the lever ledge
  });

  it('the Rustback goes down after three frozen core hits', () => {
    const { world } = setup();
    const boss = world.boss!;
    world.rules(DT, [{ id: 0, x: boss.x + 5, y: boss.y, z: boss.z, alive: true }]);
    expect(boss.started).toBe(true);
    for (let i = 0; i < 3; i++) {
      // Pounding without freezing does nothing.
      world.pound(boss.x, boss.top, boss.z, -1);
      expect(boss.hp).toBe(3 - i);
      world.freezeAt(boss.x + 6, boss.y + 1, boss.z);
      expect(boss.frozen).toBeGreaterThan(0);
      world.pound(boss.x, boss.top, boss.z, -1);
      expect(boss.hp).toBe(2 - i);
      for (let t = 0; t < 2; t += DT) world.rules(DT, []);
    }
    expect(boss.phase).toBe('down');
    for (let t = 0; t < 4; t += DT) world.rules(DT, []);
    expect(world.finished).toBe(true);
  });

  it('the boss arm knocks heroes back unless frozen', () => {
    const { world } = setup();
    const boss = world.boss!;
    boss.started = true;
    boss.phase = 'sweep';
    boss.angle = Math.PI / 2; // arm points +x
    const h = new Hero(1);
    h.place([boss.x + 8, boss.y, boss.z], 0);
    h.step(DT, NO_INPUT, world, () => ({ p: [0, 0, 0], yaw: 0 }));
    expect(h.stun).toBeGreaterThan(0);
    const h2 = new Hero(1);
    boss.frozen = 3;
    h2.place([boss.x + 8, boss.y, boss.z], 0);
    h2.step(DT, NO_INPUT, world, () => ({ p: [0, 0, 0], yaw: 0 }));
    expect(h2.stun).toBe(0);
  });

  it('falling off the world respawns at the checkpoint', () => {
    const { world, heroes } = setup();
    const [rook] = heroes;
    rook.place([0, 0, 40], 0); // over the void
    run(world, [rook], 4, () => NO_INPUT, false);
    expect(rook.alive).toBe(true);
    expect(Math.hypot(rook.x - CHAPTER1.checkpoints[0].spawn[0][0], rook.z - CHAPTER1.checkpoints[0].spawn[0][2])).toBeLessThan(0.5);
  });

  it('the level reset puts everything back', () => {
    const { world } = setup();
    world.shards[0] = true;
    world.checkpoint = 3;
    world.cracks[0].broken = true;
    world.reset();
    expect(world.shards.every((s) => !s)).toBe(true);
    expect(world.checkpoint).toBe(0);
    expect(world.cracks.every((b) => !b.broken)).toBe(true);
  });
});
