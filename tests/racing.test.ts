import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { Track, type SceneryInstance } from '../src/games/racing/sim/track';
import { RaceSim, lapProgress, type SlotInfo } from '../src/games/racing/sim/race';
import { CAR, NO_INPUT, damageCar, forwardSpeed, newCar, speedOf, stepCar, type CarInput, type CarState } from '../src/games/racing/sim/car';
import { POWERUPS, pickPowerup } from '../src/games/racing/config/powerups';
import { hitCar, useItem } from '../src/games/racing/sim/items';
import { applySnapshot, decodeInputs, encodeInputs, encodeSnapshot } from '../src/games/racing/net/protocol';
import { CAR_SPECS } from '../src/games/racing/config/cars';
import { rng } from '../src/games/racing/sim/math';
import type { MapDef } from '../src/games/racing/sim/mapTypes';

const loadMap = (id: string) => JSON.parse(readFileSync(`src/games/racing/maps/${id}.json`, 'utf8')) as MapDef;
// Every map file in the folder is tested automatically.
const MAP_IDS = readdirSync('src/games/racing/maps').filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
const tracks = new Map(MAP_IDS.map((id) => [id, new Track(loadMap(id))]));
const testTrack = tracks.get('test')!;

function slots(humans: number, bots: number): SlotInfo[] {
  const out: SlotInfo[] = [];
  for (let i = 0; i < humans + bots; i++) out.push({ index: i, kind: i < humans ? 'human' : 'bot', token: `t${i}`, name: `S${i}`, color: '#fff' });
  return out;
}

describe('lap counting', () => {
  const L = 1000;
  const N = 16;
  it('counts a lap only after passing every sector in order', () => {
    let s = { lap: 0, sector: N - 1 };
    s = lapProgress(s.lap, s.sector, 5, L, N); // cross the line
    expect(s.lap).toBe(1);
    for (let d = 0; d < L; d += 30) s = lapProgress(s.lap, s.sector, d, L, N);
    s = lapProgress(s.lap, s.sector, 2, L, N);
    expect(s.lap).toBe(2);
  });
  it('undoes the lap when reversing over the line', () => {
    let s = lapProgress(0, N - 1, 5, L, N);
    expect(s.lap).toBe(1);
    s = lapProgress(s.lap, s.sector, 990, L, N);
    expect(s.lap).toBe(0);
  });
  it('ignores impossible jumps (cutting across the infield)', () => {
    const s = lapProgress(1, 2, 600, L, N);
    expect(s).toEqual({ lap: 1, sector: 2 });
  });
});

describe('maps', () => {
  for (const [id, t] of tracks) {
    it(`${id}: builds a sensible track`, () => {
      expect(t.main.length).toBeGreaterThan(1000);
      expect(t.itemBoxes.length).toBeGreaterThan(0);
      // Road and terrain agree right on the road.
      const p = t.main;
      for (let i = 0; i < p.n; i += 50) {
        const h = t.terrainHeight(p.x[i], p.z[i]);
        expect(Math.abs(h - (p.y[i] - 0.25))).toBeLessThan(0.05);
      }
      // Shortcuts start and end on the main road.
      for (const s of t.paths.slice(1)) {
        expect(s.exitAlong).not.toBe(s.entryAlong);
      }
      // The road never crosses or touches itself (except near the same spot).
      const step = 10;
      for (let i = 0; i < p.n; i += step) {
        for (let j = i + step; j < p.n; j += step) {
          const gap = Math.min(j - i, p.n - (j - i)) * 2; // metres along the road
          if (gap < p.width * 4) continue;
          const d = Math.hypot(p.x[i] - p.x[j], p.z[i] - p.z[j]);
          expect(d, `road passes itself near ${Math.round(i * 2)} m and ${Math.round(j * 2)} m`).toBeGreaterThan(p.width * 1.5);
        }
      }
      // Start grid is on the road and not in water.
      for (let k = 0; k < 8; k++) {
        const pose = t.startPose(k);
        expect(pose.y).toBeGreaterThan(t.waterLevel);
      }
    });
  }

  it('scenery is deterministic and never blocks the road', () => {
    const t = new Track(loadMap('coastal'));
    const a = t.scenery(0, -1);
    const b = tracks.get('coastal')!.scenery(0, -1);
    expect(a.length).toBe(b.length);
    expect(a.map((s) => s.x)).toEqual(b.map((s) => s.x));
    for (const [, tr] of tracks) {
      const p = tr.main;
      for (let i = 0; i < p.n; i += 7) {
        for (const s of tr.collidersNear(p.x[i], p.z[i])) {
          const d = Math.hypot(s.x - p.x[i], s.z - p.z[i]);
          expect(d - s.r).toBeGreaterThan(p.width / 2 - 2);
        }
      }
    }
  });
});

