/**
 * The heroes' bodies: sculpted, skinned human figures (CC0, Quaternius
 * Universal Base Characters, see scripts/build-duel-heroes.mjs). Skin-tight
 * cloth is painted on (suit.ts); everything else they wear is one extra
 * skinned mesh cut to fit (costume.ts), plus a cape (cape.ts) and weapons
 * (weapons.ts).
 *
 * The figures are driven by the same pose system as everything else: each
 * frame the Rig's joints are posed by poses.ts, and their orientations are
 * copied onto the body's bones (retargeting). In rig model space every joint
 * is unrotated in the zero pose, so a joint's model-space rotation D is its
 * rotation away from rest; a bone's model-space rotation becomes D·C·R, with
 * R the bone's rest rotation and C a fixed turn that takes the bone's rest
 * direction to the rig's (the T-pose arms swing down to the sides). The bone
 * matrices are written directly (not composed from parents), so the "bulk"
 * scaling of the chest and arms never shears the bones below it.
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { FighterInfo } from '../config/fighters';
import type { Bin } from './bin';
import { Cape, capeMaterial, type CapeSpec } from './cape';
import type { AnchorName } from './anchors';
import { dress } from './costume';
import { costumeMaterial } from './costumeMaterial';
import { loadReal } from './realkit';
import { loadClips, warmClips } from './clips';
import { BodyScan, Slot } from './garment';
import { withRim, type Rim } from './rim';
import type { Grip } from './holds';
import { Hands } from './hands';
import { P, type Dims, type Pose, type Rig } from './rig';
import { applySuit, suitDefines, suitUniforms, type Marks, type SuitUniforms } from './suit';
import { DAGGER_TIP, SPEAR_BUTT, SPEAR_TIP, VANE_BUTT, VANE_PIVOT, VANE_TIP, arrowGeometry, daggerGeometry, spearGeometry, vaneGeometry } from './weapons';

type BodyKind = 'male' | 'female';

interface Template {
  kind: BodyKind;
  scene: THREE.Object3D;
  dark: THREE.Texture | null;
  marks: Marks;
  dims: Dims;
  /** Rest matrix of every bone in armature (= rig model) space, by name. */
  rest: Map<string, THREE.Matrix4>;
  /** Rest positions of the body's vertices. */
  verts: Float32Array;
  head: THREE.Box3;
  scan: BodyScan;
  /** Turns armature space into the space the shared skeleton is bound in. */
  bind: THREE.Matrix4;
}

const templates = new Map<BodyKind, Template>();
let loading: Promise<void> | null = null;

/**
 * Load both bodies, the animation clips and the light of real places (cached; safe to call again).
 * `stages`: also what the stages are made of (the customise page can do without). Failures are
 * logged and leave the blocky fallback, and poses without clips.
 */
export function preloadHeroes(assets: AssetLoader, stages = true): Promise<void> {
  const real = loadReal(assets, stages);
  if (!loading) {
    loading = Promise.all((['male', 'female'] as const).map(async (kind) => {
      try {
        const [gltf, dark] = await Promise.all([
          assets.gltf(`duel/heroes/${kind}.glb`),
          assets.texture(`duel/heroes/${kind}_dark.webp`, { srgb: true, repeat: false }).catch(() => null),
        ]);
        if (!templates.has(kind)) templates.set(kind, prepare(kind, gltf, dark));
      } catch (e) {
        console.warn(`[duel] hero body "${kind}" failed to load; using the simple figure`, e);
      }
    }).concat(loadClips(assets))).then(async () => {
      for (const t of templates.values()) await warmClips(t.dims);
      if (templates.size < 2) loading = null; // let a later call try again
    });
  }
  return Promise.all([loading, real]).then(() => undefined);
}

/** Cut a hero's costume to fit ahead of time (it takes a while, and is kept). Call after `preloadHeroes`. */
export function cutCostume(info: FighterInfo) { const t = templates.get(info.costume.body); if (t) dress(info, t.scan, t.marks, t.head); }

export function heroReady(kind: BodyKind): boolean { return templates.has(kind); }

// ---------------------------------------------------------------- measuring

const v3 = () => new THREE.Vector3();

function prepare(kind: BodyKind, gltf: GLTF, dark: THREE.Texture | null): Template {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  if (dark) { dark.flipY = false; dark.wrapS = dark.wrapT = THREE.ClampToEdgeWrapping; dark.needsUpdate = true; }
  const arm = scene.getObjectByName('Armature') ?? scene;
  const armInv = arm.matrixWorld.clone().invert();
  const rest = new Map<string, THREE.Matrix4>();
  scene.traverse((o) => { if ((o as THREE.Bone).isBone) rest.set(o.name, armInv.clone().multiply(o.matrixWorld)); });
  const at = (n: string) => new THREE.Vector3().setFromMatrixPosition(rest.get(n) ?? new THREE.Matrix4());

  const body = scene.getObjectByName('Body') as THREE.SkinnedMesh;
  const eyes = scene.getObjectByName('Eyes') as THREE.SkinnedMesh | undefined;
  const restOf = (m: THREE.SkinnedMesh) => {
    const n = m.geometry.getAttribute('position').count;
    const out = new Float32Array(n * 3);
    const t = v3();
    m.updateMatrixWorld(true);
    const toArm = armInv.clone().multiply(m.matrixWorld);
    for (let i = 0; i < n; i++) { m.getVertexPosition(i, t); t.applyMatrix4(toArm); out[i * 3] = t.x; out[i * 3 + 1] = t.y; out[i * 3 + 2] = t.z; }
    return out;
  };
  const verts = restOf(body);
  if (!body.geometry.getAttribute('restPos')) body.geometry.setAttribute('restPos', new THREE.BufferAttribute(verts, 3));

  const each = (f: (x: number, y: number, z: number) => void) => { for (let i = 0; i < verts.length; i += 3) f(verts[i], verts[i + 1], verts[i + 2]); };
  const thigh = at('thigh_l'), calf = at('calf_l'), foot = at('foot_l'), pelvis = at('pelvis');
  const sp3 = at('spine_03'), neck = at('neck_01'), headB = at('Head');
  const ua = at('upperarm_l'), la = at('lowerarm_l'), hand = at('hand_l');

  // Eyes: centre height and front.
  let eyeY = headB.y + 0.08, eyeZ = headB.z + 0.09;
  if (eyes) {
    const ev = restOf(eyes);
    const b = new THREE.Box3();
    for (let i = 0; i < ev.length; i += 3) b.expandByPoint(new THREE.Vector3(ev[i], ev[i + 1], ev[i + 2]));
    eyeY = (b.min.y + b.max.y) / 2; eyeZ = b.max.z;
  }
  // Head box (above the neck).
  const head = new THREE.Box3();
  each((x, y, z) => { if (y > neck.y + 0.045 && Math.abs(x) < 0.16) head.expandByPoint(new THREE.Vector3(x, y, z)); });
  // Nose tip and chin from the midline profile.
  let noseZ = -1, noseY = eyeY - 0.04;
  each((x, y, z) => { if (Math.abs(x) < 0.012 && y < eyeY && y > eyeY - 0.08 && z > noseZ) { noseZ = z; noseY = y; } });
  let chinY = neck.y + 0.03;
  for (let yy = eyeY - 0.06; yy > neck.y; yy -= 0.004) {
    let mz = -1;
    each((x, y, z) => { if (Math.abs(x) < 0.015 && Math.abs(y - yy) < 0.003 && z > mz) mz = z; });
    if (mz < noseZ - 0.065) { chinY = yy; break; }
  }
  const emblemY = sp3.y + (kind === 'female' ? 0.1 : 0.085);
  let chestFrontZ = -1;
  each((x, y, z) => { if (Math.abs(x) < 0.05 && Math.abs(y - emblemY) < 0.04 && z > chestFrontZ) chestFrontZ = z; });
  let waistX = 0.1;
  each((x, y) => { if (Math.abs(y - (pelvis.y + 0.065)) < 0.01 && Math.abs(x) < 0.3) waistX = Math.max(waistX, Math.abs(x)); });

  const marks: Marks = {
    ankleY: foot.y, kneeY: calf.y, thighY: thigh.y, pelvisY: pelvis.y,
    chestY: sp3.y, neckY: neck.y, headY: headB.y,
    shoulderX: ua.x, elbowX: la.x, wristX: hand.x, armY: ua.y,
    eyeY, eyeZ, chinY, noseY: noseY - 0.012, faceZ: noseZ,
    chestFrontZ, emblemY, waistX,
  };

  // Rig measurements from the skeleton, so feet land where the poses put them.
  const L1 = thigh.distanceTo(calf), L2 = calf.distanceTo(foot);
  const hipY = L1 + L2 + foot.y;
  const spine = sp3.y - (hipY + 0.06);
  const chest = ua.y + 0.06 - sp3.y;
  const neckLen = (neck.y + headB.y) / 2 - sp3.y - chest;
  const f = kind === 'female';
  const dims: Dims = {
    L1, L2, ankle: foot.y, hipY, hipW: thigh.x,
    spine, chest, neck: Math.max(0.02, neckLen), headR: f ? 0.11 : 0.12,
    sw: ua.x, UA: ua.distanceTo(la), FA: la.distanceTo(hand),
    rThigh: f ? 0.075 : 0.085, rShin: f ? 0.055 : 0.062, rUA: f ? 0.045 : 0.055, rFA: f ? 0.04 : 0.048,
    chestW: f ? 0.15 : 0.18, chestD: f ? 0.11 : 0.12,
  };
  const g = body.geometry, sk = body.skeleton, N = g.getAttribute('normal');
  const normals = new Float32Array(verts.length);
  for (let i = 0; i < N.count; i++) { normals[i * 3] = N.getX(i); normals[i * 3 + 1] = N.getY(i); normals[i * 3 + 2] = N.getZ(i); }
  const scan = new BodyScan({
    verts, normals, index: g.index!.array, skinIndex: g.getAttribute('skinIndex').array, skinWeight: g.getAttribute('skinWeight').array,
    boneNames: sk.bones.map((b) => b.name), bone: (n) => at(n).toArray(),
  });
  const pi = sk.bones.findIndex((b) => b.name === 'pelvis');
  const bind = rest.get('pelvis')!.clone().multiply(sk.boneInverses[pi]).invert();
  return { kind, scene, dark, marks, dims, rest, verts, head, scan, bind };
}

