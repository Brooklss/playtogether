/**
 * A Crownbreakers fighter on screen: a sculpted hero body in a painted suit
 * (heroes.ts), posed every frame by the shared Rig and pose system.
 *
 * If the body models could not be loaded, a simple figure made in code
 * (blocky.ts) stands in, driven by the same Rig.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { FIGHTERS, type FighterId, type FighterInfo } from '../config/fighters';
import type { FighterState, MoveDef } from '../sim/types';
import { Bin } from './bin';
import { buildBlocky } from './blocky';
import { HeroBody, heroReady } from './heroes';
import { POSE_N, Rig, dimsFor, type Dims } from './rig';
import { Limb, buildPoses, targetPose, type AnimInfo, type PoseSet } from './poses';
import type { Rim } from './rim';

export { makeRim, type Rim } from './rim';
export { preloadHeroes } from './heroes';

// ---------------------------------------------------------------- colours

export interface Colours { cloth: THREE.Color; cloth2: THREE.Color; trim: THREE.Color; skin: THREE.Color; glow: THREE.Color; trimGlow: number }

/** Outfit colours. `alt` = player 2 mirrors player 1's pick exactly and needs a different tint. */
export function outfitColours(f: FighterInfo, outfit: number, mine: string, alt: boolean): Colours {
  const p = f.palette;
  const c = (s: string) => new THREE.Color(s);
  let cloth = c(p.primary), cloth2 = c(p.secondary), trim = c(p.accent), trimGlow = 0;
  if (outfit === 1) {
    // Midnight: near-black cloth, the trim kept bright.
    cloth = c(p.primary).lerp(c('#0d0f16'), 0.86);
    cloth2 = c(p.secondary).lerp(c('#15182a'), 0.8);
    trim = c(p.accent).lerp(c(p.glow), 0.4).multiplyScalar(1.1);
    trimGlow = 0.35;
  } else if (outfit === 2) {
    // Sunrise: warm, pale cloth.
    // (kept clearly off skin tones: creamy white with a deep warm second colour)
    cloth = c(p.primary).lerp(c('#fff4e4'), 0.78);
    cloth2 = c(p.secondary).lerp(c('#a83a24'), 0.62);
    trim = c(p.accent).lerp(c('#ff7a3d'), 0.35);
  } else if (outfit === 3) {
    let col: THREE.Color;
    try { col = c(mine || p.primary); } catch { col = c(p.primary); }
    cloth = col.clone();
    cloth2 = col.clone().multiplyScalar(0.38).lerp(c(p.secondary), 0.3);
  }
  if (alt) {
    const hsl = { h: 0, s: 0, l: 0 };
    cloth.getHSL(hsl);
    if (hsl.s < 0.25) { cloth.lerp(c('#3f72b0'), 0.5); cloth2.lerp(c('#24456e'), 0.4); }
    else { cloth.offsetHSL(0.45, 0.05, -0.06); cloth2.offsetHSL(0.4, 0, -0.04); }
  }
  return { cloth, cloth2, trim, skin: c(p.skin), glow: c(p.glow), trimGlow };
}

// ---------------------------------------------------------------- the model

/** Points a trail can follow. */
export interface LimbAnchors { base: THREE.Object3D; tip: THREE.Object3D }

export class FighterModel {
  /** Placed at the fighter's stage position; scale.x = facing. */
  readonly root: THREE.Group;
  /** World-space extras (the cape or scarf): add to the scene next to root. */
  readonly world = new THREE.Group();
  readonly id: FighterId;
  readonly info: FighterInfo;
  readonly d: Dims;
  readonly rig: Rig;
  readonly poses: PoseSet;
  readonly colours: Colours;
  readonly meshes: THREE.Mesh[] = [];
  readonly anim: AnimInfo = { rate: 14, limb: Limb.None, swing: 0, vis: 1, phase: -1, u: 0, openL: 0, openR: 0 };
  /** Where specials come from (the right fist). */
  readonly tip = new THREE.Object3D();
  private readonly bin = new Bin();
  private readonly hero: HeroBody | null = null;
  private readonly cur = new Float32Array(POSE_N);
  private readonly target = new Float32Array(POSE_N);
  private readonly anchors: Record<number, LimbAnchors>;
  private readonly glowMat: (THREE.Material & { emissiveIntensity: number }) | null = null;
  private glowBoost = 0;
  private walk = 0;
  private face = 1;
  private vis = 1;
  private openL = 0;
  private openR = 0;
  private started = false;