describe('car physics', () => {
  it('accelerates to top speed and stays on the road at the start straight', () => {
    const pose = testTrack.startPose(0);
    const c = newCar(pose.x, pose.y, pose.z, pose.yaw, pose.i);
    for (let i = 0; i < 60 * 2; i++) stepCar(c, { ...NO_INPUT, throttle: 1 }, testTrack, 1 / 60);
    expect(forwardSpeed(c)).toBeGreaterThan(30);
    expect(c.respawnTime).toBe(0);
  });

  it('drifting charges a mini-turbo that boosts on release', () => {
    const pose = testTrack.startPose(0);
    const c = newCar(pose.x, pose.y, pose.z, pose.yaw, pose.i);
    for (let i = 0; i < 120; i++) stepCar(c, { ...NO_INPUT, throttle: 1 }, testTrack, 1 / 60);
    for (let i = 0; i < 100; i++) stepCar(c, { ...NO_INPUT, throttle: 1, steer: 1, drift: true }, testTrack, 1 / 60);
    expect(c.driftDir).toBe(1);
    expect(c.driftLevel).toBeGreaterThanOrEqual(1);
    const ev = stepCar(c, { ...NO_INPUT, throttle: 1 }, testTrack, 1 / 60);
    expect(ev.miniTurbo).toBeGreaterThanOrEqual(1);
    expect(c.boostTime).toBeGreaterThan(0);
  });

  it('respawns on request', () => {
    const pose = testTrack.startPose(0);
    const c = newCar(pose.x, pose.y, pose.z, pose.yaw, pose.i);
    stepCar(c, { ...NO_INPUT, respawn: true }, testTrack, 1 / 60);
    expect(c.respawnTime).toBeGreaterThan(0);
    for (let i = 0; i < 70; i++) stepCar(c, NO_INPUT, testTrack, 1 / 60);
    expect(c.respawnTime).toBe(0);
  });
});

