/**
 * Authored animation (public/duel/clips, made by scripts/build-duel-clips.mjs
 * from Quaternius' CC0 libraries), turned into the game's own poses.
 *
 * A clip arrives as bone rotations on its own skeleton. Here every frame is
 * worked out once as a `Pose` (rig.ts) for a hero's body, so that playing a
 * clip is reading a row of numbers, and everything that hangs on a pose
 * (springs, footwork, hands, weapons, capes, throws) works on clips as it does
 * on poses written by hand, and the two can be mixed field by field.
 *
 * Retargeting: a bone's turn away from the clip skeleton's rest is taken in
 * space, not against its parent, and arms and legs are measured from the
 * direction they really point in at rest. So a forearm that points at the rival
 * in the clip points at the rival on the hero, however their rest poses or
 * proportions differ. Hips and ankles are scaled by the length of the legs and
 * the knees solved between them, so soles that stand in the clip stand here.
 */
import * as THREE from 'three';
import type { AssetLoader } from '../../../platform/assets/loader';
import { P, PART, POSE_N, hipsTurn, legReach, type Dims, type Pose } from './rig';

interface Index {
  fps: number; stride: number; bones: string[]; parents: number[];
  rest: number[][]; offsets: number[][]; pelvisRest: number[]; rootRest: number[];
  clips: { name: string; start: number; frames: number; loop: boolean }[];
}

/** One clip for one body: `frames` poses, thirty a second. */
export interface Clip {
  name: string; frames: number; loop: boolean;
  /** frames × POSE_N. */
  data: Float32Array;
}
export type ClipSet = ReadonlyMap<string, Clip>;

let source: { index: Index; frames: Int16Array } | null = null;
let loading: Promise<void> | null = null;

/** Fetch the clips (once). Without them everything is animated by poses alone. */
export function loadClips(assets: AssetLoader): Promise<void> {
  loading ??= (async () => {
    try {
      const base = import.meta.env.BASE_URL ?? './';
      const [index, bin] = await Promise.all([
        assets.json<Index>('duel/clips/clips.json'),
        fetch(`${base}duel/clips/clips.bin`).then((r) => { if (!r.ok) throw new Error(`clips.bin: ${r.status}`); return r.arrayBuffer(); }),
      ]);
      useClips(index, new Int16Array(bin));
    } catch (e) {
      console.warn('[duel] the animation clips failed to load; the heroes move by poses alone', e);
      loading = null; // let a later call try again
    }
  })();
  return loading;
}

/** Hand the clip data over directly (the loader, and tools). */
export function useClips(index: Index, frames: Int16Array) {
  if (!index.offsets) throw new Error('clips.json is out of date');
  source = { index, frames }; baked.clear();
}

const baked = new Map<string, ClipSet>();
/** All clips worked out for a body with these measurements (shared by everybody who has them), or null if there are none. */
export function clipsFor(d: Dims): ClipSet | null {
  const key = bodyKey(d);
  let set = baked.get(key);
  if (!set) {
    if (!source) return null;
    const work = bake(source.index, source.frames, d);
    let step = work.next(); while (!step.done) step = work.next();
    set = step.value; baked.set(key, set);
  }
  return set;
}
/** Bodies with the same key move alike. */
export const bodyKey = (d: Dims) => `${d.L1.toFixed(4)}|${d.L2.toFixed(4)}|${d.hipW.toFixed(4)}|${d.hipY.toFixed(4)}`;

/** Take clips that were worked out before (ahead.ts). False if there are none for this body. */
export function takeClips(d: Dims, sets: ReadonlyMap<string, ClipSet> | null): boolean {
  const key = bodyKey(d), set = sets?.get(key);
  if (set) baked.set(key, set);
  return baked.has(key);
}

/** Do that work ahead of time, a few milliseconds at once, so that no frame waits for it (about 100 ms per body in all). */
export async function warmClips(d: Dims): Promise<void> {
  if (!source || baked.has(bodyKey(d))) return;
  const work = bake(source.index, source.frames, d);
  let since = performance.now();
  for (;;) {
    const step = work.next();
    if (step.done) { baked.set(bodyKey(d), step.value); return; }
    if (performance.now() - since > 7) { await new Promise((r) => setTimeout(r)); since = performance.now(); }
  }
}

// ------------------------------------------------------------------ playing

