/**
 * RacingGame: the GameInstance for Turbo Trails.
 *
 * Phases (game-internal): vote → loading → race (countdown/racing/finished) → results → vote …
 *
 * Networking model:
 *  - Host runs the authoritative RaceSim for every car (bots included).
 *  - Clients send inputs (`rc:in`, ~30 Hz) and receive snapshots (20 Hz via
 *    the platform's serializeState/applyState).
 *  - Your own car is predicted locally and reconciled with each snapshot.
 *  - Other cars are drawn ~100 ms in the past, interpolated between snapshots.
 *  - If the host leaves, the new host promotes its mirror of the race to
 *    authoritative and carries on.
 */
import * as THREE from 'three';
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { SunLighting } from '../../platform/render/lighting';
import { Track } from './sim/track';
import { RaceSim, type RaceEvent, type Slot, type SlotInfo } from './sim/race';
import { CAR, NO_INPUT, cloneCar, forwardSpeed, stepCar, type CarInput, type CarState } from './sim/car';
import { MAPS, mapById } from './maps';
import type { MapDef } from './sim/mapTypes';
import { applySnapshot, decodeInputs, encodeInputs, encodeSnapshot, type RaceSetup, type SeqInput, type VoteState } from './net/protocol';
import { World } from './view/world';
import { CarView } from './view/carView';
import { Effects } from './view/effects';
import { ChaseCamera } from './view/camera';
import { RaceHud, ordinal } from './view/hud';
import { missileGeometry } from './view/models';
import { POWERUPS } from './config/powerups';
import { PLAYER_COLORS } from '../../platform/storage';
import type { EngineVoice } from '../../platform/audio/audio';
import { wrapAngle } from './sim/math';
import { botInput } from './sim/bots';

/** Dev-only: `?autopilot` lets the AI drive your car (for testing visuals and performance). */
const AUTOPILOT = import.meta.env.DEV && sessionStorage.getItem('rc-autopilot') === '1';

type GamePhase = 'idle' | 'vote' | 'loading' | 'race' | 'results';

const VOTE_TIME = 12;
const LOAD_TIMEOUT = 25;
const BOT_NAMES = ['Ada', 'Bolt', 'Cleo', 'Dash', 'Echo', 'Fizz', 'Gus', 'Hex', 'Ivy', 'Jet'];
const INTERP_DELAY = 0.11;

/** Is 16-bit sequence a newer than b? */
const seqNewer = (a: number, b: number) => ((a - b) & 0xffff) !== 0 && ((a - b) & 0xffff) < 0x8000;

interface InterpEntry {
  t: number;
  car: CarState;
}

export class RacingGame implements GameInstance {
  private scene = new THREE.Scene();
  private hud: RaceHud;
  private phase: GamePhase = 'idle';

  // Host bookkeeping
  private votes = new Map<string, string>();
  private voteRemaining = 0;
  private voteBroadcastAcc = 0;
  private loadedPeers = new Set<string>();
  private loadWait = 0;
  private queues = new Map<number, { inputs: SeqInput[]; last: CarInput }>();
  private lastSentEvent = 0;
  private raceCounter = 0;
  private resultsShown = false;

  // Shared race state
  private setup: RaceSetup | null = null;
  private mapDef: MapDef | null = null;
  private track: Track | null = null;
  private world: World | null = null;
  private lighting: SunLighting | null = null;
  private effects: Effects | null = null;
  private cam: ChaseCamera | null = null;
  private carViews: CarView[] = [];
  private sim: RaceSim | null = null;
  private mySlot = -1;
  private loadToken = 0;

  // Client prediction / interpolation
  private pred: CarState | null = null;
  private predPrev: CarState | null = null;
  private pending: SeqInput[] = [];
  private sendBuf: SeqInput[] = [];
  private seq = 0;
  private interp = new Map<number, InterpEntry[]>();
  private lastEventId = 0;
  private correction = new THREE.Vector3();
  /** Smoothed reconciliation error (shown in the F3 stats overlay). */
  private predErr = 0;
  /** Time of the last rendered frame (seconds), to detect resuming from a hidden tab. */
  private lastRenderAt = 0;
  private lastSnapshotAt = 0;

  // Host-side smoothing between fixed steps
  private prevCars: CarState[] = [];