describe('collisions', () => {
  const drive = (c: CarState, tr: Track, ticks: number, input: CarInput = { ...NO_INPUT, throttle: 1 }) => {
    let worst = 0;
    for (let i = 0; i < ticks; i++) worst = Math.max(worst, stepCar(c, input, tr, 1 / 60).hit?.v ?? 0);
    return worst;
  };
  /** Open ground with only this obstacle on it. */
  const with1 = (kind: SceneryInstance['kind'], rot = 0) => {
    const tr = new Track(loadMap('coastal'));
    const s: SceneryInstance = { kind, x: 0, y: 10, z: 0, rot, scale: 1, r: kind === 'building' ? 9 : 1.1, keep: 0 };
    tr.collidersNear = () => [s];
    tr.terrainHeight = () => 10;
    tr.nearestRoad = (_x, _z, _r, hit) => { Object.assign(hit, { path: 0, i: 0, lateral: 30, halfWidth: 9, y: 10 }); return true; };
    tr.projectLocal = () => Infinity;
    return tr;
  };
  const at = (x: number, z: number, yaw: number, v: number) => {
    const c = newCar(x, 10, z, yaw, 0);
    c.vx = Math.sin(yaw) * v; c.vz = Math.cos(yaw) * v;
    return c;
  };

  it('a head-on tree stops the car dead without spinning it', () => {
    const c = at(0, -8, 0, 25);
    expect(drive(c, with1('broadleaf'), 30, NO_INPUT)).toBeGreaterThan(15);
    expect(speedOf(c)).toBeLessThan(10);
    expect(Math.abs(c.yaw)).toBeLessThan(0.15);
  });

  it('clipping a tree with one corner turns the car and costs less speed', () => {
    const c = at(1.75, -8, 0, 25);
    expect(drive(c, with1('broadleaf'), 30, NO_INPUT)).toBeGreaterThan(5);
    expect(speedOf(c)).toBeGreaterThan(8);
    expect(Math.abs(c.yaw)).toBeGreaterThan(0.1);
  });

  it('house walls are flat and solid from every side', () => {
    for (const rot of [0, 0.5, 1.9]) for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const c = at(-Math.sin(a) * 26, -Math.cos(a) * 26, a, 40);
      const tr = with1('building', rot);
      let worst = 0;
      for (let i = 0; i < 60; i++) {
        worst = Math.max(worst, stepCar(c, { ...NO_INPUT, throttle: 1 }, tr, 1 / 60).hit?.v ?? 0);
        // The middle of the car never gets inside.
        const lx = c.x * Math.cos(rot) - c.z * Math.sin(rot), lz = c.x * Math.sin(rot) + c.z * Math.cos(rot);
        expect(Math.abs(lx) < 8.5 && Math.abs(lz) < 6.5).toBe(false);
      }
      expect(worst).toBeGreaterThan(10);
    }
  });

  it('scraping along a guard rail keeps most of the speed; hitting it square does not', () => {
    const tr = new Track(loadMap('coastal'));
    const p = tr.main;
    const i = p.barrier.findIndex((b, k) => !!b && !!p.barrier[(k + 8) % p.n] && Math.abs(tr.curvature(k, 5)) < 0.004);
    expect(i).toBeGreaterThanOrEqual(0);
    const run = (angle: number) => {
      const yaw = Math.atan2(p.tx[i], p.tz[i]) - angle; // turned to the right
      const lat = p.width / 2 - 3.2;
      const c = newCar(p.x[i] - p.tz[i] * lat, p.y[i], p.z[i] + p.tx[i] * lat, yaw, i);
      c.vx = Math.sin(yaw) * 30; c.vz = Math.cos(yaw) * 30;
      const v = drive(c, tr, 24, NO_INPUT);
      return { v, left: speedOf(c) };
    };
    const glancing = run(0.12), square = run(1.35);
    expect(glancing.left).toBeGreaterThan(22);
    expect(square.v).toBeGreaterThan(20);
    expect(square.left).toBeLessThan(12);
  });
});

describe('race + bots', () => {
  for (const id of MAP_IDS) {
    it(`${id}: bots finish a full lap`, () => {
      const t = tracks.get(id)!;
      const sim = new RaceSim(t, slots(0, 4), { laps: 1, mode: 'race', seed: 5, botSkill: 0.7 });
      sim.startCountdown();
      let respawns = 0;
      const maxTicks = 60 * 240;
      for (let i = 0; i < maxTicks && sim.slots.some((s) => s.finishTime < 0); i++) {
        sim.step(1 / 60, () => null);
        respawns += sim.events.filter((e) => e.type === 'respawn' && e.time === sim.tick).length;
      }
      const finished = sim.slots.filter((s) => s.finishTime > 0);
      expect(finished.length).toBe(4);
      // A lap of 1.5–4 km should take bots well under 3 minutes.
      for (const s of finished) expect(s.finishTime).toBeLessThan(180);
      expect(respawns).toBeLessThan(8);
    });
  }
});

describe('results', () => {
  it('projects finish times for cars still racing when the race ends', () => {
    const sim = new RaceSim(testTrack, slots(1, 1), { laps: 2, mode: 'race', seed: 2, botSkill: 0.5 });
    const [human, bot] = sim.slots;
    const len = testTrack.main.length;
    sim.raceTime = 100;
    bot.progress = len; // half way after 100 s → about 200 s in total
    expect(sim.projectedFinish(bot)).toBeCloseTo(200, 0);
    human.finishTime = 150;
    expect(sim.projectedFinish(human)).toBe(150);
    bot.progress = 10; // barely started: shown as DNF
    expect(sim.projectedFinish(bot)).toBe(-1);
  });
});

