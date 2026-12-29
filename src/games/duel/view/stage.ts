/**
 * DuelView: draws a Crownbreakers fight. It owns the scene and the camera,
 * builds the stage and both fighters, and turns each simulation state plus
 * the events since the last frame into poses, effects and camera moves.
 *
 * Driven by the game shell once per rendered frame:
 *   view.update(sim.state, eventsSinceLastFrame, dt)
 * The platform's main loop then draws what `core.setView` was given.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import { ROSTER as FIGHTERS, moveKey } from '../config/fighters';
import { STAGE_LIST } from '../config/stages';
import { MOVES, flung } from '../sim/moves';
import { endOf } from '../sim/ends';
import { STAGE_HALF, type DuelEvent, type DuelState, type DuelViewOptions, type FighterState, type AnimId, type IDuelView, type MoveDef, type MoveSlot } from '../sim/types';
import type { AnchorName, HasAnchors } from './anchors';
import { loadLight } from './ahead';
import { loadStages, placeLight } from './realkit';
import { loadScans } from './scans';
import { Chain } from './chain';
import { arenaLight, buildArena, type Arena, type ArenaFrame } from './arena';
import { depthOfField, type DepthOfField } from '../../../platform/render/film';
import { Bin } from './bin';
import { powerKey } from './powers';
import { finaleKey, finalePlan, shotAt, type FinaleKey, type FinalePlan, type Shot } from './finaleplan';
import type { Cut } from './sever';
import { Blood } from './blood';
import type { Blow } from './damage';
import { FighterModel, makeRim, type Rim } from './fighters';
import { Forces } from './forces';
import { Fx, HIT, Trail } from './fx';
import { Cables } from './cables';
import { Ghosts } from './ghosts';
import { Mood } from './mood';
import { isMobile } from '../../../platform/render/quality';
import { HeroLight } from './herolight';
import { FloorMirror } from './mirror';
import { RUNG, STRUCK } from './moments';
import { Limb } from './poses';
import { PropsView, propMiddle } from './props';
import { PROP_TIMES } from './proptimes';
import type { ReplayShot } from './replay';
import { FROZEN, LAST_BLOW, ROUND_BLOW, blowPace, type Beat } from './lastblow';

/** The stages, in the same order as the lobby's STAGE_LIST (the option is an index into it). */
export const STAGES: { name: string; blurb: string }[] = STAGE_LIST.map((s) => ({ name: s.name, blurb: s.blurb }));

/** Fetch what a stage is made of, before a DuelView of it is built (it can be built without, slowly and in grey). Quick when it is all there. */
export async function loadStage(core: RenderCore, assets: AssetLoader, stage: number): Promise<void> {
  const [light] = await Promise.all([loadLight(stage, core.preset.name), loadStages(assets), loadScans(assets)]);
  arenaLight.set(stage, light?.pieces ?? null);
  // The captured light, graded for this stage, is kept too.
  if (light) { await pause(); placeLight(core, light.place, light.grade); }
}

const pause = () => new Promise<void>((ok) => setTimeout(ok));

/** The parts of a view that take longest to build. */
export interface ViewParts { arena: Arena; rims: [Rim, Rim]; models: [FighterModel, FighterModel] }
const castOf = (o: DuelViewOptions) => o.fighters.map((f) => FIGHTERS[f] ?? FIGHTERS[0]);
const glowsOf = (o: DuelViewOptions) => castOf(o).map((f) => stageColour(f.palette.glow, f.id === 'thunderhead' ? f.palette.glow : f.palette.accent)) as [THREE.Color, THREE.Color]; // bronze would only muddy his light
/** One part per step. */
function* partsOf(core: RenderCore, o: DuelViewOptions, made: Partial<ViewParts> & { first?: FighterModel }): Generator<void, ViewParts> {
  const cast = castOf(o), shadows = core.preset.shadows !== 'none';
  const arena = made.arena = buildArena(core, o.stage, { marks: [cast[0].costume.emblem, cast[1].costume.emblem], colours: glowsOf(o), names: [cast[0].name, cast[1].name] });
  yield;
  // A rim each: the light of the place is not the same where the two of them stand.
  const rims: [Rim, Rim] = [makeRim(), makeRim()];
  // A mirror match in the same outfit tints player 2.
  const [f0, f1] = o.fighters, [o0, o1] = o.outfits;
  const alt = f0 === f1 && o0 === o1 && (o0 !== 3 || (o.colors[0] || '').toLowerCase() === (o.colors[1] || '').toLowerCase());
  const a = made.first = new FighterModel(core, f0, o0, o.colors[0], false, rims[0], shadows);
  yield;
  return { arena, rims, models: [a, new FighterModel(core, f1, o1, o.colors[1], alt, rims[1], shadows)] };
}
/** Build those parts with a breath in between, for a page that has something else on screen. Null if nobody wants them any more (`gone`). */
export async function viewParts(core: RenderCore, o: DuelViewOptions, gone: () => boolean): Promise<ViewParts | null> {
  const made: Partial<ViewParts> & { first?: FighterModel } = {}, work = partsOf(core, o, made);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    await pause();
    if (gone()) { made.first?.dispose(); made.arena?.dispose(); return null; }
  }
}
function allParts(core: RenderCore, o: DuelViewOptions): ViewParts { const work = partsOf(core, o, {}); for (;;) { const step = work.next(); if (step.done) return step.value; } }

const HEAVY_SLOTS = new Set<MoveSlot>(['light3', 'heavy', 'heavy2', 'forwardHeavy', 'crouchHeavy', 'airHeavy', 'dashAttack', 'special1', 'special2', 'crownArt', 'throw', 'backThrow', 'finisher']);
const BIG_SLOTS = new Set<MoveSlot>(['special1', 'special2', 'crownArt', 'finisher']);
/** The last blow of a string, and the slow one that breaks guards. */
const ENDERS = new Set<MoveSlot>(['light3', 'heavy2', 'forwardHeavy']);
const THROWS = new Set<MoveSlot>(['throw', 'backThrow']);
/** How far a strike's path rises (+) or falls (-) from level, in radians: sparks and rings follow it. */
const TILT: Partial<Record<AnimId, number>> = {
  uppercut: 1.15, rise: 1.4, spin: 0.9, knee: 0.8, flyknee: 0.6, frontkick: 0.1, roundhouse: 0.15, elbow: 0.12,
  overhead: -0.95, axekick: -1.15, slam: -1.1, dive: -0.7, airkick: -0.45, leap: -0.6, hook: -0.12, backfist: 0.08, headbutt: -0.3, strike: -0.2,
  butt: 0.05, arc: -0.05, arcback: 0.5, scoop: 1.2, crossram: 0.1, vaultkick: 0.05, polevault: -0.95,
  barswing: 0.05, anchor: 0.05, overswing: -0.7, cradle: 0.2,
};
/** Seconds the lamps dip under a heavy blow, and the least time between two (well under three a second). */
const PANEL = 0.05, PANEL_GAP = 0.6;
/** Ticks the throw camera lingers after the rival is let go. */
const LINGER = 16;
const FOV = 36;
const TAN = Math.tan((FOV / 2) * Math.PI / 180);

/** Where an anchor is on an average hero: forward, up. Only used until the model can say. */
const GUESS: Record<AnchorName, [number, number]> = {
  eyes: [0.12, 1.72], head: [0.04, 1.75], chest: [0.05, 1.32], back: [-0.2, 1.4], handL: [0.42, 1.2], handR: [0.5, 1.3], footL: [-0.18, 0.06], footR: [0.2, 0.06], weaponTip: [0.7, 1.3], weaponButt: [0.5, 1.2],
};