/** Measured body numbers a hero's setup needs (rest pose, armature space). */
function sectionZ(t: Template, yLo: number, yHi: number, xLo: number, xHi: number) {
  let minZ = 9, maxZ = -9, maxX = 0;
  const v = t.verts;
  for (let i = 0; i < v.length; i += 3) {
    const ax = Math.abs(v[i]), y = v[i + 1];
    if (y < yLo || y > yHi || ax < xLo || ax > xHi) continue;
    const z = v[i + 2];
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    if (ax > maxX) maxX = ax;
  }
  return { minZ, maxZ, maxX };
}
// ---------------------------------------------------------------- the body

/** Rig quaternion slots used by the bone mapping. */
const enum Q { H, Pel, Sp, Ch, Hd, ShL, ElL, WrL, ShR, ElR, WrR, ThL, KnL, AnL, ThR, KnR, AnR, ClL, ClR, ToL, ToR, N }

interface Link {
  bone: THREE.Bone;
  /** Index of the parent link, -1 for the armature's root bone. */
  parent: number;
  off: THREE.Vector3;
  q0: THREE.Quaternion;
  CR: THREE.Quaternion;
  a: number; b: number; t: number;
  /** Placed from the rig's hips (pelvis, thighs) rather than from the parent. */
  pin: boolean;
  pinOff: THREE.Vector3;
  scale: THREE.Vector3;
  q: THREE.Quaternion;
  M: THREE.Matrix4;
  Minv: THREE.Matrix4;
  kids: boolean;
}

/** Radius of the rod in the hand, by weapon: what the fingers close on. */
const ROD: Record<string, number> = { spear: 0.0175, vane: 0.0205, knives: 0.0155 };

const MAP: [string, number, number, number][] = [
  ['pelvis', Q.H, Q.Pel, 0.5], ['spine_01', Q.Sp, Q.Sp, 0], ['spine_02', Q.Sp, Q.Ch, 0.5], ['spine_03', Q.Ch, Q.Ch, 0],
  ['neck_01', Q.Ch, Q.Hd, 0.5], ['Head', Q.Hd, Q.Hd, 0],
  ['clavicle_l', Q.ClL, Q.ClL, 0], ['upperarm_l', Q.ShL, Q.ShL, 0], ['lowerarm_l', Q.ElL, Q.ElL, 0], ['hand_l', Q.WrL, Q.WrL, 0],
  ['clavicle_r', Q.ClR, Q.ClR, 0], ['upperarm_r', Q.ShR, Q.ShR, 0], ['lowerarm_r', Q.ElR, Q.ElR, 0], ['hand_r', Q.WrR, Q.WrR, 0],
  ['thigh_l', Q.ThL, Q.ThL, 0], ['calf_l', Q.KnL, Q.KnL, 0], ['foot_l', Q.AnL, Q.AnL, 0], ['ball_l', Q.ToL, Q.ToL, 0],
  ['thigh_r', Q.ThR, Q.ThR, 0], ['calf_r', Q.KnR, Q.KnR, 0], ['foot_r', Q.AnR, Q.AnR, 0], ['ball_r', Q.ToR, Q.ToR, 0],
];

const HAIR: Record<BodyKind, Record<string, string>> = {
  male: { buzzed: 'Hair_Buzzed', parted: 'Hair_SimpleParted', long: 'Hair_SimpleParted', buns: 'Hair_Buzzed' },
  female: { buzzed: 'Hair_Buzzed', parted: 'Hair_Long', long: 'Hair_Long', buns: 'Hair_Buns' },
};
const ALL_HAIR = ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Beard', 'Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'];

export interface HeroColours { cloth: THREE.Color; cloth2: THREE.Color; trim: THREE.Color; skin: THREE.Color; glow: THREE.Color; trimGlow: number }

interface Arm { up: Link; lo: Link; hand: Link; grip: THREE.Vector3; /** How far the hand is turned over against the forearm, as last drawn. */ turn: number; /** The share of it the forearm has taken so far. */ roll: number; /** Which way the fingers pointed on the shaft in the last frame and in this one; `held` = they were on it. */ face: THREE.Vector3; now: THREE.Vector3; held: boolean; /** Which side the elbow was on, last frame and this one; and the hand against the forearm. */ bend: THREE.Vector3; side: THREE.Vector3; rel: THREE.Quaternion }

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _t = new THREE.Vector3(), _w = new THREE.Vector3();
const _g = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Vector3(), _h = new THREE.Vector3(), _c = new THREE.Vector3(), _k = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _v = new THREE.Vector3();
const _t2 = new THREE.Vector3(), _qs = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _m = new THREE.Matrix4();