describe('power-ups', () => {
  it('catch-up item never goes to the leader, but does go to last place', () => {
    const r = rng(1);
    const comet = POWERUPS.findIndex((p) => p.id === 'comet');
    const front = new Set<number>();
    const back = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      front.add(pickPowerup(0, r));
      back.add(pickPowerup(1, r));
    }
    expect(front.has(comet)).toBe(false);
    expect(back.has(comet)).toBe(true);
  });

  it('every kind can be used and shields block hits', () => {
    const sim = new RaceSim(testTrack, slots(2, 0), { laps: 1, mode: 'race', seed: 1, botSkill: 0.5 });
    sim.phase = 'racing';
    const [a, b] = sim.slots;
    for (let i = 0; i < POWERUPS.length; i++) {
      a.item = i;
      a.itemUses = 1;
      a.itemRoll = 0;
      useItem(sim, a);
      expect(a.item).toBe(-1);
    }
    b.car.spinTime = 0;
    b.car.shieldTime = 5;
    hitCar(sim, b, 1, 0);
    expect(b.car.spinTime).toBe(0);
    expect(b.car.shieldTime).toBe(0);
    hitCar(sim, b, 1, 0);
    expect(b.car.spinTime).toBe(1);
  });

  it('cannot use an item while the roulette is spinning', () => {
    const sim = new RaceSim(testTrack, slots(1, 0), { laps: 1, mode: 'race', seed: 1, botSkill: 0.5 });
    const s = sim.slots[0];
    s.item = 0;
    s.itemUses = 1;
    s.itemRoll = 0.5;
    useItem(sim, s);
    expect(s.item).toBe(0);
  });
});

describe('racing protocol', () => {
  it('round-trips and sanitises inputs', () => {
    const bytes = encodeInputs([
      { seq: 65535, throttle: 1, brake: 0, steer: -1, drift: true, useItem: false, respawn: false },
      { seq: 0, throttle: 0.5, brake: 0.25, steer: 0.5, drift: false, useItem: true, respawn: true },
    ]);
    expect(bytes.length).toBe(11);
    const d = decodeInputs(bytes);
    expect(d[0].seq).toBe(65535);
    expect(d[1].seq).toBe(0);
    expect(d[0].steer).toBeCloseTo(-1, 2);
    expect(d[0].drift).toBe(true);
    expect(d[1].useItem && d[1].respawn).toBe(true);
    expect(d[1].throttle).toBeCloseTo(0.5, 1);
    expect(decodeInputs(new Uint8Array([1]))).toEqual([]);
  });

  it('snapshots mirror the host race state compactly', () => {
    const host = new RaceSim(testTrack, slots(2, 6), { laps: 2, mode: 'race', seed: 3, botSkill: 0.6 });
    host.startCountdown();
    for (let i = 0; i < 60 * 8; i++) host.step(1 / 60, () => ({ ...NO_INPUT, throttle: 1 }));
    host.slots[1].item = 2;
    host.slots[1].itemUses = 1;
    useItem(host, host.slots[1]);
    const bytes = encodeSnapshot(host, 77, 0);
    expect(bytes.length).toBeLessThan(1400);
    const mirror = new RaceSim(testTrack, slots(2, 6), { laps: 2, mode: 'race', seed: 3, botSkill: 0.6 });
    const events: unknown[] = [];
    expect(applySnapshot(mirror, bytes, 99, () => {})).toBeNull(); // wrong race id
    applySnapshot(mirror, bytes, 77, (e) => events.push(e));
    expect(mirror.phase).toBe(host.phase);
    expect(mirror.slots[3].car.x).toBeCloseTo(host.slots[3].car.x, 3);
    expect(mirror.slots[3].position).toBe(host.slots[3].position);
    expect(mirror.entities.length).toBe(host.entities.length);
    expect(events.length).toBeGreaterThan(0);
    // Preserves event/entity counters so host migration keeps IDs strictly increasing.
    expect(mirror.nextEventId).toBeGreaterThan(1);
    if (host.entities.length > 0) expect(mirror.nextEntityId).toBeGreaterThan(host.entities[host.entities.length - 1].id);
  });
});

