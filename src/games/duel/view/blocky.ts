/**
 * Fallback figure, used only when the hero body models fail to load: a simple
 * articulated body made of capsules and spheres hanging off the Rig's joints.
 * Parts on the same joint with the same material are merged into one mesh.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RenderCore, MaterialOptions } from '../../../platform/render/renderCore';
import type { FighterInfo } from '../config/fighters';
import type { Bin } from './bin';
import { withRim, type Rim } from './rim';
import type { Dims, Rig } from './rig';

type Vec3 = [number, number, number];

class Kit {
  private parts = new Map<THREE.Object3D, Map<THREE.Material, THREE.BufferGeometry[]>>();
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  add(bone: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, pos: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    this.m4.compose(this.v.set(pos[0], pos[1], pos[2]), this.q.setFromEuler(this.e.set(rot[0], rot[1], rot[2])), this.s.set(scale[0], scale[1], scale[2]));
    g.applyMatrix4(this.m4);
    let byMat = this.parts.get(bone);
    if (!byMat) this.parts.set(bone, (byMat = new Map()));
    const list = byMat.get(mat);
    if (list) list.push(g);
    else byMat.set(mat, [g]);
  }

  build(bin: Bin, shadows: boolean, meshes: THREE.Mesh[]) {
    for (const [bone, byMat] of this.parts) {
      for (const [mat, list] of byMat) {
        const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (!merged) continue;
        if (merged !== list[0]) for (const g of list) g.dispose();
        bin.add(merged);
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = shadows;
        bone.add(mesh);
        meshes.push(mesh);
      }
    }
    this.parts.clear();
  }
}

const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, Math.max(0.01, len), 3, 9);
const sph = (r: number, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

export interface BlockyColours { cloth: THREE.Color; cloth2: THREE.Color; trim: THREE.Color; skin: THREE.Color; glow: THREE.Color; trimGlow: number }

/** Build the simple figure onto `rig`. Returns the glow material (for flares). */
export function buildBlocky(core: RenderCore, rig: Rig, d: Dims, info: FighterInfo, C: BlockyColours, rim: Rim, bin: Bin, shadows: boolean, meshes: THREE.Mesh[]): THREE.Material & { emissiveIntensity: number } {
  const M = (o: MaterialOptions) => withRim(bin.add(core.material({ flat: false, ...o })), rim);
  const cloth = M({ color: C.cloth, roughness: 0.6 });
  const cloth2 = M({ color: C.cloth2, roughness: 0.65 });
  const trim = M({ color: C.trim, roughness: 0.4, metalness: 0.5, emissive: C.trimGlow ? C.trim : '#000000', emissiveIntensity: C.trimGlow || 1 });
  const skin = M({ color: C.skin, roughness: 0.68 });
  const glow = M({ color: C.glow, emissive: C.glow, emissiveIntensity: 1.3, roughness: 0.4 });
  const eye = M({ color: '#16110e', roughness: 0.25 });
  const k = new Kit(), r = rig, bulk = info.costume.bulk;
  const bare = !info.costume.sleeves;
  k.add(r.chest, sph(1, 14, 10), cloth, [0, d.chest * 0.5, 0], [0, 0, 0], [d.chestW * bulk, d.chest * 0.62, d.chestD * bulk]);
  k.add(r.chest, sph(0.03, 8, 6), glow, [0, d.chest * 0.6, d.chestD * bulk * 0.98]);
  k.add(r.spine, sph(1, 12, 9), cloth, [0, d.spine * 0.45, 0], [0, 0, 0], [d.chestW * 0.86 * bulk, d.spine * 0.8, d.chestD * 0.92 * bulk]);
  k.add(r.hips, sph(1, 12, 8), cloth2, [0, 0.02, 0], [0, 0, 0], [d.hipW + d.rThigh * 0.95, 0.14, d.chestD * 0.92]);
  k.add(r.hips, box((d.hipW + d.rThigh) * 2.1, 0.05, d.chestD * 1.9), trim, [0, 0.09, 0]);
  const hr = d.headR, hy = hr * 1.05;
  k.add(r.head, cap(d.rFA * 0.9 + 0.012, d.neck + 0.06), skin, [0, -0.01, -0.01]);
  k.add(r.head, sph(hr, 14, 11), info.costume.mask === 'helmet' ? cloth : skin, [0, hy, 0], [0, 0, 0], [0.9, 1.04, 0.98]);
  for (const s of [-1, 1]) k.add(r.head, sph(0.019, 8, 6), info.costume.mask === 'helmet' || info.costume.mask === 'visor' ? glow : eye, [s * hr * 0.36, hy + hr * 0.1, hr * 0.86], [0, 0, 0], [1, 1, 0.5]);
  for (const [sh, el, wr] of [[r.shL, r.elL, r.wrL], [r.shR, r.elR, r.wrR]] as const) {
    k.add(sh, sph(d.rUA * 1.3 * bulk, 10, 8), cloth, [0, -0.01, 0]);
    k.add(sh, cap(d.rUA * bulk, d.UA - d.rUA), bare ? skin : cloth, [0, -d.UA / 2, 0]);
    k.add(el, cap(d.rFA * bulk, d.FA - d.rFA), bare ? skin : cloth, [0, -d.FA / 2, 0]);
    k.add(wr, sph(d.rFA * 1.3, 9, 7), cloth2, [0, -0.07, 0.01], [0, 0, 0], [0.9, 1.15, 1]);
  }
  for (const [th, kn, an] of [[r.thL, r.knL, r.anL], [r.thR, r.knR, r.anR]] as const) {
    k.add(th, cap(d.rThigh, d.L1 - d.rThigh), cloth, [0, -d.L1 / 2, 0]);
    k.add(kn, cap(d.rShin, d.L2 - d.rShin), cloth2, [0, -d.L2 / 2, 0]);
    k.add(an, box(d.rShin * 2.1, 0.075, 0.25), cloth2, [0, -d.ankle + 0.038, 0.055]);
  }
  k.build(bin, shadows, meshes);
  return glow as THREE.Material & { emissiveIntensity: number };
}
