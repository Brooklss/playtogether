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
import type { RenderCore } from '../../../platform/render/renderCore';
import { FIGHTERS } from '../config/fighters';
import { STAGE_LIST } from '../config/stages';
import { MOVES } from '../sim/moves';
import { STAGE_HALF, type DuelEvent, type DuelState, type DuelViewOptions, type FighterState, type AnimId, type IDuelView, type MoveDef, type MoveSlot } from '../sim/types';
import type { AnchorName, HasAnchors } from './anchors';
import { packReal } from './realkit';
import { paintFronts } from './scenery';
import { paintSurface } from './stagekit';
import { buildArena, type Arena, type ArenaFrame } from './arena';
import { Bin } from './bin';
import { FighterModel, makeRim, type Rim } from './fighters';
import { Forces } from './forces';
import { Fx, HIT, Trail } from './fx';
import { Ghosts } from './ghosts';
import { Mood } from './mood';
import { RUNG, STRUCK } from './moments';
import { Limb } from './poses';
import { PropsView, propMiddle } from './props';
import { PROP_TIMES } from './proptimes';

/** The stages, in the same order as the lobby's STAGE_LIST (the option is an index into it). */
export const STAGES: { name: string; blurb: string }[] = STAGE_LIST.map((s) => ({ name: s.name, blurb: s.blurb }));