describe('car builds', () => {
  it('packs and unpacks every part', async () => {
    const { PART_GROUPS, packBuild, unpackBuild, buildFor, botBuild, CAR_STYLES } = await import('../src/games/racing/config/cars');
    const b = { car: 7, livery: 2, rims: 6, rockets: 3, wing: 2, glow: 7, flame: 3 };
    expect(unpackBuild(packBuild(b))).toEqual(b);
    // The whole build fits the range the lobby accepts from other players.
    expect(PART_GROUPS.reduce((n, g) => n + g.bits, 0)).toBeLessThanOrEqual(30);
    for (const g of PART_GROUPS) expect(g.choices.length).toBeLessThanOrEqual(1 << g.bits);
    // A bare car number is a build with standard parts, as saved before parts existed.
    expect(unpackBuild(3)).toEqual({ car: 3, livery: 0, rims: 0, rockets: 0, wing: 0, glow: 0, flame: 0 });
    // No pick, or one for a car that does not exist: a bare car by grid slot.
    expect(buildFor(-1, 7)).toBe(7 % CAR_STYLES.length);
    expect(buildFor(undefined, 1)).toBe(1);
    expect(buildFor(7, 2)).toBe(7);
    expect(buildFor(Number.NaN, 2)).toBe(2);
    expect(buildFor(packBuild(b), 0)).toBe(packBuild(b));
    // Parts sent by another player that do not exist fall back to standard.
    expect(unpackBuild(packBuild({ car: 1 }) | (7 << 3)).livery).toBe(0);
    expect(unpackBuild(botBuild(2, 11)).car).toBe(2);
  });
});

describe('every car is complete', () => {
  it('has a look, specs, an engine and a model', async () => {
    const { CAR_STYLES } = await import('../src/games/racing/config/cars');
    const { ENGINES } = await import('../src/games/racing/config/engines');
    expect(CAR_SPECS.length).toBe(CAR_STYLES.length);
    expect(ENGINES.length).toBe(CAR_STYLES.length);
    // The car takes three bits of a build.
    expect(CAR_STYLES.length).toBeLessThanOrEqual(8);
    expect(new Set(CAR_STYLES.map((c) => c.name)).size).toBe(CAR_STYLES.length);
    for (const c of CAR_STYLES) expect(readFileSync(new URL(`../public/racing/cars/${c.body}.glb`, import.meta.url)).length).toBeGreaterThan(50_000);
  });

  it('sounds: revs up through the gears and stays within limits', async () => {
    const { ENGINES } = await import('../src/games/racing/config/engines');
    const { EngineVoice } = await import('../src/games/racing/sound/engineVoice');
    const { Drivetrain } = await import('../src/games/racing/sound/drivetrain');
    ENGINES.forEach((spec, car) => {
      const drive = new Drivetrain(car), voice = new EngineVoice(16000, spec, car + 1);
      const a = new Float32Array(400), b = new Float32Array(400);
      let gear = 0, peak = 0, power = 0;
      for (let i = 0; i < 160; i++) {
        // Flat out up to top speed, then off the accelerator.
        const speed = Math.min(1, i / 130) * 46 * CAR_SPECS[car].top, load = i < 140 ? 1 : 0;
        drive.step({ speed, load, grounded: true, slip: 0 }, 0.025);
        expect(drive.gear).toBeGreaterThanOrEqual(gear);
        gear = drive.gear;
        expect(drive.rpm).toBeGreaterThan(spec.idle * 0.5);
        expect(drive.rpm).toBeLessThan(spec.redline * 1.1);
        Object.assign(voice.want, { rpm: drive.rpm, load: drive.load, speed, cut: drive.cut });
        voice.process(a, b);
        for (let k = 0; k < a.length; k++) { peak = Math.max(peak, Math.abs(a[k]), Math.abs(b[k])); power += a[k] * a[k]; }
      }
      // The highest gear is there for boosts.
      expect(gear).toBeGreaterThanOrEqual(spec.gears.length - 1);
      expect(Number.isFinite(power)).toBe(true);
      expect(peak).toBeLessThanOrEqual(1.5);
      expect(Math.sqrt(power / (160 * 400))).toBeGreaterThan(0.02);
    });
  });
});