  constructor(core: RenderCore, fighter: number, outfit: number, colour: string, alt: boolean, rim: Rim, shadows: boolean) {
    this.info = FIGHTERS[((fighter % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length];
    this.id = this.info.id;
    this.colours = outfitColours(this.info, outfit, colour, alt);
    const costume = this.info.costume;
    let hero: HeroBody | null = null;
    if (heroReady(costume.body)) {
      try { hero = new HeroBody(core, this.info, this.colours, rim, shadows, this.bin); }
      catch (e) { console.warn('[duel] could not build the hero body; using the simple figure', e); hero = null; }
    }
    this.hero = hero;
    this.d = hero ? hero.dims : dimsFor(this.info.build);
    this.rig = new Rig(this.d);
    this.root = this.rig.root;
    this.rig.yaw.scale.setScalar(costume.height);
    this.poses = buildPoses(this.id, this.d);
    if (hero) {
      this.rig.yaw.add(hero.group);
      this.meshes.push(...hero.meshes);
      if (hero.cape) { this.world.add(hero.cape.mesh); this.meshes.push(hero.cape.mesh); }
      hero.fistR.add(this.tip);
      this.anchors = {
        [Limb.HandL]: { base: hero.elbowL, tip: hero.fistL },
        [Limb.HandR]: { base: hero.elbowR, tip: hero.fistR },
        [Limb.FootL]: { base: hero.kneeL, tip: hero.toeL },
        [Limb.FootR]: { base: hero.kneeR, tip: hero.toeR },
      };
    } else {
      this.glowMat = buildBlocky(core, this.rig, this.d, this.info, this.colours, rim, this.bin, shadows, this.meshes);
      const at = (parent: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
      const r = this.rig;
      this.tip.position.set(0, -0.1, 0);
      r.wrR.add(this.tip);
      this.anchors = {
        [Limb.HandL]: { base: r.elL, tip: at(r.wrL, 0, -0.08, 0) },
        [Limb.HandR]: { base: r.elR, tip: this.tip },
        [Limb.FootL]: { base: r.knL, tip: at(r.anL, 0, -this.d.ankle, 0.16) },
        [Limb.FootR]: { base: r.knR, tip: at(r.anR, 0, -this.d.ankle, 0.16) },
      };
    }
    this.cur.set(this.poses.stance);
    this.rig.apply(this.cur);
    this.hero?.pose(this.rig);
  }

  /** World positions of the swinging limb's two ends. False if there is none. */
  limbPoints(limb: Limb, base: THREE.Vector3, tip: THREE.Vector3): boolean {
    const a = this.anchors[limb];
    if (!a) return false;
    a.base.getWorldPosition(base);
    a.tip.getWorldPosition(tip);
    return true;
  }

  /** Flash the glow parts (specials, crown arts). */
  flare(amount: number) { this.glowBoost = Math.max(this.glowBoost, amount); }

  setRenderOrder(n: number) { for (const m of this.meshes) m.renderOrder = n; }

  /**
   * Pose the fighter. `x`, `y` are the (interpolated) stage position; `frozen`
   * holds the pose during hitstop; `time` is a free clock for idles.
   */
  update(fs: FighterState, def: MoveDef | undefined, x: number, y: number, z: number, dt: number, time: number, frozen: boolean) {
    const fwd = (fs.vx || 0) * (fs.facing || 1);
    if (!frozen) {
      if (fs.state === 'walk' || fs.state === 'intro') this.walk += fwd * dt * (Math.PI / 0.4);
      else if (fs.state === 'dash') this.walk += Math.max(3, Math.abs(fwd)) * dt * (Math.PI / 0.64);
    }
    targetPose(this.target, this.id, this.poses, this.d, fs, def, time, this.walk, this.anim);
    if (!this.started) { this.cur.set(this.target); this.started = true; this.openL = this.anim.openL; this.openR = this.anim.openR; }
    if (!frozen) {
      const k = 1 - Math.exp(-this.anim.rate * Math.max(0, dt));
      for (let i = 0; i < POSE_N; i++) this.cur[i] += (this.target[i] - this.cur[i]) * k;
      this.face += ((fs.facing === -1 ? -1 : 1) - this.face) * Math.min(1, dt * 22);
      this.vis += (this.anim.vis - this.vis) * Math.min(1, dt * 30);
      const kh = Math.min(1, dt * 14);
      this.openL += (this.anim.openL - this.openL) * kh;
      this.openR += (this.anim.openR - this.openR) * kh;
    }
    this.rig.apply(this.cur);
    const f = Math.abs(this.face) < 0.06 ? (this.face < 0 ? -0.06 : 0.06) : this.face;
    const v = Math.max(0.001, this.vis);
    this.root.position.set(x, y, z);
    this.root.scale.set(f * v, v, v);
    this.root.visible = v > 0.01;
    this.glowBoost = Math.max(0, this.glowBoost - dt * 1.4);
    const power = this.glowBoost + (fs.state === 'attack' && (def?.anim === 'crown' || def?.projectile) ? 0.35 : 0);
    if (this.hero) {
      this.hero.setHands(this.openL, this.openR);
      this.hero.pose(this.rig);
      this.hero.setGlow(power);
    } else if (this.glowMat) this.glowMat.emissiveIntensity = 1.3 * (1 + power * 2.5);
    this.root.updateMatrixWorld(true);
    if (this.hero?.cape) {
      this.hero.cape.mesh.visible = this.root.visible && v > 0.6;
      this.hero.cape.update(frozen ? 0 : dt, time, fs.facing || 1);
    }
  }

  /** Snap to the current pose (new round, teleports). */
  snap() { this.started = false; this.hero?.cape?.reset(); }

  dispose() {
    this.root.removeFromParent();
    this.world.removeFromParent();
    this.hero?.dispose();
    this.bin.dispose();
  }
}
