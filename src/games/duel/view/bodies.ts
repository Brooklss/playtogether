/**
 * Measuring the hero bodies: from a loaded figure (public/duel/heroes) to the
 * landmarks, sizes and rest pose that everything a hero wears and does is laid
 * out from. No drawing here: scripts/build-duel-ahead.mjs runs this too, to cut
 * the costumes ahead of time.
 */
import * as THREE from 'three';
import { BodyScan } from './garment';
import type { Dims } from './rig';
import type { Marks } from './suit';

export type BodyKind = 'male' | 'female';

export interface Template {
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
  /** The whole figure, in the space of its skinned meshes. */
  round: THREE.Sphere;
}

const v3 = () => new THREE.Vector3();

/** Measure a body. */
export function prepare(kind: BodyKind, gltf: { scene: THREE.Object3D }, dark: THREE.Texture | null): Template {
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
  const round = new THREE.Box3().setFromArray(verts).getBoundingSphere(new THREE.Sphere()).applyMatrix4(body.matrixWorld.clone().invert().multiply(arm.matrixWorld));
  return { kind, scene, dark, marks, dims, rest, verts, head, scan, bind, round };
}
