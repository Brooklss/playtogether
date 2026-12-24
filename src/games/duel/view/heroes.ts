/**
 * The heroes' bodies: sculpted, skinned human figures (CC0, Quaternius
 * Universal Base Characters, see scripts/build-duel-heroes.mjs) wearing a
 * painted suit (suit.ts) plus bolted-on masks, armour and capes.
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
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AssetLoader } from '../../../platform/assets/loader';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { FighterInfo } from '../config/fighters';
import type { Bin } from './bin';
import { Cape, capeMaterial, type CapeSpec } from './cape';
import { withRim, type Rim } from './rim';
import type { Dims, Rig } from './rig';
import { applySuit, suitDefines, suitUniforms, type Marks, type SuitUniforms } from './suit';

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
}

const templates = new Map<BodyKind, Template>();
let loading: Promise<void> | null = null;

/** Load both bodies (cached; safe to call again). Failures are logged and leave the blocky fallback. */
export function preloadHeroes(assets: AssetLoader): Promise<void> {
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
    })).then(() => {
      if (templates.size < 2) loading = null; // let a later call try again
    });
  }
  return loading;
}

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
  const P = (n: string) => new THREE.Vector3().setFromMatrixPosition(rest.get(n) ?? new THREE.Matrix4());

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
  const thigh = P('thigh_l'), calf = P('calf_l'), foot = P('foot_l'), pelvis = P('pelvis');
  const sp3 = P('spine_03'), neck = P('neck_01'), headB = P('Head');
  const ua = P('upperarm_l'), la = P('lowerarm_l'), hand = P('hand_l');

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
  return { kind, scene, dark, marks, dims, rest, verts, head };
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
/** Cross-section of an arm at x (T-pose): centre (y, z) and mean radius. */
function armSection(t: Template, x: number, y0: number) {
  let y1 = 9, y2 = -9, z1 = 9, z2 = -9;
  const v = t.verts;
  for (let i = 0; i < v.length; i += 3) {
    if (Math.abs(v[i] - x) > 0.008 || Math.abs(v[i + 1] - y0) > 0.15 || Math.sign(v[i]) !== Math.sign(x)) continue;
    y1 = Math.min(y1, v[i + 1]); y2 = Math.max(y2, v[i + 1]); z1 = Math.min(z1, v[i + 2]); z2 = Math.max(z2, v[i + 2]);
  }
  if (y1 > y2) return { y: y0, z: 0, r: 0.045, ry: 0.045, rz: 0.045 };
  return { y: (y1 + y2) / 2, z: (z1 + z2) / 2, r: ((y2 - y1) + (z2 - z1)) / 4, ry: (y2 - y1) / 2, rz: (z2 - z1) / 2 };
}
// ---------------------------------------------------------------- the body

/** Rig quaternion slots used by the bone mapping. */
const enum Q { H, Pel, Sp, Ch, Hd, ShL, ElL, WrL, ShR, ElR, WrR, ThL, KnL, AnL, ThR, KnR, AnR, N }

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

interface Finger { bone: THREE.Bone; q0: THREE.Quaternion; axis: THREE.Vector3; ang: number; left: boolean }

const MAP: [string, number, number, number][] = [
  ['pelvis', Q.H, Q.Pel, 0.5], ['spine_01', Q.Sp, Q.Sp, 0], ['spine_02', Q.Sp, Q.Ch, 0.5], ['spine_03', Q.Ch, Q.Ch, 0],
  ['neck_01', Q.Ch, Q.Hd, 0.5], ['Head', Q.Hd, Q.Hd, 0],
  ['clavicle_l', -1, -1, 0], ['upperarm_l', Q.ShL, Q.ShL, 0], ['lowerarm_l', Q.ElL, Q.ElL, 0], ['hand_l', Q.WrL, Q.WrL, 0],
  ['clavicle_r', -1, -1, 0], ['upperarm_r', Q.ShR, Q.ShR, 0], ['lowerarm_r', Q.ElR, Q.ElR, 0], ['hand_r', Q.WrR, Q.WrR, 0],
  ['thigh_l', Q.ThL, Q.ThL, 0], ['calf_l', Q.KnL, Q.KnL, 0], ['foot_l', Q.AnL, Q.AnL, 0],
  ['thigh_r', Q.ThR, Q.ThR, 0], ['calf_r', Q.KnR, Q.KnR, 0], ['foot_r', Q.AnR, Q.AnR, 0],
];