describe('damage and repair', () => {
  const start = () => {
    const pose = testTrack.startPose(0);
    return newCar(pose.x, pose.y, pose.z, pose.yaw, pose.i);
  };
  const go = { ...NO_INPUT, throttle: 1 };

  it('crumples the side that was hit; scratches do nothing', () => {
    const c = start();
    damageCar(c, c.x + Math.sin(c.yaw) * 2, c.z + Math.cos(c.yaw) * 2, 5);
    expect(c.health).toBe(1);
    damageCar(c, c.x + Math.sin(c.yaw) * 2, c.z + Math.cos(c.yaw) * 2, 25);
    expect(c.health).toBeLessThan(0.85);
    expect(c.hurtF).toBeGreaterThan(0.2);
    expect(c.hurtB + c.hurtL + c.hurtR).toBeLessThan(0.02);
  });

  it('repairing fixes everything but costs speed', () => {
    const c = start();
    for (let i = 0; i < 180; i++) stepCar(c, go, testTrack, 1 / 60);
    const before = forwardSpeed(c);
    c.health = 0.4; c.hurtF = 0.6;
    stepCar(c, { ...go, repair: true }, testTrack, 1 / 60);
    let slowest = 99;
    for (let i = 0; i < 60 * CAR.repairTime + 2; i++) { stepCar(c, go, testTrack, 1 / 60); slowest = Math.min(slowest, forwardSpeed(c)); }
    expect(c.health).toBe(1);
    expect(c.hurtF).toBe(0);
    expect(slowest).toBeLessThan(before * 0.6);
  });

  it('a burning car gets worse by itself, blows up, and comes back new', () => {
    const c = start();
    c.health = 0.2;
    let wrecked = 0;
    for (let i = 0; i < 60 * 30 && !wrecked; i++) if (stepCar(c, NO_INPUT, testTrack, 1 / 60).wrecked) wrecked = i;
    expect(wrecked).toBeGreaterThan(60 * 4);
    for (let i = 0; i < 60 * 3; i++) stepCar(c, NO_INPUT, testTrack, 1 / 60);
    expect(c.respawnTime).toBe(0);
    expect(c.health).toBe(1);
  });

  it('respawning keeps the damage', () => {
    const c = start();
    c.health = 0.6;
    stepCar(c, { ...NO_INPUT, respawn: true }, testTrack, 1 / 60);
    for (let i = 0; i < 70; i++) stepCar(c, NO_INPUT, testTrack, 1 / 60);
    expect(c.health).toBeCloseTo(0.6);
  });

  it('damage and stunts survive the trip over the network', () => {
    const mk = () => new RaceSim(testTrack, slots(1, 0), { laps: 1, mode: 'race', seed: 1, botSkill: 0.5 });
    const host = mk(), mirror = mk();
    Object.assign(host.slots[0].car, { health: 0.432, hurtF: 0.5, hurtL: 0.25, repairTime: 1.2, stunt: -2, rollTime: 0.9 });
    applySnapshot(mirror, encodeSnapshot(host, 5, 0), 5, () => {});
    const c = mirror.slots[0].car;
    expect(c.health).toBeCloseTo(0.432, 3);
    expect(c.hurtF).toBeCloseTo(0.5, 1);
    expect(c.repairTime).toBeCloseTo(1.2, 1);
    expect(c.stunt).toBe(-2);
    expect(decodeInputs(encodeInputs([{ ...NO_INPUT, seq: 1, repair: true }]))[0].repair).toBe(true);
  });
});

