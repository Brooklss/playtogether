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
import { STAGE_LIST } from '../config/stages';
import { MOVES } from '../sim/moves';
import { STAGE_HALF, type DuelEvent, type DuelState, type DuelViewOptions, type FighterState, type IDuelView, type MoveDef } from '../sim/types';
import { buildArena, type Arena } from './arena';
import { Bin } from './bin';
import { FighterModel, makeRim, type Rim } from './fighters';
import { Fx, Trail } from './fx';
import { Limb } from './poses';

/** The stages, in the same order as the lobby's STAGE_LIST (the option is an index into it). */
export const STAGES: { name: string; blurb: string }[] = STAGE_LIST.map((s) => ({ name: s.name, blurb: s.blurb }));

const HEAVY_SLOTS = new Set(['heavy', 'crouchHeavy', 'airHeavy', 'special1', 'special2', 'crownArt', 'throw']);

export class DuelView implements IDuelView {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, innerWidth / Math.max(1, innerHeight), 0.1, 320);
  private bin = new Bin();
  private arena: Arena;
  private rim: Rim;
  private models: [FighterModel, FighterModel];
  private trails: [Trail, Trail];
  private fx: Fx;
  private hemi: THREE.HemisphereLight;
  private key: THREE.DirectionalLight;
  private back: THREE.DirectionalLight;
  private spot: THREE.PointLight;
  private blobs: THREE.Mesh[] = [];
  private shadows: boolean;
  private keyDir: THREE.Vector3;

  // interpolation between simulation ticks
  private lastTick = -1;
  private alpha = 1;
  private prev = new Float32Array(4);
  private cur = new Float32Array(4);
  private pos = new Float32Array(4);

  // camera
  private camX = 0; private camY = 1.5; private camD = 12; private lookY = 1.1;
  private trauma = 0;
  private crownT = 0; private crownWho = 0;
  private koT = 0; private koWho = 0;
  private time = 0;
  private spotLevel = 0;
  private dust: THREE.Color;
  private spark: THREE.Color;
  private steamT = 0;

  // scratch
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private c1 = new THREE.Color();
  private proj = new THREE.Vector3();
  private out = { x: 0, y: 0 };

  constructor(private core: RenderCore, private options: DuelViewOptions) {
    const scene = this.scene;
    scene.add(this.camera);
    this.arena = buildArena(core, options.stage);
    const look = this.arena.look;
    scene.add(this.arena.group);
    scene.background = new THREE.Color(look.background);
    scene.fog = new THREE.Fog(look.fog, look.fogNear, look.fogFar);
    const env = core.skyEnvironment(look.env[0], look.env[1], look.env[2]);
    scene.environment = env;
    if (env) scene.environmentIntensity = 0.55;
    this.dust = new THREE.Color(look.dust);
    this.spark = new THREE.Color(look.spark);

    // Lights: sky fill, a key that casts the shadows, a strong back light for rims.
    const boost = env ? 1 : 1.3;
    this.shadows = core.preset.shadows !== 'none';
    this.hemi = new THREE.HemisphereLight(look.sky, look.ground, look.hemiIntensity * boost);
    this.key = new THREE.DirectionalLight(look.keyColor, look.keyIntensity * boost);
    this.keyDir = look.keyDir.clone().normalize();
    if (this.shadows) {
      this.key.castShadow = true;
      const size = Math.min(2048, Math.max(512, core.preset.shadowMapSize || 1024));
      this.key.shadow.mapSize.set(size, size);
      const s = this.key.shadow.camera;
      s.left = -11; s.right = 11; s.top = 9; s.bottom = -9; s.near = 1; s.far = 70;
      s.updateProjectionMatrix();
      this.key.shadow.bias = -0.0006;
      this.key.shadow.normalBias = 0.03;
    }
    this.back = new THREE.DirectionalLight(look.rimColor, look.rimIntensity * boost);
    this.back.position.copy(look.rimDir).normalize().multiplyScalar(-30);
    this.spot = new THREE.PointLight(0xffffff, 0, 9, 1.4);
    scene.add(this.hemi, this.key, this.key.target, this.back, this.back.target, this.spot);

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
    this.fx = new Fx(core, scene, this.camera, [this.models[0].colours.glow, this.models[1].colours.glow]);
    this.trails = [new Trail(this.bin, this.models[0].colours.glow), new Trail(this.bin, this.models[1].colours.glow)];
    scene.add(this.trails[0].mesh, this.trails[1].mesh);

    if (!this.shadows) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      const t = this.bin.add(new THREE.CanvasTexture(c));
      const geo = this.bin.add(new THREE.PlaneGeometry(1.3, 0.75).rotateX(-Math.PI / 2));
      for (let i = 0; i < 2; i++) {
        const mat = this.bin.add(new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
        const blob = new THREE.Mesh(geo, mat);
        blob.position.y = 0.015;
        blob.renderOrder = 2;
        scene.add(blob);
        this.blobs.push(blob);
      }
    }

    core.finish = look.finish;
    core.renderer.toneMappingExposure = look.exposure;
    core.setView(scene, this.camera);
  }

  // ---------------------------------------------------------------- frame

  update(state: DuelState, events: DuelEvent[], dt: number) {
    dt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    const fs = state.fighters;

    // A new match on the same view (rematch), a reload, or a big jump: start clean.
    if (state.tick < this.lastTick || state.tick > this.lastTick + 30 || this.lastTick < 0) this.reset(state);
    if (state.tick !== this.lastTick) {
      for (let i = 0; i < 2; i++) {
        const nx = fs[i].x, ny = fs[i].y;
        // Teleports (Fold the Map) snap instead of sliding across.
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

    const slow = state.phase === 'ko' ? 0.4 : 1;
    const vdt = dt * slow;
    this.time += vdt;
    for (const e of events) this.onEvent(e, state);

    const frozen = state.hitstop > 0;
    for (let i = 0; i < 2; i++) this.updateFighter(i, fs[i], state, vdt, frozen);
    this.fx.syncProjectiles(state.projectiles, vdt);
    this.fx.update(vdt);
    this.updateCamera(state, dt);
    this.arena.update(vdt, this.time, this.camX);

    // Shadows and lights follow the action.
    const t = this.key.target.position;
    t.set(Math.round(this.camX * 2) / 2, 0, 0);
    this.key.position.copy(t).addScaledVector(this.keyDir, -30);
    this.back.target.position.set(this.camX, 1, 0);
    this.back.position.set(this.camX, 1, 0).addScaledVector(this.arena.look.rimDir, -30);
  }

  private moveOf(i: number, f: FighterState): MoveDef | undefined {
    if (f.state !== 'attack' || !f.move) return undefined;
    const table = (MOVES as Record<string, Record<string, MoveDef> | undefined> | undefined)?.[this.models[i].id];
    return table?.[f.move];
  }

  private updateFighter(i: number, f: FighterState, state: DuelState, dt: number, frozen: boolean) {
    const m = this.models[i];
    const def = this.moveOf(i, f);
    let x = this.pos[i * 2];
    const y = Math.max(0, this.pos[i * 2 + 1]);
    if (frozen && (f.state === 'hit' || f.state === 'launched' || f.state === 'block' || f.state === 'crouchBlock')) x += Math.sin(this.time * 95) * 0.025;
    m.update(f, def, x, y, i === 0 ? 0.03 : -0.03, dt, this.time + i * 1.7, frozen);
    // Performer stays lit above the Crown Art darkness.
    m.setRenderOrder(this.fx.dimmed && this.crownWho === i ? 2 : 0);

    // Swing trail on heavy swings and specials.
    const a = m.anim;
    const heavy = !!f.move && HEAVY_SLOTS.has(f.move);
    const on = f.state === 'attack' && a.limb !== Limb.None && heavy ? a.swing : 0;
    if (m.limbPoints(a.limb === Limb.None ? Limb.HandR : a.limb, this.v1, this.v2)) this.trails[i].push(this.v1, this.v2, frozen ? Math.min(on, 1) : on);

    if (this.blobs[i]) {
      const k = Math.max(0.25, 1 - y / 3);
      this.blobs[i].position.x = x;
      this.blobs[i].scale.setScalar(k * (m.info.build === 'heavy' || m.info.build === 'machine' ? 1.2 : 1));
      (this.blobs[i].material as THREE.MeshBasicMaterial).opacity = k;
      this.blobs[i].visible = m.root.visible;
    }
    // Ramjack's engine vents a little exhaust now and then.
    if (m.id === 'ramjack' && dt > 0) {
      this.steamT -= dt;
      if (this.steamT <= 0) {
        this.steamT = f.state === 'attack' ? 0.12 : 0.7 + Math.random() * 0.6;
        m.rig.head.getWorldPosition(this.v1);
        this.fx.emitSoft(this.v1.x - f.facing * 0.15, this.v1.y + 0.05, 0, 2, this.c1.set('#e8e4dc'), { size: 0.35, grow: 2.5, life: 0.9, speed: 0.4, up: 0.9, drag: 1.5, alpha: 0.4 });
      }
    }
    void state;
  }

  private onEvent(e: DuelEvent, state: DuelState) {
    const fs = state.fighters;
    switch (e.type) {
      case 'hit': {
        const by = this.models[e.by];
        const dir = fs[e.by]?.facing ?? 1;
        this.c1.copy(by.colours.glow).lerp(this.spark, e.projectile ? 0.2 : 0.5);
        this.fx.hit(e.x, e.y, e.heavy, e.blocked, dir, this.c1);
        this.trauma = Math.min(1, this.trauma + (e.blocked ? 0.12 : e.heavy ? 0.5 : 0.22));
        if (!e.blocked && e.heavy) { this.spot.color.copy(this.c1); this.spot.position.set(e.x, e.y, 1.2); this.spotLevel = Math.max(this.spotLevel, 3); }
        break;
      }
      case 'special': case 'crownArt': {
        const m = this.models[e.by];
        const f = fs[e.by];
        const glow = m.colours.glow;
        m.flare(e.type === 'crownArt' ? 2 : 1);
        m.tip.getWorldPosition(this.v1);
        this.fx.burst(this.v1.x, this.v1.y, 0.2, glow, e.type === 'crownArt' ? 30 : 16);
        this.fx.floorRing(f.x, glow, e.type === 'crownArt' ? 3 : 1.8);
        this.flourish(m, f);
        if (e.type === 'crownArt') {
          m.rig.head.getWorldPosition(this.v2);
          this.fx.crownArt(f.x, this.v2.y + 0.25, glow);
          this.crownT = 1.7;
          this.crownWho = e.by;
          this.trauma = Math.min(1, this.trauma + 0.35);
        }
        break;
      }
      case 'throw':
        this.trauma = Math.min(1, this.trauma + 0.3);
        this.fx.dust(fs[1 - e.by].x, 14, this.dust, 2);
        break;
      case 'projectile': {
        const glow = this.models[e.owner].colours.glow;
        this.fx.emitGlow(e.x, e.y, 0.2, 8, glow, { size: 0.12, life: 0.35, speed: 2.5 });
        break;
      }
      case 'jump': this.fx.dust(e.x, 6, this.dust, 1.4); break;
      case 'land': this.fx.dust(e.x, 10, this.dust, 1.8); break;
      case 'dash': this.fx.dust(e.x, 7, this.dust, 2.2, -(fs[e.who]?.facing ?? 1)); break;
      case 'knockdown':
        this.fx.dust(e.x, 22, this.dust, 2.8);
        this.trauma = Math.min(1, this.trauma + 0.3);
        break;
      case 'round':
        this.snapAll(state);
        this.fx.clear();
        for (const t of this.trails) t.clear();
        break;
      case 'ko':
        this.fx.koFlash();
        this.koT = 2.2;
        this.koWho = e.loser;
        this.trauma = Math.min(1, this.trauma + 0.6);
        this.spot.color.set('#ffffff'); this.spot.position.set(fs[e.loser].x, 1.5, 1.5); this.spotLevel = 5;
        break;
      default:
        break;
    }
  }

  /** Each fighter's own special flourish, in their glow colour. */
  private flourish(m: FighterModel, f: FighterState) {
    const glow = m.colours.glow, x = f.x, y = f.y;
    const fx = this.fx;
    switch (m.id) {
      case 'ironroot': fx.emitGlow(x, y + 0.2, 0, 24, glow, { size: 0.1, life: 0.6, speed: 4.5, spread: Math.PI, up: 0.5, grav: -6 }); break;
      case 'zephyra': fx.emitGlow(x, y + 0.4, 0, 30, glow, { size: 0.09, life: 0.9, speed: 2.5, up: 3, drag: 1 }); break;
      case 'helia': fx.emitGlow(x + f.facing * 0.8, y + 1.2, 0, 24, glow, { size: 0.09, life: 0.8, speed: 2.5, grav: -5 }); break;
      case 'foldwalker':
        // Space folds: a tight flash and a ring of pale sparks.
        fx.burst(x, y + 1.1, 0.1, glow, 10, 0.08);
        fx.emitGlow(x, y + 1.0, 0, 22, glow, { size: 0.08, life: 0.6, speed: 3.5, drag: 3 });
        break;
      case 'tessel':
        fx.emitGlow(x, y + 1.0, 0, 24, glow, { size: 0.06, life: 1.2, speed: 1.5, up: 0.5, drag: 0.8 });
        fx.emitGlow(x + f.facing * 0.5, y + 1.1, 0, 12, glow, { size: 0.12, life: 0.8, speed: 1.2, drag: 2 });
        break;
      case 'ramjack':
        fx.emitSoft(x, y + 1.6, 0, 10, this.c1.set('#eeeae2'), { size: 0.5, grow: 2.5, life: 1.0, speed: 1.6, up: 1.5, alpha: 0.55 });
        fx.emitGlow(x, y + 1.2, 0, 14, glow, { size: 0.07, life: 0.5, speed: 5, grav: -8 });
        break;
    }
  }

  private updateCamera(state: DuelState, dt: number) {
    const cam = this.camera;
    cam.aspect = innerWidth / Math.max(1, innerHeight);
    const x0 = this.pos[0], x1 = this.pos[2];
    const y0 = Math.max(0, this.pos[1]), y1 = Math.max(0, this.pos[3]);
    const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), tanH = tanV * cam.aspect;
    const gap = Math.abs(x0 - x1);
    let cx = (x0 + x1) / 2;
    let dist = Math.max((gap / 2 + 1.8) / tanH, 2.55 / tanV);
    dist = Math.min(24, Math.max(7, dist));
    const maxY = Math.max(y0, y1);
    let camY = 1.75 + maxY * 0.35, lookY = 1.15 + maxY * 0.45;
    let rate = 4;
    this.crownT = Math.max(0, this.crownT - dt);
    this.koT = Math.max(0, this.koT - dt);
    if (this.crownT > 0) {
      const who = this.crownWho;
      cx += (this.pos[who * 2] - cx) * 0.45;
      dist *= 0.74; lookY += 0.15; camY -= 0.1; rate = 6;
      this.spot.color.copy(this.models[who].colours.glow);
      this.spot.position.set(this.pos[who * 2] + state.fighters[who].facing * 0.6, 1.6 + this.pos[who * 2 + 1], 1.6);
      this.spotLevel = Math.max(this.spotLevel, 4 * Math.min(1, this.crownT * 2));
    } else this.fx.endCrown();
    if (this.koT > 0 || state.phase === 'ko') {
      cx += (this.pos[this.koWho * 2] - cx) * 0.35;
      dist *= 0.82; rate = 3;
    }
    // Keep the far walls just off screen.
    const halfView = dist * tanH, edge = STAGE_HALF + 2.2;
    if (halfView < edge) cx = Math.max(-edge + halfView, Math.min(edge - halfView, cx));
    else cx = 0;
    const k = 1 - Math.exp(-rate * dt);
    this.camX += (cx - this.camX) * k;
    this.camD += (dist - this.camD) * k;
    this.camY += (camY - this.camY) * k;
    this.lookY += (lookY - this.lookY) * k;
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    const sh = this.trauma * this.trauma * 0.22, t = this.time;
    const sx = sh * (Math.sin(t * 61) + Math.sin(t * 37) * 0.5), sy = sh * (Math.sin(t * 53 + 1) + Math.sin(t * 29) * 0.5);
    cam.position.set(this.camX + sx, this.camY + sy, this.camD);
    cam.lookAt(this.camX + sx * 0.5, this.lookY + sy * 0.5, 0);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.spotLevel = Math.max(0, this.spotLevel - dt * 6);
    this.spot.intensity = this.spotLevel;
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
    this.crownT = 0; this.koT = 0; this.trauma = 0; this.spotLevel = 0;
    const x = (state.fighters[0].x + state.fighters[1].x) / 2;
    this.camX = Math.max(-STAGE_HALF, Math.min(STAGE_HALF, x));
    this.lastTick = state.tick;
  }

  project(x: number, y: number) {
    this.proj.set(x, y, 0).project(this.camera);
    this.out.x = (this.proj.x + 1) / 2 * innerWidth;
    this.out.y = (1 - this.proj.y) / 2 * innerHeight;
    return { x: this.out.x, y: this.out.y };
  }

  dispose() {
    for (const m of this.models) m.dispose();
    this.fx.dispose();
    this.arena.dispose();
    for (const l of [this.key, this.back, this.spot, this.hemi]) { l.removeFromParent(); l.dispose(); }
    this.key.target.removeFromParent();
    this.back.target.removeFromParent();
    for (const b of this.blobs) b.removeFromParent();
    for (const t of this.trails) t.mesh.removeFromParent();
    this.bin.dispose();
    this.scene.environment = null;
    this.scene.clear();
    this.core.finish = null;
    this.core.setView(null, null);
    void this.options;
  }
}
