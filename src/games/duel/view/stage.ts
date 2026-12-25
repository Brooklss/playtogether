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
import { STAGE_HALF, type DuelEvent, type DuelState, type DuelViewOptions, type FighterState, type IDuelView, type MoveDef } from '../sim/types';
import type { AnchorName, HasAnchors } from './anchors';
import { buildArena, type Arena, type ArenaFrame } from './arena';
import { Bin } from './bin';
import { FighterModel, makeRim, type Rim } from './fighters';
import { Fx, Trail } from './fx';
import { Mood } from './mood';
import { Limb } from './poses';

/** The stages, in the same order as the lobby's STAGE_LIST (the option is an index into it). */
export const STAGES: { name: string; blurb: string }[] = STAGE_LIST.map((s) => ({ name: s.name, blurb: s.blurb }));

const HEAVY_SLOTS = new Set(['heavy', 'crouchHeavy', 'airHeavy', 'special1', 'special2', 'crownArt', 'throw']);
const BIG_SLOTS = new Set(['special1', 'special2', 'crownArt', 'throw']);
const FOV = 36;
const TAN = Math.tan((FOV / 2) * Math.PI / 180);

/** Where an anchor is on an average hero: forward, up. Only used until the model can say. */
const GUESS: Record<AnchorName, [number, number]> = {
  eyes: [0.12, 1.72], head: [0.04, 1.75], chest: [0.05, 1.32], back: [-0.2, 1.4], handL: [0.42, 1.2], handR: [0.5, 1.3], footL: [-0.18, 0.06], footR: [0.2, 0.06], weaponTip: [0.7, 1.3],
};