describe('ramps', () => {
  for (const [id, t] of tracks) t.ramps.forEach((r, k) => {
    const lip = r.start + r.length;
    const place = (along: number, lat: number, v: number, turn = 0) => {
      const p = t.pointAt(along), yaw = Math.atan2(p.tx, p.tz) + turn;
      const c = newCar(p.x - p.tz * lat, p.y, p.z + p.tx * lat, yaw, p.i);
      c.lastGroundY = p.y;
      c.vx = Math.sin(yaw) * v; c.vz = Math.cos(yaw) * v;
      return c;
    };
    it(`${id} ramp ${k + 1}: throws a fast car and lands it on the road with a boost`, () => {
      const c = place(r.start - 25, r.lat, 44);
      let stunt = null as null | { air: number; roll: boolean };
      for (let i = 0; i < 240 && !stunt; i++) {
        // Steer along the road like a player would.
        const p = t.pointAt(c.along + 14), want = Math.atan2(p.x - p.tz * r.lat - c.x, p.z + p.tx * r.lat - c.z);
        const a = Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw));
        stunt = stepCar(c, { ...NO_INPUT, throttle: 1, steer: Math.max(-0.5, Math.min(0.5, -a * 2)) }, t, 1 / 60).stunt ?? null;
      }
      expect(stunt).not.toBeNull();
      expect(stunt!.air).toBeGreaterThan(0.6);
      expect(stunt!.roll).toBe(r.roll);
      expect(c.offroad).toBe(false);
      expect(c.boostTime).toBeGreaterThan(0);
    });
    it(`${id} ramp ${k + 1}: is solid from the side and from behind`, () => {
      const inward = r.lat > 0 ? 1 : -1;
      const side = place(lip - 2.5, r.lat - inward * (r.half + 4), 15, -inward * Math.PI / 2);
      const back = place(lip + 14, r.lat, 25, Math.PI);
      for (const c of [side, back]) {
        let hit = 0, top = 0;
        const y0 = c.y;
        for (let i = 0; i < 60; i++) { hit = Math.max(hit, stepCar(c, NO_INPUT, t, 1 / 60).hit?.v ?? 0); top = Math.max(top, c.y - y0); }
        expect(hit).toBeGreaterThan(8);
        expect(top).toBeLessThan(1.6);
      }
    });
  });
});

describe('hills', () => {
  for (const [id, t] of tracks) it(`${id}: the road never drops away like a cliff`, () => {
    const p = t.main;
    for (let i = 0; i < p.n; i++) expect((p.y[i] - p.y[(i + 1) % p.n]) / (p.length / p.n)).toBeLessThan(0.4);
  });
  it('a fast car floats off a crest instead of being pulled down', () => {
    const t = tracks.get('coastal')!, at = 0.71 * t.main.length - 60, p = t.pointAt(at), yaw = Math.atan2(p.tx, p.tz);
    const c = newCar(p.x, p.y, p.z, yaw, p.i);
    Object.assign(c, { lastGroundY: p.y, vx: Math.sin(yaw) * 44, vz: Math.cos(yaw) * 44 });
    let air = 0, was = 0;
    for (let i = 0; i < 180; i++) {
      const y = c.y;
      stepCar(c, { ...NO_INPUT, throttle: 1 }, t, 1 / 60);
      const v = (c.y - y) * 60;
      if (!c.grounded) air++;
      expect(was - v).toBeLessThan(2); // never yanked down
      was = v;
    }
    expect(air).toBeGreaterThan(20);
  });
});

describe('oil slick', () => {
  it('makes a car slide but does not damage it', () => {
    const sim = new RaceSim(testTrack, slots(2, 0), { laps: 1, mode: 'race', seed: 1, botSkill: 0.5 });
    sim.startCountdown();
    for (let i = 0; i < 60 * 4; i++) sim.step(1 / 60, () => NO_INPUT);
    const c = sim.slots[0].car, def = POWERUPS.findIndex((p) => p.kind === 'trap');
    sim.spawn({ kind: 'trap', def, owner: 1, target: -1, x: c.x, y: c.y, z: c.z, yaw: 0, life: 9, along: c.along });
    for (let i = 0; i < 60; i++) sim.step(1 / 60, () => NO_INPUT);
    expect(sim.events.some((e) => e.type === 'slip')).toBe(true);
    expect(sim.events.some((e) => e.type === 'hit')).toBe(false);
    expect(c.health).toBe(1);
  });
});