/** Write the pose of a clip at `frame` (a fraction is between two frames; looped, or held at the ends). */
export function sample(out: Pose, c: Clip, frame: number) {
  const n = c.frames, D = c.data;
  let f = c.loop ? frame - n * Math.floor(frame / n) : Math.min(n - 1, Math.max(0, frame));
  if (!(f >= 0)) f = 0;
  const i = Math.min(n - 1, Math.floor(f)), j = i + 1 < n ? i + 1 : c.loop ? 0 : i, u = f - i, a = i * POSE_N, b = j * POSE_N;
  for (let k = 0; k < POSE_N; k++) out[k] = D[a + k] + (D[b + k] - D[a + k]) * u;
}

/** Move the fields of `out` that belong to `parts` towards `src`. */
export function mix(out: Pose, src: Pose, w: number, parts: number) {
  if (w <= 0) return;
  for (let k = 0; k < POSE_N; k++) if (PART[k] & parts) out[k] += (src[k] - out[k]) * w;
}

/** Add `more`, times `w`, to the fields of `out` that belong to `parts`. */
export function add(out: Pose, more: Pose, w: number, parts: number) {
  for (let k = 0; k < POSE_N; k++) if (PART[k] & parts) out[k] += more[k] * w;
}

const PAIRS: readonly (readonly [number, number])[] = [
  [P.aLx, P.aRx], [P.aLz, P.aRz], [P.aLy, P.aRy], [P.eL, P.eR], [P.wL, P.wR], [P.aLt, P.aRt], [P.aLb, P.aRb], [P.uL, P.uR], [P.cLy, P.cRy], [P.cLz, P.cRz],
  [P.tLx, P.tRx], [P.tLz, P.tRz], [P.kL, P.kR], [P.fL, P.fR], [P.tLy, P.tRy], [P.yL, P.yR], [P.oL, P.oR], [P.bL, P.bR],
];
const TURNED = [P.yaw, P.roll, P.pelY, P.pelZ, P.spY, P.spZ, P.chY, P.chZ, P.hdY, P.hdZ];

/** The same pose seen in a mirror: what the left did, the right does. */
export function flip(p: Pose) {
  for (const [l, r] of PAIRS) { const v = p[l]; p[l] = p[r]; p[r] = v; }
  for (const i of TURNED) p[i] = -p[i];
}

// ------------------------------------------------------------------ working them out

const q4 = (v: number[]) => new THREE.Quaternion(v[0], v[1], v[2], v[3]).normalize();
const EPS = 1e-6;
const smooth = (t: number) => { const u = t < 0 ? 0 : t > 1 ? 1 : t; return u * u * (3 - 2 * u); };

/** The angle nearest to `near` that is the same turn as `a`. */
const nearTo = (a: number, near: number) => a - Math.PI * 2 * Math.round((a - near) / (Math.PI * 2));

