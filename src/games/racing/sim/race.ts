/**
 * RaceSim: the complete race state and rules. Authoritative on the host.
 * Clients keep a mirror filled from snapshots (see net/protocol.ts).
 */
import { buildFor, unpackBuild } from '../config/cars';
import { CAR, NO_INPUT, damageCar, newCar, spinBy, stepCar, type CarInput, type CarState } from './car';
import { botInput, newBotState, type BotState } from './bots';
import { ENTITY_KINDS, updateEntities, useItem, type Entity } from './items';
import { POWERUPS, pickPowerup } from '../config/powerups';
import { rng } from './math';
import type { Track } from './track';

export type Phase = 'waiting' | 'countdown' | 'racing' | 'finished';
export const PHASES: Phase[] = ['waiting', 'countdown', 'racing', 'finished'];

export const COUNTDOWN = 3.5;
/** After the first car finishes, others get this long before the race ends. */
export const FINISH_GRACE = 30;
export const ITEM_ROLL_TIME = 1.1;
export const BOX_RESPAWN = 3;

export interface SlotInfo {
  index: number;
  kind: 'human' | 'bot';
  /** Player token (humans) so reconnecting players get their car back. */
  token: string;
  name: string;
  color: string;
  /** The car and its parts, packed (see config/cars.ts); missing = a bare car by grid slot. */
  style?: number;
}

export interface Slot extends SlotInfo {
  car: CarState;
  input: CarInput;
  /** Human slots: whether the player is connected (else a bot drives). */
  connected: boolean;
  lap: number;
  sector: number;
  lapStart: number;
  lastLap: number;
  bestLap: number;
  finishTime: number;
  position: number;
  progress: number;
  item: number;
  itemUses: number;
  itemRoll: number;
  wrongWay: boolean;
  wrongTime: number;
  bot: BotState;
  /** Last input sequence number processed (for client reconciliation). */
  lastSeq: number;
}

