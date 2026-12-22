/**
 * Racing wire format.
 *
 *  Client → host  "in"  : batched inputs, 4 bytes each + 3 byte header
 *  Host → clients state : full race snapshot (~90 bytes per car), 20 Hz
 *
 * JSON messages (setup, votes) are defined here too as types.
 */
import { BinReader, BinWriter } from '../../../platform/net/codec';
import type { CarInput, CarState } from '../sim/car';
import { EVENT_TYPES, PHASES, type RaceEvent, type RaceSim } from '../sim/race';
import { ENTITY_KINDS } from '../sim/items';

export const SNAPSHOT_VERSION = 7;
/** Inputs repeated in every packet, so losing one changes nothing. */
export const INPUT_WINDOW = 24;

export interface RaceSetup {
  raceId: number;
  mapId: string;
  laps: number;
  mode: 'race' | 'freeroam';
  seed: number;
  botSkill: number;
  slots: { index: number; kind: 'human' | 'bot'; token: string; name: string; color: string; style?: number }[];
}

export interface VoteState {
  maps: string[];
  votes: Record<string, string>;
  /** Seconds left. */
  remaining: number;
}

// ------------------------------------------------------------------ inputs

export interface SeqInput extends CarInput {
  seq: number;
}

export function encodeInputs(inputs: SeqInput[]): Uint8Array {
  const w = new BinWriter(3 + inputs.length * 4);
  w.u16(inputs[0].seq & 0xffff).u8(inputs.length);
  for (const i of inputs) {
    w.u8(Math.round(clamp01(i.throttle) * 255));
    w.u8(Math.round(clamp01(i.brake) * 255));
    w.i8(Math.round(Math.max(-1, Math.min(1, i.steer)) * 127));
    w.u8((i.drift ? 1 : 0) | (i.useItem ? 2 : 0) | (i.respawn ? 4 : 0) | (i.repair ? 8 : 0));
  }
  return w.finish();
}

/** Decodes and sanitises (host never trusts client values). */
export function decodeInputs(bytes: Uint8Array): SeqInput[] {
  const r = new BinReader(bytes);
  if (r.remaining < 3) return [];
  const first = r.u16();
  const n = Math.min(r.u8(), INPUT_WINDOW);
  const out: SeqInput[] = [];
  for (let k = 0; k < n && r.remaining >= 4; k++) {
    const throttle = r.u8() / 255;
    const brake = r.u8() / 255;
    const steer = Math.max(-1, r.i8() / 127);
    const bits = r.u8();
    out.push({ seq: (first + k) & 0xffff, throttle, brake, steer, drift: !!(bits & 1), useItem: !!(bits & 2), respawn: !!(bits & 4), repair: !!(bits & 8) });
  }
  return out;
}

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// ------------------------------------------------------------------ car state

function writeCar(w: BinWriter, c: CarState) {
  w.f32(c.x).f32(c.y).f32(c.z).f32(c.vx).f32(c.vy).f32(c.vz).f32(c.yaw).f32(c.yawRate);
  w.u8((c.grounded ? 1 : 0) | ((c.driftDir + 1) << 1) | (c.offroad ? 8 : 0));
  w.u8(c.driftLevel);
  w.q16(c.driftTime, 0.001).q16(c.boostTime, 0.001).u8(Math.round(c.boostPower * 100));
  w.q16(c.spinTime, 0.001).q16(c.shieldTime, 0.001).q16(c.slipTime, 0.001).q16(c.respawnTime, 0.001).q16(c.airTime, 0.001).q16(c.hopTime, 0.001).u8(Math.round(c.slide * 255)).u8(Math.round(c.stun * 250));
  w.u16(c.hint).u16(c.safeIdx).u8(c.path).f32(c.along).f32(c.lateral).f32(c.lastGroundY);
  w.q16(c.health, 0.0001).u8(Math.round(c.hurtF * 255)).u8(Math.round(c.hurtB * 255)).u8(Math.round(c.hurtL * 255)).u8(Math.round(c.hurtR * 255)).u8(Math.ceil(Math.max(0, c.repairTime) * 100)).i8(c.stunt).u8(Math.round(c.rollTime * 60)).u8(c.model);
}

function readCar(r: BinReader, c: CarState) {
  c.x = r.f32(); c.y = r.f32(); c.z = r.f32(); c.vx = r.f32(); c.vy = r.f32(); c.vz = r.f32(); c.yaw = r.f32(); c.yawRate = r.f32();
  const f = r.u8();
  c.grounded = !!(f & 1);
  c.driftDir = ((f >> 1) & 3) - 1;
  c.offroad = !!(f & 8);
  c.driftLevel = r.u8();
  c.driftTime = r.q16(0.001); c.boostTime = r.q16(0.001); c.boostPower = r.u8() / 100;
  c.spinTime = r.q16(0.001); c.shieldTime = r.q16(0.001); c.slipTime = r.q16(0.001); c.respawnTime = r.q16(0.001); c.airTime = r.q16(0.001); c.hopTime = r.q16(0.001); c.slide = r.u8() / 255; c.stun = r.u8() / 250;
  c.hint = r.u16(); c.safeIdx = r.u16(); c.path = r.u8(); c.along = r.f32(); c.lateral = r.f32(); c.lastGroundY = r.f32();
  c.health = r.q16(0.0001); c.hurtF = r.u8() / 255; c.hurtB = r.u8() / 255; c.hurtL = r.u8() / 255; c.hurtR = r.u8() / 255; c.repairTime = r.u8() / 100; c.stunt = r.i8(); c.rollTime = r.u8() / 60; c.model = r.u8();
}

