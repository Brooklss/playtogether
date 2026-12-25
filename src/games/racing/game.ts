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
import type { MovingBody } from '../../platform/render/film';
import type { GameContext, GameInstance, PlayerInfo } from '../../platform/types';
import { SunLighting } from '../../platform/render/lighting';
import { Track, emptyHit } from './sim/track';
import { RaceSim, type RaceEvent, type Slot, type SlotInfo } from './sim/race';
import { CAR, NO_INPUT, cloneCar, forwardSpeed, newCar, stepCar, type CarInput, type CarState } from './sim/car';
import { MAPS, mapById } from './maps';
import type { MapDef } from './sim/mapTypes';
import { INPUT_WINDOW, applySnapshot, decodeInputs, encodeInputs, encodeSnapshot, type RaceSetup, type SeqInput, type VoteState } from './net/protocol';
import { World } from './view/world';
import { CarView } from './view/carView';
import { loadCars, type CarAssets } from './view/cars';
import { CAR_STYLES, SPEEDO, botBuild, buildFor } from './config/cars';
import { Atmosphere, airFor } from './view/atmosphere';
import { LiveReflections, Look, REFLECT_LAYER } from './view/shading';
import { Effects, SkidMarks } from './view/effects';
import { Drivetrain } from './sound/drivetrain';
import { CarAudio, type Rival } from './view/carAudio';
import { rocket } from './view/rocks';
import { CAMERA_VIEWS, ChaseCamera, isMounted, type CameraView } from './view/camera';
import { RaceHud, ordinal } from './view/hud';
import { POWERUPS } from './config/powerups';
import { PLAYER_COLORS } from '../../platform/storage';
import { wrapAngle } from './sim/math';
import { botInput } from './sim/bots';

/** Dev-only: `?autopilot` lets the AI drive your car (for testing visuals and performance). */
const AUTOPILOT = import.meta.env.DEV && sessionStorage.getItem('rc-autopilot') === '1';

type GamePhase = 'idle' | 'vote' | 'loading' | 'race' | 'results';

const VOTE_TIME = 12;
const LOAD_TIMEOUT = 25;
const BOT_NAMES = ['Ada', 'Bolt', 'Cleo', 'Dash', 'Echo', 'Fizz', 'Gus', 'Hex', 'Ivy', 'Jet'];
/** How far in the past other cars are drawn; grows on uneven connections. */
const INTERP_MIN = 0.1;
const INTERP_MAX = 0.32;
/** Events are repeated in every snapshot for this long, so none get lost. */
const EVENT_REPEAT_TICKS = 34;

/** Is 16-bit sequence a newer than b? */
const seqNewer = (a: number, b: number) => ((a - b) & 0xffff) !== 0 && ((a - b) & 0xffff) < 0x8000;

const VIEW_KEY = 'rc.camera.v1';
function savedView(): CameraView {
  try {
    return CAMERA_VIEWS.find((v) => v.id === localStorage.getItem(VIEW_KEY))?.id ?? 'chase';
  } catch {
    return 'chase';
  }
}

interface InterpEntry {
  t: number;
  car: CarState;
}

