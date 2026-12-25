/**
 * The skeleton every Crownbreakers fighter shares: a hierarchy of joints
 * driven by a flat pose array, so poses can be stored, blended and applied
 * without allocating anything per frame.
 *
 * Model space: the fighter looks along +Z, +Y is up, their left is +X. The
 * `yaw` group turns that to face along the stage (+X in the world); the root
 * above it is mirrored (scale.x = -1) when the fighter faces screen left, so
 * the right hand is always the one nearer the camera, as in a 2D fighter.
 */
import * as THREE from 'three';

export type Build = 'heavy' | 'light' | 'tall' | 'medium' | 'machine';

/** Body measurements in metres. */
export interface Dims {
  /** Thigh, shin, and ankle-to-sole. */
  L1: number; L2: number; ankle: number;
  /** Height of the hip joints when standing straight (L1 + L2 + ankle). */
  hipY: number;
  /** Half the distance between the hip joints. */
  hipW: number;
  spine: number; chest: number; neck: number; headR: number;
  /** Half the distance between the shoulder joints. */
  sw: number;
  UA: number; FA: number;
  rThigh: number; rShin: number; rUA: number; rFA: number;
  /** Half width and half depth of the chest. */
  chestW: number; chestD: number;
}

const D = (L1: number, L2: number, o: Omit<Dims, 'L1' | 'L2' | 'ankle' | 'hipY'>): Dims => ({ L1, L2, ankle: 0.08, hipY: L1 + L2 + 0.08, ...o });

export function dimsFor(build: Build): Dims {
  switch (build) {
    case 'heavy': return D(0.43, 0.41, { hipW: 0.13, spine: 0.22, chest: 0.32, neck: 0.07, headR: 0.13, sw: 0.27, UA: 0.3, FA: 0.28, rThigh: 0.125, rShin: 0.1, rUA: 0.1, rFA: 0.09, chestW: 0.27, chestD: 0.19 });
    case 'light': return D(0.4, 0.39, { hipW: 0.09, spine: 0.19, chest: 0.25, neck: 0.075, headR: 0.115, sw: 0.18, UA: 0.27, FA: 0.24, rThigh: 0.078, rShin: 0.062, rUA: 0.055, rFA: 0.05, chestW: 0.16, chestD: 0.11 });
    case 'tall': return D(0.48, 0.47, { hipW: 0.1, spine: 0.23, chest: 0.29, neck: 0.09, headR: 0.118, sw: 0.21, UA: 0.33, FA: 0.31, rThigh: 0.08, rShin: 0.064, rUA: 0.06, rFA: 0.054, chestW: 0.19, chestD: 0.12 });
    case 'machine': return D(0.43, 0.41, { hipW: 0.15, spine: 0.22, chest: 0.36, neck: 0.05, headR: 0.14, sw: 0.34, UA: 0.29, FA: 0.33, rThigh: 0.11, rShin: 0.1, rUA: 0.095, rFA: 0.12, chestW: 0.31, chestD: 0.24 });
    default: return D(0.42, 0.41, { hipW: 0.1, spine: 0.21, chest: 0.27, neck: 0.08, headR: 0.12, sw: 0.2, UA: 0.29, FA: 0.27, rThigh: 0.088, rShin: 0.07, rUA: 0.062, rFA: 0.056, chestW: 0.18, chestD: 0.125 });
  }
}

/**
 * Pose fields. Angles in radians, offsets in metres. Arms and legs use the
 * same meaning on both sides: `aLx` raises the left arm forward, `aLz` lifts
 * it out to the side, `aLy` swings it outward, `eL` bends the elbow; `tLx`
 * lifts the thigh forward, `kL` bends the knee, `fL` points the toes.
 */