const HAIR: Record<BodyKind, Record<string, string>> = {
  male: { buzzed: 'Hair_Buzzed', parted: 'Hair_SimpleParted', long: 'Hair_SimpleParted', buns: 'Hair_Buzzed' },
  female: { buzzed: 'Hair_Buzzed', parted: 'Hair_Long', long: 'Hair_Long', buns: 'Hair_Buns' },
};
const ALL_HAIR = ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Beard', 'Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale'];

export interface HeroColours { cloth: THREE.Color; cloth2: THREE.Color; trim: THREE.Color; skin: THREE.Color; glow: THREE.Color; trimGlow: number }

const _qa = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();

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
  private readonly fingers: Finger[] = [];
  private openL = -1; private openR = -1;
  private readonly suit: SuitUniforms;
  private readonly glowBase: number;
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
    this.suit = suitUniforms(tpl.marks, c.emblem === 'piston' || c.emblem === 'sun' ? 0.085 : 0.075);
    this.glowBase = ({ ironroot: 0.4, zephyra: 0.15, helia: 0.5, foldwalker: 0.4, tessel: 0.45, ramjack: 0.15 } as Record<string, number>)[id] ?? 0.5;
    this.paint(colours);
    const rough = ({ ramjack: 0.36, tessel: 0.42, foldwalker: 0.5, helia: 0.48, zephyra: 0.55, ironroot: 0.6 } as Record<string, number>)[id] ?? 0.5;
    this.suit.uSuitRough.value = rough;
    this.suit.uSuitMetal.value = id === 'ramjack' ? 0.45 : id === 'tessel' ? 0.15 : 0;
    // The pack's "dark" skin is a medium brown: deepen it a little.
    if (c.skin === 'dark') (this.suit.uSkinTint.value as THREE.Color).setRGB(0.72, 0.65, 0.6);
    else (this.suit.uSkinTint.value as THREE.Color).setRGB(1, 0.97, 0.95);
    applySuit(bodyMat, this.suit, suitDefines(c, id === 'ironroot'), rim, `${id}-${c.body}`);
    body.material = bodyMat;

    const eyes = this.group.getObjectByName('Eyes') as THREE.Mesh | undefined;
    const brows = this.group.getObjectByName('Eyebrows') as THREE.Mesh | undefined;
    if (eyes && c.mask === 'cowl') {
      const m = this.bin.add((eyes.material as THREE.MeshStandardMaterial).clone());
      m.map = null; m.color.copy(colours.glow).multiplyScalar(0.6); m.emissive.copy(colours.glow); m.emissiveIntensity = 1.4;
      eyes.material = m;
      this.glowMats.push(m);
    }
    if (eyes) eyes.visible = c.mask !== 'helmet';
    if (brows) brows.visible = c.mask !== 'helmet' && c.mask !== 'cowl';
    const hairCol = new THREE.Color(c.hairColor);
    const hairName = c.hair === 'none' || c.mask === 'cowl' || c.mask === 'helmet' ? '' : HAIR[c.body][c.hair] ?? '';
    const hairMats = new Map<THREE.Material, THREE.Material>();
    const tintHair = (mesh: THREE.Mesh) => {
      const src = mesh.material as THREE.MeshStandardMaterial;
      let m = hairMats.get(src) as THREE.MeshStandardMaterial | undefined;
      if (!m) { m = this.bin.add(src.clone()); m.color.copy(hairCol).multiplyScalar(1.6); m.roughness = 0.6; hairMats.set(src, m); withRim(m, rim, 'duel-hair'); }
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

    // ---- skeleton
    this.buildChain(c.bulk);
    this.buildFingers();
    const anchor = (bone: string, x: number, y: number, z: number) => {
      const o = new THREE.Object3D();
      const b = this.bones.get(bone)!;
      o.position.set(x, y, z).applyMatrix4(_m.copy(tpl.rest.get(bone)!).invert());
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
    void m;

    // ---- gear
    this.buildGear(core, colours, rim, shadows);
    if (c.cape !== 'none') (this as { cape: Cape | null }).cape = this.buildCape(core, colours, rim, shadows);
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
    for (const m of this.glowMats) m.emissiveIntensity = 1.4 * (1 + boost * 1.5);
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
    const k = bulk - 1;
    const sc = (n: string): THREE.Vector3 => {
      switch (n) {
        case 'spine_03': return new THREE.Vector3(1 + k, 1, 1 + k * 0.6);
        case 'spine_02': return new THREE.Vector3(1 + k * 0.7, 1, 1 + k * 0.5);
        case 'neck_01': return new THREE.Vector3(1 + k * 0.9, 1, 1 + k * 0.9);
        case 'upperarm_l': case 'upperarm_r': return new THREE.Vector3(1 + k * 1.4, 1, 1 + k * 1.4);
        case 'lowerarm_l': case 'lowerarm_r': return new THREE.Vector3(1 + k, 1, 1 + k);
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

  private buildFingers() {
    const tpl = this.tpl;
    const palm = new THREE.Vector3(0, -1, 0);
    for (const side of ['l', 'r'] as const) {
      for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
        for (let j = 1; j <= 3; j++) {
          const name = `${f}_0${j}_${side}`;
          const bone = this.bones.get(name);
          const next = tpl.rest.get(`${f}_0${j + 1}_${side}`) ?? tpl.rest.get(`${f}_04_leaf_${side}`);
          const restM = tpl.rest.get(name);
          if (!bone || !next || !restM) continue;
          const p0 = new THREE.Vector3().setFromMatrixPosition(restM), p1 = new THREE.Vector3().setFromMatrixPosition(next);
          const d = p1.sub(p0).normalize();
          const axis = new THREE.Vector3().crossVectors(d, palm).normalize();
          const R = new THREE.Quaternion(); restM.decompose(new THREE.Vector3(), R, new THREE.Vector3());
          axis.applyQuaternion(R.clone().invert());
          const thumb = f === 'thumb';
          const ang = thumb ? [0.25, 0.45, 0.45][j - 1] : [1.25, 1.45, 0.9][j - 1] * (f === 'index' ? 0.92 : f === 'pinky' ? 1.08 : 1);
          this.fingers.push({ bone, q0: bone.quaternion.clone(), axis, ang, left: side === 'l' });
        }
      }
    }
    this.setHands(0, 0);
  }

  /** 0 = loose fist, 1 = open hand. */
  setHands(openL: number, openR: number) {
    if (Math.abs(openL - this.openL) < 0.02 && Math.abs(openR - this.openR) < 0.02) return;
    this.openL = openL; this.openR = openR;
    for (const f of this.fingers) {
      const o = f.left ? openL : openR;
      _qa.setFromAxisAngle(f.axis, f.ang * (1 - 0.85 * o));
      f.bone.quaternion.copy(f.q0).multiply(_qa);
    }
  }

  /** Copy the rig's pose onto the bones. Call after `rig.apply`. */
  pose(rig: Rig) {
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
  }

  // ------------------------------------------------------------ gear

  private buildGear(core: RenderCore, col: HeroColours, rim: Rim, shadows: boolean) {
    const c = this.info.costume, t = this.tpl, m = t.marks;
    const parts = new Map<string, Map<THREE.Material, THREE.BufferGeometry[]>>();
    const add = (bone: string, g: THREE.BufferGeometry, mat: THREE.Material) => {
      let byMat = parts.get(bone);
      if (!byMat) parts.set(bone, (byMat = new Map()));
      const geo = g.index ? g.toNonIndexed() : g;
      if (geo !== g) g.dispose();
      geo.deleteAttribute('uv');
      const list = byMat.get(mat);
      if (list) list.push(geo); else byMat.set(mat, [geo]);
    };
    const M = (o: Parameters<RenderCore['material']>[0]) => withRim(this.bin.add(core.material({ flat: false, ...o })), rim);
    const metal = M({ color: col.cloth2, roughness: 0.3, metalness: 0.75 });
    const plate = M({ color: col.cloth, roughness: 0.32, metalness: 0.55 });
    const trim = M({ color: col.trim, roughness: 0.28, metalness: 0.8, emissive: col.trimGlow ? col.trim : '#000000', emissiveIntensity: col.trimGlow || 1 });
    const glow = M({ color: col.glow, emissive: col.glow, emissiveIntensity: 1.6, roughness: 0.2 });
    const dark = M({ color: col.cloth2.clone().multiplyScalar(0.35), roughness: 0.25, metalness: 0.6 });
    this.glowMats.push(glow as THREE.Material & { emissiveIntensity: number });
    const tr = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      g.applyMatrix4(_m.compose(_p.set(x, y, z), _qa.setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
      return g;
    };
    const dome = (x: number, y: number, z: number, rx: number, ry: number, rz: number, thetaLen = Math.PI / 2, phiStart = 0, phiLen = Math.PI * 2) =>
      tr(new THREE.SphereGeometry(1, 18, 10, phiStart, phiLen, 0, thetaLen), x, y, z, 0, 0, 0, rx, ry, rz);
    const hb = t.head;
    const hc = hb.getCenter(new THREE.Vector3()), hs = hb.getSize(new THREE.Vector3()).multiplyScalar(0.5);

    // ---- masks with geometry
    if (c.mask === 'visor') {
      const cz = hc.z - 0.005, rx = hs.x * 1.04, rz = (m.eyeZ - cz) + 0.028;
      const band = (h: number, r: number, mat: THREE.Material, dy: number) =>
        add('Head', tr(new THREE.CylinderGeometry(1, 1, h, 28, 1, true, -1.35, 2.7), 0, m.eyeY + dy, cz, -0.06, 0, 0, rx * r, 1, rz * r), mat);
      band(0.034, 1, glow, 0.002);
      band(0.01, 1.03, metal, 0.024);
      band(0.012, 1.03, metal, -0.02);
      for (const s of [-1, 1]) add('Head', tr(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 12), s * rx * 0.99, m.eyeY, cz - 0.01, 0, 0, Math.PI / 2), metal);
    }
    if (c.mask === 'helmet') {
      const cy = hc.y + 0.005, cz = hc.z + 0.004;
      const rx = hs.x * 1.2, ry = hs.y * 1.16, rz = hs.z * 1.13;
      add('Head', tr(new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.8), 0, cy, cz, 0, 0, 0, rx, ry, rz), plate);
      // face plate: a darker front band with a glowing slit
      add('Head', tr(new THREE.CylinderGeometry(1, 1, 0.07, 26, 1, true, -1.15, 2.3), 0, m.eyeY - 0.004, cz, 0, 0, 0, rx * 1.015, 1, rz * 1.02), dark);
      add('Head', tr(new THREE.CylinderGeometry(1, 1, 0.016, 26, 1, true, -1.0, 2.0), 0, m.eyeY + 0.004, cz, 0, 0, 0, rx * 1.03, 1, rz * 1.035), glow);
      // jaw guard and crest
      add('Head', tr(new THREE.SphereGeometry(1, 20, 8, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.55, Math.PI * 0.3), 0, cy, cz, 0, 0, 0, rx * 1.02, ry * 1.02, rz * 1.04), metal);
      // crest: an arc from the back of the head over the top towards the brow
      add('Head', tr(new THREE.TorusGeometry(1, 0.02 / ry, 6, 24, Math.PI * 0.86), 0, cy, cz, 0, Math.PI / 2, 0, rz * 1.02, ry * 1.03, ry), trim);
      for (const s of [-1, 1]) {
        add('Head', tr(new THREE.CylinderGeometry(0.04, 0.045, 0.03, 16), s * rx * 0.98, m.eyeY - 0.025, cz - 0.01, 0, 0, Math.PI / 2), metal);
        add('Head', tr(new THREE.CylinderGeometry(0.022, 0.022, 0.034, 12), s * rx * 0.99, m.eyeY - 0.025, cz - 0.01, 0, 0, Math.PI / 2), glow);
      }
    }

    // ---- armour
    const handP = new THREE.Vector3().setFromMatrixPosition(t.rest.get('hand_l')!);
    const uaP = new THREE.Vector3().setFromMatrixPosition(t.rest.get('upperarm_l')!);
    if (c.armor !== 'none') {
      const heavy = c.armor === 'heavy';
      const sh = armSection(t, uaP.x + 0.09, uaP.y);
      for (const s of [-1, 1]) {
        const side = s > 0 ? 'l' : 'r';
        // shoulder pad: a dome over the deltoid, a second lame under it
        const pr = sh.r + (heavy ? 0.022 : 0.012);
        add(`upperarm_${side}`, tr(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.4), s * (uaP.x + 0.03), uaP.y - 0.01, uaP.z, 0, 0, -s * 0.32, pr * 1.15, pr * 0.78, pr * 1.06), heavy ? plate : metal);
        add(`upperarm_${side}`, tr(new THREE.SphereGeometry(1, 18, 3, 0, Math.PI * 2, Math.PI * 0.36, Math.PI * 0.05), s * (uaP.x + 0.03), uaP.y - 0.01, uaP.z, 0, 0, -s * 0.32, pr * 1.17, pr * 0.8, pr * 1.08), trim);
        // gauntlet cuff near the wrist
        const len = heavy ? 0.14 : 0.1;
        const cx = handP.x - 0.02 - len / 2;
        const fa = armSection(t, cx, handP.y);
        const fr = fa.r + (heavy ? 0.009 : 0.006);
        add(`lowerarm_${side}`, tr(new THREE.CylinderGeometry(fr * 1.08, fr * 0.95, len, 16, 1, true), s * cx, fa.y, fa.z, 0, 0, s * Math.PI / 2), heavy ? plate : metal);
        add(`lowerarm_${side}`, tr(new THREE.CylinderGeometry(fr * 1.1, fr * 1.1, 0.014, 16, 1, true), s * (cx - len * 0.5 + 0.007), fa.y, fa.z, 0, 0, s * Math.PI / 2), trim);
        add(`lowerarm_${side}`, tr(new THREE.CylinderGeometry(fr * 0.99, fr * 0.99, 0.012, 16, 1, true), s * (cx + len * 0.5 - 0.006), fa.y, fa.z, 0, 0, s * Math.PI / 2), trim);
        if (heavy) {
          // knee guard
          const kP = new THREE.Vector3().setFromMatrixPosition(t.rest.get(`calf_${side}`)!);
          const kneeFront = sectionZ(t, kP.y - 0.02, kP.y + 0.02, Math.abs(kP.x) - 0.05, Math.abs(kP.x) + 0.05).maxZ;
          add(`calf_${side}`, dome(kP.x, kP.y + 0.005, kneeFront - 0.035, 0.065, 0.075, 0.06, Math.PI, 0, Math.PI), plate);
        }
      }
      if (heavy) {
        const sp3 = new THREE.Vector3().setFromMatrixPosition(t.rest.get('spine_03')!);
        const band = sectionZ(t, sp3.y, sp3.y + 0.2, 0, 0.12);
        const w = sectionZ(t, sp3.y + 0.02, sp3.y + 0.12, 0, 0.25).maxX;
        const rz = 0.15, py = sp3.y + 0.09;
        add('spine_03', tr(new THREE.SphereGeometry(1, 22, 12, 0, Math.PI, Math.PI * 0.18, Math.PI * 0.62), 0, py, band.maxZ + 0.022 - rz, 0, 0, 0, w * 0.86, 0.19, rz), plate);
        // engine vents: three glowing slats in a dark frame, wider at the top
        add('spine_03', tr(new THREE.BoxGeometry(0.2, 0.108, 0.012), 0, py, band.maxZ + 0.026), dark);
        for (let k = 0; k < 3; k++) add('spine_03', tr(new THREE.BoxGeometry(0.17 - k * 0.034, 0.018, 0.012), 0, py + 0.03 - k * 0.03, band.maxZ + 0.033), glow);
        for (const s of [-1, 1]) add('spine_03', tr(new THREE.BoxGeometry(0.012, 0.118, 0.016), s * 0.106, py, band.maxZ + 0.028), trim);
        // belt
        const by = m.pelvisY + 0.065;
        const wb = sectionZ(t, by - 0.02, by + 0.02, 0, 0.3);
        const wz = (wb.minZ + wb.maxZ) / 2;
        add('pelvis', tr(new THREE.CylinderGeometry(1, 1, 0.07, 26, 1, true), 0, by, wz, 0, 0, 0, wb.maxX + 0.016, 1, (wb.maxZ - wb.minZ) / 2 + 0.018), metal);
        add('pelvis', tr(new THREE.BoxGeometry(0.1, 0.075, 0.02), 0, by, wb.maxZ + 0.02), trim);
        add('pelvis', tr(new THREE.BoxGeometry(0.05, 0.03, 0.01), 0, by, wb.maxZ + 0.032), glow);
      }
    }

    // ---- boot soles: a thin slab under each foot so the painted boots read as boots
    const sole = M({ color: col.cloth2.clone().multiplyScalar(0.45), roughness: 0.55, metalness: 0.1 });
    for (const s of [-1, 1]) {
      const b = new THREE.Box3();
      for (let i = 0; i < t.verts.length; i += 3) if (t.verts[i + 1] < 0.035 && Math.sign(t.verts[i]) === s) b.expandByPoint(_p.set(t.verts[i], t.verts[i + 1], t.verts[i + 2]));
      if (b.isEmpty()) continue;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      const g = new THREE.CapsuleGeometry(0.5, 1, 4, 10).rotateX(Math.PI / 2);
      add(s > 0 ? 'foot_l' : 'foot_r', tr(g, cx, 0.012, cz, 0, 0, 0, b.max.x - b.min.x + 0.014, 0.026, (b.max.z - b.min.z + 0.014) / 2), sole);
    }

    // ---- scarf wrap and cape clasps
    const neckP = new THREE.Vector3().setFromMatrixPosition(t.rest.get('neck_01')!);
    if (c.cape === 'scarf') {
      const s = sectionZ(t, neckP.y + 0.01, neckP.y + 0.04, 0, 0.1);
      const nz = (s.minZ + s.maxZ) / 2;
      const scarfMat = M({ color: col.trim, roughness: 0.8 });
      add('neck_01', tr(new THREE.TorusGeometry(1, 0.028, 8, 22), 0, neckP.y + 0.02, nz, Math.PI / 2 + 0.12, 0, 0, s.maxX + 0.02, (s.maxZ - s.minZ) / 2 + 0.024, 1), scarfMat);
      add('neck_01', tr(new THREE.TorusGeometry(1, 0.024, 8, 22), 0, neckP.y - 0.015, nz - 0.005, Math.PI / 2 + 0.05, 0, 0, s.maxX + 0.035, (s.maxZ - s.minZ) / 2 + 0.035, 1), scarfMat);
    }
    if (c.cape === 'full' || c.cape === 'half') {
      const z = sectionZ(t, uaP.y - 0.02, uaP.y + 0.05, 0.04, 0.12).maxZ;
      for (const s of c.cape === 'full' ? [-1, 1] : [1]) {
        add('spine_03', tr(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 16), s * 0.105, uaP.y + 0.035, z - 0.002, Math.PI / 2 - 0.5, 0, 0), metal);
        add('spine_03', tr(new THREE.CylinderGeometry(0.012, 0.012, 0.016, 12), s * 0.105, uaP.y + 0.035, z + 0.001, Math.PI / 2 - 0.5, 0, 0), trim);
      }
    }

    // ---- build: merge per bone and material, move into bone space
    for (const [boneName, byMat] of parts) {
      const bone = this.bones.get(boneName);
      if (!bone) continue;
      const inv = _m.copy(t.rest.get(boneName)!).invert();
      for (const [mat, list] of byMat) {
        const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (!merged) continue;
        if (merged !== list[0]) for (const g of list) g.dispose();
        merged.applyMatrix4(inv);
        this.bin.add(merged);
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = shadows;
        bone.add(mesh);
        this.meshes.push(mesh);
      }
    }
  }

  private buildCape(core: RenderCore, col: HeroColours, rim: Rim, shadows: boolean): Cape {
    const c = this.info.costume, t = this.tpl, m = t.marks;
    const pin = (bone: string, x: number, y: number, z: number) => {
      const o = new THREE.Object3D();
      o.position.set(x, y, z).applyMatrix4(_m.copy(t.rest.get(bone)!).invert());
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
        pins: [pin('spine_03', 0.19, uaY + 0.055, back(uaY, 0.15, 0.22) + 0.06), pin('spine_03', 0.07, uaY + 0.02, back(uaY, 0.04, 0.1) - 0.015), pin('spine_03', -0.06, uaY - 0.05, back(uaY - 0.05, 0.03, 0.09) - 0.015)],
        rows: 8, seg: 0.085, flare: 1.25, outer: col.cloth2, lining: col.trim, hem: col.trim,
      };
    } else {
      const y = uaY + 0.02;
      spec = {
        kind: 'full',
        pins: [0.17, 0.085, 0, -0.085, -0.17].map((x) => pin('spine_03', x, y + 0.015 * (1 - Math.abs(x) / 0.17), back(y, Math.max(0, Math.abs(x) - 0.03), Math.abs(x) + 0.03) - 0.018)),
        rows: 12, seg: (uaY - m.kneeY + 0.1) / 11, flare: 2.1, outer: col.cloth2, lining: col.trim, hem: col.trim,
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
      scale: () => { yaw.getWorldScale(_p); return Math.abs(_p.y); },
    }, (flip) => capeMaterial(withRim(this.bin.add(core.material({ flat: false, roughness: spec.kind === 'scarf' ? 0.85 : 0.7, color: '#ffffff' })), rim, 'duel-cape'), spec, flip));
    cape.mesh.castShadow = shadows;
    return cape;
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { const s = o as THREE.SkinnedMesh; if (s.isSkinnedMesh) s.skeleton.dispose(); });
  }
}