/** Trees that shake when hit, and the colour of what falls out of them. */
const LEAFY = new Map([
  ['broadleaf', new THREE.Color(0.1, 0.17, 0.03)], ['cherry', new THREE.Color(0.85, 0.5, 0.58)], ['palm', new THREE.Color(0.16, 0.2, 0.05)], ['pine', new THREE.Color(0.05, 0.1, 0.03)],
  ['snowPine', new THREE.Color(0.75, 0.8, 0.88)], ['deadTree', new THREE.Color(0.12, 0.08, 0.05)],
]);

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
  private raceCounter = 0;
  private resultsShown = false;

  // Shared race state
  private setup: RaceSetup | null = null;
  private mapDef: MapDef | null = null;
  private track: Track | null = null;
  private world: World | null = null;
  private cars: CarAssets | null = null;
  private look = new Look();
  private atmo: Atmosphere | null = null;
  private live: LiveReflections | null = null;
  private skids: SkidMarks | null = null;
  private headlight: THREE.SpotLight | null = null;
  /** The sky is painted while the rest loads. */
  private sky: Promise<void> | null = null;
  /** Boxes around the cars, so motion blur knows they move by themselves. */
  private bodies: MovingBody[] = [];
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
  private sendAcc = 0;
  private seq = 0;
  private interp = new Map<number, InterpEntry[]>();
  private lastEventId = 0;
  private correction = new THREE.Vector3();
  /** Smoothed reconciliation error (shown in the F3 stats overlay). */
  private predErr = 0;
  /** Time of the last rendered frame (seconds), to detect resuming from a hidden tab. */
  private lastRenderAt = 0;
  private lastSnapshotAt = 0;
  private gapAvg = 0.05;
  private gapPeak = 0.05;
  private interpDelay = INTERP_MIN;
  /** Our own hits are felt at once; the host's report of the same hit is skipped. */
  private localHitAt = -1;
  private gotFirstSnap = false;

  // Host-side smoothing between fixed steps
  private prevCars: CarState[] = [];

  // View helpers
  private missiles: THREE.Mesh[] = [];
  private traps: THREE.Mesh[] = [];
  private missileGeo: THREE.BufferGeometry | null = null;
  private trapGeo = oilPuddle();
  private trapMat = new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.06, metalness: 0, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [180, 520], transparent: true, opacity: 0.94, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  private missileMat: THREE.Material | null = null;
  private engine: CarAudio | null = null;
  /** Engine speed and gear of the car on screen, for its sound and its dials. */
  private drive = new Drivetrain(0);
  private lastCountdown = -1;
  private lastInput: CarInput = { ...NO_INPUT };
  private lookBack = false;
  /** The view the player picked, and the one on screen last frame. */
  private camView: CameraView = savedView();
  private shownView = '';
  private fallbackCam = new THREE.PerspectiveCamera(60, 1, 0.5, 5000);

  constructor(private ctx: GameContext) {
    this.hud = new RaceHud(ctx.hud);
    this.scene.background = new THREE.Color('#0a0d14');
  }

  private get net() { return this.ctx.net; }

  private syncTouch() {
    this.ctx.input.setTouchLayout(this.phase === 'race' && this.mySlot >= 0 ? {
      steer: true,
      buttons: [
        { label: 'CAMERA', action: 'camera' },
        { label: 'REPAIR', action: 'repair' },
        { label: 'ITEM', action: 'secondary' },
        { label: 'BRAKE', action: 'brake' },
        { label: 'DRIFT', action: 'primary' },
        { label: 'GO', action: 'throttle', big: true },
      ],
    } : null);
  }

  // ================================================================ lifecycle

  async init() {
    const net = this.net;
    net.on('rc:hello', (_d, from) => this.hostOnHello(from));
    net.on('rc:vote', (d, from) => this.hostOnVote(from, String(d?.mapId ?? '')));
    net.on('rc:voteState', (d, from) => { if (from === net.hostId()) this.onVoteState(d as VoteState); });
    net.on('rc:setup', (d, from) => { if (from === net.hostId()) void this.applySetup(d as RaceSetup); });
    net.on('rc:loaded', (d, from) => {
      if (!net.isHost() || d?.raceId !== this.setup?.raceId) return;
      this.loadedPeers.add(from);
      const p = net.players().find((x) => x.id === from);
      if (p) this.sim?.setConnected(p.token, true);
      if (this.phase === 'results') net.send('rc:results', {}, from);
    });
    net.on('rc:in', (d, from) => this.hostOnInput(from, d as Uint8Array));
    net.on('rc:results', (_d, from) => { if (from === net.hostId()) this.showResults(); });

    this.ctx.render.setView(this.scene, this.fallbackCam);
    this.syncTouch();
    if (net.isHost()) this.hostBeginRound();
    else {
      this.ctx.loading.show('Joining the race');
      this.ctx.loading.progress(0.15, 'Waiting for the host…');
      net.sendToHost('rc:hello', {});
    }
  }

  dispose() {
    this.loadToken++;
    this.ctx.loading.hide();
    this.engine?.stop();
    this.engine = null;
    this.ctx.audio.stopMusic();
    this.disposeRace();
    this.hud.dispose();
    this.trapGeo.dispose();
    this.trapMat.dispose();
    this.missileGeo?.dispose();
    this.missileMat?.dispose();
    const core = this.ctx.render;
    core.hold = false;
    core.speedEffect = 0;
    core.finish = null;
    core.movingBodies = [];
    core.renderer.toneMappingExposure = 1;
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
    this.effects?.dispose();
    this.effects = null;
    this.skids?.dispose();
    this.skids = null;
    this.live?.dispose();
    this.live = null;
    if (this.headlight) {
      this.headlight.shadow.map?.dispose();
      this.scene.remove(this.headlight, this.headlight.target);
      this.headlight = null;
    }
    this.scene.environment = null;
    this.atmo?.dispose();
    this.atmo = null;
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
    const slots: SlotInfo[] = humans.map((p, i) => ({ index: i, kind: 'human', token: p.token, name: p.name, color: p.color, style: buildFor(p.look, i) }));
    // The grid stays varied: AI drivers take the cars the players left.
    const taken = new Set(slots.map((s) => (s.style ?? 0) & 7));
    const spare = CAR_STYLES.map((_, i) => i).filter((i) => !taken.has(i));
    const pool = spare.length ? spare : CAR_STYLES.map((_, i) => i);
    for (let b = 0; b < botCount; b++) {
      slots.push({ index: slots.length, kind: 'bot', token: `bot${b}`, name: `${BOT_NAMES[(b + this.raceCounter) % BOT_NAMES.length]} (CPU)`, color: free[b % free.length] ?? '#888888', style: botBuild(pool[(b + this.raceCounter) % pool.length], b * 7 + this.raceCounter * 3 + 1) });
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
    this.ctx.loading.hide();
    this.syncTouch();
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
    // Host migration repeats the current setup for anyone who missed it;
    // peers already in this race must keep going without reloading.
    if (this.setup?.raceId === setup.raceId && this.phase !== 'idle' && this.phase !== 'vote') return;
    const token = ++this.loadToken;
    this.phase = 'loading';
    this.syncTouch();
    this.hud.hidePanel();
    this.hud.setRaceVisible(false);
    this.hud.setCenter('');
    this.hud.setStatus('');
    this.resultsShown = false;
    const sameMap = this.mapDef?.id === setup.mapId && this.track && this.world;
    // Friends may finish loading before the host does, so count from here on.
    if (this.setup?.raceId !== setup.raceId) this.loadedPeers.clear();
    this.setup = setup;
    const loading = this.ctx.loading;
    // Only the cars on this grid; after a rematch usually nothing is missing.
    const loadBodies = async (progress?: (f: number) => void) => { this.cars = await loadCars(this.ctx.assets, setup.slots.map((s) => buildFor(s.style, s.index)), progress, this.cars); };
    try {
      if (!sameMap) {
        loading.show(mapById(setup.mapId)?.name ?? 'Loading track');
        loading.progress(0.05, 'Loading track data');
        const def = await mapById(setup.mapId)!.load();
        if (token !== this.loadToken) return;
        this.disposeRace();
        this.ctx.render.hold = true;
        loading.progress(0.08, 'Loading cars');
        await loadBodies((f) => loading.progress(0.08 + f * 0.1, 'Loading cars'));
        if (token !== this.loadToken) return;
        loading.progress(0.2, 'Shaping the landscape');
        await tick();
        const track = new Track(def);
        this.mapDef = def;
        this.track = track;
        if (!(await this.buildView(track, token, (f, what) => loading.progress(0.2 + f * 0.4, what)))) return;
        const start = track.startPose(0);
        this.cam!.reset();
        this.cam!.update(this.idleCar(start), 1 / 60, false, 'chase');
        await this.world!.prebuild(this.cam!.camera, (f) => loading.progress(0.6 + f * 0.3, 'Planting trees and building streets'));
        if (token !== this.loadToken) return;
        this.hud.buildMinimap(track);
      } else {
        await loadBodies();
        if (token !== this.loadToken) return;
        for (const v of this.carViews) v.dispose();
        this.carViews = [];
      }
      const track = this.track!;
      const mapLaps = this.mapDef?.laps ?? 2;
      this.sim = new RaceSim(track, setup.slots, { laps: setup.laps || mapLaps, mode: setup.mode, seed: setup.seed, botSkill: setup.botSkill });
      const myToken = this.net.self().token;
      this.mySlot = this.sim.slots.find((s) => s.kind === 'human' && s.token === myToken)?.index ?? -1;
      for (const s of this.sim.slots) {
        this.carViews.push(new CarView(this.ctx.render, this.scene, this.look, this.cars!, s.color, s.index === this.mySlot ? null : s.name, track, buildFor(s.style, s.index), this.atmo?.env ?? null, s.index));
      }
      // Build the cabin now, so the first switch to it doesn't stutter.
      if (this.mySlot >= 0) void this.carViews[this.mySlot].model.cockpit;
      this.resetNetState();
      this.cam!.reset();
      this.live?.invalidate();
      loading.progress(0.92, 'Painting the sky');
      const compiled = this.warmUp();
      await this.sky;
      if (token !== this.loadToken) return;
      this.relight(this.atmo!.env);
      loading.progress(0.95, 'Warming up the engines');
      await compiled;
      if (token !== this.loadToken) return;
      this.phase = 'race';
      this.syncTouch();
      this.hud.setRaceVisible(true);
      this.ctx.audio.playMusic(this.mapDef!.music);
      this.engine?.stop();
      this.engine = null;
      if (this.net.isHost()) {
        this.loadedPeers.add(this.net.selfId);
        this.loadWait = 0;
        this.queues.clear();
        this.markDisconnected();
      } else {
        this.net.sendToHost('rc:loaded', { raceId: setup.raceId });
      }
      if (this.mySlot >= 0 && this.ctx.input.lastDevice === 'keyboard') {
        const keys = ([['camera', 'change camera'], ['primary', 'drift'], ['repair', 'repair']] as const).filter(([a]) => this.keyHint(a)).map(([a, what]) => `${this.keyHint(a)}: ${what}`);
        if (keys.length) this.hud.showNote(keys.join(' · '), 6000);
      }
      if (this.mySlot < 0) this.ctx.toast('A race is in progress — you are spectating until the next one.');
    } catch (e) {
      console.error(e);
      this.ctx.toast(`Could not load the track: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      if (token === this.loadToken) {
        this.ctx.render.hold = false;
        loading.hide();
      }
    }
  }

  /** Who is still loading; only the host knows their names. */
  private waitingFor() {
    const slow = this.net.isHost() ? this.net.players().filter((p) => !this.loadedPeers.has(p.id)).map((p) => p.name) : [];
    return `Waiting for ${slow.length && slow.length < 3 ? slow.join(' and ') : 'all players'} to load…`;
  }

  private resetNetState() {
    this.pending = [];
    this.sendBuf = [];
    this.interp.clear();
    this.lastEventId = 0;
    this.gotFirstSnap = false;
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

  /** A parked car for aiming the camera before the race exists. */
  private idleCar(p: { x: number; y: number; z: number; yaw: number; i: number }): CarState {
    return newCar(p.x, p.y, p.z, p.yaw, p.i);
  }

  private async buildView(track: Track, token: number, onProgress: (f: number, what: string) => void): Promise<boolean> {
    const def = track.def;
    const core = this.ctx.render;
    const air = airFor(def);
    const quality = core.preset.name;
    core.renderer.toneMappingExposure = air.exposure;
    core.finish = { ...air.grade, motionBlur: 0.45, bloom: air.bloom };
    this.cam = new ChaseCamera(track);
    this.scene.background = null;
    this.look = new Look();
    this.lighting = new SunLighting(core, this.scene, this.cam.camera, {
      direction: air.sun.clone().negate(), color: air.sunColor, intensity: air.sunIntensity,
      skyColor: air.zenith, groundColor: air.ground, ambientIntensity: 0, shadows: !air.night,
    });
    const atmo = new Atmosphere(core, air);
    this.atmo = atmo;
    this.sky = atmo.prepare();
    this.sky.catch(() => {});
    atmo.begin();
    atmo.addTo(this.scene);
    this.scene.environment = atmo.env;
    this.world = await World.create(core, this.ctx.assets, track, this.scene, this.look, atmo, (f) => onProgress(f, 'Laying the road'));
    if (token !== this.loadToken) return false;

    const dust = def.sky.weather === 'snow' ? new THREE.Color(0.8, 0.86, 0.94) : def.theme === 'canyon' ? new THREE.Color(0.52, 0.29, 0.17) : def.theme === 'volcano' ? new THREE.Color(0.1, 0.085, 0.085) : new THREE.Color(0.3, 0.25, 0.17);
    const ambient = air.night ? new THREE.Color(0.05, 0.045, 0.06) : air.horizon.clone().lerp(air.zenith, 0.4).multiplyScalar(0.7);
    this.effects = new Effects(this.scene, core.preset.particleBudget, {
      sunDir: air.sun.clone().negate(), sunColor: air.sunColor.clone().multiplyScalar(air.night ? 0.12 : air.sunIntensity * 0.2), ambient, dust,
      weather: def.sky.weather, shadows: core.preset.shadows !== 'none',
    });
    const soft = def.sky.weather === 'snow' ? new THREE.Color(0.5, 0.56, 0.66) : new THREE.Color(0.008, 0.008, 0.009);
    this.skids = new SkidMarks(this.scene, { low: 300, medium: 900, high: 2200, ultra: 4000 }[quality], this.look.time, soft);
    if (quality !== 'low') this.live = new LiveReflections(core, this.look, { medium: 96, high: 128, ultra: 256 }[quality as 'medium' | 'high' | 'ultra'], quality === 'ultra' ? 2 : 1, air.night ? 420 : 260, quality === 'medium' ? 2 : 1);
    if (air.night && quality !== 'low') {
      const h = new THREE.SpotLight(new THREE.Color(1, 0.94, 0.84), 1500, 130, 0.52, 0.75, 1.75);
      if (core.preset.shadows !== 'none') {
        h.castShadow = true;
        h.shadow.mapSize.set(1024, 1024);
        h.shadow.camera.near = 2.4;
        h.shadow.bias = -0.0006;
        h.shadow.normalBias = 0.03;
      }
      this.headlight = h;
      this.scene.add(h, h.target);
    }
    this.missileGeo ??= rocket();
    this.missileMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.4 });
    core.setView(this.scene, this.cam.camera);
    // Mirror images are lit like the real thing (and share its shaders).
    this.scene.traverse((o) => { if ((o as THREE.Light).isLight) o.layers.enable(REFLECT_LAYER); });
    // The graphics driver can work on these while we plant the trees.
    core.compile(this.scene, this.cam.camera).catch(() => {});
    return true;
  }

  /** Give everything the light of the finished sky. */
  private relight(env: THREE.Texture | null) {
    const old = this.scene.environment;
    if (old === env) return;
    this.scene.environment = env;
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.envMap && m.envMap === old) m.envMap = env;
    });
  }

  /** Compile every shader behind the loading screen, not in the first corner. */
  private async warmUp() {
    const core = this.ctx.render;
    try {
      await Promise.race([core.compile(this.scene, this.cam!.camera), new Promise((ok) => setTimeout(ok, 12000))]);
    } catch (e) {
      console.warn('[racing] shader warm-up', e);
    }
  }

  // ================================================================ players

  onPlayerJoin(p: PlayerInfo) {
    if (!this.net.isHost()) return;
    const s = this.sim?.findByToken(p.token);
    if (s) {
      // Wait for rc:loaded / rc:in before handing control back so AI drives while they load.
      this.ctx.toast(`${p.name} is rejoining their car`);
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
    // If we are mid-load for an active race setup, let applySetup finish as the new host.
    if (this.phase === 'loading' && this.setup) return;
    // We are the new host: promote our mirror to the authoritative race.
    if (this.phase === 'vote' || !this.sim) {
      this.loadToken++;
      this.ctx.loading.hide();
      this.hostBeginRound();
      return;
    }
    if (this.mySlot >= 0 && this.pred) this.sim.slots[this.mySlot].car = cloneCar(this.pred);
    this.queues.clear();
    this.pending = [];
    this.sendBuf = [];
    this.correction.set(0, 0, 0);
    this.lastSnapshotAt = 0;
    this.loadedPeers = new Set(this.net.players().map((p) => p.id));
    this.markDisconnected();
    this.sim.nextEventId = Math.max(this.sim.nextEventId, this.lastEventId + 1);
    for (const e of this.sim.entities) this.sim.nextEntityId = Math.max(this.sim.nextEntityId, e.id + 1);
    // Snapshots don't say how far along the lap things are.
    for (const e of this.sim.entities) { const hit = emptyHit(); if (this.track!.nearestRoad(e.x, e.z, 60, hit)) e.along = this.track!.mainAlong(hit); }
    for (const s of this.sim.slots) s.bot.stuckTime = 0;
    this.prevCars = this.sim.slots.map((s) => cloneCar(s.car));
    this.syncTouch();
    if (this.setup) this.net.send('rc:setup', this.setup);
    if (this.phase === 'results') {
      this.resultsShown = false;
      this.showResults();
      this.net.send('rc:results', {});
    }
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
      repair: i.consume('repair'),
    };
  }

  /** The player's own key (or gamepad button) for an action. */
  private keyHint(id: 'camera' | 'primary' | 'secondary' | 'repair') {
    return this.ctx.input.hint(id, this.ctx.input.lastDevice === 'gamepad' ? 'pads' : 'keys');
  }

  /** Go to the next camera view and remember it. */
  private nextView() {
    const i = CAMERA_VIEWS.findIndex((v) => v.id === this.camView);
    const next = CAMERA_VIEWS[(i + 1) % CAMERA_VIEWS.length];
    this.camView = next.id;
    this.hud.showNote(next.name);
    try { localStorage.setItem(VIEW_KEY, next.id); } catch { /* storage blocked */ }
  }

  private hostOnInput(from: string, bytes: Uint8Array) {
    if (!this.net.isHost() || !this.sim || !(bytes instanceof Uint8Array)) return;
    const player = this.net.players().find((p) => p.id === from);
    if (!player) return;
    const slot = this.sim.findByToken(player.token);
    if (!slot) return;
    slot.connected = true;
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
        q.last = { ...extra, useItem: extra.useItem || next.useItem, respawn: extra.respawn || next.respawn, repair: extra.repair || next.repair };
        return q.last;
      }
      return next;
    }
    // No input arrived in time: repeat the last one (minus button presses).
    return { ...q.last, useItem: false, respawn: false, repair: false };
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
      // Every packet repeats the last inputs, so a lost packet changes nothing.
      this.sendBuf.push(si);
      if (this.sendBuf.length > INPUT_WINDOW - 6) this.sendBuf.shift();
      if (++this.sendAcc >= 2 || si.useItem || si.respawn || si.repair) {
        this.sendAcc = 0;
        this.net.sendToHost('rc:in', encodeInputs(this.sendBuf));
      }
      Object.assign(this.predPrev!, this.pred);
      if (sim.phase === 'racing' || sim.phase === 'finished') {
        const mine = sim.slots[this.mySlot];
        if (mine.finishTime < 0) {
          const ev = stepCar(this.pred, si, this.track, dt);
          if (ev.hit && ev.hit.v > 2.5) {
            this.localHitAt = performance.now();
            this.feelHit(this.mySlot, ev.hit.x, ev.hit.y, ev.hit.z, ev.hit.v);
          }
        }
        else Object.assign(this.pred, mine.car);
      }
    }
  }

  // ================================================================ snapshots

  serializeState(): Uint8Array | null {
    if (!this.sim || !this.setup || this.phase === 'loading') return null;
    // Recent events go into every snapshot; receivers skip the ones they know.
    const old = this.sim.events.filter((e) => e.time < this.sim!.tick - EVENT_REPEAT_TICKS);
    return encodeSnapshot(this.sim, this.setup.raceId, old.length ? old[old.length - 1].id : 0);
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
    if (!this.gotFirstSnap) {
      this.gotFirstSnap = true;
      this.cam?.reset();
    }
    if (this.lastSnapshotAt) this.measureGap(now - this.lastSnapshotAt);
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

  /** Draw rivals just far enough in the past that they never stutter. */
  private measureGap(gap: number) {
    if (gap > 1) return;
    this.gapAvg += (gap - this.gapAvg) * 0.06;
    this.gapPeak = Math.max(gap, this.gapPeak * 0.992);
    const want = Math.min(INTERP_MAX, Math.max(INTERP_MIN, Math.max(this.gapAvg * 1.9, this.gapPeak * 1.15)));
    this.interpDelay += (want - this.interpDelay) * (want > this.interpDelay ? 0.2 : 0.02);
    this.ctx.render.stats.set('snapshots', `${(this.gapAvg * 1000).toFixed(0)} ms apart, drawn ${(this.interpDelay * 1000).toFixed(0)} ms late`);
  }

  // ================================================================ events → effects & sounds

  /** Shake the controller or phone. */
  private buzz(strength: number, ms: number) {
    const s = Math.min(1, strength);
    for (const p of navigator.getGamepads?.() ?? []) {
      void p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: s, weakMagnitude: s * 0.6 }).catch(() => {});
    }
    if (this.ctx.input.lastDevice === 'touch' && s > 0.25) navigator.vibrate?.(Math.round(ms * s));
  }

  /** A solid hit on one car: sound, bent metal, sparks, bits, and a shove. */
  private feelHit(slot: number, x: number, y: number, z: number, v: number) {
    const fx = this.effects, cam = this.cam, view = this.carViews[slot];
    const c = this.lastVisuals[slot];
    if (!fx || !cam || !view || !c) return;
    const mine = slot === this.mySlot;
    const p = cam.camera.position;
    const dist = Math.hypot(x - p.x, z - p.z);
    const vol = mine ? 1 : Math.max(0, 1 - dist / 90) * 0.7;
    this.engine?.crash(v, vol);
    if (dist > 160) return;
    view.impact(x, y, z, v, c);
    let ax = c.x - x, az = c.z - z;
    const l = Math.hypot(ax, az) || 1;
    ax /= l; az /= l;
    const power = Math.min(1, v / 22);
    fx.sparks(x, y, z, c.vx * 0.45 + ax * 3, 2 + power * 3, c.vz * 0.45 + az * 3, Math.round(6 + power * 34), 3 + power * 8);
    if (v > 8) fx.debris(x, y, z, c.vx * 0.5 + ax * 3, c.vz * 0.5 + az * 3, Math.round(3 + power * 13), view.model.paintColor, c.y);
    if (v > 5) {
      // Trees shiver and drop leaves.
      const tree = this.track!.collidersNear(x, z).find((q) => LEAFY.has(q.kind) && Math.hypot(q.x - x, q.z - z) < q.r + 0.8);
      if (tree) {
        this.world?.foliage.hit(tree.x, tree.z, 0.3 + power * 1.1);
        fx.leaves(tree.x, tree.y, tree.z, Math.round(10 + power * 40), LEAFY.get(tree.kind)!, tree.y);
      }
    }
    if (v > 12) for (let i = 0; i < 5; i++) fx.dust(x, y, z, c.vx * 0.3 + ax * 4, c.vz * 0.3 + az * 4, 0.4);
    if (mine) {
      const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
      const side = ax * -co + az * s;
      cam.shove(ax * power * 4.6, power * 1.5, az * power * 4.6, -side * power * 1.7);
      cam.addShake(0.15 + power * 0.85);
      cam.jolt(power);
      this.buzz(0.25 + power * 0.75, 70 + power * 230);
    }
  }
  private lastVisuals: CarState[] = [];
  private kerbBuzz = 0;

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
          fx.burst(e.x, e.y, e.z, '#ffa52e', 18, 8);
          if (vol > 0) audio.sfx('pickup', vol * (mine ? 1 : 0.5));
          break;
        case 'boost':
        case 'pad':
        case 'surge':
          if (vol > 0) audio.sfx('boost', vol * (mine ? 0.9 : 0.4));
          if (mine) this.cam.addShake(0.3);
          if (mine && e.type === 'surge') this.hud.showBanner('Comet surge', '#2ec4b6');
          break;
        case 'miniturbo':
          if (vol > 0) audio.sfx('miniturbo', vol * (0.5 + e.v * 0.2));
          fx.burst(e.x, e.y + 0.3, e.z, ['#fff', '#4fc3ff', '#ff9f1c', '#c86bff'][e.v] ?? '#fff', 8 + e.v * 6, 8);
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
          fx.explosion(e.x, e.y + 0.6, e.z, e.y);
          if (vol > 0) audio.sfx('explosion', vol);
          this.engine?.crash(20, vol);
          this.carViews[e.slot]?.impact(e.x + (Math.random() - 0.5) * 2, e.y + 0.5, e.z + (Math.random() - 0.5) * 3, 19, this.lastVisuals[e.slot] ?? sim.slots[e.slot].car);
          if (mine) {
            this.cam.addShake(1);
            this.cam.shove(0, 4, 0, (Math.random() - 0.5) * 3);
            this.buzz(1, 420);
            this.hud.showBanner('Hit!', '#ff4d4d', 900);
          }
          break;
        case 'slip':
          for (let i = 0; i < 12; i++) fx.spray(e.x + (Math.random() - 0.5) * 2, e.y, e.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, 0.5, new THREE.Color(0x0b0a0f));
          if (vol > 0) audio.sfx('oil', vol);
          if (mine) {
            this.cam.addShake(0.3);
            this.buzz(0.4, 200);
            this.hud.showBanner('Oil!', '#b9a2ff', 900);
          }
          break;
        case 'blocked':
          fx.burst(e.x, e.y + 1, e.z, '#66aaff', 26, 10);
          if (vol > 0) audio.sfx('shield', vol);
          if (mine) this.hud.showBanner('Blocked', '#66aaff', 900);
          break;
        case 'shockwave':
          fx.ring(e.x, e.y, e.z, POWERUPS.find((p) => p.kind === 'shockwave')!.color, 30, 0.7);
          if (vol > 0) audio.sfx('shockwave', vol);
          this.cam.addShake(Math.max(0, 1 - dist / 60));
          break;
        case 'land':
          this.engine?.land(e.v, vol * (mine ? 1 : 0.5));
          for (let i = 0; i < 6; i++) fx.dust(e.x + (Math.random() - 0.5) * 2, e.y, e.z + (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, 0.15 + e.v * 0.3);
          if (mine) {
            this.cam.addShake(e.v * 0.55);
            this.cam.shove(0, -1.2 - e.v * 3, 0);
            this.buzz(e.v * 0.7, 130);
          }
          break;
        case 'bump':
          if (mine && performance.now() - this.localHitAt < 700) break;
          this.feelHit(e.slot, e.x, e.y, e.z, e.v);
          break;
        case 'lap':
          if (mine) {
            const final = e.v === sim.laps;
            this.hud.showBanner(final ? 'Final lap' : `Lap ${e.v}`, final ? '#ffd23f' : '#fff');
            audio.sfx('lap');
            if (final) audio.musicSpeed(1.07);
          }
          break;
        case 'finish':
          if (mine) {
            this.hud.showBanner(`You finished ${e.v}${ordinal(e.v)}`, '#ffd23f', 3500);
            audio.sfx('finish');
            audio.musicSpeed(1);
          }
          break;
        case 'wreck':
          fx.explosion(e.x, e.y + 0.6, e.z, e.y);
          fx.explosion(e.x, e.y + 1.2, e.z, e.y);
          fx.debris(e.x, e.y + 0.6, e.z, 0, 0, 22, this.carViews[e.slot]?.model.paintColor ?? new THREE.Color(0x222222), e.y);
          this.carViews[e.slot]?.explode(this.lastVisuals[e.slot] ?? sim.slots[e.slot].car);
          if (vol > 0) audio.sfx('explosion', vol);
          this.engine?.crash(24, vol);
          this.cam.addShake(Math.max(0, 1.2 - dist / 80));
          if (mine) {
            this.buzz(1, 700);
            this.hud.showBanner('Your car blew up', '#ff5c4d', 2400);
          }
          break;
        case 'repair':
          this.carViews[e.slot]?.repair();
          if (vol > 0) audio.sfx('miniturbo', vol * 0.7);
          if (mine) this.hud.showBanner('Good as new', '#3ddc84', 1100);
          break;
        case 'stunt':
        case 'roll':
          if (vol > 0) audio.sfx('boost', vol * (mine ? 0.8 : 0.3));
          if (mine) this.hud.showBanner(`${e.type === 'roll' ? 'Barrel roll' : 'Big air'} · ${e.v.toFixed(1)} s`, e.type === 'roll' ? '#ffb347' : '#fff', 1300);
          break;
        case 'respawn':
          if (sim.slots[e.slot].car.health > 0.99) this.carViews[e.slot]?.repair();
          if (mine) this.cam.reset();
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
    this.syncTouch();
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
    const t = now - this.interpDelay;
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
      c.yaw += c.yawRate * ex * 0.6;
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
      this.live?.invalidate();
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
    // The start sweep is over before the lights go out: take the driver's seat then.
    if (isMounted(this.camView) && sim.phase === 'countdown' && introT >= 1) mode = 'chase';
    if (this.ctx.input.consume('camera') && this.phase === 'race') this.nextView();
    this.lastVisuals = visuals;
    const myView = this.carViews[myIdx];
    const mounted = mode === 'chase' && isMounted(this.camView) && !!myView && me.respawnTime <= 0;
    const lookBack = this.lookBack && mode === 'chase';
    const inside = mounted && this.camView === 'cockpit' && !lookBack;
    const shown = mounted ? `${this.camView}${lookBack}` : 'outside';
    if (shown !== this.shownView) {
      this.shownView = shown;
      core.cut();
    }
    this.carViews.forEach((v) => v.model.setInside(inside && v === myView));
    // A camera on the car needs the car's place in this frame, not the last one.
    this.updateCar(myIdx, visuals[myIdx], frameDt, this.cam.camera.position, myIdx, mounted);
    if (inside) this.updateCockpit(myView, me, frameDt);
    const kerbing = myView && me.grounded && mode === 'chase' ? myView.kerbing : 0;
    this.cam.kerb = kerbing;
    if (kerbing > 0.3 && (this.kerbBuzz -= frameDt) <= 0) {
      this.kerbBuzz = 0.12;
      this.buzz(0.12 + kerbing * 0.2, 110);
    }
    this.cam.update(me, frameDt, lookBack, mode, introT, myView?.lean ?? 0, mounted || this.camView === 'far' ? this.camView : 'chase', mounted ? myView.model : null);
    const camPos = this.cam.camera.position;
    const fx = this.effects!;

    this.look.update(frameDt, camPos, this.atmo!.air.wind);
    this.look.carPos.value.set(me.x, me.y, me.z, Math.min(1, Math.hypot(me.vx, me.vz) / 40));
    fx.wind.copy(this.look.wind.value);
    this.world.knock.update(visuals, frameDt, (k) => {
      const vol = Math.max(0, 1 - Math.hypot(k.x - camPos.x, k.z - camPos.z) / 70);
      this.engine?.tap(k.v, vol, k.kind === 'snowman');
      if (k.kind === 'snowman') for (let i = 0; i < 16; i++) fx.dust(k.x, k.y + Math.random() * 1.4, k.z, visuals[k.car].vx * 0.9, visuals[k.car].vz * 0.9, 0.9);
      if (k.car === this.mySlot) {
        this.cam!.addShake(0.12);
        this.buzz(0.25, 60);
      }
    });
    this.world.update(this.cam.camera);
    this.world.updateLamps(me.x + me.vx * 0.3, me.z + me.vz * 0.3);
    this.world.updateBoxes((i) => sim.boxes[i] <= 0);
    this.lighting?.update(new THREE.Vector3(me.x, me.y, me.z));
    fx.update(frameDt, camPos);
    core.speedEffect = mode === 'chase' ? this.cam.speedFx * (inside ? 0.35 : 1) : 0;

    visuals.forEach((c, i) => { if (i !== myIdx) this.updateCar(i, c, frameDt, camPos, myIdx, false); });
    this.renderEntities();
    // The scene is drawn several times (mirrors, shadows): place things once.
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.updateMatrixWorld();
    if (myView) this.reflect(me, myView, mounted);

    // HUD
    const speed = forwardSpeed(me);
    const hostLagging = !this.net.isHost() && this.lastSnapshotAt > 0 && now - this.lastSnapshotAt > 2;
    if (sim.phase === 'waiting') {
      this.hud.setStatus(this.mySlot >= 0 ? this.waitingFor() : 'Spectating');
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
      this.hud.setCenter(left > 0 && left <= 3 ? String(left) : left <= 0 ? 'Go' : '', left <= 0 ? '#3ddc84' : '#fff');
    } else if (sim.phase === 'racing' && sim.phaseTime < 1) {
      this.hud.setCenter('Go', '#3ddc84');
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
        bestLap: mySlot.bestLap,
        item: mySlot.item,
        itemUses: mySlot.itemUses,
        itemRoll: mySlot.itemRoll,
        speed,
        gear: this.drive.gear,
        driftLevel: me.driftLevel,
        drifting: me.driftDir !== 0,
        driftCharge: me.driftTime / 2.6,
        boosting: me.boostTime > 0,
        wrongWay: mySlot.wrongWay && mySlot.finishTime < 0,
        freeroam: sim.opts.mode === 'freeroam',
        health: me.respawnTime > 0 ? 1 : me.health,
        hurt: [me.hurtF, me.hurtB, me.hurtL, me.hurtR],
        repair: me.repairTime > 0 ? 1 - me.repairTime / CAR.repairTime : -1,
        repairHint: this.ctx.input.lastDevice === 'touch' ? 'Tap REPAIR to repair' : this.keyHint('repair') ? `Press ${this.keyHint('repair')} to repair` : 'Set a repair key in Settings',
        itemKey: this.keyHint('secondary'),
      }, frameDt);
    }
    if (this.hud.minimapDue()) {
      this.hud.drawMinimap(
        sim.slots.map((s, i) => ({ x: visuals[i].x, z: visuals[i].z, color: s.color, me: i === myIdx, yaw: visuals[i].yaw })),
        sim.entities.map((e) => ({ x: e.x, z: e.z, kind: e.kind })),
      );
    }

    this.updateSound(frameDt, visuals, myIdx, speed, inside ? 1 : mounted ? 0.35 : 0);
    core.stats.set('race', `${sim.phase} · tick ${sim.tick} · chunks ${this.world.chunkCount} (+${this.world.pending})`);
  }

  /** Move one car on screen. */
  private updateCar(i: number, c: CarState, dt: number, camPos: THREE.Vector3, watched: number, mounted: boolean) {
    const s = this.sim!.slots[i];
    const inp = i === this.mySlot ? this.lastInput : s.input, v = Math.hypot(c.vx, c.vz);
    // Clients don't know the others' pedals; read them from how the car moves.
    const guess = i !== this.mySlot && !this.net.isHost();
    const near = i === watched || Math.hypot(c.x - camPos.x, c.z - camPos.z) < 140;
    this.carViews[i]?.update(c, dt, {
      steer: guess ? Math.max(-1, Math.min(1, -c.yawRate * 0.6)) : inp.steer,
      throttle: guess ? (v > 3 ? 0.8 : 0) : inp.throttle, brake: guess ? 0 : inp.brake,
      cam: camPos, own: i === watched, mounted, fx: near ? this.effects : null, skids: near ? this.skids : null, showTag: near && !mounted,
    });
  }

  private updateCockpit(view: CarView, me: CarState, dt: number) {
    const speed = forwardSpeed(me);
    view.model.cockpit.update({
      steer: view.steering, kmh: Math.abs(speed) * SPEEDO, rpm: this.drive.rpm, redline: this.drive.spec.redline, gear: this.drive.gear, reverse: speed < -0.5,
      boost: me.boostTime > 0, drift: me.driftDir ? me.driftTime / 2.6 : 0, driftLevel: me.driftLevel,
    }, dt);
  }

  /** Redraw what the bodywork and the wet road mirror. */
  private reflect(me: CarState, view: CarView, mounted: boolean) {
    const root = view.model.root;
    this.carViews.forEach((v, i) => {
      const b = (this.bodies[i] ??= { matrix: new THREE.Matrix4(), center: new THREE.Vector3(0, 0.9, 0), half: new THREE.Vector3(1.12, 0.83, 2.6) });
      b.matrix.copy(v.model.root.matrixWorld);
    });
    const at = (b: MovingBody) => { const e = b.matrix.elements, p = this.cam!.camera.position; return (e[12] - p.x) ** 2 + (e[14] - p.z) ** 2; };
    this.ctx.render.movingBodies = this.bodies.slice(0, this.carViews.length).filter((_, i) => this.carViews[i].model.root.visible).sort((a, b) => at(a) - at(b));
    const others = this.carViews.filter((v) => v !== view && v.model.root.visible);
    if (this.headlight) {
      view.model.setBeams(false); // real light instead
      const s = Math.sin(me.yaw), c = Math.cos(me.yaw), h = this.headlight;
      // Seen from the car itself, start at the nose: it must not light the dashboard.
      const z = mounted ? 2.3 : 0.7;
      h.position.set(me.x + s * z, me.y + 0.95, me.z + c * z);
      h.target.position.set(me.x + s * 26, me.y - 0.9, me.z + c * 26);
      h.updateMatrixWorld();
      h.target.updateMatrixWorld();
    }
    if (!this.live && !this.world!.planar) return;
    for (const v of others) v.model.forReflection(true);
    if (this.world!.planar) {
      // Seen from behind, the car's own mirror image belongs in the road too.
      view.model.forReflection(true);
      this.world!.planar.update(this.scene, this.cam!.camera, me.grounded ? me.y : me.lastGroundY);
      view.model.forReflection(false);
    }
    root.visible = false;
    this.live?.update(this.scene, me.x, me.y + 0.9, me.z);
    root.visible = true;
    for (const v of others) v.model.forReflection(false);
  }

  private updateSound(dt: number, visuals: CarState[], myIdx: number, speed: number, inside: number) {
    const me = visuals[myIdx], view = this.carViews[myIdx], mine = myIdx === this.mySlot;
    this.drive.swap(me.model);
    this.drive.step({ speed, load: mine ? this.lastInput.throttle : 0.8, grounded: me.grounded, slip: view?.slip ?? 0 }, dt);
    if (!this.engine) this.engine = CarAudio.create(this.ctx.audio, me.model, this.ctx.render.preset.name === 'low' ? 1 : 2, this.mapDef?.sky.weather === 'rain');
    if (!this.engine) return;
    const rivals: Rival[] = visuals
      .map((c, i) => ({ c, i, d: Math.hypot(c.x - me.x, c.z - me.z) }))
      .filter((r) => r.i !== myIdx && r.d < 100 && r.c.respawnTime <= 0).sort((a, b) => a.d - b.d)
      .map(({ c, i }) => ({ id: i, car: c.model, x: c.x, z: c.z, yaw: c.yaw, speed: forwardSpeed(c), grounded: c.grounded }));
    const p = this.track!.main;
    this.engine.update(dt, {
      car: me.model, drive: this.drive, inside, speed, slip: view?.slip ?? 0, kerb: me.grounded ? view?.kerbing ?? 0 : 0, grounded: me.grounded, offroad: me.offroad,
      scrape: me.path === 0 && !!p.barrier[me.hint] && p.width / 2 - Math.abs(me.lateral) < 1.12 && Math.abs(speed) > 6,
      volume: this.phase === 'results' ? 0.35 : 1, x: me.x, z: me.z, right: [-Math.cos(me.yaw), Math.sin(me.yaw)], rivals,
    });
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
          m.castShadow = true;
          m.layers.enable(REFLECT_LAYER);
          this.scene.add(m);
          this.missiles.push(m);
        }
        m.visible = true;
        m.position.set(e.x, e.y, e.z);
        m.rotation.set(0, e.yaw, 0);
        mi++;
        this.effects?.smokeTrail(e.x - Math.sin(e.yaw) * 0.8, e.y, e.z - Math.cos(e.yaw) * 0.8);
      } else {
        let t = this.traps[ti];
        if (!t) {
          t = new THREE.Mesh(this.trapGeo, this.trapMat);
          t.receiveShadow = true;
          this.scene.add(t);
          this.traps.push(t);
        }
        t.visible = true;
        t.position.set(e.x, e.y + 0.035, e.z);
        t.rotation.y = e.id * 1.7;
        ti++;
      }
    }
    for (; mi < this.missiles.length; mi++) this.missiles[mi].visible = false;
    for (; ti < this.traps.length; ti++) this.traps[ti].visible = false;
  }
}

/** Irregular flat splash of oil. */
function oilPuddle(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2, r = 2.35 + Math.sin(a * 3) * 0.4 + Math.sin(a * 5 + 1) * 0.28 + Math.sin(a * 8 + 2) * 0.13;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
}

function lerpCar(a: CarState, b: CarState, t: number): CarState {
  const c = cloneCar(b);
  c.x = a.x + (b.x - a.x) * t;
  c.y = a.y + (b.y - a.y) * t;
  c.z = a.z + (b.z - a.z) * t;
  c.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * t;
  if (!b.grounded && b.airTime > a.airTime) c.airTime = a.airTime + (b.airTime - a.airTime) * t;
  // Teleports (respawn) shouldn't be smeared.
  if (Math.hypot(b.x - a.x, b.z - a.z) > 30) return cloneCar(b);
  return c;
}

function tick() {
  return new Promise((r) => setTimeout(r, 0));
}