/** The costume's colours by slot, from the outfit and each hero's own leathers and metals. */
function palette(info: FighterInfo, c: HeroColours): THREE.Color[] {
  const own = ({
    ironroot: ['#8d9298', '#5a3a26', '#17181a', '#77706a'], zephyra: ['#dfe6ea', '#275a5c', '#10201f', '#ffffff'], helia: ['#d9b27a', '#3a1530', '#140a16', '#ffffff'],
    foldwalker: ['#a9bcc6', '#5b4230', '#0a1316', '#ffffff'], tessel: ['#9097a3', '#3d4049', '#101115', '#ffffff'], ramjack: ['#9ba1a8', '#3a3a3a', '#14161a', '#ffffff'],
    thunderhead: ['#a85a34', '#3f2d22', '#1c1512', '#b3a288'],
  } as Record<string, string[]>)[info.id] ?? ['#9aa0a6', '#4a3a2c', '#141518', '#777777'];
  const col = own.map((h) => new THREE.Color(h));
  const out: THREE.Color[] = [];
  out[Slot.Cloth] = c.cloth; out[Slot.Cloth2] = c.cloth2; out[Slot.Trim] = c.trim; out[Slot.Glow] = c.glow;
  out[Slot.Metal] = col[0]; out[Slot.Leather] = col[1].lerp(c.cloth2, info.id === 'thunderhead' ? 0.02 : 0.15); out[Slot.Dark] = col[2]; out[Slot.Extra] = col[3];
  return out;
}

/** Something that never moves against its parent: no need to work its matrix out every frame. */
function still(o: THREE.Object3D) { o.updateMatrix(); o.matrixAutoUpdate = false; }

/**
 * The file gives body, eyes, brows and hair a skeleton each, on the same bones
 * and different only by a fixed matrix. Bind them all to the body's, so that
 * the bones are worked out and sent to the graphics chip once per hero.
 */
function oneSkeleton(body: THREE.SkinnedMesh, meshes: THREE.Mesh[]) {
  const main = body.skeleton, k = new THREE.Matrix4(), q = new THREE.Matrix4();
  for (const o of meshes) {
    const m = o as THREE.SkinnedMesh, own = m.isSkinnedMesh ? m.skeleton : main;
    if (own === main || own.bones.length !== main.bones.length) continue;
    k.copy(main.boneInverses[0]).invert().multiply(own.boneInverses[0]);
    const fits = own.bones.every((b, i) => {
      if (b !== main.bones[i]) return false;
      q.multiplyMatrices(main.boneInverses[i], k);
      return q.elements.every((v, j) => Math.abs(v - own.boneInverses[i].elements[j]) < 2e-4);
    });
    if (fits) m.bind(main, k.multiply(m.bindMatrix));
  }
}

export class HeroBody {
  readonly group: THREE.Object3D;
  readonly meshes: THREE.Mesh[] = [];
  readonly dims: Dims;
  readonly marks: Marks;
  readonly cape: Cape | null = null;
  /** Trail and effect anchors on the bones. */
  readonly elbowL: THREE.Object3D; readonly elbowR: THREE.Object3D;
  readonly fistL: THREE.Object3D; readonly fistR: THREE.Object3D;
  readonly kneeL: THREE.Object3D; readonly kneeR: THREE.Object3D;
  readonly toeL: THREE.Object3D; readonly toeR: THREE.Object3D;
  readonly headBone: THREE.Object3D;
  private readonly tpl: Template;
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly chain: Link[] = [];
  private readonly rootQ = new THREE.Quaternion();
  private readonly rootM = new THREE.Matrix4();
  private readonly rootMinv = new THREE.Matrix4();
  private readonly D: THREE.Quaternion[] = [];
  /** The finger bones. */
  readonly hands: Hands;
  private readonly suit: SuitUniforms;
  private readonly glowBase: number;
  /** The weapon's edge, for swing trails (null when fighting bare-handed). */
  blade: { base: THREE.Object3D; tip: THREE.Object3D } | null = null;
  private readonly power: { value: number };
  private readonly spots: Record<AnchorName, THREE.Object3D>;
  /** The spear or the storm vane. */
  private spear: THREE.Mesh | null = null;
  /** The vane's arrow, and where it points (hero space): it turns into its own wind. */
  private arrow: THREE.Mesh | null = null;
  private readonly wind = new THREE.Vector3(0, 0, 1);
  private readonly lastTip = new THREE.Vector3();
  /** The shaft's butt stands on the floor: how firmly, and where (hero space: up, forward). */
  readonly plant = { w: 0, y: 0, z: 0.4 };
  private daggers: THREE.Mesh[] = [];
  /** The shaft is slung across the back and both hands are free (0…1). */
  stow = 0;
  /** How firmly the left hand really is on the shaft, as last drawn (0…1). */
  offHand = 0;
  private offWeight = 0;
  /** How far a hand may roll round a shaft, or a forearm turn over, in this frame (radians). */
  ease = 9;
  private readonly arms: { l: Arm; r: Arm };
  private readonly spine: Link;
  /** How far behind the spine a shaft lies when it is slung. */
  private readonly slung: number;
  /** Triangles drawn for this hero (dev report). */
  triangles = 0;
  private readonly glowMats: (THREE.Material & { emissiveIntensity: number })[] = [];