const _e = new THREE.Euler(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _v = new THREE.Vector3();

/** Euler angles in the order Y, X, Z, taking of the two ways to write a turn the one nearer to `last` (which is updated). */
function yxz(q: THREE.Quaternion, last: [number, number, number]) {
  _e.setFromQuaternion(q, 'YXZ');
  const [ly, lx, lz] = last;
  let y = _e.y, x = _e.x, z = _e.z;
  if (Math.abs(Math.cos(x)) < 0.02) { // straight up or down: the other two are one and the same turn; keep the first
    const s = Math.sin(x) > 0 ? 1 : -1, sum = y - s * z; y = nearTo(y, ly); const keep = ly; z = -s * (sum - keep) ; y = keep;
  }
  const y1 = nearTo(y, ly), x1 = nearTo(x, lx), z1 = nearTo(z, lz), y2 = nearTo(y + Math.PI, ly), x2 = nearTo(Math.PI - x, lx), z2 = nearTo(z + Math.PI, lz);
  const a = Math.abs(y1 - ly) + Math.abs(x1 - lx) + Math.abs(z1 - lz), b = Math.abs(y2 - ly) + Math.abs(x2 - lx) + Math.abs(z2 - lz);
  if (b < a - EPS) { last[0] = y2; last[1] = x2; last[2] = z2; } else { last[0] = y1; last[1] = x1; last[2] = z1; }
}

const AXIS = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

/**
 * The four turns of a shoulder (swing about the upright, lift forward, lift
 * sideways, turn about the arm's own length) that together make `goal`. There
 * is one more of them than needed, so of all the ways to do it this finds one
 * that is near the last frame's and swings about the upright no more than it
 * must: the fields run smoothly wherever the arm goes.
 */
class Shoulder {
  /** y, x, z, twist, as three.js angles for a left arm. */
  readonly p = [0, -0.4, 0.2, 0];
  solve(goal: THREE.Quaternion, first: boolean) {
    const p = this.p;
    for (let a = 0; a < 4; a++) LAST[a] = p[a];
    const near = first ? 0.0004 : 0.02, still = first ? FIRST : STILL, most = first ? 60 : 12;
    let fade = 1;
    for (let it = 0; it < most; it++, fade *= 0.5) {
      // what is still missing, seen from the arm, and the axis (seen from there) that each angle turns it about
      _qa.setFromEuler(_e.set(p[1], p[0], p[2], 'YXZ')).multiply(_qb.setFromAxisAngle(AXIS.y, p[3])).invert().multiply(goal);
      const s = _qa.w < 0 ? -2 : 2, r0 = _qa.x * s, r1 = _qa.y * s, r2 = _qa.z * s;
      _qb.setFromAxisAngle(AXIS.y, -p[3]);
      _v.set(0, 0, 1).applyQuaternion(_qb); JAC[2] = _v.x; JAC[6] = _v.y; JAC[10] = _v.z;
      _qb.multiply(_qa.setFromAxisAngle(AXIS.z, -p[2])); _v.set(1, 0, 0).applyQuaternion(_qb); JAC[1] = _v.x; JAC[5] = _v.y; JAC[9] = _v.z;
      _v.set(0, Math.cos(p[1]), -Math.sin(p[1])).applyQuaternion(_qb); JAC[0] = _v.x; JAC[4] = _v.y; JAC[8] = _v.z;
      JAC[3] = 0; JAC[7] = 1; JAC[11] = 0;
      const n = near * fade + 1e-7;
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) SYS[a * 5 + b] = JAC[a] * JAC[b] + JAC[4 + a] * JAC[4 + b] + JAC[8 + a] * JAC[8 + b];
        const h = still[a] * fade;
        SYS[a * 6] += n + h + 1e-6; SYS[a * 5 + 4] = JAC[a] * r0 + JAC[4 + a] * r1 + JAC[8 + a] * r2 - n * (p[a] - LAST[a]) - h * p[a];
      }
      // Gauss, with pivots on the diagonal: the pulls keep them positive
      for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) { const f = SYS[b * 5 + a] / SYS[a * 6]; for (let c = a; c < 5; c++) SYS[b * 5 + c] -= f * SYS[a * 5 + c]; }
      let big = 0;
      for (let a = 3; a >= 0; a--) { let v = SYS[a * 5 + 4]; for (let b = a + 1; b < 4; b++) v -= SYS[a * 5 + b] * STEP[b]; STEP[a] = v / SYS[a * 6]; }
      for (let a = 0; a < 4; a++) { const d = Math.max(-0.6, Math.min(0.6, STEP[a])); p[a] += d; big = Math.max(big, Math.abs(d)); }
      if (big < 2e-5) break;
    }
  }
}
const LAST = new Float64Array(4), JAC = new Float64Array(12), SYS = new Float64Array(20), STEP = new Float64Array(4);
/** How strongly each of the four is drawn to 0. */
const FIRST = [0.02, 0.0005, 0.002, 0.004], STILL = [0.012, 0, 0.001, 0.003];