// ------------------------------------------------------------------ snapshot

export function encodeSnapshot(sim: RaceSim, raceId: number, eventsSince: number): Uint8Array {
  const w = new BinWriter(1024);
  w.u8(SNAPSHOT_VERSION).u16(raceId).u32(sim.tick).u8(PHASES.indexOf(sim.phase)).f32(sim.phaseTime).f32(sim.raceTime).f32(sim.firstFinish);
  w.u8(sim.slots.length);
  for (const s of sim.slots) {
    w.u8(s.index).u8((s.connected ? 1 : 0) | (s.wrongWay ? 2 : 0));
    writeCar(w, s.car);
    w.i8(s.lap).u8(s.sector).u8(s.position).i8(s.item).u8(s.itemUses).q16(s.itemRoll, 0.001);
    w.f32(s.finishTime).f32(s.bestLap).f32(s.lastLap).f32(s.lapStart).f32(s.progress).u16(s.lastSeq & 0xffff);
  }
  w.u8(Math.min(255, sim.entities.length));
  for (const e of sim.entities.slice(0, 255)) {
    w.u16(e.id).u8(ENTITY_KINDS.indexOf(e.kind)).u8(e.def).u8(e.owner).f32(e.x).f32(e.y).f32(e.z).f32(e.yaw).q16(e.life, 0.01);
  }
  // Item boxes: 1 bit each (active?).
  const nb = sim.boxes.length;
  w.u16(nb);
  for (let i = 0; i < nb; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8 && i + b < nb; b++) if (sim.boxes[i + b] <= 0) byte |= 1 << b;
    w.u8(byte);
  }
  const evs = sim.events.filter((e) => e.id > eventsSince).slice(-32);
  w.u8(evs.length);
  for (const e of evs) w.u32(e.id).u8(EVENT_TYPES.indexOf(e.type)).u8(e.slot).f32(e.x).q16(e.y + 200, 0.02).f32(e.z).q16(e.v, 0.01);
  return w.finish();
}

export interface DecodedSnapshot {
  raceId: number;
  tick: number;
}

/**
 * Apply a snapshot onto a mirror RaceSim. Returns null if it's for another
 * race (e.g. a late packet from before a rematch).
 */
export function applySnapshot(sim: RaceSim, bytes: Uint8Array, raceId: number, onEvent: (e: RaceEvent) => void): DecodedSnapshot | null {
  const r = new BinReader(bytes);
  if (r.u8() !== SNAPSHOT_VERSION) return null;
  const rid = r.u16();
  if (rid !== raceId) return null;
  const tick = r.u32();
  sim.tick = tick;
  sim.phase = PHASES[r.u8()] ?? 'racing';
  sim.phaseTime = r.f32();
  sim.raceTime = r.f32();
  sim.firstFinish = r.f32();
  const n = r.u8();
  for (let k = 0; k < n; k++) {
    const idx = r.u8();
    const s = sim.slots[idx];
    if (!s) throw new Error('snapshot slot mismatch');
    const flags = r.u8();
    s.connected = !!(flags & 1);
    s.wrongWay = !!(flags & 2);
    readCar(r, s.car);
    s.lap = r.i8(); s.sector = r.u8(); s.position = r.u8(); s.item = r.i8(); s.itemUses = r.u8(); s.itemRoll = r.q16(0.001);
    s.finishTime = r.f32(); s.bestLap = r.f32(); s.lastLap = r.f32(); s.lapStart = r.f32(); s.progress = r.f32(); s.lastSeq = r.u16();
  }
  const ne = r.u8();
  const ents = [];
  for (let k = 0; k < ne; k++) {
    const id = r.u16();
    const kind = ENTITY_KINDS[r.u8()];
    const def = r.u8();
    const owner = r.u8();
    ents.push({ id, kind, def, owner, target: -1, x: r.f32(), y: r.f32(), z: r.f32(), yaw: r.f32(), life: r.q16(0.01), age: 1, along: 0 });
    sim.nextEntityId = Math.max(sim.nextEntityId, id + 1);
  }
  sim.entities = ents;
  const nb = r.u16();
  for (let i = 0; i < nb; i += 8) {
    const byte = r.u8();
    for (let b = 0; b < 8 && i + b < nb; b++) sim.boxes[i + b] = byte & (1 << b) ? 0 : 1;
  }
  const nev = r.u8();
  for (let k = 0; k < nev; k++) {
    const e: RaceEvent = { id: r.u32(), type: EVENT_TYPES[r.u8()], slot: r.u8(), x: r.f32(), y: r.q16(0.02) - 200, z: r.f32(), v: r.q16(0.01), time: tick };
    sim.nextEventId = Math.max(sim.nextEventId, e.id + 1);
    onEvent(e);
  }
  return { raceId: rid, tick };
}