export const P = {
  px: 0, py: 1, yaw: 2, tumble: 3, roll: 4,
  pelX: 5, pelY: 6, pelZ: 7,
  spX: 8, spY: 9, spZ: 10,
  chX: 11, chY: 12, chZ: 13,
  hdX: 14, hdY: 15, hdZ: 16,
  aLx: 17, aLz: 18, aLy: 19, eL: 20, wL: 21,
  aRx: 22, aRz: 23, aRy: 24, eR: 25, wR: 26,
  tLx: 27, tLz: 28, kL: 29, fL: 30,
  tRx: 31, tRz: 32, kR: 33, fR: 34,
  /** Spear: pitch of the shaft (0 = level, + = point up) and yaw (+ = point to the hero's left). */
  spP: 35, spW: 36,
  /** Wrist: turn about the forearm (+ = palm down), and bend towards the back of the hand. */
  aLt: 37, aRt: 38, aLb: 39, aRb: 40,
  /** How firmly the left hand holds the shaft (0…1), how far ahead of the right it holds (m), and how far the shaft has slid through the right hand (m). */
  grL: 41, grD: 42, slide: 43,
  /** Daggers: 0 = reverse grip, 1 = point forward. */
  flL: 44, flR: 45,
  /**
   * The finer joints, which the clips bring along and poses written by hand may
   * leave at 0: a turn of the upper arm about its own length; the collar bones
   * (forward, up); the thigh turned out in the hip; the foot turned out and
   * tipped on its outer edge; and the toes bent up.
   */
  uL: 46, uR: 47, cLy: 48, cLz: 49, cRy: 50, cRz: 51,
  tLy: 52, tRy: 53, yL: 54, yR: 55, oL: 56, oR: 57, bL: 58, bR: 59,
} as const;
export type PoseKey = keyof typeof P;
export const POSE_N = 60;
/** First and last index of the main leg fields (inclusive), plus py, for lower-body overrides. */
export const LEG_FIRST = P.tLx, LEG_LAST = P.fR;
/** Which part of the body each field moves. */
export const enum Part { Hips = 1, Legs = 2, Trunk = 4, Head = 8, ArmL = 16, ArmR = 32, Weapon = 64, Arms = 48, Lower = 3, All = 63 }
export const PART = (() => {
  const a = new Uint8Array(POSE_N), set = (v: Part, ...k: number[]) => { for (const i of k) a[i] = v; };
  set(Part.Hips, P.px, P.py, P.yaw, P.tumble, P.roll, P.pelX, P.pelY, P.pelZ);
  set(Part.Trunk, P.spX, P.spY, P.spZ, P.chX, P.chY, P.chZ); set(Part.Head, P.hdX, P.hdY, P.hdZ);
  set(Part.ArmL, P.aLx, P.aLz, P.aLy, P.eL, P.wL, P.aLt, P.aLb, P.uL, P.cLy, P.cLz);
  set(Part.ArmR, P.aRx, P.aRz, P.aRy, P.eR, P.wR, P.aRt, P.aRb, P.uR, P.cRy, P.cRz);
  set(Part.Legs, P.tLx, P.tLz, P.kL, P.fL, P.tRx, P.tRz, P.kR, P.fR, P.tLy, P.tRy, P.yL, P.yR, P.oL, P.oR, P.bL, P.bR);
  set(Part.Weapon, P.spP, P.spW, P.grL, P.grD, P.slide, P.flL, P.flR);
  return a;
})();

export type Pose = Float32Array;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** A pose written by hand. `fl`/`fr` place a foot (forward, height) and solve the leg. */
export type PoseSpec = Partial<Record<PoseKey, number>> & { fl?: [number, number]; fr?: [number, number] };