function* bake(J: Index, raw: Int16Array, d: Dims): Generator<void, ClipSet> {
  const N = J.bones.length, id = (n: string) => J.bones.indexOf(n);
  const rootQ = q4(J.rootRest), restQ: THREE.Quaternion[] = [], restP: THREE.Vector3[] = [], off = J.offsets.map((o) => new THREE.Vector3(...(o as [number, number, number])));
  // the skeleton at rest, in space
  for (let b = 0; b < N; b++) {
    const p = J.parents[b], pq = p < 0 ? rootQ : restQ[p];
    restQ[b] = pq.clone().multiply(q4(J.rest[b]));
    restP[b] = (p < 0 ? new THREE.Vector3(...(J.pelvisRest as [number, number, number])) : off[b].clone()).applyQuaternion(pq); if (p >= 0) restP[b].add(restP[p]);
  }
  const back = restQ.map((q) => q.clone().invert());
  const down = new THREE.Vector3(0, -1, 0);
  /** From the way a limb points at rest to straight down, undone. */
  const hang = (a: string, b: string) => new THREE.Quaternion().setFromUnitVectors(restP[id(b)].clone().sub(restP[id(a)]).normalize(), down).invert();
  const B = {
    pel: id('pelvis'), s1: id('spine_01'), s3: id('spine_03'), hd: id('Head'),
    side: (['l', 'r'] as const).map((k) => ({ cl: id(`clavicle_${k}`), ua: id(`upperarm_${k}`), la: id(`lowerarm_${k}`), ha: id(`hand_${k}`), th: id(`thigh_${k}`), ca: id(`calf_${k}`), fo: id(`foot_${k}`), ba: id(`ball_${k}`), arm: hang(`upperarm_${k}`, `lowerarm_${k}`), thigh: hang(`thigh_${k}`, `calf_${k}`), shin: hang(`calf_${k}`, `foot_${k}`) })),
  };
  const L = restP[id('thigh_l')].distanceTo(restP[id('calf_l')]) + restP[id('calf_l')].distanceTo(restP[id('foot_l')]), scale = (d.L1 + d.L2) / L;
  const soleY = restP[id('foot_l')].y, standY = L + soleY;
  const q: THREE.Quaternion[] = Array.from({ length: N }, () => new THREE.Quaternion()), pos = Array.from({ length: N }, () => new THREE.Vector3());
  /** Each bone's turn away from rest, in space. */
  const D = Array.from({ length: N }, () => new THREE.Quaternion());
  const a = new THREE.Quaternion(), b = new THREE.Quaternion(), c = new THREE.Quaternion(), inv = new THREE.Quaternion(), v = new THREE.Vector3(), ankle = new THREE.Vector3();
  const set = new Map<string, Clip>(), pose = new Float32Array(POSE_N);
  for (const clip of J.clips) {
    const data = new Float32Array(clip.frames * POSE_N);
    const hips: [number, number, number] = [0, 0, 0], head: [number, number, number] = [0, 0, 0], wrists: [number, number, number][] = [[0, 0, 0], [0, 0, 0]], arms = [new Shoulder(), new Shoulder()];
    let waist = 0;
    for (let f = 0; f < clip.frames; f++) {
      let o = (clip.start + f) * J.stride;
      const px = raw[o++] / 8192, py = raw[o++] / 8192, pz = raw[o++] / 8192;
      for (let i = 0; i < N; i++, o += 4) {
        const p = J.parents[i], pq = p < 0 ? rootQ : q[p];
        q[i].set(raw[o], raw[o + 1], raw[o + 2], raw[o + 3]).normalize().premultiply(pq);
        if (p < 0) pos[i].set(px, py, pz).applyQuaternion(rootQ); else pos[i].copy(off[i]).applyQuaternion(pq).add(pos[p]);
        D[i].copy(q[i]).multiply(back[i]);
      }
      pose.fill(0);
      // ---- hips, trunk, head
      const H = D[B.pel];
      // Upright, the hips' turn is a heading, a lean and a tilt. Lying or upside down a heading means nothing (the
      // three would race round each other), so there the turn about the spine goes to the waist instead.
      v.set(0, 1, 0).applyQuaternion(H);
      const lying = smooth((Math.acos(Math.max(-1, Math.min(1, v.y))) - 0.75) / 0.5);
      let yaw = 0;
      if (lying < 1) { _e.setFromQuaternion(H, 'YXZ'); hips[0] = nearTo(_e.y, hips[0]); yaw = hips[0] * (1 - lying); }
      v.applyQuaternion(a.setFromAxisAngle(AXIS.y, -yaw));
      hips[1] = nearTo(Math.atan2(v.z, v.y), hips[1]); hips[2] = -Math.asin(Math.max(-1, Math.min(1, v.x)));
      pose[P.yaw] = yaw; pose[P.tumble] = hips[1]; pose[P.roll] = hips[2];
      hipsTurn(pose, a); a.invert().multiply(H); waist = nearTo(2 * Math.atan2(a.y, a.w), waist); pose[P.pelY] = lying > 0 ? waist : 0;
      if (lying <= 0) waist = 0;
      v.copy(pos[B.side[0].th]).add(pos[B.side[1].th]).multiplyScalar(0.5);
      pose[P.px] = v.z * scale; pose[P.py] = (v.y - standY) * scale;
      _e.setFromQuaternion(a.copy(H).invert().multiply(D[B.s1]), 'XYZ'); pose[P.spX] = _e.x; pose[P.spY] = _e.y; pose[P.spZ] = _e.z;
      _e.setFromQuaternion(a.copy(D[B.s1]).invert().multiply(D[B.s3]), 'XYZ'); pose[P.chX] = _e.x; pose[P.chY] = _e.y; pose[P.chZ] = _e.z;
      inv.copy(D[B.s3]).invert();
      _e.setFromQuaternion(a.copy(inv).multiply(D[B.hd]), 'XYZ'); head[0] = nearTo(_e.x, head[0]); head[1] = nearTo(_e.y, head[1]); head[2] = nearTo(_e.z, head[2]);
      pose[P.hdX] = head[0]; pose[P.hdY] = head[1]; pose[P.hdZ] = head[2];
      for (let i = 0; i < 2; i++) {
        const S = B.side[i], s = i ? -1 : 1;
        // ---- collar bone: only where its outer end goes
        a.copy(inv).multiply(D[S.cl]); v.set(s, 0, 0).applyQuaternion(a);
        pose[i ? P.cRy : P.cLy] = Math.atan2(v.z, s * v.x); pose[i ? P.cRz : P.cLz] = Math.asin(Math.max(-1, Math.min(1, v.y)));
        // ---- arm: the upper arm is turned so that the elbow is a plain hinge
        a.copy(inv).multiply(D[S.ua]).multiply(S.arm);
        b.copy(inv).multiply(D[S.la]).multiply(S.arm);
        v.copy(down).applyQuaternion(b).applyQuaternion(c.copy(a).invert());
        const bend = Math.acos(Math.max(-1, Math.min(1, -v.y))), off2 = Math.atan2(v.x, v.z);
        const sure = Math.min(1, Math.max(0, (Math.sin(bend) - 0.06) / 0.2));
        a.multiply(c.setFromAxisAngle(AXIS.y, off2 * sure));
        // a right arm is solved as the left one in the mirror
        if (i) a.set(a.x, -a.y, -a.z, a.w);
        arms[i].solve(a, f === 0);
        const w = arms[i].p;
        pose[i ? P.aRx : P.aLx] = -w[1]; pose[i ? P.aRy : P.aLy] = w[0]; pose[i ? P.aRz : P.aLz] = w[2]; pose[i ? P.uR : P.uL] = w[3]; pose[i ? P.eR : P.eL] = bend;
        // ---- wrist: whatever is left between the forearm the hinge gives and the hand
        _qa.setFromEuler(_e.set(w[1], w[0], w[2], 'YXZ')).multiply(_qb.setFromAxisAngle(AXIS.y, w[3])).multiply(_qb.setFromAxisAngle(AXIS.x, -bend)).invert();
        b.copy(inv).multiply(D[S.ha]).multiply(S.arm); if (i) b.set(b.x, -b.y, -b.z, b.w);
        yxz(_qa.multiply(b), wrists[i]);
        pose[i ? P.wR : P.wL] = -wrists[i][1]; pose[i ? P.aRt : P.aLt] = -wrists[i][0]; pose[i ? P.aRb : P.aLb] = wrists[i][2];
        // ---- leg: first as it is (that sets the plane of the knee), then to the scaled place of the ankle
        hipsTurn(pose, inv2).invert();
        a.copy(inv2).multiply(D[S.th]).multiply(S.thigh); _e.setFromQuaternion(a, 'XYZ');
        b.copy(inv2).multiply(D[S.ca]).multiply(S.shin);
        pose[i ? P.tRx : P.tLx] = -_e.x; pose[i ? P.tRy : P.tLy] = s * _e.y; pose[i ? P.tRz : P.tLz] = s * _e.z;
        ankle.copy(pos[S.fo]).sub(pos[S.th]).multiplyScalar(scale);
        ankle.add(_v.set(s * d.hipW, 0, 0).applyQuaternion(H)); ankle.y += d.hipY + pose[P.py]; ankle.z += pose[P.px];
        legReach(pose, i as 0 | 1, d, ankle, D[S.fo]);
        _e.setFromQuaternion(a.copy(D[S.fo]).invert().multiply(D[S.ba]), 'XYZ'); pose[i ? P.bR : P.bL] = -_e.x;
      }
      data.set(pose, f * POSE_N);
    }
    set.set(clip.name, { name: clip.name, frames: clip.frames, loop: clip.loop, data });
    yield;
  }
  return set;
}
const inv2 = new THREE.Quaternion();