  // View helpers
  private missiles: THREE.Mesh[] = [];
  private traps: THREE.Mesh[] = [];
  private missileGeo: THREE.BufferGeometry | null = null;
  private trapGeo = new THREE.CircleGeometry(2.8, 20);
  private trapMat = new THREE.MeshBasicMaterial({ color: 0x1a1225, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  private missileMat: THREE.Material | null = null;
  private engine: EngineVoice | null = null;
  private lastCountdown = -1;
  private lastInput: CarInput = { ...NO_INPUT };
  private lookBack = false;
  private fallbackCam = new THREE.PerspectiveCamera(60, 1, 0.5, 5000);

  constructor(private ctx: GameContext) {
    this.hud = new RaceHud(ctx.hud);
    this.scene.background = new THREE.Color('#1a1440');
  }

  private get net() { return this.ctx.net; }

  // ================================================================ lifecycle

  async init() {
    const net = this.net;
    net.on('rc:hello', (_d, from) => this.hostOnHello(from));
    net.on('rc:vote', (d, from) => this.hostOnVote(from, String(d?.mapId ?? '')));
    net.on('rc:voteState', (d, from) => { if (from === net.hostId()) this.onVoteState(d as VoteState); });
    net.on('rc:setup', (d, from) => { if (from === net.hostId()) void this.applySetup(d as RaceSetup); });
    net.on('rc:loaded', (d, from) => { if (net.isHost() && d?.raceId === this.setup?.raceId) this.loadedPeers.add(from); });
    net.on('rc:in', (d, from) => this.hostOnInput(from, d as Uint8Array));
    net.on('rc:results', (_d, from) => { if (from === net.hostId()) this.showResults(); });

    this.ctx.render.setView(this.scene, this.fallbackCam);
    this.ctx.input.setTouchLayout({
      steer: true,
      buttons: [
        { label: 'ITEM', action: 'secondary' },
        { label: 'BRAKE', action: 'brake' },
        { label: 'DRIFT', action: 'primary' },
        { label: 'GO', action: 'throttle', big: true },
      ],
    });
    if (net.isHost()) this.hostBeginRound();
    else {
      this.hud.setStatus('Connecting to the race…');
      net.sendToHost('rc:hello', {});
    }
  }

  dispose() {
    this.loadToken++;
    this.engine?.stop();
    this.engine = null;
    this.ctx.audio.stopMusic();
    this.disposeRace();
    this.hud.dispose();
    this.trapGeo.dispose();
    this.trapMat.dispose();
    this.missileGeo?.dispose();
    this.missileMat?.dispose();
    this.ctx.render.speedEffect = 0;
  }

  private disposeRace() {
    for (const v of this.carViews) v.dispose();
    this.carViews = [];
    for (const m of [...this.missiles, ...this.traps]) m.removeFromParent();
    this.missiles = [];
    this.traps = [];
    this.world?.dispose();
    this.world = null;
    this.lighting?.dispose();
    this.lighting = null;
    if (this.effects) {
      this.scene.remove(this.effects.glow.points, this.effects.smoke.points);
      this.effects.dispose();
    }
    this.effects = null;
    this.sim = null;
    this.track = null;
    this.mapDef = null;
  }

  // ================================================================ host: rounds & voting

  private hostBeginRound() {
    this.resultsShown = false;
    this.hud.hidePanel();
    const mapOpt = String(this.ctx.options.map ?? 'vote');
    if (mapOpt !== 'vote' && mapById(mapOpt)) {
      this.hostStartRace(mapOpt);
      return;
    }
    this.phase = 'vote';
    this.votes.clear();
    this.voteRemaining = VOTE_TIME;
    this.voteBroadcastAcc = 0;
    this.hostBroadcastVote();
  }

  private voteState(): VoteState {
    return { maps: MAPS.map((m) => m.id), votes: Object.fromEntries(this.votes), remaining: this.voteRemaining };
  }

  private hostBroadcastVote() {
    const s = this.voteState();
    this.net.send('rc:voteState', s);
    this.onVoteState(s);
  }

  private hostOnVote(from: string, mapId: string) {
    if (!this.net.isHost() || this.phase !== 'vote' || !mapById(mapId)) return;
    if (!this.net.players().some((p) => p.id === from)) return;
    this.votes.set(from, mapId);
    this.hostBroadcastVote();
  }

  private hostFinishVote() {
    const counts = new Map<string, number>();
    for (const v of this.votes.values()) counts.set(v, (counts.get(v) ?? 0) + 1);
    let best: string[] = [];
    let max = 0;
    for (const [id, c] of counts) {
      if (c > max) { max = c; best = [id]; }
      else if (c === max) best.push(id);
    }
    const pool = best.length ? best : MAPS.filter((m) => m.id !== 'test').map((m) => m.id);
    this.hostStartRace(pool[Math.floor(Math.random() * pool.length)]);
  }

  private hostStartRace(mapId: string) {
    const o = this.ctx.options;
    const humans = [...this.net.players()].sort((a, b) => a.joinOrder - b.joinOrder).slice(0, 8);
    const botCount = Math.max(0, Math.min(8 - humans.length, Number(o.bots ?? 5)));
    const used = new Set(humans.map((p) => p.color));
    const free = PLAYER_COLORS.filter((c) => !used.has(c));
    const slots: SlotInfo[] = humans.map((p, i) => ({ index: i, kind: 'human', token: p.token, name: p.name, color: p.color }));
    for (let b = 0; b < botCount; b++) {
      slots.push({ index: slots.length, kind: 'bot', token: `bot${b}`, name: `${BOT_NAMES[(b + this.raceCounter) % BOT_NAMES.length]} (CPU)`, color: free[b % free.length] ?? '#888888' });
    }
    const skill = { easy: 0.3, normal: 0.6, hard: 0.9 }[String(o.botSkill ?? 'normal')] ?? 0.6;
    this.raceCounter++;
    const map = mapById(mapId)!;
    const setup: RaceSetup = {
      raceId: ((this.ctx.seed + this.raceCounter * 7919) & 0xffff) || 1,
      mapId: map.id,
      laps: Number(o.laps ?? 0) || 2,
      mode: o.mode === 'freeroam' ? 'freeroam' : 'race',
      seed: (this.ctx.seed + this.raceCounter) | 0,
      botSkill: skill,
      slots,
    };
    this.net.send('rc:setup', setup);
    void this.applySetup(setup);
  }

  private hostOnHello(from: string) {
    if (!this.net.isHost()) return;
    if (this.phase === 'vote') this.net.send('rc:voteState', this.voteState(), from);
    else if (this.setup) this.net.send('rc:setup', this.setup, from);
    if (this.phase === 'results') this.net.send('rc:results', {}, from);
  }

  // ================================================================ voting UI

  private onVoteState(s: VoteState) {
    if (this.phase !== 'vote' && !this.net.isHost()) {
      this.phase = 'vote';
      this.resultsShown = false;
    }
    this.phase = 'vote';
    this.hud.setRaceVisible(false);
    this.hud.setCenter('');
    this.hud.setStatus('');
    const colorOf = (id: string) => this.net.players().find((p) => p.id === id)?.color ?? '#888';
    this.hud.showVote(MAPS, s, this.net.selfId, colorOf, (mapId) => {
      this.ctx.audio.sfx('click');
      this.net.sendToHost('rc:vote', { mapId });
    });
  }

  // ================================================================ race setup (all peers)

  private async applySetup(setup: RaceSetup) {
    const token = ++this.loadToken;
    this.phase = 'loading';
    this.hud.hidePanel();
    this.hud.setRaceVisible(false);
    this.hud.setCenter('');
    this.hud.setStatus('');
    this.resultsShown = false;
    const sameMap = this.mapDef?.id === setup.mapId && this.track && this.world;
    this.setup = setup;
    const loading = this.ctx.loading;
    try {
      if (!sameMap) {
        loading.show(mapById(setup.mapId)?.name ?? 'Loading track');
        loading.progress(0.05, 'Loading map data');
        const def = await mapById(setup.mapId)!.load();
        if (token !== this.loadToken) return;
        this.disposeRace();
        loading.progress(0.15, 'Shaping the terrain');
        await tick();
        const track = new Track(def);
        this.mapDef = def;
        this.track = track;
        this.buildView(track);
        const start = track.startPose(0);
        loading.progress(0.25, 'Planting trees');
        await this.world!.prebuild(start.x, start.z, (f) => loading.progress(0.25 + f * 0.7, 'Building the world'));
        if (token !== this.loadToken) return;
        this.hud.buildMinimap(track);
      } else {
        for (const v of this.carViews) v.dispose();
        this.carViews = [];
      }
      const track = this.track!;
      const mapLaps = this.mapDef?.laps ?? 2;
      this.sim = new RaceSim(track, setup.slots, { laps: setup.laps || mapLaps, mode: setup.mode, seed: setup.seed, botSkill: setup.botSkill });
      const myToken = this.net.self().token;
      this.mySlot = this.sim.slots.find((s) => s.kind === 'human' && s.token === myToken)?.index ?? -1;
      for (const s of this.sim.slots) {
        this.carViews.push(new CarView(this.ctx.render, this.scene, s.color, s.index === this.mySlot ? null : s.name, track, s.index));
      }
      this.resetNetState();
      this.cam!.reset();
      this.phase = 'race';
      this.hud.setRaceVisible(true);
      this.ctx.audio.playMusic(this.mapDef!.music);
      this.engine?.stop();
      this.engine = null;
      if (this.net.isHost()) {
        this.loadedPeers = new Set([this.net.selfId]);
        this.loadWait = 0;
        this.queues.clear();
        this.markDisconnected();
      } else {
        this.net.sendToHost('rc:loaded', { raceId: setup.raceId });
      }
      if (this.mySlot < 0) this.ctx.toast('A race is in progress — you are spectating until the next one.');
    } catch (e) {
      console.error(e);
      this.ctx.toast(`Could not load the track: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      if (token === this.loadToken) loading.hide();
    }
  }

  private resetNetState() {
    this.pending = [];
    this.sendBuf = [];
    this.interp.clear();
    this.lastEventId = 0;
    this.lastSentEvent = 0;
    this.pred = this.mySlot >= 0 && this.sim ? cloneCar(this.sim.slots[this.mySlot].car) : null;
    this.predPrev = this.pred ? cloneCar(this.pred) : null;
    this.correction.set(0, 0, 0);
    this.lastCountdown = -1;
    this.prevCars = this.sim ? this.sim.slots.map((s) => cloneCar(s.car)) : [];
  }

  /** Host: human slots whose player isn't here are driven by AI. */
  private markDisconnected() {
    if (!this.sim) return;
    const tokens = new Set(this.net.players().map((p) => p.token));
    for (const s of this.sim.slots) if (s.kind === 'human') s.connected = tokens.has(s.token);
  }

  private buildView(track: Track) {
    const def = track.def;
    const core = this.ctx.render;
    this.cam = new ChaseCamera(track);
    this.scene.background = new THREE.Color(def.sky.horizon);
    this.lighting = new SunLighting(core, this.scene, this.cam.camera, {
      direction: new THREE.Vector3(...def.sky.sunDir),
      color: def.sky.sunColor,
      intensity: def.sky.sunIntensity,
      skyColor: def.sky.top,
      groundColor: def.sky.ground,
      ambientIntensity: def.sky.ambient,
    });
    this.world = new World(core, track, this.scene);
    this.effects = new Effects(this.scene, core.preset.particleBudget, def.sky.weather);
    this.missileGeo ??= missileGeometry();
    this.missileMat ??= new THREE.MeshBasicMaterial({ vertexColors: true });
    core.setView(this.scene, this.cam.camera);
  }

  // ================================================================ players

  onPlayerJoin(p: PlayerInfo) {
    if (!this.net.isHost()) return;
    const s = this.sim?.findByToken(p.token);
    if (s) {
      s.connected = true;
      this.ctx.toast(`${p.name} is back in their car`);
    }
    // The newcomer asks with rc:hello; nothing else to do here.
  }

  onPlayerLeave(p: PlayerInfo) {
    this.votes.delete(p.id);
    this.loadedPeers.delete(p.id);
    if (this.net.isHost() && this.sim) {
      const s = this.sim.setConnected(p.token, false);
      if (s) this.queues.delete(s.index);
    }
    if (this.net.isHost() && this.phase === 'vote') this.hostBroadcastVote();
  }

  onHostChanged(newHostId: string) {
    if (newHostId !== this.net.selfId) return;
    // We are the new host: promote our mirror to the authoritative race.
    if (this.phase === 'vote' || !this.sim) {
      this.hostBeginRound();
      return;
    }
    if (this.mySlot >= 0 && this.pred) this.sim.slots[this.mySlot].car = cloneCar(this.pred);
    this.queues.clear();
    this.loadedPeers = new Set(this.net.players().map((p) => p.id));
    this.markDisconnected();
    for (const s of this.sim.slots) s.bot.stuckTime = 0;
    this.lastSentEvent = this.sim.nextEventId;
    this.prevCars = this.sim.slots.map((s) => cloneCar(s.car));
    if (this.setup) this.net.send('rc:setup', this.setup);
    if (this.phase === 'results') this.net.send('rc:results', {});
  }

  // ================================================================ input

  private readInput(): CarInput {
    const i = this.ctx.input;
    this.lookBack = i.held('tertiary');
    const mine = this.sim?.slots[this.mySlot];
    if (AUTOPILOT && mine && this.phase === 'race') return botInput(this.sim!, mine, 1 / 60, 1);
    return {
      throttle: i.axis('throttle'),
      brake: i.axis('brake'),
      steer: i.axis('moveX'),
      drift: i.held('primary'),
      useItem: i.consume('secondary'),
      respawn: i.consume('reset'),
    };
  }

  private hostOnInput(from: string, bytes: Uint8Array) {
    if (!this.net.isHost() || !this.sim || !(bytes instanceof Uint8Array)) return;
    const player = this.net.players().find((p) => p.id === from);
    if (!player) return;
    const slot = this.sim.findByToken(player.token);
    if (!slot) return;
    let q = this.queues.get(slot.index);
    if (!q) this.queues.set(slot.index, (q = { inputs: [], last: { ...NO_INPUT } }));
    const newest = q.inputs.length ? q.inputs[q.inputs.length - 1].seq : slot.lastSeq;
    for (const inp of decodeInputs(bytes)) {
      if (seqNewer(inp.seq, newest) || (q.inputs.length === 0 && slot.lastSeq === 0)) q.inputs.push(inp);
    }
    // Don't let a lagging client build up a long delay.
    if (q.inputs.length > 12) q.inputs.splice(0, q.inputs.length - 6);
  }

  /** Host: input for a human slot this tick. */
  private hostInputFor(s: Slot, local: CarInput): CarInput | null {
    if (s.index === this.mySlot) return local;
    const q = this.queues.get(s.index);
    if (!q) return null;
    const next = q.inputs.shift();
    if (next) {
      s.lastSeq = next.seq;
      q.last = next;
      // Process a second input if the client is running ahead (catch up).
      if (q.inputs.length > 4) {
        const extra = q.inputs.shift()!;
        s.lastSeq = extra.seq;
        q.last = { ...extra, useItem: extra.useItem || next.useItem, respawn: extra.respawn || next.respawn };
        return q.last;
      }
      return next;
    }
    // No input arrived in time: repeat the last one (minus button presses).
    return { ...q.last, useItem: false, respawn: false };
  }

  // ================================================================ update

  update(dt: number) {
    const host = this.net.isHost();
    if (host && this.phase === 'vote') {
      this.voteRemaining -= dt;
      this.voteBroadcastAcc += dt;
      const humans = this.net.players();
      const allVoted = humans.length > 0 && humans.every((p) => this.votes.has(p.id));
      if (this.voteRemaining <= 0 || (allVoted && this.voteRemaining < VOTE_TIME - 1.5)) this.hostFinishVote();
      else if (this.voteBroadcastAcc >= 1) {
        this.voteBroadcastAcc = 0;
        this.hostBroadcastVote();
      }
    }
    const sim = this.sim;
    if (this.phase !== 'race' && this.phase !== 'results') return;
    if (!sim || !this.track) return;
    const input = this.readInput();
    this.lastInput = input;

    if (host) {
      if (sim.phase === 'waiting') {
        this.loadWait += dt;
        const everyone = this.net.players().every((p) => this.loadedPeers.has(p.id));
        if (everyone || this.loadWait > LOAD_TIMEOUT) sim.startCountdown();
      }
      for (let i = 0; i < sim.slots.length; i++) Object.assign(this.prevCars[i], sim.slots[i].car);
      sim.step(dt, (s) => this.hostInputFor(s, input));
      this.processEvents(sim.events.filter((e) => e.id > this.lastEventId));
      if (sim.phase === 'finished' && sim.phaseTime > 3.5 && !this.resultsShown && this.phase === 'race') {
        this.net.send('rc:results', {});
        this.showResults();
      }
    } else if (this.mySlot >= 0 && this.pred) {
      // Client: record + send input, predict our own car.
      const si: SeqInput = { ...input, seq: (this.seq = (this.seq + 1) & 0xffff) };
      this.pending.push(si);
      if (this.pending.length > 240) this.pending.shift();
      this.sendBuf.push(si);
      if (this.sendBuf.length >= 2 || si.useItem || si.respawn) {
        this.net.sendToHost('rc:in', encodeInputs(this.sendBuf));
        this.sendBuf = [];
      }
      Object.assign(this.predPrev!, this.pred);
      if (sim.phase === 'racing' || sim.phase === 'finished') {
        const mine = sim.slots[this.mySlot];
        if (mine.finishTime < 0) stepCar(this.pred, si, this.track, dt);
        else Object.assign(this.pred, mine.car);
      }
    }
  }

  // ================================================================ snapshots

  serializeState(): Uint8Array | null {
    if (!this.sim || !this.setup || this.phase === 'loading') return null;
    const bytes = encodeSnapshot(this.sim, this.setup.raceId, this.lastSentEvent);
    this.lastSentEvent = this.sim.nextEventId - 1;
    return bytes;
  }

  applyState(bytes: Uint8Array) {
    const sim = this.sim;
    if (!sim || !this.setup || this.net.isHost() || this.phase === 'loading') return;
    const now = performance.now() / 1000;
    const events: RaceEvent[] = [];
    let ok: ReturnType<typeof applySnapshot> = null;
    try {
      ok = applySnapshot(sim, bytes, this.setup.raceId, (e) => events.push(e));
    } catch (e) {
      console.warn('bad snapshot', e);
      return;
    }
    if (!ok) return;
    this.lastSnapshotAt = now;
    this.processEvents(events.filter((e) => e.id > this.lastEventId));
    for (const s of sim.slots) {
      if (s.index === this.mySlot) continue;
      let buf = this.interp.get(s.index);
      if (!buf) this.interp.set(s.index, (buf = []));
      buf.push({ t: now, car: cloneCar(s.car) });
      while (buf.length > 30) buf.shift();
    }
    // Reconcile our predicted car: start from the server state and replay
    // the inputs the server hasn't processed yet.
    if (this.mySlot >= 0 && this.pred) {
      const mine = sim.slots[this.mySlot];
      const before = new THREE.Vector3(this.pred.x, this.pred.y, this.pred.z);
      const server = cloneCar(mine.car);
      this.pending = this.pending.filter((p) => seqNewer(p.seq, mine.lastSeq));
      if (sim.phase === 'racing' || sim.phase === 'finished') {
        for (const p of this.pending) stepCar(server, { ...p, useItem: false }, this.track!, 1 / 60);
      }
      const err = before.distanceTo(new THREE.Vector3(server.x, server.y, server.z));
      this.predErr = this.predErr * 0.9 + err * 0.1;
      this.ctx.render.stats.set('prediction', `${this.predErr.toFixed(2)} m avg correction`);
      if (err > 8 || server.respawnTime > 0 || mine.finishTime >= 0) this.correction.set(0, 0, 0);
      else this.correction.add(before.sub(new THREE.Vector3(server.x, server.y, server.z)));
      this.pred = server;
    }
  }

  // ================================================================ events → effects & sounds

  private processEvents(events: RaceEvent[]) {
    const sim = this.sim;
    if (!sim || !this.effects || !this.cam) return;
    const fx = this.effects;
    const audio = this.ctx.audio;
    const camPos = this.cam.camera.position;
    for (const e of events) {
      this.lastEventId = Math.max(this.lastEventId, e.id);
      const mine = e.slot === this.mySlot;
      const dist = Math.hypot(e.x - camPos.x, e.z - camPos.z);
      const vol = mine ? 1 : Math.max(0, 1 - dist / 160);
      switch (e.type) {
        case 'pickup':
          fx.sparks(e.x, e.y, e.z, '#ffd23f', 14);
          if (vol > 0) audio.sfx('pickup', vol * (mine ? 1 : 0.5));
          break;
        case 'boost':
        case 'pad':
        case 'surge':
          if (vol > 0) audio.sfx('boost', vol * (mine ? 0.9 : 0.4));
          if (mine) this.cam.addShake(0.3);
          if (mine && e.type === 'surge') this.hud.showBanner('☄️ COMET SURGE!', '#2ec4b6');
          break;
        case 'miniturbo':
          if (vol > 0) audio.sfx('miniturbo', vol * (0.5 + e.v * 0.2));
          fx.sparks(e.x, e.y + 0.3, e.z, ['#fff', '#4fc3ff', '#ff9f1c', '#c86bff'][e.v] ?? '#fff', 8 + e.v * 6);
          break;
        case 'shield':
          if (vol > 0) audio.sfx('shield', vol);
          break;
        case 'missile':
          if (vol > 0) audio.sfx('missile', vol);
          break;
        case 'drop':
          if (vol > 0) audio.sfx('oil', vol * 0.8);
          break;
        case 'explode':
          fx.explosion(e.x, e.y, e.z);
          if (vol > 0) audio.sfx('explosion', vol);
          this.cam.addShake(Math.max(0, 0.8 - dist / 100));
          break;
        case 'hit':
          fx.explosion(e.x, e.y + 0.8, e.z, '#ff7040');
          if (vol > 0) audio.sfx('hit', vol);
          if (mine) {
            this.cam.addShake(1);
            this.hud.showBanner('OUCH!', '#ff4d4d', 900);
          }
          break;
        case 'blocked':
          fx.sparks(e.x, e.y + 1, e.z, '#66aaff', 24);
          if (vol > 0) audio.sfx('shield', vol);
          if (mine) this.hud.showBanner('🛡️ BLOCKED', '#66aaff', 900);
          break;
        case 'shockwave':
          fx.ring(e.x, e.y, e.z, POWERUPS.find((p) => p.kind === 'shockwave')!.color, 30, 0.7);
          if (vol > 0) audio.sfx('shockwave', vol);
          this.cam.addShake(Math.max(0, 1 - dist / 60));
          break;
        case 'land':
          if (mine) {
            audio.sfx('land', 0.4 + e.v * 0.6);
            this.cam.addShake(e.v * 0.6);
          }
          fx.sparks(e.x, e.y, e.z, '#ffffff', 4);
          break;
        case 'bump':
          if (vol > 0) audio.sfx('bump', Math.min(1, vol * (e.v / 15)));
          fx.sparks(e.x, e.y + 0.6, e.z, '#ffe0a0', 6);
          if (mine) this.cam.addShake(Math.min(0.6, e.v / 30));
          break;
        case 'lap':
          if (mine) {
            const final = e.v === sim.laps;
            this.hud.showBanner(final ? 'FINAL LAP!' : `LAP ${e.v}`, final ? '#ffd23f' : '#fff');
            audio.sfx('lap');
          }
          break;
        case 'finish':
          if (mine) {
            this.hud.showBanner(`FINISHED ${e.v}${ordinal(e.v)}!`, '#ffd23f', 3500);
            audio.sfx('finish');
          }
          break;
        case 'respawn':
          break;
      }
    }
  }

  // ================================================================ results

  private showResults() {
    const sim = this.sim;
    if (!sim || this.resultsShown) return;
    this.resultsShown = true;
    this.phase = 'results';
    const rows = sim.standings().map((s) => ({
      name: s.name, color: s.color, time: sim.projectedFinish(s), best: s.bestLap, me: s.index === this.mySlot, bot: s.kind === 'bot',
      dnf: sim.projectedFinish(s) < 0, estimate: s.finishTime < 0,
    }));
    this.hud.showResults(rows, this.net.isHost(), () => this.hostBeginRound(), () => this.ctx.returnToLobby());
  }

  // ================================================================ render

  /** State used for drawing a slot this frame. */
  private visualCar(s: Slot, alpha: number, now: number): CarState {
    const host = this.net.isHost();
    if (host) {
      const prev = this.prevCars[s.index];
      return prev ? lerpCar(prev, s.car, alpha) : s.car;
    }
    if (s.index === this.mySlot && this.pred && this.predPrev) {
      const c = lerpCar(this.predPrev, this.pred, alpha);
      c.x += this.correction.x;
      c.y += this.correction.y;
      c.z += this.correction.z;
      return c;
    }
    const buf = this.interp.get(s.index);
    if (!buf || buf.length === 0) return s.car;
    const t = now - INTERP_DELAY;
    for (let i = buf.length - 1; i > 0; i--) {
      const a = buf[i - 1];
      const b = buf[i];
      if (a.t <= t && t <= b.t) return lerpCar(a.car, b.car, (t - a.t) / Math.max(1e-4, b.t - a.t));
    }
    const last = buf[buf.length - 1];
    if (t > last.t) {
      // Extrapolate a little if snapshots are late.
      const ex = Math.min(0.25, t - last.t);
      const c = cloneCar(last.car);
      c.x += c.vx * ex;
      c.z += c.vz * ex;
      return c;
    }
    return buf[0].car;
  }

  render(frameDt: number, alpha: number) {
    const sim = this.sim;
    const core = this.ctx.render;
    if (!sim || !this.track || !this.world || !this.cam || this.phase === 'loading') {
      core.speedEffect = 0;
      return;
    }
    const now = performance.now() / 1000;
    // Back from a hidden tab (the sim kept running without rendering): jump
    // the camera to the car instead of flying across the map to catch up.
    if (now - this.lastRenderAt > 0.4) {
      this.cam.reset();
      this.correction.set(0, 0, 0);
    }
    this.lastRenderAt = now;
    // Decay prediction correction smoothly.
    this.correction.multiplyScalar(Math.exp(-frameDt * 10));

    const visuals = sim.slots.map((s) => this.visualCar(s, alpha, now));
    const myIdx = this.mySlot >= 0 ? this.mySlot : (sim.slotAtPosition(1)?.index ?? 0);
    const me = visuals[myIdx];
    const mySlot = sim.slots[myIdx];

    // Camera mode
    let mode: 'chase' | 'orbit' | 'intro' = 'chase';
    let introT = 1;
    if (sim.phase === 'waiting') { mode = 'intro'; introT = 0; }
    if (sim.phase === 'countdown') { mode = 'intro'; introT = Math.min(1, sim.phaseTime / 2.5); }
    if (this.phase === 'results' || (mySlot && mySlot.finishTime >= 0 && sim.phase !== 'countdown')) mode = 'orbit';
    this.cam.update(me, frameDt, this.lookBack && mode === 'chase', mode, introT);
    const camPos = this.cam.camera.position;

    this.world.update(camPos, frameDt);
    this.world.updateBoxes((i) => sim.boxes[i] <= 0);
    this.lighting?.update(new THREE.Vector3(me.x, me.y, me.z));
    this.effects!.update(frameDt, camPos, innerHeight);
    core.speedEffect = mode === 'chase' ? this.cam.speedFx : 0;

    sim.slots.forEach((s, i) => {
      const steer = i === this.mySlot ? this.lastInput.steer : s.input.steer;
      const near = Math.hypot(visuals[i].x - camPos.x, visuals[i].z - camPos.z) < 140;
      this.carViews[i]?.update(visuals[i], frameDt, steer, near ? this.effects : null, near);
    });
    this.renderEntities();

    // HUD
    const speed = forwardSpeed(me);
    const hostLagging = !this.net.isHost() && this.lastSnapshotAt > 0 && now - this.lastSnapshotAt > 2;
    if (sim.phase === 'waiting') {
      this.hud.setStatus(this.mySlot >= 0 ? 'Waiting for all players to load…' : 'Spectating');
    } else if (hostLagging) {
      this.hud.setStatus('⚠ Connection to the host is unstable…');
    } else {
      this.hud.setStatus(this.mySlot < 0 ? `Spectating ${mySlot?.name ?? ''}` : '');
    }
    if (sim.phase === 'countdown') {
      const left = Math.ceil(3.5 - sim.phaseTime - 0.5);
      if (left !== this.lastCountdown) {
        this.lastCountdown = left;
        if (left > 0 && left <= 3) this.ctx.audio.sfx('beep');
        if (left <= 0) this.ctx.audio.sfx('beepGo');
      }
      this.hud.setCenter(left > 0 && left <= 3 ? String(left) : left <= 0 ? 'GO!' : '', left <= 0 ? '#3ddc84' : '#fff');
    } else if (sim.phase === 'racing' && sim.phaseTime < 1) {
      this.hud.setCenter('GO!', '#3ddc84');
    } else {
      this.hud.setCenter('');
    }
    if (mySlot) {
      this.hud.frame({
        position: mySlot.position,
        total: sim.slots.length,
        lap: mySlot.lap,
        laps: sim.laps,
        raceTime: mySlot.finishTime >= 0 ? mySlot.finishTime : sim.raceTime,
        item: mySlot.item,
        itemUses: mySlot.itemUses,
        itemRoll: mySlot.itemRoll,
        speedKmh: Math.abs(speed) * 3.6,
        driftLevel: me.driftLevel,
        drifting: me.driftDir !== 0,
        driftCharge: me.driftTime / 2.6,
        wrongWay: mySlot.wrongWay && mySlot.finishTime < 0,
        freeroam: sim.opts.mode === 'freeroam',
      }, frameDt);
    }
    this.hud.drawMinimap(
      sim.slots.map((s, i) => ({ x: visuals[i].x, z: visuals[i].z, color: s.color, me: i === this.mySlot })),
      sim.entities.map((e) => ({ x: e.x, z: e.z, kind: e.kind })),
    );

    // Engine sound for our car.
    if (this.mySlot >= 0) {
      if (!this.engine) this.engine = this.ctx.audio.createEngine();
      const rpm = Math.min(1.2, Math.abs(speed) / CAR.maxSpeed);
      const skid = me.driftDir !== 0 || me.slipTime > 0 ? 1 : 0;
      this.engine?.set(rpm, this.lastInput.throttle, skid * (me.grounded ? 1 : 0), this.phase === 'results' ? 0.3 : 1);
    }
    core.stats.set('race', `${sim.phase} · tick ${sim.tick} · chunks ${this.world.chunkCount} (+${this.world.pending})`);
  }

  private renderEntities() {
    const sim = this.sim!;
    let mi = 0;
    let ti = 0;
    for (const e of sim.entities) {
      if (e.kind === 'missile') {
        let m = this.missiles[mi];
        if (!m) {
          m = new THREE.Mesh(this.missileGeo!, this.missileMat!);
          this.scene.add(m);
          this.missiles.push(m);
        }
        m.visible = true;
        m.position.set(e.x, e.y, e.z);
        m.rotation.set(0, e.yaw, 0);
        mi++;
        this.effects?.smoke.emit({ x: e.x, y: e.y, z: e.z, vy: 0.5, life: 0.6, size: 1.2, color: '#dddddd', alpha: 0.4, grow: 3 });
        this.effects?.glow.emit({ x: e.x, y: e.y, z: e.z, life: 0.12, size: 1.4, color: '#ffa040' });
      } else {
        let t = this.traps[ti];
        if (!t) {
          t = new THREE.Mesh(this.trapGeo, this.trapMat);
          t.rotation.x = -Math.PI / 2;
          this.scene.add(t);
          this.traps.push(t);
        }
        t.visible = true;
        t.position.set(e.x, e.y + 0.06, e.z);
        ti++;
      }
    }
    for (; mi < this.missiles.length; mi++) this.missiles[mi].visible = false;
    for (; ti < this.traps.length; ti++) this.traps[ti].visible = false;
  }
}

function lerpCar(a: CarState, b: CarState, t: number): CarState {
  const c = cloneCar(b);
  c.x = a.x + (b.x - a.x) * t;
  c.y = a.y + (b.y - a.y) * t;
  c.z = a.z + (b.z - a.z) * t;
  c.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * t;
  // Teleports (respawn) shouldn't be smeared.
  if (Math.hypot(b.x - a.x, b.z - a.z) > 30) return cloneCar(b);
  return c;
}

function tick() {
  return new Promise((r) => setTimeout(r, 0));
}