export function makePose(spec: PoseSpec, d: Dims): Pose {
  const out = new Float32Array(POSE_N);
  for (const k in P) {
    const v = (spec as Record<string, number | undefined>)[k];
    if (typeof v === 'number') out[P[k as PoseKey]] = v;
  }
  // The collar bones go with the arms: forward behind a reach, back with a drawn elbow, up under a raised one.
  for (let i = 0; i < 2; i++) {
    const up = out[i ? P.aRx : P.aLx], out_ = out[i ? P.aRz : P.aLz], long = 1 - Math.min(1, out[i ? P.eR : P.eL] / 2.2);
    if (spec[i ? 'cRy' : 'cLy'] === undefined) out[i ? P.cRy : P.cLy] = up > 0 ? 0.34 * Math.sin(Math.min(up, Math.PI)) * long : 0.22 * Math.max(-1, up);
    if (spec[i ? 'cRz' : 'cLz'] === undefined) out[i ? P.cRz : P.cLz] = 0.3 * clamp((Math.max(up, out_) - 1.3) / 1.4, 0, 1);
  }
  if (spec.fl) legIK(out, 0, spec.fl[0], spec.fl[1], d);
  if (spec.fr) legIK(out, 1, spec.fr[0], spec.fr[1], d);
  return out;
}


/**
 * Two-bone leg solve in the side plane: put the ankle of leg `side` (0 = left,
 * 1 = right) at `footZ` metres in front of the body and `footY` above the
 * floor, given the pose's hip offset. The foot is kept flat.
 */
export function legIK(out: Pose, side: 0 | 1, footZ: number, footY: number, d: Dims) {
  const dy = footY + d.ankle - (d.hipY + out[P.py]);
  const dz = footZ - out[P.px];
  const reach = d.L1 + d.L2;
  const dist = clamp(Math.hypot(dz, dy), 0.05, reach - 0.0005);
  const cosK = clamp((d.L1 * d.L1 + d.L2 * d.L2 - dist * dist) / (2 * d.L1 * d.L2), -1, 1);
  const bend = Math.PI - Math.acos(cosK);
  const base = Math.atan2(dz, -dy);
  const cosA = clamp((d.L1 * d.L1 + dist * dist - d.L2 * d.L2) / (2 * d.L1 * dist), -1, 1);
  const a = base + Math.acos(cosA);
  const o = side === 0 ? P.tLx : P.tRx;
  out[o] = a;
  out[o + 2] = bend;
  out[o + 3] = a - bend;
}

export function lerpPose(out: Pose, a: Pose, b: Pose, t: number) {
  const u = clamp(Number.isFinite(t) ? t : 0, 0, 1);
  for (let i = 0; i < POSE_N; i++) out[i] = a[i] + (b[i] - a[i]) * u;
}

/** Copy the legs and hip height of `src` into `out` (to crouch or jump under an upper-body move). */
export function copyLegs(out: Pose, src: Pose) {
  out[P.py] = src[P.py];
  for (let i = LEG_FIRST; i <= LEG_LAST; i++) out[i] = src[i];
  for (let i = P.tLy; i <= P.bR; i++) out[i] = src[i];
}

// ------------------------------------------------------------ whole legs, in space

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _qh = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _qk = new THREE.Quaternion(), _qf = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _j = new THREE.Vector3(), _a = new THREE.Vector3(), _hx = new THREE.Vector3(), _hy = new THREE.Vector3(), _hz = new THREE.Vector3();
const _mt = new THREE.Matrix4(), _eu = new THREE.Euler();

/** The turn of the hips (model space). */
export function hipsTurn(p: Pose, q: THREE.Quaternion) { return q.setFromEuler(_eu.set(p[P.tumble], p[P.yaw], p[P.roll], 'YXZ')); }
const thighTurn = (p: Pose, i: 0 | 1, q: THREE.Quaternion) => (i ? q.setFromEuler(_eu.set(-p[P.tRx], -p[P.tRy], -p[P.tRz], 'XYZ')) : q.setFromEuler(_eu.set(-p[P.tLx], p[P.tLy], p[P.tLz], 'XYZ')));