export class DuelView implements IDuelView {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, innerWidth / Math.max(1, innerHeight), 0.2, 420);
  private bin = new Bin();
  private arena: Arena;
  private rim: Rim;
  private models: [FighterModel, FighterModel];
  private trails: [Trail, Trail];
  private fx: Fx;
  private frame: ArenaFrame;
  private hemi: THREE.HemisphereLight;
  private key: THREE.DirectionalLight;
  private back: THREE.DirectionalLight;
  private spot = new THREE.PointLight(0xffffff, 0, 10, 1.3);
  private hemiK: number; private keyK: number;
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
  private time = 0;
  // The stage's own life: how the fight feels to it, and the camera's opening move.
  private mood: Mood;
  private hues: THREE.Color[];
  private opening = false; private settled = 1; private rumble = 0; private gain = 0;

  // scratch
  private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3(); private c1 = new THREE.Color(); private proj = new THREE.Vector3();
  private power: [THREE.Color, THREE.Color];
  private heroX = new Float32Array(2); private heroY = new Float32Array(2);

  constructor(private core: RenderCore, options: DuelViewOptions) {
    const scene = this.scene;
    scene.add(this.camera);
    const palette = options.fighters.map((f) => FIGHTERS[f] ?? FIGHTERS[0]), glows = palette.map((f) => stageColour(f.palette.glow, f.palette.accent)) as [THREE.Color, THREE.Color];
    this.mood = new Mood(glows, options.roundsToWin ?? 2);
    this.arena = buildArena(core, options.stage, { marks: [palette[0].costume.emblem, palette[1].costume.emblem], colours: glows });
    const look = this.arena.look;
    scene.add(this.arena.group);
    this.hues = [look.rimColor, look.hot?.rim ?? look.rimColor, look.edge, look.hot?.edge ?? look.edge].map((c) => new THREE.Color(c));
    scene.background = new THREE.Color(look.background);
    const env = core.skyEnvironment(look.env[0], look.env[1], look.env[2]);
    scene.environment = env;
    if (env) scene.environmentIntensity = 0.6;
    this.dust = new THREE.Color(look.dust);
    this.spark = new THREE.Color(look.spark);

    // These lights are for the heroes only; the set has its own light baked in.
    const boost = env ? 1 : 1.25;
    this.shadows = core.preset.shadows === 'csm'; // high and ultra; below that the floor draws soft contact shadows
    this.hemiK = look.hemiIntensity * boost; this.keyK = look.keyIntensity * boost;
    this.hemi = new THREE.HemisphereLight(look.sky, look.ground, this.hemiK);
    this.key = new THREE.DirectionalLight(look.keyColor, this.keyK);
    this.keyDir = look.keyDir.clone().normalize();
    this.back = new THREE.DirectionalLight(look.rimColor, look.rimIntensity * boost);
    scene.add(this.hemi, this.key, this.key.target, this.back, this.back.target, this.spot);
    if (this.shadows) {
      this.key.castShadow = true;
      this.key.shadow.mapSize.set(1024, 1024);
      const s = this.key.shadow.camera;
      s.left = -7.5; s.right = 7.5; s.top = 6; s.bottom = -5; s.near = 1; s.far = 60;
      s.updateProjectionMatrix();
      this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.03;
      const catcher = new THREE.Mesh(this.bin.add(new THREE.PlaneGeometry(26, 9).rotateX(-Math.PI / 2)), this.bin.add(new THREE.ShadowMaterial({ opacity: 0.5 })));
      catcher.position.set(0, 0.006, -1); catcher.receiveShadow = true; catcher.renderOrder = 1;
      scene.add(catcher);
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
    for (const m of this.models) scene.add(m.root, m.world);
    this.models.forEach((m, i) => this.arena.u.uHeroCol.value[i].copy(m.colours.cloth).lerp(m.colours.trim, 0.25));
    // Light adds up to white quickly, so powers start from a deeper shade of the hero's glow.
    const deep = (c: THREE.Color) => { const h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return new THREE.Color().setHSL(h.h, Math.min(1, h.s * 1.1 + 0.1), Math.min(h.l, 0.56)); };
    this.power = [deep(this.models[0].colours.glow), deep(this.models[1].colours.glow)];
    this.fx = new Fx(core, scene, this.camera, this.arena.u, this.power, this.dust, this.anchor);
    this.trails = [new Trail(this.bin, this.power[0]), new Trail(this.bin, this.power[1])];
    scene.add(this.trails[0].mesh, this.trails[1].mesh);
    this.frame = { dt: 0, time: 0, camX: 0, camD: 8, view: 4.6, midY: 1.1, aspect: 1.78, shakeX: 0, shakeY: 0, settled: 1, mood: this.mood, heroX: this.heroX, heroY: this.heroY, glow: this.fx.glow, soft: this.fx.soft, dim: 1 };

    core.finish = look.finish;
    core.renderer.toneMappingExposure = look.exposure;
    core.setView(scene, this.camera);
    if (import.meta.env.DEV) (window as unknown as { __stage?: unknown }).__stage = { mood: this.mood, arena: this.arena, view: this };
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
    const vdt = dt * slow;
    this.time += vdt;
    const frozen = state.hitstop > 0;
    for (let i = 0; i < 2; i++) { this.facing[i] = fs[i].facing; this.updateFighter(i, fs[i], vdt, frozen); }

    const f = this.frame, u = this.arena.u;
    f.dt = vdt; f.time = this.time; f.camX = this.camX; f.camD = this.view / 2 / TAN; f.view = this.view; f.midY = this.midY; f.aspect = this.camera.aspect; f.settled = this.settled; f.dim = u.uDim.value;
    this.fx.begin(vdt, state);
    for (const e of events) { this.mood.event(e, state); this.onEvent(e, state); }
    this.mood.update(state, dt);
    this.fx.projectiles(state.projectiles, state, frozen ? 0 : vdt);
    for (let i = 0; i < 2; i++) this.ambience(i, fs[i], vdt);
    this.arena.update(f);
    // Thunder, footfalls, trains: the ground moves a little. It never adds up with the blows.
    if (this.arena.rumble > 0) { this.rumble = Math.max(this.rumble, this.arena.rumble); this.arena.rumble = 0; }
    this.gain += (this.arena.gain - this.gain) * Math.min(1, dt * 14);
    this.updateCamera(state, dt);
    this.fx.end(vdt, this.camX);
    this.lights();
  }

  private moveOf(i: number, f: FighterState): MoveDef | undefined {
    if (f.state !== 'attack' || !f.move) return undefined;
    const table = (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[this.models[i].id];
    return table?.[f.move];
  }

  private updateFighter(i: number, f: FighterState, dt: number, frozen: boolean) {
    const m = this.models[i], def = this.moveOf(i, f);
    let x = this.pos[i * 2];
    const y = Math.max(0, this.pos[i * 2 + 1]);
    if (frozen && (f.state === 'hit' || f.state === 'launched' || f.state === 'block' || f.state === 'crouchBlock' || f.state === 'wallBounce')) x += Math.sin(this.time * 95) * 0.03;
    m.update(f, def, x, y, i === 0 ? 0.03 : -0.03, dt, this.time + i * 1.7, frozen);
    this.heroX[i] = x; this.heroY[i] = y;

    // Swing trail on heavy swings and specials; along the weapon if there is one.
    const a = m.anim, heavy = !!f.move && HEAVY_SLOTS.has(f.move), w = m.info.costume.weapon, armed = w === 'spear' || w === 'knives';
    const on = f.state === 'attack' && a.limb !== Limb.None && (heavy || armed) ? a.swing * (heavy ? 1 : 0.6) : 0;
    if (armed && (a.limb === Limb.HandR || a.limb === Limb.HandL) && typeof (m as Partial<HasAnchors>).anchor === 'function') { this.anchor(i, 'handR', this.v1); this.anchor(i, 'weaponTip', this.v2); this.trails[i].push(this.v1, this.v2, on); }
    else if (m.limbPoints(a.limb === Limb.None ? Limb.HandR : a.limb, this.v1, this.v2)) this.trails[i].push(this.v1, this.v2, on);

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
  }

  private shake(k: number) { this.trauma = Math.min(1, this.trauma + k); }

  private onEvent(e: DuelEvent, state: DuelState) {
    const fs = state.fighters, fx = this.fx, f = this.frame;
    switch (e.type) {
      case 'hit': {
        const by = fs[e.by], big = e.projectile ? e.heavy || e.damage >= 60 : !!by?.move && BIG_SLOTS.has(by.move);
        this.c1.copy(this.power[e.by]).lerp(this.spark, e.projectile || big ? 0.1 : 0.4);
        // The blow drives away from whoever threw it.
        const dir = Math.sign(fs[1 - e.by].x - by.x) || by.facing;
        fx.hit(e.x, e.y, dir, e.heavy, e.blocked, big && !e.blocked, this.c1);
        this.shake(e.blocked ? (e.heavy ? 0.2 : 0.08) : Math.min(0.7, (e.heavy ? 0.36 : 0.14) + e.damage / 500));
        if (!e.blocked && e.heavy) { this.punch = Math.max(this.punch, 0.05 + Math.min(0.08, e.damage / 1500)); if (e.damage >= 70) { this.arena.shake(e.x, 0.6, f); this.arena.cue('blow', e.x, f); } }
        break;
      }
      case 'special': this.models[e.by].flare(1); fx.special(e.by, this.models[e.by].id, fs[e.by].x, fs[e.by].y, fs[e.by].facing); break;
      case 'crownArt':
        this.models[e.by].flare(2);
        fx.crownArt(e.by, fs[e.by].x, fs[e.by].y);
        this.crownT = 0.7; this.crownWho = e.by; this.drift = 0;
        this.shake(0.5); this.arena.shake(fs[e.by].x, 1.3, f); this.arena.cue('crown', fs[e.by].x, f);
        break;
      case 'throw': this.shake(0.25); fx.dustPuff(fs[1 - e.by].x, 8, 1.1); break;
      case 'projectile': fx.launch(e.owner, e.kind, e.x, e.y, fs[e.owner]?.facing ?? 1); if (e.kind === 'beam' || e.kind === 'blast' || e.kind === 'spike') this.shake(0.22); break;
      case 'impact': { const k = fx.impact(e.kind, e.x, e.y); this.shake(k); if (k > 0.4) this.arena.shake(e.x, k * 1.4, f); break; }
      case 'wallBounce': {
        const side = e.x < 0 ? -1 : 1;
        fx.wallSlam(e.x + side * 0.35, e.y, side, this.power[1 - e.who]);
        this.arena.bump(side, e.y + 0.9, f); this.arena.shake(e.x * 0.85, 1.2, f);
        this.shake(0.7); this.punch = Math.max(this.punch, 0.12);
        break;
      }
      case 'groundBounce': fx.floorSlam(e.x, this.power[1 - e.who], 1.15); this.arena.shake(e.x, 0.9, f); this.shake(0.6); break;
      case 'jump': fx.dustPuff(e.x, 5, 0.8); break;
      case 'land': fx.dustPuff(e.x, 8, this.models[e.who].info.build === 'heavy' || this.models[e.who].info.build === 'machine' ? 1.2 : 0.9); break;
      case 'dash': fx.dustPuff(e.x, 7, 1); break;
      case 'knockdown': fx.floorSlam(e.x, this.power[1 - e.who], 0.7); this.shake(0.35); break;
      case 'round':
        this.snapAll(state);
        fx.clear();
        for (const t of this.trails) t.clear();
        this.koT = this.crownT = 0;
        this.opening = true; this.arena.cue('round', 0, f);
        break;
      case 'fight': this.arena.cue('fight', 0, f); break;
      case 'matchEnd': this.arena.cue('match', fs[e.winner].x, f); break;
      case 'ko':
        fx.whiteFlash();
        this.koT = KO_TIME; this.koWho = e.loser;
        this.c1.copy(this.power[1 - e.loser]);
        fx.hit(fs[e.loser].x, fs[e.loser].y + 1.2, Math.sign(fs[e.loser].x - fs[1 - e.loser].x) || 1, true, false, true, this.c1);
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
    let H = Math.max(3.75, (gap + 1.35) / aspect, (high - low + 2.35) / 0.9);
    // Where the floor line sits: a quarter up; higher on tall phone screens, where buttons cover the bottom.
    const foot = 0.2 + Math.max(0, Math.min(0.18, (1.5 - aspect) * 0.17));
    let lift = high * 0.5;

    this.crownT = Math.max(0, this.crownT - dt); this.koT = Math.max(0, this.koT - dt); this.punch = Math.max(0, this.punch - dt * 0.45);
    if (this.crownT > 0) {
      const w = this.crownWho; this.drift += dt;
      cx += (this.pos[w * 2] + state.fighters[w].facing * 0.35 - cx) * 0.7; H = Math.max(3.1, H * 0.66) - this.drift * 0.16; lift = this.pos[w * 2 + 1] * 0.8 + 0.1; rate = 9;
    } else if (this.koT > 0 || state.phase === 'ko') {
      cx += (this.pos[this.koWho * 2] - cx) * 0.3; H = Math.max(3.4, H * 0.88); rate = 4;
    } else if (state.phase === 'roundEnd' || state.phase === 'matchEnd') {
      const w = state.roundWinner; if (w === 0 || w === 1) { cx += (this.pos[w * 2] - cx) * 0.75; H = 3.6 / Math.min(1, aspect * 0.9); rate = 2; }
    }
    H *= 1 - this.punch;
    // Do not look far past the ends of the stage.
    const half = H * aspect / 2, edge = STAGE_HALF + 1.7;
    cx = half < edge ? Math.max(-edge + half, Math.min(edge - half, cx)) : 0;
    // Zoom out fast (nobody may leave the picture), zoom in gently.
    const k = 1 - Math.exp(-rate * dt), kz = 1 - Math.exp(-(H > this.view ? 9 : rate * 0.6) * dt);
    this.camX += (cx - this.camX) * k;
    this.view += (H - this.view) * kz;
    // …but whoever stands lowest keeps their feet in the picture.
    const mid = Math.min(this.view * (0.5 - foot) + lift, low + this.view * (this.crownT > 0 ? 0.5 : 0.44)), eye = 0.92 + Math.max(0, this.view - 7.5) * 0.28 + lift * 0.55;
    this.midY += (mid - this.midY) * Math.max(k, kz);
    this.eyeY += (eye - this.eyeY) * k;

    // Launches, dashes and teleports can outrun the easing above: catch up at once, so nobody is ever lost.
    if (this.crownT <= 0 && state.phase !== 'roundEnd' && state.phase !== 'matchEnd') {
      const q = 1 - Math.exp(-28 * dt), need = Math.max(this.view, (gap + 1.0) / aspect), room = need * aspect / 2 - 0.5, lo = Math.max(x0, x1) - room, hi = Math.min(x0, x1) + room;
      this.view += (need - this.view) * q;
      if (lo <= hi) this.camX += (Math.max(lo, Math.min(hi, this.camX)) - this.camX) * q;
      const over = high + 2.0 - (this.midY + this.view / 2);
      if (over > 0) { this.view += over * 0.6 * q; this.midY += over * 0.7 * q; }
      const under = this.midY - this.view * 0.45 - low;
      if (under > 0) { this.midY -= under * q; if (over > -under) this.view += under * q; }
    }

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const sh = this.trauma * this.trauma * 0.035 * this.view, t = this.time * (this.koT > 0 ? 3 : 1);
    let sx = sh * (Math.sin(t * 61) + Math.sin(t * 37) * 0.5), sy = sh * (Math.sin(t * 53 + 1) + Math.sin(t * 29) * 0.5);
    this.rumble = Math.max(0, this.rumble - dt * 0.55);
    const rm = this.rumble * this.rumble * 0.02 * this.view; sx += rm * Math.sin(this.time * 27); sy += rm * Math.sin(this.time * 34 + 2);
    this.frame.shakeX = -sx * 1.6 / this.view; this.frame.shakeY = -sy * 1.6 / this.view;
    const d = this.view / 2 / TAN;
    cam.position.set(this.camX + sx, Math.max(0.35, this.eyeY + sy), d);
    this.v1.set(this.camX + sx * 0.6, this.midY + sy * 0.6, 0);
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

  private lights() {
    const t = this.key.target.position, look = this.arena.look, dim = this.arena.u.uDim.value;
    t.set(Math.round(this.camX * 2) / 2, 0, 0);
    this.key.position.copy(t).addScaledVector(this.keyDir, -30);
    this.back.target.position.set(this.camX, 1, 0);
    this.back.position.set(this.camX, 1, 0).addScaledVector(look.rimDir, -30);
    // The lights on the heroes follow the stage as the fight heats up.
    const h = Math.max(0, Math.min(1, (this.mood.heat - 0.5) / 1.5)), c = this.hues;
    this.back.color.copy(c[0]).lerp(c[1], h); this.rim.color.value.copy(c[2]).lerp(c[3], h);
    this.key.intensity = this.keyK * (0.5 + 0.5 * dim) * (1 + this.gain); this.hemi.intensity = this.hemiK * (0.45 + 0.55 * dim);
    const b = this.fx.best;
    this.spot.color.copy(b.c); this.spot.position.set(b.x, Math.max(0.6, b.y), b.z + 0.7); this.spot.intensity = Math.min(9, b.k * 1.9);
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
    this.fx.clear();
    for (const t of this.trails) t.clear();
    this.crownT = 0; this.koT = 0; this.trauma = 0; this.punch = 0;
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
    for (const m of this.models) m.dispose();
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
/** Seconds the camera and the effects linger on the hit that ends a round. */
const KO_TIME = 1.5;
/** Ticks the opening camera move takes ("Fight!" comes at 90). */
const OPENING = 80;
/** A power's colour as light on the set: saturated, so it stays that colour when it is bright. */
function stageColour(glow: string, accent: string) { const c = new THREE.Color(glow).lerp(new THREE.Color(accent), 0.5), h = { h: 0, s: 0, l: 0 }; c.getHSL(h); return c.setHSL(h.h, Math.min(1, h.s * 1.2 + 0.1), Math.min(0.5, h.l)); }