export const EVENT_TYPES = [
  'pickup', 'boost', 'surge', 'shield', 'missile', 'drop', 'shockwave', 'hit', 'blocked', 'explode',
  'miniturbo', 'land', 'bump', 'respawn', 'lap', 'finish', 'pad',
  'wreck', 'repair', 'stunt', 'roll', 'slip',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface RaceEvent {
  id: number;
  type: EventType;
  slot: number;
  x: number;
  y: number;
  z: number;
  v: number;
  time: number;
}

export interface RaceOptions {
  laps: number;
  mode: 'race' | 'freeroam';
  seed: number;
  botSkill: number;
}

export class RaceSim {
  slots: Slot[] = [];
  entities: Entity[] = [];
  /** Seconds until each item box is back (0 = active). */
  boxes: number[];
  phase: Phase = 'waiting';
  /** Time spent in the current phase. */
  phaseTime = 0;
  raceTime = 0;
  firstFinish = -1;
  tick = 0;
  events: RaceEvent[] = [];
  nextEventId = 1;
  nextEntityId = 1;
  rand: () => number;

  constructor(public track: Track, infos: SlotInfo[], public opts: RaceOptions) {
    this.rand = rng(opts.seed);
    this.boxes = track.itemBoxes.map(() => 0);
    for (const info of infos) this.slots.push(this.makeSlot(info));
    this.updatePositions();
  }

  private makeSlot(info: SlotInfo): Slot {
    const pose = this.track.startPose(info.index);
    const car = newCar(pose.x, pose.y, pose.z, pose.yaw, pose.i, unpackBuild(buildFor(info.style, info.index)).car);
    car.along = (pose.i / this.track.main.n) * this.track.main.length;
    car.safeIdx = pose.i;
    return {
      ...info, car, input: { ...NO_INPUT }, connected: info.kind === 'human',
      lap: 0, sector: this.track.sectors - 1, lapStart: 0, lastLap: 0, bestLap: 0, finishTime: -1,
      position: info.index + 1, progress: 0, item: -1, itemUses: 0, itemRoll: 0, wrongWay: false, wrongTime: 0,
      bot: newBotState(info.index * 31 + this.opts.seed), lastSeq: 0,
    };
  }

  get laps() { return this.opts.laps; }

  startCountdown() {
    if (this.phase !== 'waiting') return;
    this.phase = 'countdown';
    this.phaseTime = 0;
  }

  emit(type: EventType, slot: number, at: { x: number; y: number; z: number }, v = 0) {
    this.events.push({ id: this.nextEventId++, type, slot, x: at.x, y: at.y, z: at.z, v, time: this.tick });
    // Keep about one second of history (snapshots carry recent events).
    while (this.events.length && this.tick - this.events[0].time > 60) this.events.shift();
  }

  spawn(e: Omit<Entity, 'id' | 'age'>) {
    this.entities.push({ ...e, id: this.nextEntityId++ & 0xffff, age: 0 });
  }

  slotAtPosition(pos: number): Slot | undefined {
    return this.slots.find((s) => s.position === pos);
  }

  /** Whether a bot should drive this slot. */
  isAiDriven(s: Slot) {
    return s.kind === 'bot' || !s.connected || s.finishTime >= 0;
  }

  /** Advance the race by one tick. `inputFor` supplies human inputs. */
  step(dt: number, inputFor: (s: Slot) => CarInput | null) {
    this.tick++;
    this.phaseTime += dt;
    if (this.phase === 'waiting') return;
    if (this.phase === 'countdown' && this.phaseTime >= COUNTDOWN) {
      this.phase = 'racing';
      this.phaseTime = 0;
      for (const s of this.slots) s.lapStart = 0;
    }
    const moving = this.phase === 'racing' || this.phase === 'finished';
    if (moving) this.raceTime += dt;

    // Rubber banding reference: best human progress.
    const humans = this.slots.filter((s) => s.kind === 'human' && s.connected);
    const bestHuman = humans.length ? Math.max(...humans.map((s) => s.progress)) : null;

    for (const s of this.slots) {
      let input: CarInput;
      let scale = 1;
      if (this.isAiDriven(s)) {
        const skill = s.kind === 'bot' ? this.opts.botSkill : 0.6;
        input = botInput(this, s, dt, skill);
        if (s.finishTime >= 0) input.throttle *= 0.7;
        if (bestHuman !== null && s.kind === 'bot' && this.opts.mode === 'race') {
          const gap = bestHuman - s.progress; // >0: bot is behind the best human
          scale = 1 + Math.max(-0.08, Math.min(0.07, gap / 2500)) * (1.2 - this.opts.botSkill * 0.4);
          scale *= 0.92 + this.opts.botSkill * 0.1;
        }
      } else {
        input = inputFor(s) ?? s.input;
      }
      s.input = input;
      if (!moving) continue;

      if (input.useItem) useItem(this, s);
      s.itemRoll = Math.max(0, s.itemRoll - dt);
      const ev = stepCar(s.car, input, this.track, dt, scale);
      if (ev.miniTurbo) this.emit('miniturbo', s.index, s.car, ev.miniTurbo);
      if (ev.landed) this.emit('land', s.index, s.car, ev.landed);
      if (ev.hit) this.emit('bump', s.index, ev.hit, ev.hit.v);
      if (ev.respawned) this.emit('respawn', s.index, s.car);
      if (ev.repaired) this.emit('repair', s.index, s.car);
      if (ev.stunt) this.emit(ev.stunt.roll ? 'roll' : 'stunt', s.index, s.car, ev.stunt.air);
      if (ev.wrecked) this.wreck(s);
      if (ev.boostPad) this.emit('pad', s.index, s.car);
      this.updateLap(s);
      this.checkBoxes(s);
      this.checkWrongWay(s, dt);
    }
    if (moving) {
      this.collideCars();
      updateEntities(this, dt);
      for (let i = 0; i < this.boxes.length; i++) this.boxes[i] = Math.max(0, this.boxes[i] - dt);
    }
    this.updatePositions();
    this.checkEnd();
  }

  /** A car blows up and takes a bite out of everyone right next to it. */
  private wreck(s: Slot) {
    const c = s.car;
    this.emit('wreck', s.index, c);
    for (const o of this.slots) {
      const dx = o.car.x - c.x, dz = o.car.z - c.z, d = Math.hypot(dx, dz);
      if (o === s || o.car.respawnTime > 0 || d > 9 || d < 0.1 || Math.abs(o.car.y - c.y) > 4) continue;
      const k = 1 - d / 9;
      damageCar(o.car, c.x, c.z, 10 + k * 12);
      if (o.car.shieldTime > 0) continue;
      o.car.vx += (dx / d) * k * 12;
      o.car.vz += (dz / d) * k * 12;
    }
  }

  /** Sector-based lap counting: robust against shortcuts and driving backwards. */
  private updateLap(s: Slot) {
    const r = lapProgress(s.lap, s.sector, s.car.along, this.track.main.length, this.track.sectors);
    if (r.lap > s.lap && this.phase !== 'countdown') {
      const lapTime = this.raceTime - s.lapStart;
      if (s.lap >= 1) {
        s.lastLap = lapTime;
        s.bestLap = s.bestLap ? Math.min(s.bestLap, lapTime) : lapTime;
      }
      s.lapStart = this.raceTime;
      if (this.opts.mode === 'race' && r.lap > this.laps && s.finishTime < 0) {
        s.finishTime = this.raceTime;
        if (this.firstFinish < 0) this.firstFinish = this.raceTime;
        this.emit('finish', s.index, s.car, s.position);
      } else if (r.lap > 1) {
        this.emit('lap', s.index, s.car, r.lap);
      }
    }
    s.lap = r.lap;
    s.sector = r.sector;
    s.progress = (s.lap - 1) * this.track.main.length + s.car.along;
  }

  private checkBoxes(s: Slot) {
    if (s.car.respawnTime > 0) return;
    const boxes = this.track.itemBoxes;
    for (let i = 0; i < boxes.length; i++) {
      if (this.boxes[i] > 0) continue;
      const b = boxes[i];
      if ((b.x - s.car.x) ** 2 + (b.z - s.car.z) ** 2 < 3.2 ** 2 && Math.abs(b.y - 1.2 - s.car.y) < 3) {
        this.boxes[i] = BOX_RESPAWN;
        if (s.item < 0) {
          const n = this.slots.length;
          const posFrac = n > 1 ? (s.position - 1) / (n - 1) : 0;
          s.item = pickPowerup(posFrac, this.rand);
          s.itemUses = POWERUPS[s.item].uses;
          s.itemRoll = ITEM_ROLL_TIME;
        }
        this.emit('pickup', s.index, b);
      }
    }
  }

  private checkWrongWay(s: Slot, dt: number) {
    const c = s.car;
    const p = this.track.main;
    const i = c.path === 0 ? c.hint : c.safeIdx;
    const dot = Math.sin(c.yaw) * p.tx[i % p.n] + Math.cos(c.yaw) * p.tz[i % p.n];
    const speed = Math.hypot(c.vx, c.vz);
    if (dot < -0.3 && speed > 4) s.wrongTime += dt;
    else s.wrongTime = Math.max(0, s.wrongTime - dt * 2);
    s.wrongWay = s.wrongTime > 1.2;
  }

  /**
   * Car against car. Each car is two circles (nose and tail), so a tap on the
   * rear corner turns the other car round, just like on a real track.
   */
  private collideCars() {
    const min = CAR.probeRadius * 2;
    for (let i = 0; i < this.slots.length; i++) {
      const a = this.slots[i].car;
      if (a.respawnTime > 0) continue;
      for (let j = i + 1; j < this.slots.length; j++) {
        const b = this.slots[j].car;
        if (b.respawnTime > 0 || Math.abs(a.y - b.y) > 1.8) continue;
        if ((b.x - a.x) ** 2 + (b.z - a.z) ** 2 > (min + CAR.probe * 2) ** 2) continue;
        // Deepest overlap of the four circle pairs.
        let best = min, nx = 0, nz = 0, px = 0, pz = 0;
        for (const la of [CAR.probe, -CAR.probe]) for (const lb of [CAR.probe, -CAR.probe]) {
          const ax = a.x + Math.sin(a.yaw) * la, az = a.z + Math.cos(a.yaw) * la;
          const dx = b.x + Math.sin(b.yaw) * lb - ax, dz = b.z + Math.cos(b.yaw) * lb - az;
          const d = Math.hypot(dx, dz);
          if (d >= best || d < 1e-4) continue;
          best = d; nx = dx / d; nz = dz / d;
          px = ax + dx / 2; pz = az + dz / 2;
        }
        if (best >= min) continue;
        const push = (min - best) / 2;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
        // Closing speed at the point of contact, including rotation.
        const rax = px - a.x, raz = pz - a.z, rbx = px - b.x, rbz = pz - b.z;
        const rel = (b.vx + b.yawRate * rbz - a.vx - a.yawRate * raz) * nx + (b.vz - b.yawRate * rbx - a.vz + a.yawRate * rax) * nz;
        if (rel >= 0) continue;
        const armA = raz * nx - rax * nz, armB = rbz * nx - rbx * nz;
        // Shielded and boosting cars shrug it off.
        const ka = a.shieldTime > 0 && a.boostTime > 0 ? 0.3 : 1;
        const kb = b.shieldTime > 0 && b.boostTime > 0 ? 0.3 : 1;
        const imp = (-rel * 1.25) / (ka + kb + (ka * armA * armA + kb * armB * armB) / CAR.inertia);
        a.vx -= nx * imp * ka; a.vz -= nz * imp * ka;
        b.vx += nx * imp * kb; b.vz += nz * imp * kb;
        spinBy(a, (-armA * imp * ka) / CAR.inertia, -rel * ka * 0.7);
        spinBy(b, (armB * imp * kb) / CAR.inertia, -rel * kb * 0.7);
        if (-rel > 2.5) {
          const at = { x: px, y: (a.y + b.y) / 2 + 0.5, z: pz };
          damageCar(a, px, pz, -rel * ka, 0.7);
          damageCar(b, px, pz, -rel * kb, 0.7);
          this.emit('bump', this.slots[i].index, at, -rel);
          this.emit('bump', this.slots[j].index, at, -rel);
        }
      }
    }
  }

  updatePositions() {
    const sorted = [...this.slots].sort((a, b) => {
      const fa = a.finishTime >= 0;
      const fb = b.finishTime >= 0;
      if (fa && fb) return a.finishTime - b.finishTime;
      if (fa !== fb) return fa ? -1 : 1;
      return b.progress - a.progress;
    });
    sorted.forEach((s, i) => (s.position = i + 1));
  }

  private checkEnd() {
    if (this.phase !== 'racing' || this.opts.mode !== 'race') return;
    const humans = this.slots.filter((s) => s.kind === 'human' && s.connected);
    const allHumansDone = humans.length > 0 && humans.every((s) => s.finishTime >= 0);
    const timeUp = this.firstFinish >= 0 && this.raceTime - this.firstFinish > FINISH_GRACE;
    const noHumans = humans.length === 0;
    if (allHumansDone || timeUp || noHumans) {
      this.phase = 'finished';
      this.phaseTime = 0;
    }
  }

  /**
   * Estimated finish time for a car that was still racing when the race ended:
   * remaining distance divided by its average speed so far. Returns -1 for
   * cars that left or barely moved (shown as DNF). Uses only synced fields,
   * so host and clients compute the same value.
   */
  projectedFinish(s: Slot): number {
    if (s.finishTime >= 0) return s.finishTime;
    if (s.kind === 'human' && !s.connected) return -1;
    const total = this.laps * this.track.main.length;
    const done = Math.max(0, s.progress);
    if (this.raceTime <= 1 || done < total * 0.25) return -1;
    const avg = done / this.raceTime;
    return this.raceTime + Math.max(0, total - done) / avg;
  }

  /** Final standings (finished first by time, then by progress). */
  standings(): Slot[] {
    return [...this.slots].sort((a, b) => a.position - b.position);
  }

  // ---------------------------------------------------------------- players

  findByToken(token: string) {
    return this.slots.find((s) => s.kind === 'human' && s.token === token);
  }

  setConnected(token: string, connected: boolean) {
    const s = this.findByToken(token);
    if (s) s.connected = connected;
    return s;
  }
}

export const ENTITY_KIND_INDEX = (k: string) => ENTITY_KINDS.indexOf(k as never);

/**
 * Pure lap/sector logic (unit tested). Sectors must be passed in order, so
 * cutting across or reversing over the line never counts as a lap.
 */
export function lapProgress(lap: number, sector: number, along: number, length: number, sectors: number) {
  const now = Math.min(sectors - 1, Math.max(0, Math.floor((along / length) * sectors)));
  if (now === sector) return { lap, sector };
  const diff = (now - sector + sectors) % sectors;
  if (diff >= 1 && diff <= 4) {
    // Forward. Wrapping past the last sector = crossing the finish line.
    return { lap: now < sector ? lap + 1 : lap, sector: now };
  }
  if (diff >= sectors - 4) {
    // Backward. Wrapping back over the line undoes the lap.
    return { lap: now > sector ? lap - 1 : lap, sector: now };
  }
  return { lap, sector }; // implausible jump: ignore
}