/** Where a pose puts an ankle (model space: x to the hero's left, y up from the floor, z ahead), and how the foot is turned there. */
export function legFK(p: Pose, i: 0 | 1, d: Dims, ankle: THREE.Vector3, foot: THREE.Quaternion | null) {
  hipsTurn(p, _qh); thighTurn(p, i, _qt).premultiply(_qh);
  const k = p[i ? P.kR : P.kL];
  _j.set(i ? -d.hipW : d.hipW, 0, 0).applyQuaternion(_qh); _j.y += d.hipY + p[P.py]; _j.z += p[P.px];
  ankle.set(0, -d.L1 - d.L2 * Math.cos(k), -d.L2 * Math.sin(k)).applyQuaternion(_qt).add(_j);
  if (foot) {
    if (i) _eu.set(p[P.fR], -p[P.yR], -p[P.oR], 'XYZ'); else _eu.set(p[P.fL], p[P.yL], p[P.oL], 'XYZ');
    foot.setFromEuler(_eu).premultiply(_qk.setFromAxisAngle(X, k)).premultiply(_qt);
  }
}

/**
 * Bend a leg so that its ankle comes to `ankle` with the foot turned as `foot`
 * (both as `legFK` gives them), the knee staying in the plane it is in.
 * Returns how far short of the place the leg falls (m).
 */
export function legReach(p: Pose, i: 0 | 1, d: Dims, ankle: THREE.Vector3, foot: THREE.Quaternion): number {
  hipsTurn(p, _qh); thighTurn(p, i, _qt);
  _j.set(i ? -d.hipW : d.hipW, 0, 0).applyQuaternion(_qh); _j.y += d.hipY + p[P.py]; _j.z += p[P.px];
  _a.copy(ankle).sub(_j).applyQuaternion(_qi.copy(_qh).invert());
  const far = _a.length(), dist = clamp(far, Math.abs(d.L1 - d.L2) + 0.12, d.L1 + d.L2 - 0.0015);
  _a.multiplyScalar(1 / (far || 1));
  const k = Math.PI - Math.acos(clamp((d.L1 * d.L1 + d.L2 * d.L2 - dist * dist) / (2 * d.L1 * d.L2), -1, 1));
  // the hinge of the knee stays as near as it can to where it was
  _hx.copy(X).applyQuaternion(_qt); _hx.addScaledVector(_a, -_hx.dot(_a));
  if (_hx.lengthSq() < 1e-5) _hx.copy(X); _hx.normalize();
  // the straight line hip to ankle, as the thigh sees it
  const b = Math.atan2(d.L2 * Math.sin(k), d.L1 + d.L2 * Math.cos(k));
  _hy.copy(_a).negate(); _hz.crossVectors(_hx, _hy);
  _qt.setFromRotationMatrix(_mt.makeBasis(_hx, _hy, _hz)).multiply(_qk.setFromAxisAngle(X, -b));
  _eu.setFromQuaternion(_qt, 'XYZ');
  if (i) { p[P.tRx] = -_eu.x; p[P.tRy] = -_eu.y; p[P.tRz] = -_eu.z; p[P.kR] = k; } else { p[P.tLx] = -_eu.x; p[P.tLy] = _eu.y; p[P.tLz] = _eu.z; p[P.kL] = k; }
  _qf.copy(_qh).multiply(_qt).multiply(_qk.setFromAxisAngle(X, k)).invert().multiply(foot);
  _eu.setFromQuaternion(_qf, 'XYZ');
  if (i) { p[P.fR] = _eu.x; p[P.yR] = -_eu.y; p[P.oR] = -_eu.z; } else { p[P.fL] = _eu.x; p[P.yL] = _eu.y; p[P.oL] = _eu.z; }
  return far - dist;
}

/** The joint hierarchy. Meshes hang off these groups. */
export class Rig {
  readonly root = new THREE.Group();
  readonly yaw = new THREE.Group();
  readonly hips = new THREE.Group();
  readonly pelvis = new THREE.Group();
  readonly spine = new THREE.Group();
  readonly chest = new THREE.Group();
  readonly head = new THREE.Group();
  readonly shL = new THREE.Group();
  readonly elL = new THREE.Group();
  readonly wrL = new THREE.Group();
  readonly shR = new THREE.Group();
  readonly elR = new THREE.Group();
  readonly wrR = new THREE.Group();
  readonly thL = new THREE.Group();
  readonly knL = new THREE.Group();
  readonly anL = new THREE.Group();
  readonly thR = new THREE.Group();
  readonly knR = new THREE.Group();
  readonly anR = new THREE.Group();
  /** The toes, and the collar bones (only their turn is used). */
  readonly toL = new THREE.Group();
  readonly toR = new THREE.Group();
  readonly clL = new THREE.Group();
  readonly clR = new THREE.Group();
  /** A point in the right hand (child of wrR). */
  readonly grip = new THREE.Group();