export class DuelView implements IDuelView {
  private scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, innerWidth / Math.max(1, innerHeight), 0.2, 420);
  private bin = new Bin();
  private arena: Arena;
  private rims: [Rim, Rim]; private heroLight: HeroLight;
  private models: [FighterModel, FighterModel];
  private trails: [Trail, Trail];
  private ghosts: [Ghosts, Ghosts];
  private fx: Fx;
  private blood?: Blood;
  private forces: Forces;
  /** Highwire's lines. */
  private cables: Cables;
  private chains: Chain[] = [];
  private props: PropsView;
  private frame: ArenaFrame;
  private hemi: THREE.HemisphereLight;
  private key: THREE.DirectionalLight;
  private back: THREE.DirectionalLight;
  private spot = new THREE.PointLight(0xffffff, 0, 10, 1.3);
  private hemiK: number; private keyK: number; private rimK: number;
  private shadows: boolean;
  private keyDir: THREE.Vector3;
  private dust: THREE.Color; private spark: THREE.Color;

  // interpolation between simulation ticks
  private lastTick = -1;
  private alpha = 1;
  private prev = new Float32Array(4);
  private cur = new Float32Array(4);
  private pos = new Float32Array(4);
  private facing = [1, -1];

  // camera: what it looks at, and how many metres of the fight plane fill the screen height
  private camX = 0; private midY = 1.1; private view = 4.6; private eyeY = 0.95; private drift = 0;
  private trauma = 0;
  /** The lens: what is behind the two of them goes soft when there is something to look at and nothing to play. */
  /** On a phone or tablet: no floor mirror and no background blur (a second drawing of the scene, and depth read back out of the picture). */
  private phone = isMobile();
  private dof: DepthOfField; private hid: THREE.Object3D[] = []; private solid = new Set<THREE.Object3D>();
  /** Nothing moves (the pause menu is up): the hand that holds the camera is still too. Set by the shell. */
  still = false;
  private swayT = Math.random() * 60; private swayK = 0;
  private punch = 0;
  private crownT = 0; private crownWho = 0;
  private koT = 0; private koWho = 0;
  // Close combat: how deep we are in a combo, a punch-in that is gone in a few frames, a knock along the blow.
  private combo = 0; private snap = 0; private pushed = 0; private kickX = 0; private kickY = 0;
  /** Seconds of slowed picture left (the simulation's clock is never touched), and how slow. */
  private slowT = 0; private slowK = 1;
  /** Set by the shell every frame: how fast the match (or the replay) runs, 1 = normal. The camera keeps real time. */
  pace = 1;
  /** Somebody else is in the match, so its clock cannot slow down for the last blow: the picture does it alone. Set by the shell. */
  shared = false;
  /** The blow that ends a round: seconds since (as the slowed picture counts them, and real ones), what it is worth, and where it landed; the tick and place of the last blow of all. */
  private blowT = 99; private blowAge = 99; private beat: Beat = ROUND_BLOW; private blowX = 0; private blowY = 1; private metTick = -1; private metX = 0; private metY = 1;
  /** Rounds it takes to win. */
  private need: number;
  /** Online the match cannot slow down: seconds for which only the picture's own movement does. Set by the shell, taken here. */
  hang = 0;
  /** A knockout replay is on: `update` gets states from the tape, and `film` has the camera. */
  shot: ReplayShot | null = null;
  private cutTo = false; private clip = -1; private filmSide = 1; private filmY = 1; private filmTurn = 0;
  /** The push-in on a big blow: where, how strong, seconds since, which way it leans; and how much of it the last seconds have left. */
  private hitX = 0; private hitY = 1; private hitK = 0; private hitT = 9; private hitDir = 1; private hitLeft = 1;
  /** Metres the framing leans towards one side after a parry (the staggered attacker, over the defender's shoulder). */
  private lean = 0;
  /** Metres of width the broad ones need beyond an ordinary body. */
  private bulk = 0;
  private panelT = 0; private panelWait = 0; private panelOn = 0;
  /** The throw being shown: who throws (-1 = nobody), when it lets go, how far the camera has given itself to it. */
  private thr = -1; private thrAt = 0; private thrTick = 0; private thrDone = false; private cine = 0; private orbit = 0;
  /** When a thrown rival was last driven into the floor, and last let fly. */
  private landed = -99; private tossed = -99;
  /** Share of the picture's width that is covered from the left; the shell sets it. */
  insetLeft = 0; private inset = 0;
  // The clash: how far the camera has gone in, the last shove seen and when; who took the last grip on the stage.
  private press = 0; private lastPush = 0; private pushT = 0;
  /** The finale: seconds it has gone on, whether the last blow has landed, the finishing sequence being shown (finaleplan.ts), the shot it is in and how long that has stood. */
  private finaleT = 0; private blown = false; private finWho = -1; private finShot = -1; private finAge = 0; private finSide = 1; private finRoll = 0; private finKey: FinaleKey | null = null; private finPlan: FinalePlan | null = null; private lastHit = 1e9; private hitsSeen = 0; private wide = 0; private turn = 0;
  private time = 0;
  // The stage's own life: how the fight feels to it, and the camera's opening move.
  private mood: Mood;
  private mirror: FloorMirror | null = null;
  /** How heated the fight is: 0 calm, 1 tense, 2 climax (for the music). */
  get heat() { return this.mood.level; }
  private hues: THREE.Color[];
  private opening = false; private settled = 1; private rumble = 0; private gain = 0;

  // scratch
  private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3(); private v3 = new THREE.Vector3(); private c1 = new THREE.Color(); private proj = new THREE.Vector3();
  private power: [THREE.Color, THREE.Color];
  private heroX = new Float32Array(2); private heroY = new Float32Array(2);

  /** `parts`: what `viewParts` made for the same options. */
  constructor(private core: RenderCore, options: DuelViewOptions, parts: ViewParts = allParts(core, options)) {
    const scene = this.scene;
    scene.add(this.camera);
    const glows = glowsOf(options);
    this.need = Math.max(1, options.roundsToWin ?? 2);
    this.mood = new Mood(glows, options.roundsToWin ?? 2);
    this.arena = parts.arena;
    const look = this.arena.look;
    scene.add(this.arena.group);
    this.hues = [look.rimColor, look.hot?.rim ?? look.rimColor, look.edge, look.hot?.edge ?? look.edge].map((c) => new THREE.Color(c));
    scene.background = new THREE.Color(look.background);
    const env = this.arena.light.env;
    scene.environment = env;
    if (env) scene.environmentIntensity = look.envK;
    this.dust = new THREE.Color(look.dust);
    this.spark = new THREE.Color(look.spark);

    // These lights are for the heroes only; the set has its own light baked in.
    const boost = env ? 1 : 1.35;
    this.shadows = core.preset.shadows !== 'none'; // on Low the floor draws soft contact shadows only
    this.hemiK = look.hemiIntensity * boost; this.keyK = look.keyIntensity * boost;
    this.hemi = new THREE.HemisphereLight(look.sky, look.ground, this.hemiK);
    this.key = new THREE.DirectionalLight(look.keyColor, this.keyK);
    this.keyDir = look.keyDir.clone().normalize();
    this.rimK = look.rimIntensity * boost;
    this.back = new THREE.DirectionalLight(look.rimColor, this.rimK);
    scene.add(this.hemi, this.key, this.key.target, this.back, this.back.target, this.spot);
    if (this.shadows) {
      const size = core.preset.shadows === 'csm' ? 1536 : 512;
      this.key.castShadow = true;
      this.key.shadow.mapSize.set(size, size);
      const s = this.key.shadow.camera;
      s.left = -4.6; s.right = 4.6; s.top = 3.6; s.bottom = -3.2; s.near = 1; s.far = 50;
      s.updateProjectionMatrix();
      this.key.shadow.bias = -0.0008; this.key.shadow.normalBias = 0.02; this.key.shadow.radius = 1.6;
      // (the floor looks into the same shadow picture: see `floor` in stagekit.ts)
      this.arena.u.uShadK.value.set(0.92, 1 / 150);
    }

    this.rims = parts.rims; this.heroLight = new HeroLight(this.arena, this.rims, options.stage === 0 || options.stage === 4 || options.stage === 5);
    this.models = parts.models; for (const m of this.models) if (m.info.build === 'heavy' || m.info.build === 'machine') this.bulk += 0.3;
    // Drawn first: the set need not be painted where they stand.
    for (const m of this.models) { scene.add(m.root, m.world); m.setRenderOrder(-1); }
    this.models.forEach((m, i) => this.arena.u.uHeroCol.value[i].copy(m.colours.cloth).lerp(m.colours.trim, 0.25));
    // Light adds up to white quickly, so powers start from a deeper shade of the hero's glow.
    const deep = (c: THREE.Color) => { const h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return new THREE.Color().setHSL(h.h, Math.min(1, h.s * 1.1 + 0.1), Math.min(h.l, 0.56)); };
    this.power = [deep(this.models[0].colours.glow), deep(this.models[1].colours.glow)];
    const keys = [powerKey(this.models[0].info), powerKey(this.models[1].info)] as const;
    this.fx = new Fx(core, scene, this.camera, this.arena.u, this.power, this.dust, this.anchor, options.stage < 2 || options.stage === 4 || options.stage === 5, keys); // the first two stages, the Night Line and the Docks are under the open sky
    if (options.blood !== false) {
      this.blood = new Blood(this.bin, core.reducedMotion || core.preset.name === 'low');
      scene.add(this.blood.mesh);
    }
    this.forces = new Forces(this.bin, this.arena.u, this.power, keys);
    this.props = new PropsView(this.bin, this.arena.u, look, this.fx, this.carry, options.stage);
    this.cables = new Cables(this.bin, [this.models[0].id === 'highwire', this.models[1].id === 'highwire'], [this.models[0].colours.trim, this.models[1].colours.trim], this.anchor);
    scene.add(this.forces.group, this.props.group, this.cables.group);
    // Kiln's chain, where he is in the fight (see chain.ts).
    this.chains = this.models.flatMap((m, i) => (m.info.variant === 'kiln' ? [new Chain(this.bin, i, this.anchor)] : []));
    for (const c of this.chains) scene.add(c.mesh);
    this.trails = [new Trail(this.bin, this.power[0], keys[0]), new Trail(this.bin, this.power[1], keys[1])];
    scene.add(this.trails[0].mesh, this.trails[1].mesh);
    const images = core.preset.name === 'low' ? 1 : core.preset.name === 'medium' ? 2 : 3;
    this.ghosts = [new Ghosts(this.models[0].meshes, this.power[0], images, keys[0]), new Ghosts(this.models[1].meshes, this.power[1], images, keys[1])];
    scene.add(this.ghosts[0].group, this.ghosts[1].group);
    this.frame = { dt: 0, time: 0, camX: 0, camD: 8, view: 4.6, midY: 1.1, aspect: 1.78, shakeX: 0, shakeY: 0, settled: 1, mood: this.mood, heroX: this.heroX, heroY: this.heroY, glow: this.fx.glow, soft: this.fx.soft, dim: 1 };

    // Places are worked out here, once a frame, not again by the renderer (see `place`).
    scene.matrixWorldAutoUpdate = false;
    scene.updateMatrixWorld(true);

    if (look.shaft) { const c = new THREE.Color(look.shaft.c); look.finish.shafts = { x: 0.5, y: 1.2, k: 0, c: [c.r, c.g, c.b] }; }
    this.dof = look.finish.dof = depthOfField(this.part);
    // Soft shade where things meet: it is what stands a fighter on the floor. (A phone's graphics chip is spared it.)
    look.finish.ao = this.phone ? 0 : 0.85;
    scene.add(this.dof.sheet);
    this.solid.add(this.dof.sheet).add(this.camera).add(this.arena.group).add(this.props.group).add(this.key.target).add(this.back.target);
    for (const m of this.models) this.solid.add(m.root).add(m.world);
    // Floors that shine show the stage in them (not on Low: it is a second drawing of everything).
    if (core.preset.name !== 'low' && !this.phone && this.arena.floor && (this.arena.floor.userData.shine as number) > 0.1) this.mirror = new FloorMirror(core, this.arena.u, [this.arena.floor]);
    core.finish = look.finish;
    // Two fighters and one room: a phone can draw that sharply (the Low preset alone would give a third of an iPhone's pixels each way).
    core.phoneSharpness = core.preset.name === 'low' ? 1.5 : 2;
    core.renderer.toneMappingExposure = look.exposure;
    core.setView(scene, this.camera);
    if (import.meta.env.DEV) {
      (window as unknown as { __stage?: unknown }).__stage = { mood: this.mood, arena: this.arena, view: this };
      void import('./perf'); // __duelPerf()
    }
  }

  /** A point on a hero's body, from the model if it can tell, else a fair guess. */
  private anchor = (who: number, name: AnchorName, out: THREE.Vector3): THREE.Vector3 => {
    const m = this.models[who] as FighterModel & Partial<HasAnchors>;
    if (typeof m.anchor === 'function') {
      m.anchor(name, out);
      if (Number.isFinite(out.x + out.y + out.z)) return out;
    }
    const g = GUESS[name];
    return out.set(this.pos[who * 2] + g[0] * this.facing[who], Math.max(0, this.pos[who * 2 + 1]) + g[1], 0.05);
  };

  /** Where a hero carries something: told by the model if it can tell, else between the hands. */
  private carry = (who: number, out: THREE.Vector3): boolean => {
    const m = this.models[who] as FighterModel & { carryPoint?: (out: THREE.Vector3) => unknown };
    if (typeof m.carryPoint === 'function') { m.carryPoint(out); if (Number.isFinite(out.x + out.y + out.z)) return true; }
    this.anchor(who, 'handL', out); this.anchor(who, 'handR', this.v3); out.add(this.v3).multiplyScalar(0.5);
    return Number.isFinite(out.x + out.y + out.z);
  };

  // ---------------------------------------------------------------- frame

  update(state: DuelState, events: DuelEvent[], dt: number) {
    dt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    const fs = state.fighters;

    // Into the replay, from one clip to the next, and back to the match: every one is a cut.
    const clip = this.shot ? this.shot.clip : -1;
    if (clip !== this.clip) { this.clip = clip; this.reset(state); this.settled = 1; if (this.shot) this.startFilm(state, this.shot); else { this.wide = 0; this.blown = this.cutTo = true; } } // (the last blow has been struck: not again)
    if (this.hang > 0) { if (this.slowT <= 0) this.slowly(this.hang, 0.4); this.hang = 0; }

    // A new match on the same view (rematch), a reload, or a big jump: start clean.
    if (state.tick < this.lastTick || state.tick > this.lastTick + 30 || this.lastTick < 0) this.reset(state);
    if (state.tick !== this.lastTick) {
      for (let i = 0; i < 2; i++) {
        const nx = fs[i].x, ny = fs[i].y;
        // Teleports (Shortcut) snap instead of sliding across.
        const far = Math.abs(nx - this.cur[i * 2]) > 1.6;
        this.prev[i * 2] = far ? nx : this.pos[i * 2];
        this.prev[i * 2 + 1] = far ? ny : this.pos[i * 2 + 1];
        this.cur[i * 2] = nx; this.cur[i * 2 + 1] = ny;
      }
      this.alpha = 0;
      this.lastTick = state.tick;
    }
    this.alpha = Math.min(1, this.alpha + dt * 60 * this.pace);
    for (let i = 0; i < 4; i++) this.pos[i] = this.prev[i] + (this.cur[i] - this.prev[i]) * this.alpha;

    // The hit that ends the round plays out slowly: almost still at first, then easing back.
    // (offline and in a replay the clock of the match itself is slow, which is enough; with reduced motion nothing is)
    const hung = state.hitstop > 0, slow = !this.shared || this.shot || this.core.reducedMotion || this.blowT > 9 ? 1 : hung ? FROZEN : blowPace(this.blowT, this.beat);
    if (!hung && !this.still) this.blowT += dt;
    // A parry or a broken guard hangs in the air for a blink.
    this.slowT = Math.max(0, this.slowT - dt);
    const vdt = dt * (this.shot ? this.pace : Math.min(this.pace, slow * (this.slowT > 0 ? this.slowK : 1)));
    this.time += vdt;
    const frozen = state.hitstop > 0;
    for (let i = 0; i < 2; i++) {
      this.models[i].small = fs[i].wins < this.need;
      this.facing[i] = fs[i].facing;
      this.updateFighter(i, fs[i], fs[1 - i], vdt, frozen);
    }

    const f = this.frame, u = this.arena.u;
    f.dt = vdt; f.time = this.time; f.camX = this.camX; f.camD = this.view / 2 / TAN; f.view = this.view; f.midY = this.midY; f.aspect = this.camera.aspect; f.settled = this.settled; f.dim = u.uDim.value;
    this.fx.begin(vdt, state);
    this.watchThrow(state); this.watchFinale(state, dt);
    for (const e of events) { this.mood.event(e, state); this.onEvent(e, state); }
    this.bleedOut(frozen ? 0 : vdt); this.offHands(frozen ? 0 : vdt);
    this.blood?.update(frozen ? 0 : vdt);
    if (this.blood) for (let i = 0; i < 2; i++) this.models[i].damage?.update(frozen ? 0 : vdt, fs[i].health / Math.max(1, fs[i].maxHealth));
    this.watchClash(state, vdt);
    this.props.update(state, vdt, frozen);
    this.impactFrame(dt);
    this.mood.update(state, dt);
    this.fx.projectiles(state.projectiles, state, frozen ? 0 : vdt);
    for (let i = 0; i < 2; i++) { this.ambience(i, fs[i], vdt); this.ghosts[i].update(vdt); }
    this.arena.update(f);
    // Thunder, footfalls, trains: the ground moves a little. It never adds up with the blows.
    if (this.arena.rumble > 0) { this.rumble = Math.max(this.rumble, this.arena.rumble); this.arena.rumble = 0; }
    this.gain += (this.arena.gain - this.gain) * Math.min(1, dt * 14);
    if (this.shot) this.film(this.shot, dt); else this.updateCamera(state, dt);
    this.lens(state, dt);
    this.cables.update(state, this.heroX, frozen ? 0 : vdt, this.time);
    for (const c of this.chains) c.update(state);
    this.forces.update(vdt); this.fx.finaleLight(this.heroX);
    this.fx.end(vdt, this.camX);
    this.lights();
    this.place();
    this.air();
    this.mirror?.render(this.scene, this.camera, this.shadows && this.key.shadow.needsUpdate);
  }

  /** Where the stage's lamp is in the picture, for the light that scatters from it. */
  private air() {
    const s = this.arena.look.shaft, f = this.arena.look.finish.shafts;
    if (!s || !f) return;
    const p = this.v3.set(s.p[0], s.p[1], s.p[2]).project(this.camera), ahead = p.z < 1 ? 1 : 0;
    f.x = p.x * 0.5 + 0.5; f.y = p.y * 0.5 + 0.5;
    // (weaker while the stage is dimmed for a Crown Art or its lamps fail, gone behind the camera)
    f.k = s.k * ahead * this.frame.dim * Math.min(1, this.arena.key) * (this.core.preset.name === 'low' ? 0 : 1);
  }

  /** The scene in two halves, for the lens: the stage and the bodies, then everything without a depth of its own (blows, light, powers, blood). */
  private part = (which: 'set' | 'front' | 'all') => {
    const hid = this.hid, hide = (o: THREE.Object3D) => { if (o.visible) { o.visible = false; hid.push(o); } };
    for (const o of hid) o.visible = true;
    hid.length = 0;
    if (which === 'all') return;
    for (const o of this.scene.children) if (!(o as THREE.Light).isLight && !this.models.some((m) => m.world === o) && this.solid.has(o) === (which === 'front')) hide(o);
    // (what a hero's powers draw in the world hangs beside the cape)
    for (const m of this.models) for (const o of m.world.children) { const mat = (o as THREE.Mesh).material; if ((!Array.isArray(mat) && !!mat && mat.transparent && !mat.depthWrite) === (which === 'set')) hide(o); }
  };

  /**
   * How far the lens is open, and what it is focused on. Wide open for the round's
   * first moments, the finisher, the replay and the winner; shut (and free of cost)
   * while they fight. It never jumps, and follows no blow.
   */
  private lens(state: DuelState, dt: number) {
    const d = this.dof, p = state.phase, calm = this.core.reducedMotion;
    if (this.phone) { d.k = 0; return; }
    let to = 0, rate = 3;
    if (this.shot) to = 0.8;
    // From the place to the two of them, as the camera comes down.
    else if (p === 'intro') to = this.opening ? smooth((state.phaseTicks - PLACE * 0.8) / 34) : state.phaseTicks < 90 ? 1 : 0;
    else if (this.finWho >= 0) { to = 1; rate = 5; }
    else if (this.wide > 0) to = 0.45;
    else if (p === 'finale') to = 0.85;
    else if (p === 'ko' || this.koT > 0) to = 0.7;
    else if (p === 'roundEnd' || p === 'matchEnd') { to = 1; rate = 2; }
    else if (this.crownT > 0 && !calm) { to = 0.7; rate = 6; }
    d.k += (to - d.k) * (1 - Math.exp(-(calm ? Math.min(2, rate) : rate) * dt));
    if (to === 0 && d.k < 0.03 || this.core.preset.name === 'low') d.k = 0;
    // In focus: from the camera to the farther of the two, and as deep as a body with its arms and cape goes.
    const cam = this.camera, ahead = cam.getWorldDirection(this.v1); let far = 0;
    for (let i = 0; i < 2; i++) far = Math.max(far, this.v2.set(this.heroX[i], this.heroY[i] + 1, 0).sub(cam.position).dot(ahead));
    d.focus = Math.max(1.5, far + 0.95);
  }

  /** Bring the world matrices of everything that moves up to date. The heroes (hundreds of bones) and the camera have done their own. */
  private place() {
    const a = this.arena.group;
    for (const o of this.scene.children) if (o !== a && o !== this.camera && o !== this.models[0].root && o !== this.models[1].root) o.updateMatrixWorld();
  }

  private moveOf(i: number, f: FighterState): MoveDef | undefined {
    if (f.state !== 'attack' || !f.move) return undefined;
    const table = (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[moveKey(this.models[i].info)];
    return table?.[f.move];
  }

  private updateFighter(i: number, f: FighterState, rival: FighterState, dt: number, frozen: boolean) {
    const m = this.models[i], def = this.moveOf(i, f);
    let x = this.pos[i * 2];
    const y = Math.max(0, this.pos[i * 2 + 1]);
    if (frozen && (f.state === 'hit' || f.state === 'launched' || f.state === 'block' || f.state === 'crouchBlock' || f.state === 'wallBounce')) x += Math.sin(this.time * 95) * 0.03;
    // Holds, throws and reactions need to know where the other body is.
    const m2 = m as FighterModel & Partial<KnowsRival>;
    if (typeof m2.setRival === 'function') m2.setRival(rival, this.pos[(1 - i) * 2], Math.max(0, this.pos[(1 - i) * 2 + 1]), this.moveOf(1 - i, rival));
    m.update(f, def, x, y, i === 0 ? 0.03 : -0.03, dt, this.time + i * 1.7, frozen);
    this.heroX[i] = x; this.heroY[i] = y;

    // Every strike leaves an arc while it is live: a thin one for quick hits, a broad one for heavy ones, along the weapon if there is one.
    const a = m.anim, heavy = !!f.move && HEAVY_SLOTS.has(f.move), w = m.info.costume.weapon, armed = w === 'spear' || w === 'knives' || w === 'hammer';
    const strike = f.state === 'attack' && a.limb !== Limb.None && !(f.move && THROWS.has(f.move));
    const on = strike ? a.swing * (heavy ? 1 : armed ? 0.6 : 0.5) : 0, wide = heavy ? 0.85 : armed ? 0.6 : 0.4;
    // While the blow hangs in hitstop its arc hangs too.
    if (!frozen) {
      if (def?.anim === 'butt') { this.anchor(i, 'handR', this.v1); this.anchor(i, 'weaponButt', this.v2); this.trails[i].push(this.v1, this.v2, on * 0.7, 0.4); }
      else if (armed && (a.limb === Limb.HandR || a.limb === Limb.HandL) && typeof (m as Partial<HasAnchors>).anchor === 'function') { this.anchor(i, w === 'hammer' && def?.anim === 'summon' ? 'weaponButt' : 'handR', this.v1); this.anchor(i, 'weaponTip', this.v2); this.trails[i].push(this.v1, this.v2, on * (def?.anim === 'polevault' ? 0.22 : w === 'hammer' ? 0.5 : 0.7), heavy ? (w === 'hammer' ? 0.34 : 0.5) : 0.35); }
      else if (m.limbPoints(a.limb === Limb.None ? Limb.HandR : a.limb, this.v1, this.v2)) this.trails[i].push(this.v1, this.v2, on, wide);
    }

    // The floor needs to know where bodies and feet are, for shadows and mirror images.
    const u = this.arena.u, tall = f.state === 'down' ? 0.5 : f.state === 'crouch' || f.state === 'crouchBlock' ? 1.3 : 1.9 * m.info.costume.height;
    u.uHero.value[i].set(x, y, tall, m.root.visible ? 1 : 0);
    this.anchor(i, 'footL', this.v1); this.anchor(i, 'footR', this.v2);
    u.uFeet.value[i].set(this.v1.x, this.v1.z, this.v2.x, this.v2.z);
  }

  private ambience(i: number, f: FighterState, dt: number) {
    if (dt <= 0) return;
    if (f.state === 'attack' && f.move === 'crownArt') this.fx.holdCrown();
    if (f.state === 'hover' || (f.state === 'attack' && this.models[i].info.flies && f.y > 0.6)) this.fx.hover(i, dt);
    if (f.state === 'dash' || (f.state === 'attack' && Math.abs(f.vx) > 6)) this.fx.rush(i, f.vx, dt);
    if (this.models[i].id === 'thunderhead') this.charge(i, f, dt);
    if (f.state === 'stagger') this.fx.dizzy(i, f.stateTicks / 60, dt);
  }

  /** What crackles on the vane, by what he is doing with it; and the bolts that come and go with him before and after a round. */
  private charge(i: number, f: FighterState, dt: number) {
    const t = f.stateTicks, was = this.lastT[i]; this.lastT[i] = t;
    if (f.state === 'intro') {
      if (was < STRUCK && t >= STRUCK && t < STRUCK + 20) { this.fx.strike(this.pos[i * 2] + f.facing * 0.1, i, 0.9); this.models[i].flare(2); this.shake(0.5); this.arena.shake(f.x, 0.9, this.frame); }
      if (t < STRUCK + 2) return;
    }
    if (f.state === 'win' && !this.models[i].small && was < RUNG && t >= RUNG && t < RUNG + 20) { this.fx.hail(i, 1.2); this.fx.dustPuff(f.x + f.facing * 0.4, 8, 1.1); this.shake(0.35); }
    const swing = f.state === 'attack' && !(f.move && THROWS.has(f.move)) ? this.models[i].anim.swing : 0;
    const big = f.state === 'attack' && !!f.move && (BIG_SLOTS.has(f.move) || f.move === 'light3');
    this.fx.vane(i, Math.min(1, big ? 0.6 + 0.4 * swing : f.state === 'win' && t < RUNG + 30 ? 0.75 : 0.1 + 0.55 * swing), dt);
  }
  private lastT = [0, 0];

  /** What a blow lands on: armour plate, stone, or cloth and leather. */
  private struck(who: number) { const c = this.models[who].info.costume; return c.armor === 'heavy' ? HIT.steel : c.weapon === 'stonefists' ? HIT.stone : 0; }
  private shake(k: number) { this.trauma = Math.min(1, this.trauma + k); }
  /** Punch the picture in for a few frames, where a blow has no point of contact to go to (`impact`). The stronger of the two counts. */
  private punchIn(k: number) { if (!this.core.reducedMotion) this.snap = Math.max(this.snap, k); }
  /** Knock the camera along a blow; it swings straight back. Metres. */
  private knock(x: number, y: number) { if (!this.core.reducedMotion) { this.kickX = x; this.kickY = y; } }
  /**
   * Go in on a blow: a few percent towards the point of impact, leaning along it,
   * and gone again in a third of a second. `k` 0…1. Every push costs some of what is left, and
   * that comes back slowly, so a long combo gets one or two and then a calm picture.
   */
  private impact(x: number, y: number, k: number, dir: number) {
    if (this.core.reducedMotion || this.shot || this.koT > 0 || this.crownT > 0 || this.finWho >= 0 || this.thr >= 0) return;
    k = Math.min(k, this.hitLeft);
    if (k < 0.2 || k <= this.hitK * this.hitShape() + 0.1) return;
    this.hitLeft -= k * 0.6;
    this.hitX = x; this.hitY = Math.max(0.5, Math.min(2.4, y)); this.hitK = k; this.hitT = 0; this.hitDir = dir || 1;
  }
  /** In within three frames, a breath, and back in a quarter of a second. */
  private hitShape() { const t = this.hitT; if (t < 0.05) return Math.sin(t / 0.05 * Math.PI / 2); const u = Math.min(1, Math.max(0, t - 0.08) / 0.27); return 1 - u * u * (3 - 2 * u); }
  private slowly(seconds: number, k: number) { this.slowT = seconds; this.slowK = k; }

  /** The lamps dip for a moment, if the last time was long enough ago. */
  private panel() {
    if (this.core.reducedMotion || this.panelWait > 0 || this.koT > 0 || this.crownT > 0 || this.mood.crown > 0.3) return;
    this.panelT = PANEL; this.panelWait = PANEL_GAP;
  }
  private impactFrame(dt: number) {
    this.panelWait = Math.max(0, this.panelWait - dt);
    this.panelOn = this.panelT > 0 ? 1 : 0;
    this.fx.dip = this.panelOn;
    this.panelT = Math.max(0, this.panelT - dt);
  }

  /** A rival let fly by a throw comes down hard. */
  private thrownDown(x: number, by: number, state: DuelState) {
    if (state.tick - this.tossed > 70) return false;
    this.tossed = -99; this.landed = state.tick;
    this.fx.throwLand(x, this.power[by], 0.9); this.shake(0.65); this.knock(0, -0.14); this.arena.shake(x, 0.8, this.frame);
    return true;
  }

  /**
   * Follow a throw from the grip to the moment the rival is let go or hits the
   * floor, from the state alone, so it looks the same online.
   */
  private watchThrow(state: DuelState) {
    const fs = state.fighters;
    if (this.thr < 0) for (let i = 0; i < 2; i++) {
      const f = fs[i];
      if (f.state !== 'attack' || !f.move || !THROWS.has(f.move) || fs[1 - i].state !== 'thrown' || state.tick - this.thrTick < 0) continue;
      const def = this.moveOf(i, f);
      this.thr = i; this.thrDone = false; this.thrAt = def?.releaseTick ?? (def ? def.startup + def.active + 14 : 20);
      // Behind him or in front: the camera swings to the side the rival comes down on.
      this.orbit = (def?.throwStyle === 'suplex' || f.move === 'backThrow' ? -1 : 1) * f.facing;
      this.anchor(i, f.facing > 0 ? 'handR' : 'handL', this.v1);
      this.fx.grab(this.v1.x, this.v1.y, this.v1.z, this.power[i]); this.shake(0.2);
    }
    if (this.thr < 0) return;
    const f = fs[this.thr], v = fs[1 - this.thr], still = f.state === 'attack' && !!f.move && THROWS.has(f.move);
    if (!this.thrDone) {
      const out = v.state !== 'thrown';
      if (still && (f.stateTicks >= this.thrAt || out)) {
        this.thrDone = true;
        const def = this.moveOf(this.thr, f), style = def?.throwStyle, who = this.thr, c = this.power[who];
        if (v.state === 'launched' || v.state === 'down' || v.state === 'thrown' || v.state === 'ko' || v.state === 'hit') {
          this.anchor(1 - who, 'chest', this.v1);
          const away = Math.sign(v.vx) || Math.sign(this.v1.x - this.pos[who * 2]) || f.facing;
          if (style !== 'slam' && style !== 'suplex') {
            this.fx.throwAway(this.v1.x, Math.max(0.5, this.v1.y), away, c); this.shake(0.5); this.knock(away * 0.16, 0.04); this.punchIn(0.05); this.tossed = state.tick;
          } else {
            this.fx.throwLand(this.v1.x, c, 1.15); this.shake(0.9); this.knock(0, -0.2); this.punchIn(0.07);
            this.arena.shake(this.v1.x, 1.1, this.frame); this.landed = state.tick;
          }
        } else this.thr = -1; // slipped out of it
      } else if (!still) this.thr = -1;
    }
    if (this.thr >= 0 && this.thrDone && (!still || f.stateTicks > this.thrAt + LINGER)) { this.thr = -1; this.thrTick = state.tick + 6; }
  }

  /** Two fighters locked together: pressure that grows until somebody gives way. */
  private watchClash(state: DuelState, dt: number) {
    const on = (state.clashTicks ?? 0) > 0 && state.fighters[0].state === 'clash';
    this.pushT += dt;
    if (!on) { this.lastPush = 0; return; }
    // Where their hands meet.
    let y = 0; for (let i = 0; i < 2; i++) { this.anchor(i, 'handL', this.v1); this.anchor(i, 'handR', this.v2); y += (this.v1.y + this.v2.y) / 4; }
    y = Math.max(1, Math.min(1.8, y));
    const x = (this.heroX[0] + this.heroX[1]) / 2, k = Math.max(0, Math.min(1, 1 - state.clashTicks / PROP_TIMES.clash)), side = this.heroX[0] <= this.heroX[1] ? 1 : -1, by = state.clash - this.lastPush;
    this.forces.hold(x, y, state.clash * side, k, dt); this.fx.clashHold(x, y, state.clash * side, k, dt);
    this.shake(dt * (0.9 + 1.6 * k));
    // Every shove that moves the balance shows, but no more than eight a second.
    if (Math.abs(by) > 0.035 && this.pushT > 0.12) { const who = by > 0 ? 0 : 1, dir = who === 0 ? side : -side; this.pushT = 0; this.lastPush = state.clash; this.forces.shove(); this.fx.clashShove(x, y, dir, who); this.knock(dir * 0.06, 0); }
  }

  /** The finale: the stage falls silent, then the finisher's blows and its cuts, from the state alone. */
  private watchFinale(state: DuelState, dt: number) {
    const on = state.phase === 'finale', w = state.fighters[0].state === 'dazed' ? 1 : state.fighters[1].state === 'dazed' ? 0 : -1;
    if (on) this.finaleT += dt; else if (state.phase === 'fight' || state.phase === 'intro') { this.finaleT = 0; this.blown = false; }
    // Follow the finisher from the moment it starts.
    for (let i = 0; i < 2; i++) {
      const f = state.fighters[i]; if (f.state !== 'attack' || f.move !== 'finisher' || this.finWho >= 0 || this.blown) continue;
      const def = this.moveOf(i, f), hits = def?.hitTicks?.length ? def.hitTicks : [def ? def.startup : 30], n = hits.length;
      this.finWho = i; this.finShot = -1; this.finAge = 0; this.finSide = f.facing; this.hitsSeen = 0; this.lastHit = hits[n - 1];
      this.finKey = finaleKey(this.models[i].info); this.finPlan = finalePlan(this.finKey);
    }
    if (this.finWho >= 0 && !this.blown) {
      const who = this.finWho, f = state.fighters[who], v = state.fighters[1 - who], still = f.state === 'attack' && f.move === 'finisher', def = this.moveOf(who, f), hits = def?.hitTicks;
      const dir = Math.sign(v.x - f.x) || f.facing;
      // (a blow is felt on the tick the match freezes on it, where the limb that threw it is drawn)
      while (still && hits && this.hitsSeen < hits.length - 1 && f.stateTicks > hits[this.hitsSeen]) {
        const b = this.finPlan!.beats[this.hitsSeen++], k = b.k, x = this.struckAt(who).x, y = this.v1.y;
        this.fx.finisherHit(x, y, dir, who, k, b.fx); this.wound(1 - who, this.v2.set(x, y, 0.3), { cut: !!b.cut, heavy: k > 0.6, k: 0.8 + 0.5 * k }, dir, 0.7 + 0.8 * k);
        this.models[who].flare(0.5 + k * 0.6); this.shake(0.25 + 0.35 * k); this.punchIn(0.03 + 0.04 * k); this.knock(dir * (0.05 + 0.1 * k), 0.02); this.arena.shake(x, 0.35 + 0.4 * k, this.frame);
      }
      if ((still && f.stateTicks > this.lastHit) || !still || state.phase === 'ko') { const x = this.struckAt(who).x, y = this.v1.y; this.lastBlow(x, y, dir, who); }
    }
    if (this.finKey) for (let i = 0; i < 2; i++) { const f = state.fighters[i]; if (f.state === 'attack' && f.move === 'finisher') { this.anchor(1 - i, 'chest', this.v1); this.fx.finaleAir(i, this.finKey, f.stateTicks, this.moveOf(i, f)?.hitTicks ?? [30, 90], this.v1.x, this.v1.y, state, state.hitstop > 0 ? 0 : dt); } }
    if (on && w >= 0 && this.finWho < 0) this.koWho = 1 - w;
    const to = on && !this.blown ? 1 : 0; this.fx.hush += (to - this.fx.hush) * (1 - Math.exp(-(to ? 4 : 9) * dt)); if (this.fx.hush < 0.005 && !to) this.fx.hush = 0;
    this.mood.hush = this.fx.hush;
    this.wide = Math.max(0, this.wide - dt);
  }

  /** Where a blow of the sequence meets the rival (into v1): at the limb that threw it if it is on them, else in the chest. */
  private struckAt(who: number) {
    const m = this.models[who], limb = m.anim.limb, to = this.v1; this.anchor(1 - who, 'chest', to);
    if (limb !== Limb.None && m.limbPoints(limb, this.v3, this.v2) && Math.abs(this.v2.x - to.x) < 0.55 && Math.abs(this.v2.y - to.y) < 0.9) { to.x += (this.v2.x - to.x) * 0.6; to.y = this.v2.y; }
    to.y = Math.max(0.45, to.y);
    return to;
  }

  /** The mark a blow leaves on body and costume (damage.ts). A replay shows those of the match again and adds none to them. */
  private wound(who: number, at: THREE.Vector3, blow: Blow, dir = 0, gush = 1) {
    if (!this.blood) return;
    const model = this.models[who];
    const hit = model.damage?.hit(model.meshes, at, blow, this.lastTick, !this.shot);
    if (dir) this.blood.hit(hit, at, dir, blow.cut, blow.heavy, gush);
  }

  /** The last clean blow: whom it struck, whether it was a cut or a heavy one, how high and which way. */
  private struckLast: { who: number; hard: boolean; y: number; dir: number; tick: number } | null = null;
  private limbP = new THREE.Vector3();
  /**
   * A round that ends on a hard blow costs them a part: a hand, a forearm, an arm at the shoulder or a leg below the knee,
   * by where the blow landed. The head and the body are kept for the finisher, and so is the last round of a match:
   * whoever wins it may still want one. They are whole again when the next round starts.
   */
  private maim(loser: number, state: DuelState) {
    const b = this.struckLast;
    if (!this.blood || this.shot || !b || b.who !== loser || !b.hard || state.tick - b.tick > 45) return;
    if (state.fighters[1 - loser].wins + 1 >= this.need) return;
    // (a hand that went earlier in the round is gone already: the other side, then)
    const tall = this.models[loser].info.costume.height, c = this.anchor(loser, 'chest', this.limbP), r = Math.random(), s = this.models[loser].lostHand ? 'R' : Math.random() < 0.5 ? 'L' : 'R';
    const fits: Cut[] = b.y < 0.72 * tall ? [`leg${s}`] : b.y > c.y + 0.1 * tall ? [`shoulder${s}`] : r < 0.45 ? [`hand${s}`] : r < 0.8 ? [`arm${s}`] : [`shoulder${s}`];
    this.dismember(loser, 1 - loser, b.y, b.dir, fits);
  }
  /** How long each side's wrist still drips where a hand was lost in the middle of a round (s). */
  private drip = [0, 0];
  /**
   * Once a round, somebody nearly beaten can lose the hand they hold nothing in to a hard blow. They fight on with
   * all they could do before: it is only for the look of it, and tells at a glance who is nearly done.
   */
  private offHand(who: number, hard: boolean, dir: number, state: DuelState) {
    const f = state.fighters[who], m = this.models[who], blood = this.blood;
    if (!blood || this.shot || !hard || f.health <= 0 || f.health > f.maxHealth * 0.25 || state.phase !== 'fight') return;
    if (typeof m.severHand !== 'function' || !m.severHand(dir)) return;
    const lost = m.lostHand!;
    this.wound(who, lost.stump(this.v2), { cut: true, heavy: true, k: 1.6 });
    lost.stump(this.v2); blood.spurt(this.v2, dir * 1.6, 2.6, 0.3, 16, 1.8);
    this.drip[who] = 6;
  }
  /** The lost hand flies, lands and lies there; the wrist it left drips for a while. */
  private offHands(dt: number) {
    const blood = this.blood;
    for (let i = 0; i < 2; i++) {
      const lost = this.models[i].lostHand;
      if (!lost) { this.drip[i] = 0; continue; }
      const was = lost.landed; lost.update(dt);
      if (!blood || dt <= 0) continue;
      if (lost.landed && !was) { lost.end(this.v3); blood.pool(this.v3.x, this.v3.z, 0.2); }
      if (this.drip[i] > 0) { const before = this.drip[i]; this.drip[i] -= dt; if (Math.floor(before * 7) !== Math.floor(this.drip[i] * 7)) { lost.stump(this.v3); blood.spurt(this.v3, 0, 0.5 + 1.2 * Math.max(0, this.drip[i] - 4), 0.15, 1, 0.9); } }
    }
  }
  /** Seconds the stump still pumps, and whose it is (-1: nobody's). */
  private bleed = 0; private cutWho = -1;
  /**
   * What the last blow takes off the loser: an edge high up takes the head, across the middle it takes
   * everything above the waist, otherwise a forearm; a blunt blow takes the head or a forearm. With blood only.
   */
  private dismember(loser: number, winner: number, y: number, dir: number, fits?: readonly Cut[]) {
    const blood = this.blood, m = this.models[loser], by = this.models[winner];
    if (!blood || this.cutWho >= 0) return;
    const w = by.info.costume.weapon, edge = w === 'knives' || w === 'spear' || by.info.variant === 'raze', tall = m.info.costume.height, r = Math.random();
    const arm = Math.random() < 0.5 ? 'armL' : 'armR';
    // (a finishing sequence knows what its last blow is for)
    const cut: Cut = fits?.length ? fits[Math.floor(r * fits.length)] : edge ? (y > 1.4 * tall || r < 0.3 ? 'head' : r < 0.72 ? 'half' : arm) : r < 0.55 ? 'head' : arm;
    if (!m.sever(cut, dir)) return;
    const lost = m.lost!; this.wound(loser, lost.stump(this.v2), { cut: true, heavy: true, k: 2 }); // (both ends are soaked)
    this.cutWho = loser; this.bleed = cut === 'half' ? 3.4 : 2.6;
  }
  /** The stump pumps in beats and the piece trails blood; where it lands, and under what is left, pools form. */
  private bleedOut(dt: number) {
    const m = this.cutWho >= 0 ? this.models[this.cutWho] : null, lost = m?.lost, blood = this.blood;
    if (!lost || !blood) return;
    lost.update(dt);
    if (lost.landed) { lost.end(this.v3); blood.pool(this.v3.x, this.v3.z, lost.cut === 'half' ? 0.6 : 0.3); blood.spurt(this.v3, 0, 1.2, 0, 14, 2.4); }
    if (this.bleed <= 0 || dt <= 0) return;
    const before = this.bleed; this.bleed -= dt;
    // A heartbeat: strong, then nearly nothing, weaker each time.
    const beat = Math.pow(Math.max(0, Math.sin(this.bleed * 9)), 3) * Math.min(1, this.bleed / 1.6);
    lost.stump(this.v3);
    const up = lost.cut === 'half' ? 1.6 : 3.4;
    blood.spurt(this.v3, 0, up * (0.5 + beat), 0.2, Math.round(1 + beat * 5), 1.3);
    if (!lost.rest) { lost.end(this.v3); blood.spurt(this.v3, 0, 0.6, 0, 1, 1); }
    if (before > 1.2 && this.bleed <= 1.2) { lost.stump(this.v3); blood.pool(this.v3.x, 0.15, lost.cut === 'half' ? 0.75 : 0.45); }
  }
  /** Everybody whole again. */
  private mendAll() { for (const m of this.models) m.mend(); this.cutWho = -1; this.bleed = 0; }

  /** The last blow of the match: the biggest thing that happens in this game. */
  private lastBlow(x: number, y: number, dir: number, who: number) {
    if (this.blown) return;
    this.blown = true; this.wide = this.core.reducedMotion ? 2.2 : 2.4; this.finWho = -1; this.metTick = this.lastTick; this.metX = x; this.metY = y; this.fx.hush *= 0.4;
    this.wound(1 - who, this.v2.set(x, y, 0.3), { cut: true, heavy: true, k: 1.6 }, dir, 3);
    this.dismember(1 - who, who, y, dir, this.finPlan?.cuts);
    this.fx.lastBlow(x, y, dir, who); this.fx.finaleBurst(this.finPlan?.beats[this.finPlan.beats.length - 1].fx, x, y, dir, who, 1); this.models[who].flare(2); this.shake(1); this.knock(dir * 0.34, 0.08); if (!this.core.reducedMotion) this.slowly(0.45, 0.3);
    this.arena.shake(x, 1.8, this.frame); this.arena.cue('crown', x, this.frame); this.arena.cue('ko', x, this.frame); this.mood.erupt(who, x);
    this.panelWait = PANEL_GAP;
    this.koT = KO_TIME + 0.7; this.koWho = 1 - who;
    // (the camera holds the blow while the match hangs on it, then goes out to the whole stage: `finaleCamera`)
  }

  /** The blow that ends a round, or (its heavier sort) the match: time and the camera hang on the place where it landed. */
  private ending(loser: 0 | 1, state: DuelState) {
    if (this.shot || this.blowAge < 0.1) return;
    const f = state.fighters[loser], met = Math.abs(state.tick - this.metTick) < 3, last = state.roundWinner === 1 - loser && state.fighters[1 - loser].wins + 1 >= this.need;
    this.blowT = this.blowAge = 0; this.beat = last ? LAST_BLOW : ROUND_BLOW;
    this.blowX = met ? this.metX : f.x; this.blowY = Math.max(0.6, Math.min(2.2, met ? this.metY : f.y + 1.2));
  }
  /**
   * The push-in on that blow: in within a sixth of a second, held for as long as
   * time is slow, and let go again. 0…1; it only ever goes a part of the way, so
   * the lens stays metres in front of the two of them (`updateCamera`).
   */
  private pushIn(dt: number) {
    const t = this.blowAge += this.still ? 0 : dt, hold = this.beat === LAST_BLOW ? 0.85 : 0.45;
    return this.core.reducedMotion || t > hold + 0.75 ? 0 : smooth(t / 0.17) * (1 - smooth((t - hold) / 0.75));
  }

  /**
   * The camera of a finishing sequence: from shot to shot as the plan says, each
   * one framed on the bodies as they are drawn. False when there is none on, and
   * the fight's own camera takes it from wherever this one stood.
   */
  private finaleCamera(state: DuelState, aspect: number, dt: number): boolean {
    const p = this.finPlan;
    let t = -1;
    if (p) for (const f of state.fighters) if (f.state === 'attack' && f.move === 'finisher') t = f.stateTicks;
    if (!p || t < 0 || (this.blown && this.wide < 1.5)) { this.finRoll *= Math.exp(-6 * dt); if (Math.abs(this.finRoll) < 1e-3) this.finRoll = 0; return false; }
    const calm = this.core.reducedMotion, n = shotAt(p, t), s: Shot = p.shots[n], fresh = n !== this.finShot && n > 0;
    if (n !== this.finShot) { this.finShot = n; this.finAge = 0; } else this.finAge += dt;
    const age = Math.min(1.4, this.finAge), b = this.bodies(), side = this.finSide, who = state.fighters[0].move === 'finisher' ? 0 : 1;
    let yaw = calm ? 0 : side * (s.yaw + (s.drift ?? 0) * age);
    this.anchor(who, 'chest', this.v1); this.anchor(1 - who, 'chest', this.v2);
    const low = Math.min(this.v1.y, this.v2.y), top = b.y1 + 0.34, tight = !!s.tight && !calm;
    let H = Math.max(1.4, (calm ? Math.max(3, s.h) : s.h) - (calm ? 0 : (s.push ?? 0) * age)), cx = tight ? this.v1.x + (this.v2.x - this.v1.x) * (s.on ?? 0.5) : (b.x0 + b.x1) / 2;
    // By the wall it cannot go round as far: there is something standing behind it.
    const far = Math.max(H, tight ? 0 : (b.x1 - b.x0) * 0.75) / 2 / TAN, most = Math.asin(Math.max(0, Math.min(1, (STAGE_HALF - 0.4 - Math.sign(yaw) * cx) / far)));
    yaw = Math.max(-most, Math.min(most, yaw));
    // On a narrow screen a close shot is a little less close; the others hold both bodies, and their heads.
    const edge = STAGE_HALF + 1.7, sin = Math.sin(yaw), cos = Math.cos(yaw), keep = () => { const half = H * aspect / 2; if (half < edge) cx = Math.max(-edge + half, Math.min(edge - half, cx)); };
    let near = 1; // (seen from the side of one of them, that one is closer to the lens, and larger)
    if (tight) { H = Math.max(H, 1.5 / aspect); keep(); } else {
      H = Math.max(H, top - low + 0.75); keep();
      const mid = cx;
      for (const x of [b.x0, b.x1]) H = Math.max(H, 2 * (Math.abs(x - mid) * cos + 0.22 + 0.3 * Math.abs(sin)) / aspect + 2 * TAN * Math.max(0, (x - mid) * sin));
      near = 1 - Math.max(0, (b.x0 - mid) * sin, (b.x1 - mid) * sin) * 0.7 * 2 * TAN / H; H = Math.max(H, (top - low + 0.75) / near);
    }
    const y = s.y ?? (tight ? this.v1.y + (this.v2.y - this.v1.y) * (s.on ?? 0.5) + 0.1 : Math.max(H * 0.5 - 0.22, top - H * 0.5 * near));
    // (with reduced motion it only cuts when it would otherwise have far to go)
    const cut = fresh && (calm ? Math.abs(cx - this.camX) + Math.abs(H - this.view) + Math.abs(y - this.midY) > 0.6 : !s.soft);
    const roll = calm ? 0 : side * (s.roll ?? 0), eye = calm ? 0.9 : s.eye, k = cut ? 1 : 1 - Math.exp(-(calm ? 6 : 9) * dt), out = cut ? 1 : 1 - Math.exp(-(H > this.view * 1.03 ? 16 : calm ? 6 : 9) * dt); // (nobody leaves the picture)
    this.camX += (cx - this.camX) * k; this.view += (H - this.view) * out; this.midY += (y - this.midY) * out; this.eyeY += (eye - this.eyeY) * k; this.turn += (yaw - this.turn) * k; this.finRoll += (roll - this.finRoll) * k;
    return true;
  }

  /** The kind of a stage object, by its id. */
  private skinOf(state: DuelState, id: number) { const l = state.props; if (l) for (let i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return undefined; }

  /**
   * Where a blow meets the body, as both are drawn on this frame: the point of the one who is hit that is nearest to the
   * limb or the weapon that struck (or to the shot). Never in the air between them. Into `v3`.
   */
  private contact(e: Extract<DuelEvent, { type: 'hit' }>, state: DuelState, dir: number): THREE.Vector3 {
    const by = state.fighters[e.by], him = this.models[1 - e.by], a = this.v1, b = this.v2, out = this.v3, slot = by.state === 'attack' ? by.move : null, def = this.moveOf(e.by, by);
    a.set(e.x, e.y, 0); b.copy(a);
    const own = !!slot && !THROWS.has(slot) && (!e.projectile || flung(this.models[e.by].id, by));
    if (own) {
      this.models[e.by].strikeLine(def, slot, a, b);
      // (a limb that is nowhere near is not what struck: a shot, or something thrown earlier)
      if (him.touch(a, b, dir, out) < 0.7) return out;
      a.set(e.x, e.y, 0); b.copy(a);
    }
    if (him.touch(a, b, dir, out) === Infinity) out.set(e.x, e.y, 0);
    return out;
  }

  private onEvent(e: DuelEvent, state: DuelState) {
    const fs = state.fighters, fx = this.fx, f = this.frame;
    switch (e.type) {
      case 'hit': {
        const by = fs[e.by], slot = e.projectile ? null : by.move;
        if (slot === 'finisher') break; // drawn by watchFinale
        const big = e.projectile ? e.heavy || e.damage >= 60 : !!slot && BIG_SLOTS.has(slot);
        this.c1.copy(this.power[e.by]).lerp(this.spark, e.projectile || big ? 0.35 : 0.8);
        // The blow drives away from whoever threw it, along the path of the strike.
        const dir = Math.sign(fs[1 - e.by].x - by.x) || by.facing, def = e.projectile ? undefined : this.moveOf(e.by, by), tilt = (def && TILT[def.anim]) || 0;
        // Straight through a guard: the 'guardBreak' that comes with it draws the picture.
        if (slot === 'forwardHeavy' && !e.blocked && fs[1 - e.by].state === 'stagger') break;
        // Everything starts from where it was struck.
        const at = this.contact(e, state, dir), ex = at.x, ey = at.y; this.metTick = state.tick; this.metX = ex; this.metY = ey;
        this.models[1 - e.by].struck(ey, (e.heavy ? 1 : 0.55) * (e.blocked ? 0.5 : 1));
        if (this.blood && !e.blocked && e.damage > 0) {
          const attacker = this.models[e.by], anim = def?.anim;
          const sharp = e.projectile ? attacker.info.costume.weapon === 'knives'
            : anim === 'stab' || anim === 'slash' || anim === 'vanish'
              || (attacker.id === 'zephyra' && anim === 'dive')
              || (attacker.info.variant === 'raze' && (attacker.anim.limb === Limb.HandL || attacker.anim.limb === Limb.HandR));
          const spray = sharp || !e.projectile || flung(attacker.id, by);
          const burn = e.projectile && !sharp && !attacker.info.variant && (attacker.id === 'helia' || attacker.id === 'ramjack' || attacker.id === 'foldwalker' || attacker.id === 'thunderhead');
          this.wound(1 - e.by, at, { cut: sharp, heavy: e.heavy, burn }, spray ? dir : 0, sharp || e.heavy ? 1 : 0.45);
          this.struckLast = { who: 1 - e.by, hard: sharp || e.heavy, y: ey, dir, tick: state.tick };
          this.offHand(1 - e.by, sharp || e.heavy, dir, state);
        }
        const ender = !e.blocked && !!slot && ENDERS.has(slot), counter = !e.blocked && !!e.counter, low = !e.projectile && (ey < 0.7 || def?.level === 'low');
        fx.hit(ex, ey, dir, tilt, (e.heavy ? HIT.heavy : 0) | (e.blocked ? HIT.blocked : 0) | (big && !e.blocked ? HIT.big : 0) | (ender ? HIT.ender : 0) | (counter ? HIT.counter : 0) | (low && !e.blocked ? HIT.low : 0) | this.struck(1 - e.by), this.c1);
        this.shake(e.blocked ? (e.heavy ? 0.2 : 0.08) : Math.min(0.7, (e.heavy ? 0.36 : 0.14) + (ender ? 0.12 : 0) + (counter ? 0.12 : 0) + e.damage / 500));
        if (!e.blocked && (e.projectile || slot === 'special1' || slot === 'special2' || slot === 'crownArt')) fx.mark(e.by, ex, ey, dir, e.heavy ? 1.1 : 0.8);
        // The storm vane lets go of its charge: the second bite of the third swing, and the end of the leap.
        if (!e.projectile && this.models[e.by].id === 'thunderhead' && ((slot === 'light3' && by.stateTicks >= (def?.hitTicks?.[1] ?? 99)) || slot === 'special2')) fx.shock(e.by, ex, ey, slot === 'special2' ? 1.3 : 1);
        const hard = e.heavy || ender || counter;
        if (hard) { const q = (e.blocked ? 0.05 : 0.09) + (ender ? 0.05 : 0); this.knock(Math.cos(tilt) * dir * q, Math.sin(tilt) * q); }
        if (!e.blocked) {
          if (hard) this.punchIn(0.035 + (ender ? 0.02 : 0) + (counter ? 0.025 : 0));
          if (e.heavy) { this.punch = Math.max(this.punch, Math.min(0.06, e.damage / 1500)); if (e.damage >= 70) { this.arena.shake(e.x, 0.6, f); this.arena.cue('blow', e.x, f); } }
          if (counter || (ender && (e.heavy || by.combo >= 3))) this.panel();
          if (counter) this.slowly(0.07, 0.35);
          const up = fs[1 - e.by].state === 'launched' && by.combo <= 2;
          if (hard || up || big) this.impact(ex, ey, (big ? 0.75 : e.heavy ? 0.5 : 0.3) + (ender ? 0.15 : 0) + (counter ? 0.3 : 0) + (up ? 0.2 : 0), dir);
        }
        break;
      }
      case 'parry': {
        // Told by the state if it can be: the one still standing square is the one who parried.
        const who = fs[e.by].state === 'stagger' && fs[1 - e.by].state !== 'stagger' ? 1 - e.by : e.by, at = Math.sign(fs[1 - who].x - fs[who].x) || fs[who].facing;
        fx.parry(e.x, e.y, at, this.power[who]); this.models[who].flare(0.8);
        this.shake(0.22); this.punchIn(0.075); this.knock(at * 0.17, 0.02); this.slowly(0.16, 0.22);
        this.lean = at * 0.3; this.impact(e.x, e.y, 0.8, at);
        break;
      }
      case 'guardBreak': {
        const dir = Math.sign(fs[e.who].x - fs[1 - e.who].x) || -fs[e.who].facing;
        const at = this.contact({ type: 'hit', by: (1 - e.who) as 0 | 1, x: e.x, y: e.y, damage: 0, heavy: true, blocked: false, projectile: false }, state, dir), ex = at.x, ey = at.y;
        this.models[e.who].struck(ey, 1);
        fx.shatter(ex, ey, dir, this.power[1 - e.who]);
        this.shake(0.5); this.punchIn(0.085); this.knock(dir * 0.22, -0.03); this.slowly(0.11, 0.4); this.impact(ex, ey, 0.95, dir);
        break;
      }
      case 'dodge': this.ghosts[e.who].start(); fx.slip(e.who, e.x, -(Math.sign(fs[e.who].vx) || -fs[e.who].facing)); break;
      case 'special': this.models[e.by].flare(1); fx.special(e.by, this.models[e.by].id, fs[e.by].x, fs[e.by].y, fs[e.by].facing, e.slot); break;
      case 'crownArt':
        this.models[e.by].flare(2);
        fx.crownArt(e.by, fs[e.by].x, fs[e.by].y);
        this.crownT = 0.7; this.crownWho = e.by; this.drift = 0;
        this.shake(0.5); this.arena.shake(fs[e.by].x, 1.3, f); this.arena.cue('crown', fs[e.by].x, f);
        break;
      case 'throw': this.shake(0.12); fx.dustPuff(fs[1 - e.by].x, 5, 0.9); break; // the rest follows the state: see watchThrow
      case 'projectile': fx.launch(e.owner, e.kind, e.x, e.y, fs[e.owner]?.facing ?? 1); if (e.kind === 'beam' || e.kind === 'blast' || e.kind === 'spike') this.shake(0.22); break;
      case 'impact': { const k = fx.impact(e.kind, e.x, e.y); this.shake(k); if (k > 0.4) this.arena.shake(e.x, k * 1.4, f); break; }
      case 'wallBounce': {
        const side = e.x < 0 ? -1 : 1;
        fx.wallSlam(e.x + side * 0.35, e.y, side, this.power[1 - e.who]);
        this.arena.bump(side, e.y + 0.9, f); this.arena.shake(e.x * 0.85, 1.2, f);
        this.shake(0.7); this.punch = Math.max(this.punch, 0.08); this.punchIn(0.05); this.knock(side * 0.2, 0); this.impact(e.x, e.y + 0.4, 0.95, side);
        this.panel();
        break;
      }
      case 'groundBounce': if (state.tick - this.landed < 10) break; if (this.thrownDown(e.x, 1 - e.who, state)) break; fx.floorSlam(e.x, this.power[1 - e.who], 1.15); this.arena.shake(e.x, 0.9, f); this.shake(0.6); break;
      case 'jump': fx.dustPuff(e.x, 5, 0.8); break;
      case 'land': if (fs[e.who].move === 'special2' && this.models[e.who].id === 'thunderhead') { fx.ground(e.who, e.x, fs[e.who].facing); this.shake(0.45); this.arena.shake(e.x, 0.6, f); break; } fx.dustPuff(e.x, 8, this.models[e.who].info.build === 'heavy' || this.models[e.who].info.build === 'machine' ? 1.2 : 0.9); break;
      case 'dash': fx.dustPuff(e.x, 7, 1); break;
      case 'knockdown': if (state.tick - this.landed < 10) break; if (this.thrownDown(e.x, 1 - e.who, state)) break; fx.floorSlam(e.x, this.power[1 - e.who], 0.7); this.shake(0.35); break;
      case 'round':
        this.snapAll(state);
        fx.clear(); this.blood?.clear(); this.mendAll(); if (!this.shot) for (const m of this.models) m.damage?.clear();
        for (const t of this.trails) t.clear();
        this.calmDown();
        this.opening = true; this.dof.k = 0; this.arena.cue('round', 0, f);
        break;
      case 'fight': this.arena.cue('fight', 0, f); break;
      case 'matchEnd': this.arena.cue('match', fs[e.winner].x, f); break;
      case 'clash': fx.clashStart(e.x, Math.max(1, e.y)); this.shake(0.6); this.punchIn(0.09); this.slowly(0.16, 0.25); this.lastPush = 0; this.arena.shake(e.x, 0.8, f); this.arena.cue('blow', e.x, f); break;
      case 'clashEnd': {
        const w = e.winner, dir = w === 2 ? 0 : Math.sign(fs[1 - w].x - fs[w].x) || fs[w].facing;
        fx.clashBreak(e.x, Math.max(1, e.y), dir || 1, w); if (w !== 2) { this.forces.dome(w, e.x, 0); this.panel(); }
        this.shake(0.85); this.knock(dir * 0.3, 0.04); this.snap = this.core.reducedMotion ? 0 : -0.08; this.arena.shake(e.x, 1.3, f); this.arena.cue('blow', e.x, f);
        break;
      }
      case 'burst': {
        const dir = Math.sign(fs[1 - e.who].x - fs[e.who].x) || 1;
        this.forces.dome(e.who, e.x, Math.max(0, fs[e.who].y)); fx.breakFree(e.who, e.x, Math.max(0, fs[e.who].y)); this.models[e.who].flare(2);
        this.shake(0.75); this.snap = this.core.reducedMotion ? 0 : -0.12; this.knock(dir * 0.32, 0.06); this.slowly(0.1, 0.3); this.arena.shake(e.x, 1, f); this.arena.cue('blow', e.x, f);
        break;
      }
      case 'taunt': fx.taunt(e.who, e.done); this.models[e.who].flare(e.done ? 1.4 : 0.5); if (e.done) this.arena.cue('blow', fs[e.who].x, f); break;
      case 'notReady': fx.fizzle(e.who); break;
      case 'throwEscape': fx.parry(e.x, Math.max(0.9, e.y), Math.sign(fs[1 - e.who].x - fs[e.who].x) || 1, this.power[e.who]); this.shake(0.2); break;
      case 'propGrab': if (this.carry(e.who, this.v1)) fx.pickUp(e.who, this.v1.x, Math.max(0.4, this.v1.y)); break;
      case 'propThrow': if (this.carry(e.who, this.v1)) fx.hurl(e.who, this.v1.x, this.v1.y, fs[e.who].facing); this.shake(0.2); break;
      case 'propKick': { const p = this.skinOf(state, e.id), dir = Math.sign(p?.vx ?? 0) || fs[e.who].facing; fx.knockLoose(e.x, Math.max(0.45, e.y), dir, e.who); this.shake(0.35); this.punchIn(0.04); this.knock(dir * 0.1, 0); break; }
      case 'propBreak': {
        const p = this.skinOf(state, e.id), skin = p?.skin ?? 'dish';
        if (e.explosion) {
          fx.explode(e.x, Math.max(e.y, propMiddle(skin)), skin === 'canister');
          this.shake(1); this.punchIn(0.07); this.knock(0, 0.12); this.arena.shake(e.x, 1.7, f); this.arena.cue('blow', e.x, f); this.rumble = Math.max(this.rumble, 0.6);
        } else { fx.smash(e.x, Math.max(e.y, 0.35), skin); this.shake(0.45); this.arena.shake(e.x, 0.5, f); }
        break;
      }
      case 'hazard':
        // One of the two at the ends of the stage (sim/ends.ts): the stage itself shows it.
        if (endOf(e)) { this.arena.hazard(endOf(e), f); this.arena.shake(e.x * 0.8, 1.3, f); this.arena.cue('blow', e.x, f); this.shake(0.9); this.knock(-endOf(e) * 0.2, 0.05); break; }
        if (e.stage === 'active') { this.shake(0.3); this.rumble = Math.max(this.rumble, 0.35); fx.dustPuff(e.x, 8, 1.2); } break;
      case 'finale': this.finaleT = 0; this.blown = false; this.finWho = -1; this.finShot = -1; this.finKey = this.finPlan = null; if (!this.core.reducedMotion) this.slowly(0.6, 0.25); this.shake(0.5); this.punchIn(0.06); break;
      case 'ko':
        this.ending(e.loser, state);
        // The finisher has already brought the house down.
        if (this.blown) { this.koWho = e.loser; break; }
        this.maim(e.loser, state);
        // The K.O. has a flash of its own: never both.
        this.panelT = 0; this.panelWait = PANEL_GAP;
        if (!this.core.reducedMotion && !this.shot) fx.whiteFlash();
        this.koT = KO_TIME; this.koWho = e.loser;
        this.c1.copy(this.power[1 - e.loser]);
        fx.hit(fs[e.loser].x, fs[e.loser].y + 1.2, Math.sign(fs[e.loser].x - fs[1 - e.loser].x) || 1, 0.15, HIT.heavy | HIT.big, this.c1);
        this.shake(0.9); this.arena.shake(fs[e.loser].x, 1.6, f); this.arena.cue('ko', fs[e.loser].x, f);
        break;
      default: break;
    }
  }

  /**
   * Fighting-game framing. Everything is in metres on the fight plane (z = 0):
   * `view` is how much of it the screen is tall, `midY` the height at the
   * middle of the screen, `eyeY` how high the camera itself stands.
   */
  private updateCamera(state: DuelState, dt: number) {
    const cam = this.camera, aspect = innerWidth / Math.max(1, innerHeight);
    cam.aspect = aspect;
    const x0 = this.pos[0], x1 = this.pos[2], y0 = Math.max(0, this.pos[1]), y1 = Math.max(0, this.pos[3]);
    const gap = Math.abs(x0 - x1), high = Math.max(y0, y1), low = Math.min(y0, y1);
    let cx = (x0 + x1) / 2, rate = 5;
    // Wide enough for both with half a body to spare, tall enough for whoever is in the air.
    // Close in: at arm's length a fighter stands well over half the screen tall.
    const bulk = this.bulk; // (stone fists and armour want more room at the edges)
    let H = Math.max(3.2, (gap + 1.4 + bulk) / aspect, (high - low + 2.3) / 0.9);
    // Where the floor line sits: a quarter up; higher on tall phone screens, where buttons cover the bottom.
    const foot = 0.2 + Math.max(0, Math.min(0.18, (1.5 - aspect) * 0.17));
    let lift = high * 0.5, pose = 0, poseYaw = 0;

    this.crownT = Math.max(0, this.crownT - dt); this.koT = Math.max(0, this.koT - dt); this.punch = Math.max(0, this.punch - dt * 0.45);
    if (this.crownT > 0) {
      const w = this.crownWho; this.drift += dt;
      cx += (this.pos[w * 2] + state.fighters[w].facing * 0.35 - cx) * 0.7; H = Math.max(3.1, H * 0.66, (gap + 1.2) / aspect, (high - low + 2.1) / 0.95) - this.drift * 0.16; lift = this.pos[w * 2 + 1] * 0.8 + 0.1; rate = 9;
      const room = H * aspect / 2 - 0.55, lo = Math.max(x0, x1) - room, hi = Math.min(x0, x1) + room; cx = lo <= hi ? Math.max(lo, Math.min(hi, cx)) : (x0 + x1) / 2; // (the other one stays in the picture)
    } else if (this.wide > 0) {
      H = Math.max(5, H * 1.15); rate = 7;
    } else if (state.phase === 'finale') {
      // A long slow push towards the two of them.
      H = Math.max(2.9, H * (0.95 - 0.13 * Math.min(1, this.finaleT / 4))); rate = 2.2;
    } else if (this.koT > 0 || state.phase === 'ko') {
      cx += (this.pos[this.koWho * 2] - cx) * 0.3; H = Math.max(3.4, H * 0.88); rate = 4;
    } else if (state.phase === 'roundEnd' || state.phase === 'matchEnd') {
      // The winner's shot: low, close and coming round slowly, the place standing behind. Once the result card is up they stand beside it, if there is room.
      const w = state.roundWinner;
      if (w === 0 || w === 1) {
        const t = state.phaseTicks / 60 + (state.phase === 'matchEnd' ? 2.5 : 0), go = Math.min(1, t / 3), side = this.pos[w * 2] <= this.pos[2 - w * 2] ? 1 : -1, card = state.phase === 'matchEnd' && state.phaseTicks > 50 && innerWidth > 1360;
        H = (card ? 3.5 : 2.9 - 0.28 * go + (this.models[w].info.build === 'heavy' ? 0.3 : 0)) / Math.min(1, aspect * 0.9); lift = this.pos[w * 2 + 1]; pose = 1; rate = 3.2;
        cx = this.pos[w * 2] + (card ? (w === 0 ? 1 : -1) * H * aspect * 0.37 : side * H * aspect * 0.1);
        poseYaw = card ? 0 : side * (this.core.reducedMotion ? 0.24 - 0.16 * go : 0.46 - 0.26 * go); // (slow enough for the calm picture too)
        // Straight out of a replay it begins there.
        if (this.cutTo) { this.cutTo = false; this.view = H; this.camX = cx; this.turn = poseYaw; this.eyeY = 0.42; this.midY = H * 0.36; }
      }
    }
    // A combo draws the camera in and down; it lets go gently when the combo ends.
    const run = state.phase === 'fight' ? Math.max(state.fighters[0].combo, state.fighters[1].combo) : 0, to = run >= 2 ? Math.min(1, (run - 1) / 5) : 0;
    this.combo += (to - this.combo) * (1 - Math.exp(-(to > this.combo ? 5 : 1.8) * dt));
    this.lean *= Math.exp(-3.2 * dt);
    if (this.crownT <= 0 && this.koT <= 0 && !pose) { H = Math.max((gap + 1.1 + bulk) / aspect, H * (1 - 0.13 * this.combo)); cx += this.lean; }
    // A throw: close on the two bodies, wherever the animation has them.
    const cine = this.thr >= 0 && this.crownT <= 0 && this.koT <= 0 && !this.opening ? 1 : 0;
    this.cine += (cine - this.cine) * (1 - Math.exp(-(cine ? 9 : 4.5) * dt));
    if (cine) {
      const b = this.bodies();
      cx = (b.x0 + b.x1) / 2; H = Math.max(2.5, (b.x1 - b.x0 + 0.8) / aspect, (b.y1 + 0.62) / 0.9); lift = 0; rate = 9;
    }
    // A clash: close, low and closer with every second.
    const lock = (state.clashTicks ?? 0) > 0 && state.fighters[0].state === 'clash' ? 1 : 0;
    this.press += (lock - this.press) * (1 - Math.exp(-(lock ? 7 : 4) * dt));
    if (lock) { H = Math.max((gap + 1.5) / aspect, 2.75 - 0.35 * (1 - state.clashTicks / PROP_TIMES.clash)); rate = 9; }
    // A finishing sequence has a camera of its own; afterwards this one swings back round from there.
    if (this.finaleCamera(state, aspect, dt)) this.combo = 0; else {
    const yaw2 = pose ? poseYaw : 0;
    this.turn += (yaw2 - this.turn) * (1 - Math.exp(-(this.wide > 0 ? 6 : pose ? (this.core.reducedMotion ? 1.3 : 2.6) : 4) * dt));
    H *= 1 - this.punch * 0.4;
    // Do not look far past the ends of the stage.
    const half = H * aspect / 2, edge = STAGE_HALF + 1.7;
    cx = half < edge ? Math.max(-edge + half, Math.min(edge - half, cx)) : 0;
    // Zoom out fast (nobody may leave the picture), zoom in gently.
    const k = 1 - Math.exp(-rate * dt), kz = 1 - Math.exp(-(H > this.view ? 9 : rate * 0.6) * dt);
    this.camX += (cx - this.camX) * k;
    this.view += (H - this.view) * kz;
    // …but whoever stands lowest keeps their feet in the picture.
    const mid = Math.min(this.view * (0.5 - foot) + lift, low + this.view * (this.crownT > 0 ? 0.5 : 0.44)), eye = 0.92 + Math.max(0, this.view - 7.5) * 0.28 + lift * 0.55 - this.combo * 0.2 - this.cine * 0.12 - this.press * 0.42 - (this.wide > 0 ? 0.35 : 0) - pose * 0.5;
    this.midY += (mid - this.midY) * Math.max(k, kz);
    this.eyeY += (eye - this.eyeY) * k;

    // Launches, dashes and teleports can outrun the easing above: catch up at once, so nobody is ever lost.
    if (state.phase !== 'roundEnd' && state.phase !== 'matchEnd') {
      const q = 1 - Math.exp(-28 * dt), need = Math.max(this.view, (gap + 1.2 + bulk) / aspect, cine ? H : 0), room = need * aspect / 2 - 0.6 - bulk / 2, lo = Math.max(x0, x1) - room, hi = Math.min(x0, x1) + room;
      this.view += (need - this.view) * q;
      if (lo <= hi) this.camX += (Math.max(lo, Math.min(hi, this.camX)) - this.camX) * q;
      const over = high + 2.0 - (this.midY + this.view / 2);
      if (over > 0) { this.view += over * 0.6 * q; this.midY += over * 0.7 * q; }
      const under = this.midY - this.view * 0.45 - low;
      if (under > 0) { this.midY -= under * q; if (over > -under) this.view += under * q; }
    }
    }

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const sh = this.trauma * this.trauma * 0.035 * this.view * (this.core.reducedMotion ? 0.3 : 1), t = this.time * (this.koT > 0 ? 3 : 1);
    let sx = sh * (Math.sin(t * 61) + Math.sin(t * 37) * 0.5), sy = sh * (Math.sin(t * 53 + 1) + Math.sin(t * 29) * 0.5);
    this.rumble = Math.max(0, this.rumble - dt * 0.55);
    const rm = this.rumble * this.rumble * (this.core.reducedMotion ? 0.007 : 0.02) * this.view; sx += rm * Math.sin(this.time * 27); sy += rm * Math.sin(this.time * 34 + 2);
    this.frame.shakeX = -sx * 1.6 / this.view; this.frame.shakeY = -sy * 1.6 / this.view;
    // Gone in about four frames; the knock swings back in about ten.
    this.snap *= Math.exp((this.snap < 0 ? -9 : -11) * dt); if (Math.abs(this.snap) < 0.002) this.snap = 0;
    this.pushed += (this.snap - this.pushed) * (1 - Math.exp(-42 * dt)); // (in over two or three frames, never in one)
    const back = Math.exp(-13 * dt); this.kickX *= back; this.kickY *= back;
    sx += this.kickX; sy += this.kickY;
    // Something covers the left of the picture (the practice checklist): fit the fight into the rest.
    this.inset += (Math.min(0.4, this.insetLeft) - this.inset) * (1 - Math.exp(-5 * dt)); const fit = 1 / (1 - this.inset), aside = -this.inset / 2 * this.view * fit * aspect;
    // The push-in on a blow, as far as both of them stay well inside the picture.
    this.hitT += dt; this.hitLeft = Math.min(1, this.hitLeft + dt * 0.3);
    const env = this.hitT < 0.4 && (state.phase === 'fight' || state.phase === 'ko') ? this.hitK * this.hitShape() * (1 - this.cine) : 0;
    let into = 0, hx = 0, hy = 0;
    if (env > 0.01) {
      into = Math.max(0, Math.min(0.095 * env, 1 - (gap + 1.5) / aspect / this.view, 1 - (high - low + 2.25) / this.view));
      const tall = this.view * (1 - into), room = Math.max(0, tall * aspect / 2 - 0.7), lo = Math.max(x0, x1) - room, hi = Math.min(x0, x1) + room;
      if (lo <= hi) hx = Math.max(Math.min(0, lo - this.camX), Math.min(Math.max(0, hi - this.camX), (this.hitX - this.camX) * 0.16 * env));
      const down = low + tall * 0.44, top = high + 2.05 - tall / 2; // feet and heads
      hy = Math.max(Math.min(0, top - this.midY), Math.min(Math.max(0, down - this.midY), (this.hitY - this.midY) * 0.16 * env));
      sx += hx; sy += hy;
    }
    // Two ways in, and the stronger one counts: they never add up. The general one stops short of the edges too.
    const most = state.phase === 'fight' && !cine ? Math.max(0, Math.min(1 - (gap + 1.25) / aspect / this.view, 1 - (high - low + 2.1) / this.view)) : 1, push = this.pushed < 0 ? this.pushed + into : Math.max(into, Math.min(this.pushed, most));
    let d = this.view / 2 / TAN * (1 - push) * fit;
    // Swing round towards a three-quarter view through the throw, keeping the distance.
    const yaw = (this.core.reducedMotion ? 0 : this.cine * this.cine * 0.4 * this.orbit) + this.turn;
    let camX = this.camX + sx + aside + Math.sin(yaw) * d;
    // The last blow: closer still, and over towards the place itself; never nearer than a body's height of picture, nor out past the ends of the stage.
    const deep = this.pushIn(dt);
    if (deep > 0) {
      const last = this.beat === LAST_BLOW, go = deep * Math.max(0, Math.min(last ? 0.24 : 0.12, 1 - 1.9 / (this.view * fit))), over = deep * (last ? 0.5 : 0.25), most = Math.max(STAGE_HALF - 0.4, Math.abs(camX));
      const ox = (this.blowX - this.camX) * over, oy = (this.blowY - this.midY) * over;
      d *= 1 - go; hx += ox / 0.4; hy += oy * 1.75; sy += oy * 0.5; // (what it looks at takes 0.4 of hx and hy, and 0.6 of sy)
      camX = Math.max(-most, Math.min(most, this.camX + sx + ox + aside + Math.sin(yaw) * d));
    }
    cam.position.set(camX, Math.max(0.35, this.eyeY + sy + this.cine * 0.1), Math.cos(yaw) * d);
    this.v1.set(this.camX + sx * 0.6 + hx * 0.4 + aside, this.midY * fit + sy * 0.6 + hy * 0.4, 0);
    this.open(state, dt);
    // (steady while the winner's card is up)
    const roll = this.sway(dt, state.phase === 'matchEnd' && state.phaseTicks > 40 ? 0 : 0.6 + 0.3 * Math.min(2, this.mood.heat) + (this.opening ? 0.5 : 0) + (state.phase === 'finale' ? 0.3 : 0));
    cam.lookAt(this.v1);
    cam.rotation.z += sh * 0.05 * Math.sin(t * 43) - this.hitDir * env * 0.014 + this.finRoll + roll;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /**
   * A camera that somebody holds: a slow drift of a centimetre or two and a
   * fraction of a degree, that never repeats. Moves the camera and what it looks
   * at (v1); returns the roll. `k` about 1; none with reduced motion or while everything stands still.
   */
  private sway(dt: number, k: number) {
    if (this.core.reducedMotion || this.still) k = 0;
    this.swayK += (k - this.swayK) * (1 - Math.exp(-(k < this.swayK ? 5 : 1.5) * dt));
    if (this.swayK < 0.004) return 0;
    const t = this.swayT += dt * (0.85 + 0.2 * Math.min(2, this.mood.heat)), a = this.swayK, s = Math.sin, p = this.camera.position;
    const x = s(t * 0.83) * 0.6 + s(t * 1.37 + 1.3) * 0.3 + s(t * 2.9 + 4) * 0.1, y = s(t * 0.71 + 2) * 0.55 + s(t * 1.61 + 0.4) * 0.33 + s(t * 3.3 + 1) * 0.12;
    p.x += x * 0.03 * a; p.y = Math.max(0.3, p.y + y * 0.02 * a);
    // (the hands turn it as well as move it: the aim wanders on its own)
    this.v1.x += (s(t * 0.57 + 3) * 0.7 + s(t * 1.93) * 0.3) * 0.014 * a; this.v1.y += (s(t * 0.93 + 5) * 0.7 + s(t * 2.1 + 2) * 0.3) * 0.011 * a;
    return (s(t * 0.63 + 1) * 0.65 + s(t * 1.23 + 2.2) * 0.35) * 0.0048 * a;
  }

  /** The replay camera takes its place for a new clip. */
  private startFilm(state: DuelState, s: ReplayShot) {
    const a = state.fighters[1 - s.loser].x, b = state.fighters[s.loser].x;
    this.filmSide = Math.sign(b - a) || 1; this.opening = false;
    this.filmTurn = NaN; // (stand there at once)
  }

  /**
   * The replay's own camera: down by the floor and close, behind the shoulder of
   * whoever strikes, coming round slowly while the blow lands. The second clip of a
   * match is taken from the other side and ends on the winner.
   */
  private film(s: ReplayShot, dt: number) {
    const cam = this.camera, aspect = innerWidth / Math.max(1, innerHeight), calm = this.core.reducedMotion, b = this.bodies(), w = 1 - s.loser, first = !(this.filmTurn === this.filmTurn);
    const after = Math.max(0, Math.min(1, s.since / 30)), end = s.last && s.winner >= 0 ? smooth((s.q - 0.7) / 0.22) : 0, near = smooth(1 - Math.abs(s.since) / 26);
    const mid = (b.x0 + b.x1) / 2, lx = this.pos[s.loser * 2], wx = this.pos[w * 2];
    let x = mid + (lx - mid) * 0.62 * after, H = Math.max(2.55 - 0.25 * near, Math.min(4.8, (b.x1 - b.x0 + 0.8) * (1 - 0.34 * after) / aspect * (1 + 0.5 * Math.abs(first ? 0.6 : this.filmTurn))), Math.min(4.2, (b.y1 + 0.3) / 0.92));
    // From the side one of them is nearer to the lens, and taller in the picture: room for that head too.
    const lead = Math.max(0, (b.x1 - b.x0) / 2 - 0.3) * Math.abs(Math.sin(first ? 0.5 : this.filmTurn)) / (this.view / 2 / TAN), tall = 0.42 + (b.y1 + 0.26 + this.bulk * 0.8) / (1 - Math.min(0.4, lead)) - 0.42 / (1 - Math.min(0.4, lead));
    H = Math.max(H, Math.min(4.8, tall / 0.86));
    let y = H * 0.36 + Math.max(0, b.y1 - 2.2) * 0.25, eye = 0.42;
    x += (wx - x) * end; H += (2.35 - H) * end; y += (1.12 - y) * end; eye += (0.5 - eye) * end;
    if (aspect < 1) H = Math.max(H, 1.9 / aspect);
    // Clip after clip from the other side.
    const from = this.filmSide * (s.clip % 2 ? 1 : -1), turn = from * (calm ? 0.2 : 0.6 - 0.42 * s.q - 0.1 * end), k = first ? 1 : 1 - Math.exp(-(end > 0 ? 5 : 6.5) * dt);
    this.camX += (x - this.camX) * k; this.view += (H - this.view) * k; this.filmY += (y - this.filmY) * k; this.eyeY += (eye - this.eyeY) * k;
    this.filmTurn = first ? turn : this.filmTurn + (turn - this.filmTurn) * k;
    this.midY = this.filmY;
    // The blow is felt here too, a little.
    this.trauma = Math.max(0, this.trauma - dt * 1.6); this.crownT = Math.max(0, this.crownT - dt); this.koT = Math.max(0, this.koT - dt);
    const sh = this.trauma * this.trauma * 0.014 * this.view * (calm ? 0.2 : 1), t = this.time * 2, d = this.view / 2 / TAN;
    this.frame.shakeX = this.frame.shakeY = 0; this.snap = this.pushed = this.kickX = this.kickY = this.punch = 0;
    cam.aspect = aspect;
    cam.position.set(this.camX + Math.sin(this.filmTurn) * d + sh * Math.sin(t * 61), Math.max(0.35, this.eyeY + sh * Math.sin(t * 53)), Math.cos(this.filmTurn) * d);
    this.v1.set(this.camX, this.filmY, 0);
    const roll = this.sway(dt, 0.9);
    cam.lookAt(this.v1);
    cam.rotation.z += (calm ? 0 : -from * 0.045 * (1 - end)) + roll;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /**
   * The start of a round: the camera comes in over the stage and settles into
   * the fight framing just before "Fight!". It follows the simulation's own
   * clock and changes nothing else, so a guest who joins later simply does not
   * see it.
   */
  private open(state: DuelState, dt: number) {
    if (this.opening && state.phase !== 'intro') this.opening = false;
    if (!this.opening) { this.settled = Math.min(1, this.settled + dt * 2.2); return; }
    const at = state.phaseTicks + this.alpha, k = Math.min(1, at / OPENING), s = this.arena.look.intro;
    // (later rounds get there sooner: everybody has seen it by then)
    const place = state.round > 1 ? PLACE * 0.4 : PLACE;
    // The place first, drifting past for most of a second; then down to the two of them in one swing.
    const e = smooth((at - place) / (OPENING - place)), q = 1 - e, aim = 1 - smooth((at - place * 0.75) / (OPENING - place * 0.75) * 1.12), slide = (this.core.reducedMotion ? 0 : 1 - at / (place + 12)) * q;
    const cam = this.camera, side = s.from[0] * q;
    cam.position.x += side + Math.sign(s.from[0] || 1) * slide * 2.4; cam.position.y += (s.from[1] + slide * 1.2 - cam.position.y) * q; cam.position.z += (Math.max(s.from[2], cam.position.z) - cam.position.z) * q;
    // Look along a line of sight that swings from the view down to the fighters.
    const far = Math.hypot(s.at[0] - s.from[0], s.at[1] - s.from[1], s.at[2] - s.from[2]) || 1, near = cam.position.distanceTo(this.v1);
    this.v2.set((s.at[0] - s.from[0]) / far, (s.at[1] - s.from[1]) / far, (s.at[2] - s.from[2]) / far).multiplyScalar(near).add(cam.position);
    // (swinging in from the side: what is far away moves most then)
    this.v2.x += Math.sign(s.from[0] || 1) * near * 0.3 * slide;
    this.v1.lerp(this.v2, Math.max(0, aim));
    this.settled = Math.max(0, (k - 0.72) / 0.28);
    if (k >= 1) this.opening = false;
  }

  /** The box around both bodies as drawn this frame. */
  private box = { x0: 0, x1: 0, y1: 0 };
  private bodies() {
    const b = this.box; b.x0 = Math.min(this.pos[0], this.pos[2]) - 0.3; b.x1 = Math.max(this.pos[0], this.pos[2]) + 0.3; b.y1 = 1.7;
    for (let i = 0; i < 2; i++) for (const n of BODY) { this.anchor(i, n, this.v2); b.x0 = Math.min(b.x0, this.v2.x - 0.15); b.x1 = Math.max(b.x1, this.v2.x + 0.15); b.y1 = Math.max(b.y1, this.v2.y); }
    return b;
  }

  /** Drop every close-combat camera move and flash (new round, rematch). */
  private calmDown() {
    this.koT = this.crownT = this.combo = this.snap = this.pushed = this.kickX = this.kickY = this.slowT = this.panelT = this.panelWait = this.cine = this.lean = 0;
    this.press = this.lastPush = this.finaleT = this.wide = this.turn = 0; this.blown = false; this.finWho = this.finShot = -1; this.finKey = this.finPlan = null; this.finRoll = 0; this.forces.clear();
    this.blowT = this.blowAge = 99; this.metTick = -1;
    this.hitT = 9; this.hitK = 0; this.hitLeft = 1; this.thr = -1; this.thrTick = 0; this.landed = this.tossed = -99;
    for (const g of this.ghosts) g.clear();
  }

  private odd = false;
  private lights() {
    const t = this.key.target.position, look = this.arena.look, dim = Math.min(1, this.arena.u.uDim.value / (1 - 0.8 * this.fx.hush)) * this.arena.key; // the finale's hush dims the set, not the two in the spotlight
    t.set(Math.round(this.camX * 2) / 2, 0, 0);
    this.key.position.copy(t).addScaledVector(this.keyDir, -30);
    // The two of them stand in a pool of it, wherever they go.
    const wide = 2.1 + Math.abs(this.heroX[0] - this.heroX[1]) * 0.55; this.arena.u.uPool.value.set((this.heroX[0] + this.heroX[1]) / 2, wide, 2.0, look.pool * dim); this.arena.u.uPoolC.value.copy(this.key.color);
    if (this.shadows) { // the shadow picture covers what the camera sees of the fight, no more
      const u = this.arena.u, c = this.key.shadow.camera, w = Math.max(3, Math.min(11, Math.ceil(this.view * this.camera.aspect + 1.5) / 2));
      if (c.right !== w) { c.left = -w; c.right = w; c.top = Math.max(3.4, w * 0.75); c.bottom = -Math.max(3, w * 0.55); c.updateProjectionMatrix(); u.uShadK.value.y = 0.034 / (2 * w); }
      // (drawn every other frame: nobody can tell, and it is the dearest part of having a shadow)
      this.key.shadow.autoUpdate = false; if ((this.odd = !this.odd) || !this.key.shadow.map) this.key.shadow.needsUpdate = true;
      u.uShad.value = this.key.shadow.map?.depthTexture ?? null; u.uShadM.value = this.key.shadow.matrix;
    }
    this.back.target.position.set(this.camX, 1, 0);
    this.back.position.set(this.camX, 1, 0).addScaledVector(look.rimDir, -30);
    // The lights on the heroes follow the stage as the fight heats up.
    const h = Math.max(0, Math.min(1, (this.mood.heat - 0.5) / 1.5)), c = this.hues;
    this.back.color.copy(c[0]).lerp(c[1], h); for (const r of this.rims) r.color.value.copy(this.back.color).lerp(this.c1.copy(c[2]).lerp(c[3], h), 0.5);
    this.key.intensity = KEY * this.keyK * (0.5 + 0.5 * dim) * (1 + this.gain); this.hemi.intensity = this.hemiK * (0.45 + 0.55 * dim);
    this.back.intensity = this.rimK * (0.4 + 0.6 * dim);
    this.heroLight.update(this.heroX, this.heroY, this.key, this.back, EDGE, dim, this.odd);
    const b = this.fx.best;
    this.spot.color.copy(b.c); this.spot.position.set(b.x, Math.max(0.6, b.y), b.z + 0.7); this.spot.intensity = Math.min(14, b.k * 3);
  }

  private snapAll(state: DuelState) {
    for (let i = 0; i < 2; i++) {
      const f = state.fighters[i];
      this.prev[i * 2] = this.cur[i * 2] = this.pos[i * 2] = f.x;
      this.prev[i * 2 + 1] = this.cur[i * 2 + 1] = this.pos[i * 2 + 1] = f.y;
      this.models[i].snap();
    }
    this.alpha = 1;
  }

  private reset(state: DuelState) {
    this.snapAll(state);
    // (a replay begins with the wounds they had by then, and the match goes on with those it had)
    for (const m of this.models) if (!this.shot && state.tick < this.lastTick) m.damage?.clear(); else m.damage?.rewind(state.tick);
    this.fx.clear(); this.blood?.clear(); this.mendAll(); this.props.clear();
    for (const t of this.trails) t.clear();
    this.calmDown(); this.trauma = 0; this.punch = 0;
    // A fresh round we see from its first moments gets the opening move (a guest's first snapshot may come a little late).
    this.opening = state.phase === 'intro' && state.phaseTicks < 12; this.settled = this.opening ? 0 : 1; this.rumble = 0; if (this.opening) this.dof.k = 0;
    this.camX = (state.fighters[0].x + state.fighters[1].x) / 2;
    this.view = Math.max(4.2, (Math.abs(state.fighters[0].x - state.fighters[1].x) + 1.35) * innerHeight / Math.max(1, innerWidth));
    this.midY = this.view * 0.3; this.eyeY = 0.92;
    this.lastTick = state.tick;
  }

  project(x: number, y: number) {
    this.proj.set(x, y, 0).project(this.camera);
    return { x: (this.proj.x + 1) / 2 * innerWidth, y: (1 - this.proj.y) / 2 * innerHeight };
  }

  dispose() {
    for (const g of this.ghosts) g.dispose();
    for (const m of this.models) m.dispose();
    this.props.dispose();
    this.fx.dispose();
    this.mirror?.dispose();
    this.arena.dispose();
    for (const l of [this.key, this.back, this.spot, this.hemi]) { l.removeFromParent(); l.dispose(); }
    for (const t of this.trails) t.mesh.removeFromParent();
    this.dof.sheet.geometry.dispose(); this.dof.sheet.material.dispose();
    this.bin.dispose();
    this.scene.environment = null;
    this.scene.clear();
    this.core.finish = null;
    this.core.phoneSharpness = null;
    this.core.setView(null, null);
  }
}
/** What the hero model may offer for grips, throws and reactions: the other fighter's state, stage position and move, before each `update`. */
interface KnowsRival { setRival(fs: FighterState, x: number, y: number, def: MoveDef | undefined): void }
/** Points that bound a body for the throw camera. */
const BODY: AnchorName[] = ['head', 'chest', 'footL', 'footR'];
/** How strong the rim of light on the heroes is, against the stage's back light. */
const EDGE = 4;
/** …and how much of the main light the heroes take: above this they burn out, and shadows and rim drown. */
const KEY = 0.65;
/** Seconds the camera and the effects linger on the hit that ends a round. */
const KO_TIME = 1.5;
/** Ticks the opening camera move takes ("Fight!" comes at 90). */
const OPENING = 46;
/** …and how long of it belongs to the place. */
const PLACE = 10;
const smooth = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** A power's colour as light on the set: saturated, so it stays that colour when it is bright. */
function stageColour(glow: string, accent: string) { const c = new THREE.Color(glow).lerp(new THREE.Color(accent), 0.5), h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return c.setHSL(h.h, Math.min(1, h.s * 1.2 + 0.1), Math.min(0.5, h.l)); }
