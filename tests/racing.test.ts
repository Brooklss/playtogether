import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { Track } from '../src/games/racing/sim/track';
import { RaceSim, lapProgress, type SlotInfo } from '../src/games/racing/sim/race';
import { NO_INPUT, forwardSpeed, newCar, stepCar } from '../src/games/racing/sim/car';
import { POWERUPS, pickPowerup } from '../src/games/racing/config/powerups';
import { hitCar, useItem } from '../src/games/racing/sim/items';
import { applySnapshot, decodeInputs, encodeInputs, encodeSnapshot } from '../src/games/racing/net/protocol';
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
    for (let i = 0; i < 60 * 3; i++) stepCar(c, { ...NO_INPUT, throttle: 1 }, testTrack, 1 / 60);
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
  });
});