  constructor(readonly d: Dims) {
    this.root.add(this.yaw);
    this.yaw.rotation.y = Math.PI / 2;
    this.yaw.add(this.hips);
    this.hips.rotation.order = 'YXZ';
    this.hips.add(this.pelvis, this.thL, this.thR);
    this.pelvis.add(this.spine);
    this.spine.position.y = 0.06;
    this.spine.add(this.chest);
    this.chest.position.y = d.spine;
    this.chest.add(this.head, this.shL, this.shR);
    this.head.position.y = d.chest + d.neck;
    for (const [sh, el, wr, s] of [[this.shL, this.elL, this.wrL, 1], [this.shR, this.elR, this.wrR, -1]] as const) {
      sh.position.set(s * d.sw, d.chest - 0.06, 0);
      sh.rotation.order = 'YXZ';
      wr.rotation.order = 'YXZ';
      sh.add(el);
      el.position.y = -d.UA;
      el.add(wr);
      wr.position.y = -d.FA;
    }
    this.wrR.add(this.grip);
    this.grip.position.y = -0.07;
    for (const [th, kn, an, s] of [[this.thL, this.knL, this.anL, 1], [this.thR, this.knR, this.anR, -1]] as const) {
      th.position.set(s * d.hipW, 0, 0);
      th.add(kn);
      kn.position.y = -d.L1;
      kn.add(an);
      an.position.y = -d.L2;
    }
  }

  apply(p: Pose) {
    const d = this.d;
    this.hips.position.set(0, d.hipY + p[P.py], p[P.px]);
    this.hips.rotation.set(p[P.tumble], p[P.yaw], p[P.roll]);
    this.pelvis.rotation.set(p[P.pelX], p[P.pelY], p[P.pelZ]);
    this.spine.rotation.set(p[P.spX], p[P.spY], p[P.spZ]);
    this.chest.rotation.set(p[P.chX], p[P.chY], p[P.chZ]);
    this.head.rotation.set(p[P.hdX], p[P.hdY], p[P.hdZ]);
    this.shL.rotation.set(-p[P.aLx], p[P.aLy], p[P.aLz]); this.shL.quaternion.multiply(_qt.setFromAxisAngle(Y, p[P.uL]));
    this.elL.rotation.x = -p[P.eL];
    this.wrL.rotation.set(-p[P.wL], -p[P.aLt], p[P.aLb]);
    this.shR.rotation.set(-p[P.aRx], -p[P.aRy], -p[P.aRz]); this.shR.quaternion.multiply(_qt.setFromAxisAngle(Y, -p[P.uR]));
    this.elR.rotation.x = -p[P.eR];
    this.wrR.rotation.set(-p[P.wR], p[P.aRt], -p[P.aRb]);
    this.thL.rotation.set(-p[P.tLx], p[P.tLy], p[P.tLz]);
    this.knL.rotation.x = p[P.kL];
    this.anL.rotation.set(p[P.fL], p[P.yL], p[P.oL]); this.toL.rotation.x = -p[P.bL];
    this.clL.quaternion.setFromAxisAngle(Y, -p[P.cLy]).multiply(_qt.setFromAxisAngle(Z, p[P.cLz])); this.clR.quaternion.setFromAxisAngle(Y, p[P.cRy]).multiply(_qt.setFromAxisAngle(Z, -p[P.cRz]));
    this.thR.rotation.set(-p[P.tRx], -p[P.tRy], -p[P.tRz]);
    this.knR.rotation.x = p[P.kR];
    this.anR.rotation.set(p[P.fR], -p[P.yR], -p[P.oR]); this.toR.rotation.x = -p[P.bR];
  }
}