  constructor(core: RenderCore, private info: FighterInfo, colours: HeroColours, rim: Rim, shadows: boolean, private bin: Bin) {
    const c = info.costume;
    const tpl = templates.get(c.body);
    if (!tpl) throw new Error('hero body not loaded');
    this.tpl = tpl;
    this.dims = tpl.dims;
    this.marks = tpl.marks;
    for (let i = 0; i < Q.N; i++) this.D.push(new THREE.Quaternion());
    this.group = cloneSkinned(tpl.scene);
    this.group.name = `hero-${info.id}`;
    this.group.traverse((o) => { if ((o as THREE.Bone).isBone) this.bones.set(o.name, o as THREE.Bone); });

    // ---- materials
    const body = this.group.getObjectByName('Body') as THREE.SkinnedMesh;
    const bodyMat = (body.material as THREE.MeshStandardMaterial).clone();
    this.bin.add(bodyMat);
    if (c.skin === 'dark' && tpl.dark) bodyMat.map = tpl.dark;
    bodyMat.roughness = 1; bodyMat.metalness = 0;
    const id = info.id;
    this.suit = suitUniforms(tpl.marks, 0.075);
    this.glowBase = ({ ironroot: 0.4, zephyra: 0.15, helia: 0.5, foldwalker: 0.4, tessel: 0.45, ramjack: 0.15, thunderhead: 0.8 } as Record<string, number>)[id] ?? 0.5;
    this.paint(colours);
    const rough = ({ ramjack: 0.7, tessel: 0.55, foldwalker: 0.66, helia: 0.6, zephyra: 0.66, ironroot: 0.74, thunderhead: 0.85 } as Record<string, number>)[id] ?? 0.5;
    this.suit.uSuitRough.value = rough;
    this.suit.uSuitMetal.value = 0;
    // The pack's "dark" skin is a medium brown: deepen it a little.
    if (c.skin === 'dark') (this.suit.uSkinTint.value as THREE.Color).setRGB(0.72, 0.65, 0.6);
    else (this.suit.uSkinTint.value as THREE.Color).setRGB(1, 0.97, 0.95);
    applySuit(bodyMat, this.suit, suitDefines(c), rim, `${id}-${c.body}`);
    body.material = bodyMat;

    const eyes = this.group.getObjectByName('Eyes') as THREE.Mesh | undefined;
    const brows = this.group.getObjectByName('Eyebrows') as THREE.Mesh | undefined;
    if (eyes && id === 'helia') {
      // Her eyes burn: they glow a little always and flare when she fires.
      const m = this.bin.add((eyes.material as THREE.MeshStandardMaterial).clone());
      m.emissive.copy(colours.glow); m.emissiveIntensity = 0.55;
      eyes.material = m;
      this.glowMats.push(m);
    }
    if (eyes) eyes.visible = c.mask !== 'helmet' && c.mask !== 'cowl';
    if (brows) brows.visible = c.mask !== 'helmet' && c.mask !== 'cowl';
    const hairCol = new THREE.Color(c.hairColor);
    const hairName = c.hair === 'none' || c.mask === 'cowl' || c.mask === 'helmet' ? '' : HAIR[c.body][c.hair] ?? '';
    const hairMats = new Map<THREE.Material, THREE.Material>();
    const tintHair = (mesh: THREE.Mesh) => {
      const src = mesh.material as THREE.MeshStandardMaterial;
      let m = hairMats.get(src) as THREE.MeshStandardMaterial | undefined;
      if (!m) { m = this.bin.add(src.clone()); m.color.copy(hairCol).multiplyScalar(1.15); m.roughness = 0.46; hairMats.set(src, m); withRim(m, rim, 'duel-hair'); }
      mesh.material = m;
    };
    for (const n of ALL_HAIR) {
      const o = this.group.getObjectByName(n);
      if (!o) continue;
      const show = n === hairName || (n === 'Hair_Beard' && !!c.beard && c.mask !== 'helmet' && c.mask !== 'cowl') || (n === 'Hair_BuzzedFemale' && hairName === 'Hair_Buzzed');
      o.visible = show;
      o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { tintHair(m as THREE.Mesh); (m as THREE.Mesh).castShadow = shadows; this.meshes.push(m as THREE.Mesh); } });
    }
    if (brows) tintHair(brows);
    for (const m of [body, eyes, brows]) {
      if (!m) continue;
      m.frustumCulled = false;
      m.castShadow = shadows && m === body;
      m.receiveShadow = false;
      this.meshes.push(m);
    }

    oneSkeleton(body, this.meshes);

    // ---- skeleton
    this.buildChain(c.bulk);
    this.hands = new Hands(c.body, this.bones, tpl.rest, ROD[c.weapon] ?? 0.018, info.id.length * 1.7 + info.id.charCodeAt(0));
    const anchor = (bone: string, x: number, y: number, z: number) => {
      const o = new THREE.Object3D();
      const b = this.bones.get(bone)!;
      o.position.set(x, y, z).applyMatrix4(_m.copy(tpl.rest.get(bone)!).invert());
      still(o);
      b.add(o);
      return o;
    };
    const m = tpl.marks;
    const toe = (s: number) => { const b = new THREE.Vector3().setFromMatrixPosition(tpl.rest.get(s > 0 ? 'ball_l' : 'ball_r')!); return anchor(s > 0 ? 'ball_l' : 'ball_r', b.x, b.y, b.z + 0.06); };
    const handP = new THREE.Vector3().setFromMatrixPosition(tpl.rest.get('hand_l')!);
    this.fistL = anchor('hand_l', handP.x + 0.085, handP.y - 0.01, handP.z + 0.01);
    this.fistR = anchor('hand_r', -handP.x - 0.085, handP.y - 0.01, handP.z + 0.01);
    this.elbowL = this.bones.get('lowerarm_l')!;
    this.elbowR = this.bones.get('lowerarm_r')!;
    this.kneeL = this.bones.get('calf_l')!;
    this.kneeR = this.bones.get('calf_r')!;
    this.toeL = toe(1); this.toeR = toe(-1);
    this.headBone = this.bones.get('Head')!;
    // ---- costume: one mesh on the body's own skeleton
    const made = dress(info, tpl.scan, m, tpl.head);
    const look = costumeMaterial(core, { palette: palette(info, colours), glow: colours.glow }, rim, this.bin);
    this.power = look.power;
    const wear = new THREE.SkinnedMesh(made.geometry, look.material);
    wear.name = 'Costume';
    wear.bind(body.skeleton, tpl.bind);
    wear.frustumCulled = false;
    wear.castShadow = shadows;
    body.parent!.add(wear);
    this.meshes.push(wear);
    this.triangles = made.triangles;
    this.cull(body, made.hidden);

    // ---- weapons
    const L = (n: string) => this.chain.find((l) => l.bone.name === n)!;
    const grip = (s: number) => new THREE.Vector3(s * (handP.x + this.hands.grip.x), handP.y + this.hands.grip.y, handP.z + this.hands.grip.z).applyMatrix4(_m.copy(tpl.rest.get(s > 0 ? 'hand_l' : 'hand_r')!).invert());
    const arm = (s: number, k: string): Arm => ({ up: L(`upperarm_${k}`), lo: L(`lowerarm_${k}`), hand: L(`hand_${k}`), grip: grip(s), turn: 0, roll: 0, face: new THREE.Vector3(), now: new THREE.Vector3(), held: false, bend: new THREE.Vector3(), side: new THREE.Vector3(), rel: new THREE.Quaternion() });
    this.spine = L('spine_03');
    this.slung = tpl.rest.get('spine_03')!.elements[14] - sectionZ(tpl, m.chestY - 0.02, m.chestY + 0.12, 0, 0.12).minZ + 0.05;
    this.arms = { l: arm(1, 'l'), r: arm(-1, 'r') };
    const carry = (g: THREE.BufferGeometry, parent: THREE.Object3D) => {
      const o = new THREE.Mesh(g, look.carried);
      o.castShadow = shadows; o.frustumCulled = false;
      parent.add(o); this.meshes.push(o); this.triangles += g.index!.count / 3;
      return o;
    };
    if (c.weapon === 'spear') this.spear = carry(spearGeometry(), this.group);
    if (c.weapon === 'vane') { this.spear = carry(vaneGeometry(), this.group); this.arrow = carry(arrowGeometry(), this.spear); this.arrow.position.z = VANE_PIVOT; }
    if (c.weapon === 'knives') for (const a of [this.arms.l, this.arms.r]) { const d = carry(daggerGeometry(), a.hand.bone); d.position.copy(a.grip); d.name = a === this.arms.l ? 'DaggerL' : 'DaggerR'; this.daggers.push(d); }

    // ---- anchors
    const hc = tpl.head.getCenter(new THREE.Vector3());
    const tipOf = (parent: THREE.Object3D, z: number) => { const o = new THREE.Object3D(); o.position.z = z; still(o); parent.add(o); return o; };
    const chestBack = sectionZ(tpl, m.chestY + 0.06, m.chestY + 0.12, 0, 0.08).minZ;
    this.spots = {
      eyes: anchor('Head', 0, m.eyeY, m.eyeZ + 0.012), head: anchor('Head', 0, hc.y, hc.z),
      chest: anchor('spine_03', 0, m.emblemY, m.chestFrontZ), back: anchor('spine_03', 0, m.chestY + 0.12, chestBack - (c.gear === 'jetpack' ? 0.09 : 0.02)),
      handL: this.fistL, handR: this.fistR, footL: this.toeL, footR: this.toeR,
      weaponTip: this.spear ? tipOf(this.spear, this.arrow ? VANE_TIP : SPEAR_TIP) : this.daggers[1] ? tipOf(this.daggers[1], DAGGER_TIP) : this.fistR,
      weaponButt: this.arrow ? tipOf(this.spear!, -VANE_BUTT) : this.fistR,
    };

    if (this.spear) this.blade = { base: tipOf(this.spear, (this.arrow ? VANE_TIP : SPEAR_TIP) - 0.5), tip: this.spots.weaponTip };
    else if (this.daggers[1]) this.blade = { base: this.daggers[1], tip: this.spots.weaponTip };
    if (c.cape !== 'none') (this as { cape: Cape | null }).cape = this.buildCape(core, colours, rim, shadows);
  }

  /** World position of an anchor as last drawn. */
  anchor(name: AnchorName, out: THREE.Vector3): THREE.Vector3 { return out.setFromMatrixPosition(this.spots[name].matrixWorld); }

  /** World position of a place on the body that another fighter can take hold of. */
  hold(part: Grip, out: THREE.Vector3): THREE.Vector3 {
    const m = (n: string) => this.bones.get(n)!.matrixWorld;
    if (part === 'thigh') return out.setFromMatrixPosition(m('thigh_l')).add(_t.setFromMatrixPosition(m('calf_l'))).multiplyScalar(0.5);
    return out.setFromMatrixPosition(m(part === 'neck' ? 'neck_01' : part === 'chest' ? 'spine_03' : part === 'waist' ? 'pelvis' : 'hand_r'));
  }

  /**
   * Put a hand (0 = left, 1 = right) on the surface of something at world point
   * `at`, `thick` metres in radius. Call after `pose`, with `group`'s world matrix up to date.
   */
  grab(i: 0 | 1, at: THREE.Vector3, thick: number, w: number) {
    const arm = i ? this.arms.r : this.arms.l;
    _w.copy(at).applyMatrix4(_m.copy(this.group.matrixWorld).invert());
    _s.setFromMatrixPosition(arm.up.M);
    _w.x += (_s.x - _w.x) * 0.4; // each hand on its own side
    _t.copy(_s).sub(_w);
    _w.addScaledVector(_t.normalize(), thick + 0.07);
    this.reach(arm, _w, w);
  }

  /** Show or hide the dagger in one hand (0 = left, 1 = right). */
  showDagger(i: 0 | 1, on: boolean) { const d = this.daggers[i]; if (d) d.visible = on; }

  /** Leave out the skin that solid pieces hide completely. */
  private cull(body: THREE.SkinnedMesh, hidden: (x: number, y: number, z: number, bone: string) => boolean) {
    const src = body.geometry, V = this.tpl.verts, scan = this.tpl.scan, idx = src.index!.array;
    const gone = new Uint8Array(V.length / 3);
    for (let i = 0; i < gone.length; i++) gone[i] = hidden(V[i * 3], V[i * 3 + 1], V[i * 3 + 2], scan.dominant(i)) ? 1 : 0;
    const keep: number[] = [];
    for (let t = 0; t < idx.length; t += 3) if (!(gone[idx[t]] && gone[idx[t + 1]] && gone[idx[t + 2]])) keep.push(idx[t], idx[t + 1], idx[t + 2]);
    const g = new THREE.BufferGeometry();
    for (const n in src.attributes) g.setAttribute(n, src.attributes[n]);
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(keep), 1));
    body.geometry = g;
    this.triangles += keep.length / 3;
  }

  /** Set the suit colours (outfits). */
  paint(c: HeroColours) {
    const u = this.suit;
    (u.uCloth.value as THREE.Color).copy(c.cloth);
    (u.uCloth2.value as THREE.Color).copy(c.cloth2);
    (u.uTrim.value as THREE.Color).copy(c.trim);
    (u.uGlowC.value as THREE.Color).copy(c.glow);
    u.uTrimGlow.value = c.trimGlow;
    u.uGlowAmt.value = this.glowBase;
  }

  /** Brighten the powers (specials). 0 = normal. */
  setGlow(boost: number) {
    this.suit.uGlowAmt.value = this.glowBase * (1 + boost * 2.2) + boost * 0.4;
    this.power.value = 0.45 + boost * 1.6;
    for (const m of this.glowMats) m.emissiveIntensity = 0.55 + boost * 5;
  }

  private buildChain(bulk: number) {
    const tpl = this.tpl;
    const root = this.bones.get('root')!;
    const rr = tpl.rest.get('root')!;
    this.rootM.copy(rr);
    this.rootMinv.copy(rr).invert();
    rr.decompose(_p, this.rootQ, new THREE.Vector3());
    const restQ = (n: string) => { const q = new THREE.Quaternion(); tpl.rest.get(n)!.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; };
    const restP = (n: string) => new THREE.Vector3().setFromMatrixPosition(tpl.rest.get(n)!);
    const thL = restP('thigh_l'), thR = restP('thigh_r');
    const hipMid = thL.clone().add(thR).multiplyScalar(0.5);
    const down = new THREE.Vector3(0, -1, 0);
    const dir = (a: string, b: string) => restP(b).sub(restP(a)).normalize();
    const armC = { l: new THREE.Quaternion().setFromUnitVectors(dir('upperarm_l', 'lowerarm_l'), down), r: new THREE.Quaternion().setFromUnitVectors(dir('upperarm_r', 'lowerarm_r'), down) };
    const k = bulk - 1, fist = this.info.costume.weapon === 'stonefists' ? 1.2 : 1;
    const sc = (n: string): THREE.Vector3 => {
      switch (n) {
        case 'spine_03': return new THREE.Vector3(1 + k, 1, 1 + k * 0.6);
        case 'spine_02': return new THREE.Vector3(1 + k * 0.7, 1, 1 + k * 0.5);
        case 'neck_01': return new THREE.Vector3(1 + k * 0.9, 1, 1 + k * 0.9);
        case 'upperarm_l': case 'upperarm_r': return new THREE.Vector3(1 + k * 1.4, 1, 1 + k * 1.4);
        case 'lowerarm_l': case 'lowerarm_r': return new THREE.Vector3(1 + k, 1, 1 + k);
        case 'hand_l': case 'hand_r': return new THREE.Vector3(fist, fist, fist);
        case 'thigh_l': case 'thigh_r': return new THREE.Vector3(1 + k * 0.8, 1, 1 + k * 0.8);
        case 'calf_l': case 'calf_r': return new THREE.Vector3(1 + k * 0.5, 1, 1 + k * 0.5);
        default: return new THREE.Vector3(1, 1, 1);
      }
    };
    for (const [name, a, b, t] of MAP) {
      const bone = this.bones.get(name)!;
      const parentName = bone.parent?.name ?? '';
      const parent = this.chain.findIndex((l) => l.bone.name === parentName);
      const R = restQ(name);
      let C = new THREE.Quaternion();
      if (name.endsWith('arm_l') || name === 'hand_l') C = armC.l;
      else if (name.endsWith('arm_r') || name === 'hand_r') C = armC.r;
      else if (name.startsWith('thigh')) C = new THREE.Quaternion().setFromUnitVectors(dir(name, name.replace('thigh', 'calf')), down);
      else if (name.startsWith('calf')) C = new THREE.Quaternion().setFromUnitVectors(dir(name, name.replace('calf', 'foot')), down);
      const pin = name === 'pelvis' || name.startsWith('thigh');
      this.chain.push({
        bone, parent: parent >= 0 ? parent : -1,
        off: bone.position.clone(), q0: bone.quaternion.clone(),
        CR: C.clone().multiply(R), a, b, t,
        pin, pinOff: restP(name).sub(hipMid),
        scale: sc(name), q: new THREE.Quaternion(), M: new THREE.Matrix4(), Minv: new THREE.Matrix4(), kids: false,
      });
      bone.matrixAutoUpdate = false;
      if (parent < 0 && bone.parent !== root) console.warn('[duel] unexpected bone parent', name);
    }
    for (const l of this.chain) if (l.parent >= 0) this.chain[l.parent].kids = true;
  }

  /** Copy the rig's pose onto the bones. Call after `rig.apply(pose)`. */
  pose(rig: Rig, pose: Pose) {
    const D = this.D;
    D[Q.H].copy(rig.hips.quaternion);
    D[Q.Pel].multiplyQuaternions(D[Q.H], rig.pelvis.quaternion);
    D[Q.Sp].multiplyQuaternions(D[Q.Pel], rig.spine.quaternion);
    D[Q.Ch].multiplyQuaternions(D[Q.Sp], rig.chest.quaternion);
    D[Q.Hd].multiplyQuaternions(D[Q.Ch], rig.head.quaternion);
    D[Q.ShL].multiplyQuaternions(D[Q.Ch], rig.shL.quaternion);
    D[Q.ElL].multiplyQuaternions(D[Q.ShL], rig.elL.quaternion);
    D[Q.WrL].multiplyQuaternions(D[Q.ElL], rig.wrL.quaternion);
    D[Q.ShR].multiplyQuaternions(D[Q.Ch], rig.shR.quaternion);
    D[Q.ElR].multiplyQuaternions(D[Q.ShR], rig.elR.quaternion);
    D[Q.WrR].multiplyQuaternions(D[Q.ElR], rig.wrR.quaternion);
    D[Q.ThL].multiplyQuaternions(D[Q.H], rig.thL.quaternion);
    D[Q.KnL].multiplyQuaternions(D[Q.ThL], rig.knL.quaternion);
    D[Q.AnL].multiplyQuaternions(D[Q.KnL], rig.anL.quaternion);
    D[Q.ThR].multiplyQuaternions(D[Q.H], rig.thR.quaternion);
    D[Q.KnR].multiplyQuaternions(D[Q.ThR], rig.knR.quaternion);
    D[Q.AnR].multiplyQuaternions(D[Q.KnR], rig.anR.quaternion);
    D[Q.ClL].multiplyQuaternions(D[Q.Ch], rig.clL.quaternion); D[Q.ClR].multiplyQuaternions(D[Q.Ch], rig.clR.quaternion);
    D[Q.ToL].multiplyQuaternions(D[Q.AnL], rig.toL.quaternion); D[Q.ToR].multiplyQuaternions(D[Q.AnR], rig.toR.quaternion);
    const hipsPos = rig.hips.position;
    const chain = this.chain;
    for (let i = 0; i < chain.length; i++) {
      const L = chain[i];
      const par = L.parent >= 0 ? chain[L.parent] : null;
      const pq = par ? par.q : this.rootQ;
      const pM = par ? par.M : this.rootM;
      const pMinv = par ? par.Minv : this.rootMinv;
      if (L.a >= 0) {
        if (L.t > 0) _qa.slerpQuaternions(D[L.a], D[L.b], L.t);
        else _qa.copy(D[L.a]);
        L.q.multiplyQuaternions(_qa, L.CR);
      } else L.q.multiplyQuaternions(pq, L.q0);
      if (L.pin) _p.copy(L.pinOff).applyQuaternion(D[Q.H]).add(hipsPos);
      else _p.copy(L.off).applyMatrix4(pM);
      L.M.compose(_p, L.q, L.scale);
      L.bone.matrix.multiplyMatrices(pMinv, L.M);
      L.bone.matrixWorldNeedsUpdate = true;
      if (L.kids) L.Minv.copy(L.M).invert();
    }
    if (this.spear) {
      const { l, r } = this.arms;
      for (let i = 0; i < 2; i++) { const a = i ? r : l; a.face.copy(a.now); a.bend.copy(a.side); a.side.set(0, 0, 0); }
      this.holdSpear(pose);
      this.follow(l, this.ease * (1.2 + 2 * this.offWeight ** 3)); this.follow(r, this.ease * 3.2);
      r.held = this.stow < 0.5; l.held = r.held && this.offWeight > 0.05;
    }
    this.pronate(this.arms.l); this.pronate(this.arms.r);
    for (let i = 0; i < this.daggers.length; i++) {
      // Reverse grip points out of the little-finger side; the flip turns it over the knuckles.
      _u.set(0, 0, -1).applyQuaternion(_qa.setFromAxisAngle(_v.set(1, 0, 0), Math.PI * pose[i ? P.flR : P.flL]));
      const hand = i ? this.arms.r.hand : this.arms.l.hand;
      _u.applyQuaternion(_qa.copy(hand.CR).invert());
      this.daggers[i].quaternion.setFromUnitVectors(_zAxis, _u);
    }
  }

  /** The hand turns against the forearm by no more than `most` in a frame: taking or leaving the shaft is a movement, not a cut. */
  private follow(a: Arm, most: number) {
    _qa.copy(a.lo.q).invert().multiply(a.hand.q);
    if (this.ease < 5) { const far = a.rel.angleTo(_qa); if (far > most) _qa.copy(_qb.copy(a.rel).slerp(_qa, most / far)); }
    a.rel.copy(_qa);
    a.hand.q.multiplyQuaternions(a.lo.q, _qa);
    this.place(a.hand);
  }

  /** Turning the hand over turns the forearm with it: half of the wrist's twist goes into the lower arm. */
  private pronate(arm: Arm) {
    const { lo, hand } = arm;
    _c.setFromMatrixPosition(hand.M).sub(_s.setFromMatrixPosition(lo.M)).normalize();
    // the hand's turn against the forearm, and the part of it about the forearm's own length
    _qa.copy(lo.CR).invert().premultiply(lo.q).invert().multiply(_qb.copy(hand.CR).invert().premultiply(hand.q));
    const t = 2 * Math.atan2(_qa.y, _qa.w), whole = Math.PI * 2;
    // Near half a turn either way round would do: stay on the side it was on.
    let tw = t - whole * Math.round((t - arm.turn) / whole);
    if (Math.abs(tw) > 3.7) tw = t - whole * Math.round(t / whole);
    arm.turn = tw;
    arm.roll += Math.max(-this.ease * 0.7, Math.min(this.ease * 0.7, tw * 0.5 - arm.roll));
    lo.q.premultiply(_qa.setFromAxisAngle(_c, -arm.roll));
    this.place(lo); this.place(hand);
  }

  // ------------------------------------------------------------ holding weapons

  private place(L: Link) {
    const par = this.chain[L.parent];
    _p.copy(L.off).applyMatrix4(par.M);
    L.M.compose(_p, L.q, L.scale);
    L.bone.matrix.multiplyMatrices(par.Minv, L.M);
    L.bone.matrixWorldNeedsUpdate = true;
    if (L.kids) L.Minv.copy(L.M).invert();
  }

  /**
   * Turn a hand so that its fist closes round direction `d`, by `w` (0…1). The
   * hand stays as nearly in line with the forearm as the shaft allows; when it
   * would still have to bend far, the shaft lies diagonally across the palm.
   */
  private grasp(arm: Arm, d: THREE.Vector3, w: number) {
    _u.setFromMatrixPosition(arm.hand.M).sub(_v.setFromMatrixPosition(arm.lo.M)).normalize(); // the forearm
    const along = _u.dot(d);
    _g.copy(_u).addScaledVector(d, -along);
    if (_g.lengthSq() < 0.01) { // the forearm lies along the shaft: keep the hand's own idea of where its fingers go
      _qb.copy(arm.hand.CR).invert().premultiply(arm.hand.q);
      _k.set(0, -1, 0).applyQuaternion(_qb); _k.addScaledVector(d, -_k.dot(d)).normalize(); _g.addScaledVector(_k, 0.15);
    }
    _g.normalize();
    // A hand rolls round the shaft; it does not flip over it when the shaft swings past the line of the forearm.
    let sure = 1;
    if (arm.held) {
      _k.copy(arm.face).addScaledVector(d, -arm.face.dot(d));
      if (_k.lengthSq() > 0.02) {
        _k.normalize();
        const a = Math.atan2(_n.crossVectors(_k, _g).dot(d), _k.dot(_g)), most = this.ease;
        if (Math.abs(a) > most) { _n.copy(_g); _g.copy(_k).applyAxisAngle(d, Math.sign(a) * most); sure = Math.max(0, _n.dot(_g)); }
      }
    }
    arm.now.copy(_g);
    const bend = Math.asin(Math.min(1, Math.abs(along))), slack = Math.min(0.5, Math.max(0, bend - 0.45)) * sure;
    // hand axes: z along the shaft, -y along the fingers
    _y.copy(_g).negate(); _x.crossVectors(_y, d).normalize();
    _qb.setFromRotationMatrix(_m.makeBasis(_x, _y, _t2.copy(d)));
    if (slack > 0) _qb.premultiply(_qa.setFromAxisAngle(_x, along > 0 ? -slack : slack));
    _qb.multiply(arm.hand.CR);
    if (w < 1) _qb.slerp(arm.hand.q, 1 - w);
    arm.hand.q.copy(_qb);
    this.place(arm.hand);
  }

  /**
   * The spear lies through the right fist along the pose's direction; the left
   * arm is then solved so that its fist closes on the shaft.
   */
  private holdSpear(p: Pose) {
    const spear = this.spear!, { l, r } = this.arms;
    const pitch = p[P.spP], yaw = p[P.spW], cp = Math.cos(pitch);
    _d.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp).applyQuaternion(this.D[Q.H]);
    if (this.stow > 0.02) { this.sling(spear, r, 1 - this.stow); if (this.stow > 0.5) { this.offHand = this.offWeight = 0; return; } }
    this.grasp(r, _d, 1 - this.stow);
    _o.copy(r.grip).applyMatrix4(r.hand.M);
    let slide = p[P.slide];
    const plant = this.plant;
    if (plant.w > 0.01) {
      // Butt on its spot on the floor, shaft through the fist: twice, because turning the wrist moves the fist.
      for (let it = 0; it < 2; it++) {
        _c.set(_o.x * 0.6, plant.y, plant.z);
        _k.copy(_o).sub(_c);
        const far = _k.length() || 1;
        _d.lerp(_k.multiplyScalar(1 / far), plant.w).normalize();
        this.grasp(r, _d, 1);
        _o.copy(r.grip).applyMatrix4(r.hand.M);
        slide = p[P.slide] + (Math.max(-0.92, (this.arrow ? VANE_BUTT : SPEAR_BUTT) - far) - p[P.slide]) * plant.w;
      }
    }
    else if (p[P.grL] > 0.02) this.bringNear(l, r, p[P.grL]);
    if (p[P.grL] > 0.02) slide += this.makeRoom(l, r, p[P.grL]);
    _o.addScaledVector(_d, slide);
    // blade edge-on to the body: x across, y up
    _x.set(0, 1, 0).applyQuaternion(this.D[Q.H]).cross(_d);
    if (_x.lengthSq() < 1e-4) _x.set(1, 0, 0);
    _x.normalize();
    _y.crossVectors(_d, _x);
    if (this.stow <= 0.02) { spear.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _d)); spear.position.copy(_o); }
    if (this.arrow) this.turnArrow(spear);
    let w = Math.min(1, Math.max(0, p[P.grL]));
    // Slide along the shaft to the nearest place the arm can reach without locking the elbow; if there is none, let go.
    _t.copy(r.grip).applyMatrix4(r.hand.M);
    const arm = this.armSpan(l);
    _c.setFromMatrixPosition(l.up.M).sub(_t);
    const foot = _c.dot(_d), gap = Math.sqrt(Math.max(0, _c.lengthSq() - foot * foot)), half = Math.sqrt(Math.max(0, (arm - 0.03) ** 2 - gap * gap));
    let at = Math.min(foot + half, Math.max(foot - half, p[P.grD]));
    if (Math.abs(at) < 0.13) at = foot >= 0 || foot + half > 0.13 ? 0.13 : -0.13; // not on top of the other hand
    w *= 1 - Math.min(1, Math.max(0, (gap - arm - 0.06) / 0.12, (Math.abs(at - foot) - half - 0.05) / 0.12));
    this.offHand = this.offWeight = w;
    if (w < 0.01) return;
    _t.addScaledVector(_d, at);
    // The hand turns as the forearm moves, so go round a few times.
    const n = 5, part = w > 0.999 ? 1 : 1 - Math.pow(1 - w, 1 / n);
    for (let it = 0; it < 12; it++) {
      if (it >= n) { _g.copy(l.grip).applyMatrix4(l.hand.M).sub(_t); if (w < 0.999 || _g.addScaledVector(_d, -_g.dot(_d)).lengthSq() < 4e-4) break; }
      // where the wrist must be for the fist to sit on the shaft
      this.grasp(l, _d, 1);
      _w.setFromMatrixPosition(l.hand.M);
      _g.copy(l.grip).applyMatrix4(l.hand.M);
      _w.sub(_g).add(_t);
      this.reach(l, _w, part);
    }
    this.grasp(l, _d, w);
    // still short of it (a fast swing): the hand reaches, open, instead of closing on air
    _g.copy(l.grip).applyMatrix4(l.hand.M).sub(_t); _g.addScaledVector(_d, -_g.dot(_d));
    this.offHand *= 1 - Math.min(1, Math.max(0, (_g.length() - 0.03) / 0.05));
  }

  /** From the shoulder to the middle of the fist, with the elbow not quite straight. */
  private armSpan(a: Arm): number { return (_s.setFromMatrixPosition(a.up.M).distanceTo(_e.setFromMatrixPosition(a.lo.M)) + _e.distanceTo(_h.setFromMatrixPosition(a.hand.M))) * 0.97 + 0.065; }

  /**
   * The front hand must have a place on the shaft ahead of the rear one. Where
   * the rear fist has been driven past what the front arm can reach, it slides
   * back along the shaft (which stays where it is). Returns how far (m).
   */
  private makeRoom(l: Arm, r: Arm, w: number): number {
    const arm = this.armSpan(l) - 0.03;
    let moved = 0;
    for (let it = 0; it < 2; it++) {
      _t.setFromMatrixPosition(l.up.M).sub(_o);
      const foot = _t.dot(_d), gap2 = Math.max(0, _t.lengthSq() - foot * foot), need = Math.min(0.42 - moved, 0.17 - foot - Math.sqrt(Math.max(0, arm * arm - gap2))) * Math.min(1, w);
      if (need < 0.004) break;
      _w.setFromMatrixPosition(r.hand.M).addScaledVector(_d, -need);
      const ox = _o.x, oy = _o.y, oz = _o.z;
      this.reach(r, _w, 1); this.grasp(r, _d, 1);
      _o.copy(r.grip).applyMatrix4(r.hand.M);
      moved += (ox - _o.x) * _d.x + (oy - _o.y) * _d.y + (oz - _o.z) * _d.z;
    }
    return moved;
  }

  /** The rear arm carries the shaft in until the front hand can reach it (`_o` = the rear fist, `_d` = the shaft; both kept up to date). */
  private bringNear(l: Arm, r: Arm, w: number) {
    const span = this.armSpan(l) - 0.05;
    for (let it = 0; it < 3; it++) {
      _t.setFromMatrixPosition(l.up.M).sub(_o);
      _t.addScaledVector(_d, -_t.dot(_d));
      const far = _t.length(), need = Math.min(0.34, far - span) * Math.min(1, w);
      if (need < 0.004) return;
      _w.setFromMatrixPosition(r.hand.M).addScaledVector(_t, need / far);
      this.reach(r, _w, 1);
      this.grasp(r, _d, 1);
      _o.copy(r.grip).applyMatrix4(r.hand.M);
    }
  }

  /** On its way to its place across the back, or back into the hand (`w` = 1: in the hand). */
  private sling(spear: THREE.Mesh, r: Arm, w: number) {
    const ch = this.D[Q.Ch], u = Math.min(1, w * 2);
    _o.copy(r.grip).applyMatrix4(r.hand.M);
    _y.set(-0.42, 0.9, -0.08).normalize().applyQuaternion(ch); // its point over the right shoulder
    _x.set(0, 0, 1).applyQuaternion(ch).cross(_y).normalize();
    _qs.setFromRotationMatrix(_m.makeBasis(_x, _k.crossVectors(_y, _x), _y));
    _c.setFromMatrixPosition(this.spine.M).add(_k.set(0.03, 0.02, -this.slung).applyQuaternion(ch)).addScaledVector(_y, -0.24);
    spear.quaternion.slerp(_qs, 1 - u); spear.position.lerpVectors(_c, _o, u * u);
  }

  /** A weather vane points into the wind, and here most of the wind is its own swing. */
  private turnArrow(spear: THREE.Mesh) {
    _c.copy(_o).addScaledVector(_d, VANE_PIVOT);
    _k.copy(_c).sub(this.lastTip); this.lastTip.copy(_c);
    _k.addScaledVector(_d, -_k.dot(_d));
    const far = _k.length(), W = this.wind;
    if (far > 0.006 && far < 0.9) W.lerp(_k.multiplyScalar(1 / far), Math.min(0.55, far * 5));
    else { _k.set(0, 0.15, 1).addScaledVector(_d, -(0.15 * _d.y + _d.z)); W.lerp(_k, 0.04); }
    W.addScaledVector(_d, -W.dot(_d));
    if (W.lengthSq() < 1e-4) W.copy(_y);
    W.normalize();
    _k.copy(W).applyQuaternion(_qa.copy(spear.quaternion).invert());
    this.arrow!.rotation.z = Math.atan2(-_k.x, _k.y);
  }

  /** Two-bone solve: bring the wrist to `goal`, keeping the elbow on the side it is on. */
  private reach(arm: Arm, goal: THREE.Vector3, w: number) {
    _s.setFromMatrixPosition(arm.up.M); _e.setFromMatrixPosition(arm.lo.M); _h.setFromMatrixPosition(arm.hand.M);
    const a = _s.distanceTo(_e), b = _e.distanceTo(_h);
    _c.copy(goal).sub(_h).multiplyScalar(w).add(_h).sub(_s);
    const L = Math.min(Math.max(_c.length(), Math.abs(a - b) + 0.01), a + b - 0.002);
    _c.normalize();
    const along = (a * a + L * L - b * b) / (2 * L), out = Math.sqrt(Math.max(0, a * a - along * along));
    _k.copy(_e).sub(_s); _k.addScaledVector(_c, -_k.dot(_c)); _k.y -= 0.12;
    _k.addScaledVector(_c, -_k.dot(_c));
    if (_k.lengthSq() < 1e-6) _k.set(1, 0, 0);
    _k.normalize();
    // keep the elbow from jumping to the other side of the arm between two frames
    if (arm.bend.lengthSq() > 0.5 && this.ease < 5) {
      _t2.copy(arm.bend).addScaledVector(_c, -arm.bend.dot(_c));
      if (_t2.lengthSq() > 0.05) {
        _t2.normalize();
        const turn = Math.atan2(_n.crossVectors(_t2, _k).dot(_c), _t2.dot(_k)), most = this.ease * 0.8;
        if (Math.abs(turn) > most) _k.copy(_t2).applyAxisAngle(_c, Math.sign(turn) * most);
      }
    }
    arm.side.copy(_k);
    _n.copy(_s).addScaledVector(_c, along).addScaledVector(_k, out); // new elbow
    _u.copy(_e).sub(_s).normalize(); _v.copy(_n).sub(_s).normalize();
    _qa.setFromUnitVectors(_u, _v); arm.up.q.premultiply(_qa); this.place(arm.up);
    _u.copy(_h).sub(_e).normalize(); _v.copy(_s).addScaledVector(_c, L).sub(_n).normalize();
    _qa.setFromUnitVectors(_u, _v); arm.lo.q.premultiply(_qa); this.place(arm.lo);
    this.place(arm.hand);
  }

  private buildCape(core: RenderCore, col: HeroColours, rim: Rim, shadows: boolean): Cape {
    const c = this.info.costume, t = this.tpl, m = t.marks;
    const pin = (bone: string, x: number, y: number, z: number) => {
      const o = new THREE.Object3D();
      o.position.set(x, y, z).applyMatrix4(_m.copy(t.rest.get(bone)!).invert());
      still(o);
      this.bones.get(bone)!.add(o);
      return o;
    };
    const uaY = m.armY;
    const back = (y: number, x0: number, x1: number) => sectionZ(t, y - 0.02, y + 0.02, x0, x1).minZ;
    let spec: CapeSpec;
    if (c.cape === 'scarf') {
      const ny = m.neckY + 0.01;
      const bz = back(ny, 0, 0.06);
      spec = { kind: 'scarf', pins: [pin('neck_01', 0.05, ny, bz - 0.03), pin('neck_01', -0.05, ny - 0.03, bz - 0.03)], rows: 12, seg: 0.085, flare: 1.15, outer: col.trim, lining: col.trim.clone().multiplyScalar(0.75), hem: col.cloth2 };
    } else if (c.cape === 'half') {
      spec = {
        kind: 'half',
        pins: [[0.2, 0.045, 0.055], [0.15, 0.04, 0.005], [0.09, 0.03, -0.03], [0.02, 0.012, -0.036], [-0.05, -0.012, -0.032]].map(([x, y, z]) => pin('spine_03', x, uaY + y, back(uaY, Math.max(0, Math.abs(x) - 0.03), Math.abs(x) + 0.03) + z)),
        rows: 10, seg: 0.074, flare: 1.5, outer: col.cloth.clone().multiplyScalar(1.5), lining: col.cloth2.clone().multiplyScalar(1.8), hem: col.trim,
      };
    } else {
      const y = uaY + 0.02;
      spec = {
        kind: 'full',
        pins: [0.165, 0.12, 0.06, 0, -0.06, -0.12, -0.165].map((x) => pin('spine_03', x, y + 0.012 * (1 - Math.abs(x) / 0.165) + (Math.abs(x) > 0.15 ? 0.012 : 0), back(y, Math.max(0, Math.abs(x) - 0.03), Math.abs(x) + 0.03) - 0.024 + (Math.abs(x) > 0.15 ? 0.035 : 0))),
        rows: 12, seg: (uaY - m.kneeY + 0.1) / 11, flare: 2.0, outer: col.cloth.clone().multiplyScalar(0.9), lining: col.trim, hem: col.trim,
      };
    }
    const sp3 = t.rest.get('spine_03')!, pel = t.rest.get('pelvis')!;
    const fwd = (r: THREE.Matrix4) => { const q = new THREE.Quaternion(); r.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return new THREE.Vector3(0, 0, 1).applyQuaternion(q.invert()); };
    const sp3P = new THREE.Vector3().setFromMatrixPosition(sp3), pelP = new THREE.Vector3().setFromMatrixPosition(pel);
    const k = c.bulk;
    const chestBack = (sp3P.z - back(sp3P.y + 0.06, 0, 0.12)) * (1 + (k - 1) * 0.6) + 0.025;
    const hipsBack = pelP.z - sectionZ(t, m.thighY - 0.16, m.pelvisY + 0.05, 0, 0.2).minZ + 0.03;
    const yaw = this.group;
    const cape = new Cape(this.bin, spec, {
      chest: this.bones.get('spine_03')!, chestFwd: fwd(sp3), chestBack,
      hips: this.bones.get('pelvis')!, hipsFwd: fwd(pel), hipsBack,
      scale: () => { const e = yaw.matrixWorld.elements; return Math.hypot(e[4], e[5], e[6]); },
    }, (flip) => capeMaterial(withRim(this.bin.add(core.material({ flat: false, roughness: spec.kind === 'scarf' ? 0.85 : 0.7, color: '#ffffff' })), rim, 'duel-cape'), spec, flip));
    cape.mesh.castShadow = shadows;
    return cape;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { const s = o as THREE.SkinnedMesh; if (s.isSkinnedMesh) s.skeleton.dispose(); });
  }
}