describe('driving from the grass onto the road', () => {
  for (const [id, t] of tracks) it(`${id}: never throws the car into the air`, () => {
    let worst = 0;
    for (let k = 0; k < 60; k++) for (const side of [-1, 1]) for (const angle of [0.25, 0.7, 1.3]) {
      const p = t.pointAt((k / 60) * t.main.length), off = side * (t.main.width / 2 + 7), x = p.x - p.tz * off, z = p.z + p.tx * off;
      // Not where a wall, water, ramp or another piece of road is in the way.
      if (t.main.barrier[p.i] || t.terrainHeight(x, z) < t.waterLevel + 0.5 || Math.abs(t.terrainHeight(x, z) - p.y) > 1.5) continue;
      if (t.ramps.some((r) => Math.abs(r.start - (k / 60) * t.main.length) < 90)) continue;
      if ((t.def.jumps ?? []).some((j) => Math.abs(j.at * t.main.length - (k / 60) * t.main.length) < 90)) continue;
      const yaw = Math.atan2(p.tx, p.tz) + side * angle, y = t.terrainHeightOrRoad(x, z), c = newCar(x, y, z, yaw, p.i);
      Object.assign(c, { lastGroundY: y, offroad: true, vx: Math.sin(yaw) * 28, vz: Math.cos(yaw) * 28 });
      for (let i = 0; i < 70; i++) {
        const hit = stepCar(c, { ...NO_INPUT, throttle: 1 }, t, 1 / 60).hit;
        if (hit || Math.abs(c.lateral) > t.main.width / 2 + 9) break;
        worst = Math.max(worst, c.y - t.terrainHeightOrRoad(c.x, c.z));
      }
    }
    expect(worst).toBeLessThan(0.45);
  });
});

describe('cars with their own specs', () => {
  const t = tracks.get('neon')!;
  const run = (model: number, seconds: number) => {
    const p = t.startPose(0), c = newCar(p.x, p.y, p.z, p.yaw, p.i, model);
    for (let i = 0; i < seconds * 60; i++) { stepCar(c, { ...NO_INPUT, throttle: 1, steer: Math.max(-1, Math.min(1, aim(c))) }, t, 1 / 60); c.health = 1; }
    return forwardSpeed(c);
  };
  const aim = (c: ReturnType<typeof newCar>) => { const p = t.pointAt(c.along + 16), a = Math.atan2(p.x - c.x, p.z - c.z) - c.yaw; return -Math.atan2(Math.sin(a), Math.cos(a)) * 2.6; };

  it('launches in order of acceleration', () => {
    const v = CAR_SPECS.map((_, m) => run(m, 1));
    const byAccel = CAR_SPECS.map((s, m) => [s.accel, v[m]]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    expect(byAccel).toEqual([...byAccel].sort((a, b) => a - b));
  });
  it('reaches its own top speed', () => {
    CAR_SPECS.forEach((s, m) => {
      let top = 0;
      const p = t.startPose(0), c = newCar(p.x, p.y, p.z, p.yaw, p.i, m);
      for (let i = 0; i < 60 * 60; i++) { stepCar(c, { ...NO_INPUT, throttle: 1, steer: Math.max(-1, Math.min(1, aim(c))) }, t, 1 / 60); c.health = 1; if (c.boostTime <= 0 && c.grounded) top = Math.max(top, forwardSpeed(c)); }
      expect(top).toBeGreaterThan(CAR.maxSpeed * s.top * 0.97);
    });
  });
  it('a strong car takes less damage, and the car survives the trip over the network', () => {
    const weak = newCar(0, 0, 0, 0, 0, 2), strong = newCar(0, 0, 0, 0, 0, 4);
    damageCar(weak, 0, 2, 20); damageCar(strong, 0, 2, 20);
    expect(1 - weak.health).toBeGreaterThan((1 - strong.health) * 2);
    const make = (style: number) => new RaceSim(testTrack, slots(2, 0).map((s) => ({ ...s, style })), { laps: 1, mode: 'race', seed: 1, botSkill: 0.5 });
    const host = make(3), client = make(0);
    expect(host.slots[0].car.model).toBe(3);
    applySnapshot(client, encodeSnapshot(host, 1, 0), 1, () => {});
    expect(client.slots[0].car.model).toBe(3);
  });
});