/** Paint what all stages have in common, one piece per call, while a loading screen shows. True when all is done. */
export function paintAhead(i: number): boolean { if (i === 0) paintSurface(); else if (i === 1) paintFronts(); else return packReal(); return false; }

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
  private camera = new THREE.PerspectiveCamera(FOV, innerWidth / Math.max(1, innerHeight), 0.2, 420);
  private bin = new Bin();
  private arena: Arena;
  private rim: Rim;
  private models: [FighterModel, FighterModel];
  private trails: [Trail, Trail];
  private ghosts: [Ghosts, Ghosts];
  private fx: Fx;
  private forces: Forces;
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
  private punch = 0;
  private crownT = 0; private crownWho = 0;
  private koT = 0; private koWho = 0;
  // Close combat: how deep we are in a combo, a punch-in that is gone in a few frames, a knock along the blow.
  private combo = 0; private snap = 0; private kickX = 0; private kickY = 0;
  /** Seconds of slowed picture left (the simulation's clock is never touched), and how slow. */
  private slowT = 0; private slowK = 1;
  /** Metres the framing leans towards one side after a parry (the staggered attacker, over the defender's shoulder). */
  private lean = 0;
  private panelT = 0; private panelWait = 0; private panelOn = 0;
  /** The throw being shown: who throws (-1 = nobody), when it lets go, how far the camera has given itself to it. */
  private thr = -1; private thrAt = 0; private thrTick = 0; private thrDone = false; private cine = 0; private orbit = 0;
  /** When a thrown rival was last driven into the floor, and last let fly. */
  private landed = -99; private tossed = -99;
  /** Share of the picture's width that is covered from the left; the shell sets it. */
  insetLeft = 0; private inset = 0;
  // The clash: how far the camera has gone in, the last shove seen and when; who took the last grip on the stage.
  private press = 0; private lastPush = 0; private pushT = 0;
  /** The finale: seconds it has gone on, whether the last blow has landed, and the finisher's shot list (ticks of the cuts and of the last blow). */
  private finaleT = 0; private blown = false; private finWho = -1; private shot = -1; private cutA = 1e9; private cutB = 1e9; private lastHit = 1e9; private hitsSeen = 0; private wide = 0; private turn = 0;
  private time = 0;
  // The stage's own life: how the fight feels to it, and the camera's opening move.
  private mood: Mood;
  /** How heated the fight is: 0 calm, 1 tense, 2 climax (for the music). */
  get heat() { return this.mood.level; }
  private hues: THREE.Color[];
  private opening = false; private settled = 1; private rumble = 0; private gain = 0;

  // scratch
  private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3(); private v3 = new THREE.Vector3(); private c1 = new THREE.Color(); private proj = new THREE.Vector3();
  private power: [THREE.Color, THREE.Color];
  private heroX = new Float32Array(2); private heroY = new Float32Array(2);

  constructor(private core: RenderCore, options: DuelViewOptions) {
    const scene = this.scene;
    scene.add(this.camera);
    const palette = options.fighters.map((f) => FIGHTERS[f] ?? FIGHTERS[0]), glows = palette.map((f) => stageColour(f.palette.glow, f.id === 'thunderhead' ? f.palette.glow : f.palette.accent)) as [THREE.Color, THREE.Color]; // bronze would only muddy his light
    this.mood = new Mood(glows, options.roundsToWin ?? 2);
    this.arena = buildArena(core, options.stage, { marks: [palette[0].costume.emblem, palette[1].costume.emblem], colours: glows, names: [palette[0].name, palette[1].name] });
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

    this.rim = makeRim();
    this.rim.color.value.set(look.edge);
    this.rim.strength.value = look.edgeStrength;

    // Fighters. A mirror match in the same outfit tints player 2.
    const [f0, f1] = options.fighters, [o0, o1] = options.outfits;
    const alt = f0 === f1 && o0 === o1 && (o0 !== 3 || (options.colors[0] || '').toLowerCase() === (options.colors[1] || '').toLowerCase());
    this.models = [
      new FighterModel(core, f0, o0, options.colors[0], false, this.rim, this.shadows),
      new FighterModel(core, f1, o1, options.colors[1], alt, this.rim, this.shadows),
    ];
    // Drawn first: the set need not be painted where they stand.
    for (const m of this.models) { scene.add(m.root, m.world); m.setRenderOrder(-1); }
    this.models.forEach((m, i) => this.arena.u.uHeroCol.value[i].copy(m.colours.cloth).lerp(m.colours.trim, 0.25));
    // Light adds up to white quickly, so powers start from a deeper shade of the hero's glow.
    const deep = (c: THREE.Color) => { const h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return new THREE.Color().setHSL(h.h, Math.min(1, h.s * 1.1 + 0.1), Math.min(h.l, 0.56)); };
    this.power = [deep(this.models[0].colours.glow), deep(this.models[1].colours.glow)];
    this.fx = new Fx(core, scene, this.camera, this.arena.u, this.power, this.dust, this.anchor, options.stage < 2); // the first two stages are under the open sky
    this.forces = new Forces(this.bin, this.arena.u, this.power);
    this.props = new PropsView(this.bin, this.arena.u, look, this.fx, this.carry, options.stage);
    scene.add(this.forces.group, this.props.group);
    this.trails = [new Trail(this.bin, this.power[0]), new Trail(this.bin, this.power[1])];
    scene.add(this.trails[0].mesh, this.trails[1].mesh);
    const images = core.preset.name === 'low' ? 1 : core.preset.name === 'medium' ? 2 : 3;
    this.ghosts = [new Ghosts(this.models[0].meshes, this.power[0], images), new Ghosts(this.models[1].meshes, this.power[1], images)];
    scene.add(this.ghosts[0].group, this.ghosts[1].group);
    this.frame = { dt: 0, time: 0, camX: 0, camD: 8, view: 4.6, midY: 1.1, aspect: 1.78, shakeX: 0, shakeY: 0, settled: 1, mood: this.mood, heroX: this.heroX, heroY: this.heroY, glow: this.fx.glow, soft: this.fx.soft, dim: 1 };

    // Places are worked out here, once a frame, not again by the renderer (see `place`).
    scene.matrixWorldAutoUpdate = false;
    scene.updateMatrixWorld(true);

    core.finish = look.finish;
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
    this.alpha = Math.min(1, this.alpha + dt * 60);
    for (let i = 0; i < 4; i++) this.pos[i] = this.prev[i] + (this.cur[i] - this.prev[i]) * this.alpha;

    // The hit that ends the round plays out slowly: almost still at first, then easing back.
    const slow = this.koT > 0 ? 0.34 + 0.5 * Math.min(1, (KO_TIME - this.koT) / KO_TIME) : 1;
    // A parry or a broken guard hangs in the air for a blink.
    this.slowT = Math.max(0, this.slowT - dt);
    const vdt = dt * slow * (this.slowT > 0 ? this.slowK : 1);
    this.time += vdt;
    const frozen = state.hitstop > 0;
    for (let i = 0; i < 2; i++) { this.facing[i] = fs[i].facing; this.updateFighter(i, fs[i], fs[1 - i], vdt, frozen); }

    const f = this.frame, u = this.arena.u;
    f.dt = vdt; f.time = this.time; f.camX = this.camX; f.camD = this.view / 2 / TAN; f.view = this.view; f.midY = this.midY; f.aspect = this.camera.aspect; f.settled = this.settled; f.dim = u.uDim.value;
    this.fx.begin(vdt, state);
    this.watchThrow(state); this.watchFinale(state, dt);
    for (const e of events) { this.mood.event(e, state); this.onEvent(e, state); }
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
    this.updateCamera(state, dt);
    this.forces.update(vdt); this.fx.finaleLight(this.heroX);
    this.fx.end(vdt, this.camX);
    this.lights();
    this.place();
  }

  /** Bring the world matrices of everything that moves up to date. The heroes (hundreds of bones) and the camera have done their own. */
  private place() {
    const a = this.arena.group;
    for (const o of this.scene.children) if (o !== a && o !== this.camera && o !== this.models[0].root && o !== this.models[1].root) o.updateMatrixWorld();
  }

  private moveOf(i: number, f: FighterState): MoveDef | undefined {
    if (f.state !== 'attack' || !f.move) return undefined;
    const table = (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[this.models[i].id];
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
    const a = m.anim, heavy = !!f.move && HEAVY_SLOTS.has(f.move), w = m.info.costume.weapon, armed = w === 'spear' || w === 'knives' || w === 'vane';
    const strike = f.state === 'attack' && a.limb !== Limb.None && !(f.move && THROWS.has(f.move));
    const on = strike ? a.swing * (heavy ? 1 : armed ? 0.6 : 0.5) : 0, wide = heavy ? 0.85 : armed ? 0.6 : 0.4;
    // While the blow hangs in hitstop its arc hangs too.
    if (!frozen) {
      if (def?.anim === 'butt') { this.anchor(i, 'handR', this.v1); this.anchor(i, 'weaponButt', this.v2); this.trails[i].push(this.v1, this.v2, on * 0.7, 0.4); }
      else if (armed && (a.limb === Limb.HandR || a.limb === Limb.HandL) && typeof (m as Partial<HasAnchors>).anchor === 'function') { this.anchor(i, 'handR', this.v1); this.anchor(i, 'weaponTip', this.v2); this.trails[i].push(this.v1, this.v2, on * (def?.anim === 'polevault' ? 0.22 : w === 'vane' ? 0.5 : 0.7), heavy ? (w === 'vane' ? 0.34 : 0.5) : 0.35); }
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
    if (f.state === 'win' && was < RUNG && t >= RUNG && t < RUNG + 20) { this.fx.hail(i, 1.2); this.fx.dustPuff(f.x + f.facing * 0.4, 8, 1.1); this.shake(0.35); }
    const swing = f.state === 'attack' && !(f.move && THROWS.has(f.move)) ? this.models[i].anim.swing : 0;
    const big = f.state === 'attack' && !!f.move && (BIG_SLOTS.has(f.move) || f.move === 'light3');
    this.fx.vane(i, Math.min(1, big ? 0.6 + 0.4 * swing : f.state === 'win' && t < RUNG + 30 ? 0.75 : 0.1 + 0.55 * swing), dt);
  }
  private lastT = [0, 0];

  /** What a blow lands on: armour plate, stone, or cloth and leather. */
  private struck(who: number) { const c = this.models[who].info.costume; return c.armor === 'heavy' ? HIT.steel : c.weapon === 'stonefists' ? HIT.stone : 0; }
  private shake(k: number) { this.trauma = Math.min(1, this.trauma + k); }
  /** Punch the picture in for a few frames. */
  private punchIn(k: number) { if (!this.core.reducedMotion) this.snap = Math.max(this.snap, k); }
  /** Knock the camera along a blow; it swings straight back. Metres. */
  private knock(x: number, y: number) { if (!this.core.reducedMotion) { this.kickX = x; this.kickY = y; } }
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
      this.finWho = i; this.shot = 0; this.hitsSeen = 0; this.lastHit = hits[n - 1];
      this.cutA = n > 2 ? hits[0] : n > 1 ? hits[0] : 1e9; this.cutB = n > 2 ? hits[Math.floor((n - 1) / 2)] : 1e9;
      if (this.cutB - this.cutA < 12) this.cutB = n > 3 ? hits[n - 2] : 1e9; if (this.cutB - this.cutA < 12 || this.lastHit - this.cutB < 8) this.cutB = 1e9;
    }
    if (this.finWho >= 0 && !this.blown) {
      const who = this.finWho, f = state.fighters[who], v = state.fighters[1 - who], still = f.state === 'attack' && f.move === 'finisher', def = this.moveOf(who, f), hits = def?.hitTicks;
      this.anchor(1 - who, 'chest', this.v1); const dir = Math.sign(v.x - f.x) || f.facing, y = Math.max(0.6, this.v1.y);
      if (still && hits) while (this.hitsSeen < hits.length - 1 && f.stateTicks >= hits[this.hitsSeen]) { this.hitsSeen++; this.fx.finisherHit(this.v1.x, y, dir, who); this.shake(0.4); this.punchIn(0.05); this.knock(dir * 0.1, 0.02); this.arena.shake(this.v1.x, 0.5, this.frame); }
      if ((still && f.stateTicks >= this.lastHit) || !still || state.phase === 'ko') this.lastBlow(this.v1.x, y, dir, who);
    }
    if (on && w >= 0 && this.finWho < 0) this.koWho = 1 - w;
    const to = on && !this.blown ? 1 : 0; this.fx.hush += (to - this.fx.hush) * (1 - Math.exp(-(to ? 4 : 9) * dt)); if (this.fx.hush < 0.005 && !to) this.fx.hush = 0;
    this.mood.hush = this.fx.hush;
    this.wide = Math.max(0, this.wide - dt);
  }

  /** The last blow of the match: the biggest thing that happens in this game. */
  private lastBlow(x: number, y: number, dir: number, who: number) {
    if (this.blown) return;
    this.blown = true; this.wide = 2.2; this.shot = 3; this.finWho = -1; this.fx.hush *= 0.4;
    this.fx.lastBlow(x, y, dir, who); this.models[who].flare(2); this.shake(1); this.knock(dir * 0.34, 0.08); this.slowly(0.45, 0.3);
    this.arena.shake(x, 1.8, this.frame); this.arena.cue('crown', x, this.frame); this.arena.cue('ko', x, this.frame); this.mood.erupt(who, x);
    this.panelWait = PANEL_GAP;
    this.koT = KO_TIME + 0.7; this.koWho = 1 - who;
    // The last cut: straight out to the whole stage.
    if (!this.core.reducedMotion) { this.view = Math.max(4.3, this.view); this.midY = this.view * 0.3; this.eyeY = 0.6; this.turn = 0; }
  }

  /** The kind of a stage object, by its id. */
  private skinOf(state: DuelState, id: number) { const l = state.props; if (l) for (let i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return undefined; }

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
        const ender = !e.blocked && !!slot && ENDERS.has(slot), counter = !e.blocked && !!e.counter, low = !e.projectile && (e.y < 0.7 || def?.level === 'low');
        fx.hit(e.x, e.y, dir, tilt, (e.heavy ? HIT.heavy : 0) | (e.blocked ? HIT.blocked : 0) | (big && !e.blocked ? HIT.big : 0) | (ender ? HIT.ender : 0) | (counter ? HIT.counter : 0) | (low && !e.blocked ? HIT.low : 0) | this.struck(1 - e.by), this.c1);
        this.shake(e.blocked ? (e.heavy ? 0.2 : 0.08) : Math.min(0.7, (e.heavy ? 0.36 : 0.14) + (ender ? 0.12 : 0) + (counter ? 0.12 : 0) + e.damage / 500));
        // The storm vane lets go of its charge: the second bite of the third swing, and the end of the leap.
        if (!e.projectile && this.models[e.by].id === 'thunderhead' && ((slot === 'light3' && by.stateTicks >= (def?.hitTicks?.[1] ?? 99)) || slot === 'special2')) fx.shock(e.by, e.x, e.y, slot === 'special2' ? 1.3 : 1);
        const hard = e.heavy || ender || counter;
        if (hard) { const q = (e.blocked ? 0.05 : 0.09) + (ender ? 0.05 : 0); this.knock(Math.cos(tilt) * dir * q, Math.sin(tilt) * q); }
        if (!e.blocked) {
          if (hard) this.punchIn(0.035 + (ender ? 0.02 : 0) + (counter ? 0.025 : 0));
          if (e.heavy) { this.punch = Math.max(this.punch, Math.min(0.06, e.damage / 1500)); if (e.damage >= 70) { this.arena.shake(e.x, 0.6, f); this.arena.cue('blow', e.x, f); } }
          if (counter || (ender && (e.heavy || by.combo >= 3))) this.panel();
          if (counter) this.slowly(0.07, 0.35);
        }
        break;
      }
      case 'parry': {
        // Told by the state if it can be: the one still standing square is the one who parried.
        const who = fs[e.by].state === 'stagger' && fs[1 - e.by].state !== 'stagger' ? 1 - e.by : e.by, at = Math.sign(fs[1 - who].x - fs[who].x) || fs[who].facing;
        fx.parry(e.x, e.y, at, this.power[who]); this.models[who].flare(0.8);
        this.shake(0.22); this.punchIn(0.075); this.knock(at * 0.17, 0.02); this.slowly(0.16, 0.22);
        this.lean = at * 0.3;
        break;
      }
      case 'guardBreak': {
        const dir = Math.sign(fs[e.who].x - fs[1 - e.who].x) || -fs[e.who].facing;
        fx.shatter(e.x, e.y, dir, this.power[1 - e.who]);
        this.shake(0.5); this.punchIn(0.085); this.knock(dir * 0.22, -0.03); this.slowly(0.11, 0.4);
        break;
      }
      case 'dodge': this.ghosts[e.who].start(); fx.slip(e.who, e.x, -(Math.sign(fs[e.who].vx) || -fs[e.who].facing)); break;
      case 'special': this.models[e.by].flare(1); fx.special(e.by, this.models[e.by].id, fs[e.by].x, fs[e.by].y, fs[e.by].facing); break;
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
        this.shake(0.7); this.punch = Math.max(this.punch, 0.08); this.punchIn(0.05); this.knock(side * 0.2, 0);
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
        fx.clear();
        for (const t of this.trails) t.clear();
        this.calmDown();
        this.opening = true; this.arena.cue('round', 0, f);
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
      case 'hazard': if (e.stage === 'active') { this.shake(0.3); this.rumble = Math.max(this.rumble, 0.35); fx.dustPuff(e.x, 8, 1.2); } break;
      case 'finale': this.finaleT = 0; this.blown = false; this.finWho = -1; this.shot = -1; this.slowly(0.6, 0.25); this.shake(0.5); this.punchIn(0.06); break;
      case 'ko':
        // The finisher has already brought the house down.
        if (this.blown) { this.koWho = e.loser; break; }
        // The K.O. has a flash of its own: never both.
        this.panelT = 0; this.panelWait = PANEL_GAP;
        if (!this.core.reducedMotion) fx.whiteFlash();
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
    let H = Math.max(3.2, (gap + 1.35) / aspect, (high - low + 2.3) / 0.9);
    // Where the floor line sits: a quarter up; higher on tall phone screens, where buttons cover the bottom.
    const foot = 0.2 + Math.max(0, Math.min(0.18, (1.5 - aspect) * 0.17));
    let lift = high * 0.5;

    this.crownT = Math.max(0, this.crownT - dt); this.koT = Math.max(0, this.koT - dt); this.punch = Math.max(0, this.punch - dt * 0.45);
    if (this.crownT > 0) {
      const w = this.crownWho; this.drift += dt;
      cx += (this.pos[w * 2] + state.fighters[w].facing * 0.35 - cx) * 0.7; H = Math.max(3.1, H * 0.66) - this.drift * 0.16; lift = this.pos[w * 2 + 1] * 0.8 + 0.1; rate = 9;
    } else if (this.wide > 0) {
      H = Math.max(5, H * 1.15); rate = 7;
    } else if (state.phase === 'finale') {
      // A long slow push towards the two of them.
      H = Math.max(2.9, H * (0.95 - 0.13 * Math.min(1, this.finaleT / 4))); rate = 2.2;
    } else if (this.koT > 0 || state.phase === 'ko') {
      cx += (this.pos[this.koWho * 2] - cx) * 0.3; H = Math.max(3.4, H * 0.88); rate = 4;
    } else if (state.phase === 'roundEnd' || state.phase === 'matchEnd') {
      const w = state.roundWinner; if (w === 0 || w === 1) { cx += (this.pos[w * 2] - cx) * 0.75; H = 3.6 / Math.min(1, aspect * 0.9); rate = 2; }
    }
    // A combo draws the camera in and down; it lets go gently when the combo ends.
    const run = state.phase === 'fight' ? Math.max(state.fighters[0].combo, state.fighters[1].combo) : 0, to = run >= 2 ? Math.min(1, (run - 1) / 5) : 0;
    this.combo += (to - this.combo) * (1 - Math.exp(-(to > this.combo ? 5 : 1.8) * dt));
    this.lean *= Math.exp(-3.2 * dt);
    if (this.crownT <= 0 && this.koT <= 0) { H = Math.max((gap + 1.1) / aspect, H * (1 - 0.13 * this.combo)); cx += this.lean; }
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
    // The finisher: slow push from one side, a cut to the other, one from close by, and the last blow wide.
    let yaw2 = 0;
    if (this.finWho >= 0 && !this.blown) {
      const t = state.fighters[this.finWho].stateTicks, now = this.core.reducedMotion ? 0 : t >= this.cutB ? 2 : t >= this.cutA ? 1 : 0, cut = now !== this.shot, b = this.bodies(), side = state.fighters[this.finWho].facing;
      this.shot = now;
      const from = now === 2 ? this.cutB : now === 1 ? this.cutA : 0, age = Math.min(1, (t - from) / 60);
      cx = (b.x0 + b.x1) / 2; lift = 0; H = Math.max(now === 2 ? 2.7 : now === 1 ? 2.9 : 3.1 - 0.35 * age, (b.x1 - b.x0 + 1.5) / aspect, (b.y1 + 0.85) / 0.9) * (1 - 0.04 * age); rate = 10;
      yaw2 = this.core.reducedMotion ? 0 : now === 2 ? -0.18 * side - 0.1 * side * age : now === 1 ? 0.52 * side - 0.12 * side * age : -0.3 * side - 0.1 * side * age;
      if (cut && now > 0) { this.view = H; this.camX = cx; this.midY = H * 0.3; this.eyeY = now === 1 ? 0.5 : 1.25; this.turn = yaw2; }
    }
    this.turn += (yaw2 - this.turn) * (1 - Math.exp(-(this.wide > 0 ? 30 : 4) * dt));
    H *= 1 - this.punch;
    // Do not look far past the ends of the stage.
    const half = H * aspect / 2, edge = STAGE_HALF + 1.7;
    cx = half < edge ? Math.max(-edge + half, Math.min(edge - half, cx)) : 0;
    // Zoom out fast (nobody may leave the picture), zoom in gently.
    const k = 1 - Math.exp(-rate * dt), kz = 1 - Math.exp(-(H > this.view ? 9 : rate * 0.6) * dt);
    this.camX += (cx - this.camX) * k;
    this.view += (H - this.view) * kz;
    // …but whoever stands lowest keeps their feet in the picture.
    const mid = Math.min(this.view * (0.5 - foot) + lift, low + this.view * (this.crownT > 0 ? 0.5 : 0.44)), eye = 0.92 + Math.max(0, this.view - 7.5) * 0.28 + lift * 0.55 - this.combo * 0.2 - this.cine * 0.12 - this.press * 0.42 - (this.finWho >= 0 && this.shot === 1 ? 0.42 : 0) - (this.wide > 0 ? 0.35 : 0);
    this.midY += (mid - this.midY) * Math.max(k, kz);
    this.eyeY += (eye - this.eyeY) * k;

    // Launches, dashes and teleports can outrun the easing above: catch up at once, so nobody is ever lost.
    if (this.crownT <= 0 && state.phase !== 'roundEnd' && state.phase !== 'matchEnd') {
      const q = 1 - Math.exp(-28 * dt), need = Math.max(this.view, (gap + 1.0) / aspect, cine ? H : 0), room = need * aspect / 2 - 0.5, lo = Math.max(x0, x1) - room, hi = Math.min(x0, x1) + room;
      this.view += (need - this.view) * q;
      if (lo <= hi) this.camX += (Math.max(lo, Math.min(hi, this.camX)) - this.camX) * q;
      const over = high + 2.0 - (this.midY + this.view / 2);
      if (over > 0) { this.view += over * 0.6 * q; this.midY += over * 0.7 * q; }
      const under = this.midY - this.view * 0.45 - low;
      if (under > 0) { this.midY -= under * q; if (over > -under) this.view += under * q; }
    }

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const sh = this.trauma * this.trauma * 0.035 * this.view * (this.core.reducedMotion ? 0.3 : 1), t = this.time * (this.koT > 0 ? 3 : 1);
    let sx = sh * (Math.sin(t * 61) + Math.sin(t * 37) * 0.5), sy = sh * (Math.sin(t * 53 + 1) + Math.sin(t * 29) * 0.5);
    this.rumble = Math.max(0, this.rumble - dt * 0.55);
    const rm = this.rumble * this.rumble * 0.02 * this.view; sx += rm * Math.sin(this.time * 27); sy += rm * Math.sin(this.time * 34 + 2);
    this.frame.shakeX = -sx * 1.6 / this.view; this.frame.shakeY = -sy * 1.6 / this.view;
    // Gone in about four frames; the knock swings back in about ten.
    this.snap *= Math.exp((this.snap < 0 ? -9 : -17) * dt); if (Math.abs(this.snap) < 0.002) this.snap = 0;
    const back = Math.exp(-13 * dt); this.kickX *= back; this.kickY *= back;
    sx += this.kickX; sy += this.kickY;
    // Something covers the left of the picture (the practice checklist): fit the fight into the rest.
    this.inset += (Math.min(0.4, this.insetLeft) - this.inset) * (1 - Math.exp(-5 * dt)); const fit = 1 / (1 - this.inset), aside = -this.inset / 2 * this.view * fit * aspect;
    const d = this.view / 2 / TAN * (1 - this.snap) * fit;
    // Swing round towards a three-quarter view through the throw, keeping the distance.
    const yaw = this.core.reducedMotion ? 0 : this.cine * this.cine * 0.4 * this.orbit + this.turn;
    cam.position.set(this.camX + sx + aside + Math.sin(yaw) * d, Math.max(0.35, this.eyeY + sy + this.cine * 0.1), Math.cos(yaw) * d);
    this.v1.set(this.camX + sx * 0.6 + aside, this.midY * fit + sy * 0.6, 0);
    this.open(state, dt);
    cam.lookAt(this.v1);
    cam.rotation.z += sh * 0.05 * Math.sin(t * 43);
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
    const k = Math.min(1, (state.phaseTicks + this.alpha) / OPENING), s = this.arena.look.intro;
    // Fast at first, then a long soft landing.
    const e = 1 - Math.pow(1 - k, 3) * (1 + 0.6 * k), q = 1 - e, aim = 1 - (1 - q) * (1 - q) * 0.55 - 0.45 * (1 - q);
    const cam = this.camera, side = s.from[0] * Math.sin(q * Math.PI * 0.5);
    cam.position.x += side; cam.position.y += (s.from[1] - cam.position.y) * q * q; cam.position.z += (Math.max(s.from[2], cam.position.z) - cam.position.z) * q;
    // Look along a line of sight that swings from the view down to the fighters.
    const far = Math.hypot(s.at[0] - s.from[0], s.at[1] - s.from[1], s.at[2] - s.from[2]) || 1, near = cam.position.distanceTo(this.v1);
    this.v2.set((s.at[0] - s.from[0]) / far, (s.at[1] - s.from[1]) / far, (s.at[2] - s.from[2]) / far).multiplyScalar(near).add(cam.position);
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
    this.koT = this.crownT = this.combo = this.snap = this.kickX = this.kickY = this.slowT = this.panelT = this.panelWait = this.cine = this.lean = 0;
    this.press = this.lastPush = this.finaleT = this.wide = this.turn = 0; this.blown = false; this.finWho = this.shot = -1; this.forces.clear();
    this.thr = -1; this.thrTick = 0; this.landed = this.tossed = -99;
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
    this.back.color.copy(c[0]).lerp(c[1], h); this.rim.color.value.copy(c[2]).lerp(c[3], h);
    this.key.intensity = this.keyK * (0.5 + 0.5 * dim) * (1 + this.gain); this.hemi.intensity = this.hemiK * (0.45 + 0.55 * dim);
    this.rim.strength.value = look.edgeStrength; this.back.intensity = this.rimK * (0.4 + 0.6 * dim);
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
    this.fx.clear(); this.props.clear();
    for (const t of this.trails) t.clear();
    this.calmDown(); this.trauma = 0; this.punch = 0;
    // A fresh round we see from its first moments gets the opening move (a guest's first snapshot may come a little late).
    this.opening = state.phase === 'intro' && state.phaseTicks < 12; this.settled = this.opening ? 0 : 1; this.rumble = 0;
    this.camX = (state.fighters[0].x + state.fighters[1].x) / 2;
    this.view = Math.max(4.2, (Math.abs(state.fighters[0].x - state.fighters[1].x) + 1.35) * innerHeight / Math.max(1, innerWidth));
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
    this.arena.dispose();
    for (const l of [this.key, this.back, this.spot, this.hemi]) { l.removeFromParent(); l.dispose(); }
    for (const t of this.trails) t.mesh.removeFromParent();
    this.bin.dispose();
    this.scene.environment = null;
    this.scene.clear();
    this.core.finish = null;
    this.core.setView(null, null);
  }
}
/** What the hero model may offer for grips, throws and reactions: the other fighter's state, stage position and move, before each `update`. */
interface KnowsRival { setRival(fs: FighterState, x: number, y: number, def: MoveDef | undefined): void }
/** Points that bound a body for the throw camera. */
const BODY: AnchorName[] = ['head', 'chest', 'footL', 'footR'];
/** Seconds the camera and the effects linger on the hit that ends a round. */
const KO_TIME = 1.5;
/** Ticks the opening camera move takes ("Fight!" comes at 90). */
const OPENING = 80;
/** A power's colour as light on the set: saturated, so it stays that colour when it is bright. */
function stageColour(glow: string, accent: string) { const c = new THREE.Color(glow).lerp(new THREE.Color(accent), 0.5), h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return c.setHSL(h.h, Math.min(1, h.s * 1.2 + 0.1), Math.min(0.5, h.l)); }
