/**
 * Hands. Every shape a hand can take, worked out once for each body on its
 * own finger bones, and the blending between them.
 *
 * A shape is not one "curl" number. Each finger has its three joints and its
 * spread; the thumb, which moves quite differently, is aimed: a shape says
 * where its two outer joints and its tip should be (against the knuckle of the
 * middle finger), and the bones are turned to point there. That is what lets
 * it lie across the outside of a fist, along the side of a flat hand, or round
 * a shaft beside the index finger. A grip is found by closing every joint
 * until the finger touches a rod of the weapon's real thickness.
 *
 * Everything is measured on the left hand in the T-pose: +X along the fingers,
 * palm down (-Y), thumb and index towards +Z. The right hand is its mirror.
 */
import * as THREE from 'three';

export const enum Hand {
  /** At rest: fingers a little curled, each more than the one before, thumb beside the index. */
  Relaxed,
  /** Closed hard, thumb across the outside: what hits. */
  Fist,
  /** A boxer's fist between blows: closed, but not clenched. */
  Ready,
  /** Open guard hand: fingers together and slightly curved. */
  Guard,
  /** Edge of the hand: everything straight, thumb tucked along the side. */
  Blade,
  /** Reaching or bracing: fingers wide. */
  Spread,
  /** Index out, the rest folded under the thumb. */
  Point,
  /** Closed round the weapon. */
  Grip,
  /** Round the weapon, but loose enough for it to run through. */
  Slide,
  /** Under or round something big, held in both hands. */
  Carry,
  /** Half closed and hard: taking hold of somebody. */
  Claw,
  /** Flat on the floor, taking weight. */
  Brace,
}
const N = 12;

type Finger = [mcp: number, pip: number, dip: number, spread: number];
type Aim = [number, number, number];
/** Index, middle, ring, little finger in degrees; the thumb's second joint, third joint and tip in millimetres from the middle knuckle; and how far it is rolled over. */
interface Shape { f: [Finger, Finger, Finger, Finger]; t: [Aim, Aim, Aim]; roll: number; closed: number }

const SHAPES: Record<Exclude<Hand, Hand.Grip | Hand.Slide>, Shape> = {
  [Hand.Relaxed]: { f: [[20, 28, 14, 3], [29, 36, 18, 0], [36, 42, 22, -2], [40, 44, 24, -5]], t: [[-48, -36, 42], [-19, -48, 47], [9, -57, 42]], roll: 0.1, closed: 0.3 },
  [Hand.Fist]: { f: [[80, 118, 88, -5], [84, 116, 86, 0], [88, 112, 82, 4], [92, 106, 76, 9]], t: [[-54, -34, 28], [-29, -47, 12], [-15, -46, -20]], roll: 0.9, closed: 1 },
  [Hand.Ready]: { f: [[64, 108, 74, -3], [70, 108, 74, 0], [75, 106, 72, 3], [79, 102, 68, 7]], t: [[-54, -35, 30], [-26, -49, 20], [-6, -52, -8]], roll: 0.7, closed: 0.8 },
  [Hand.Guard]: { f: [[12, 16, 8, -4], [15, 18, 9, -1], [17, 20, 10, 2], [18, 22, 12, 6]], t: [[-49, -33, 42], [-17, -36, 49], [14, -36, 46]], roll: 0, closed: 0.1 },
  [Hand.Blade]: { f: [[2, 5, 3, -4], [3, 5, 3, -1], [3, 5, 3, 2], [4, 6, 4, 6]], t: [[-52, -33, 38], [-20, -37, 40], [10, -37, 34]], roll: 0.1, closed: 0 },
  [Hand.Spread]: { f: [[-2, 10, 6, 12], [0, 10, 6, 2], [1, 11, 7, -8], [2, 13, 8, -19]], t: [[-54, -28, 50], [-32, -36, 76], [-12, -40, 102]], roll: -0.15, closed: 0 },
  [Hand.Point]: { f: [[3, 6, 4, 0], [80, 114, 82, 0], [86, 110, 80, 3], [90, 104, 74, 7]], t: [[-54, -34, 28], [-29, -47, 13], [-12, -48, -16]], roll: 0.9, closed: 0.9 },
  [Hand.Carry]: { f: [[18, 24, 14, 7], [22, 26, 15, 1], [25, 28, 16, -4], [28, 30, 17, -11]], t: [[-54, -33, 48], [-36, -50, 72], [-18, -68, 92]], roll: 0, closed: 0.2 },
  [Hand.Claw]: { f: [[30, 50, 32, 6], [35, 52, 33, 1], [38, 54, 34, -4], [40, 54, 34, -10]], t: [[-52, -42, 38], [-32, -68, 44], [-10, -90, 40]], roll: 0.3, closed: 0.4 },
  [Hand.Brace]: { f: [[-16, 20, 10, 11], [-15, 20, 10, 2], [-14, 21, 10, -7], [-12, 22, 11, -17]], t: [[-54, -26, 48], [-32, -31, 74], [-8, -30, 96]], roll: -0.2, closed: 0 },
};
const CLOSED = (() => { const c = new Float32Array(N); for (const k in SHAPES) c[+k] = SHAPES[+k as keyof typeof SHAPES].closed; c[Hand.Grip] = 0.9; c[Hand.Slide] = 0.6; return c; })();

const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'] as const;
const DEG = Math.PI / 180;

/** The rotations of the 15 joints for every shape, for one body and one thickness of weapon. */
interface Library { l: Float32Array[]; r: Float32Array[]; /** Middle of the gripped rod in the left hand, from the wrist, in the T-pose. */ grip: THREE.Vector3 }
const libraries = new Map<string, Library>();

function build(rest: Map<string, THREE.Matrix4>, radius: number): Library {
  const at = (n: string) => new THREE.Vector3().setFromMatrixPosition(rest.get(n)!);
  const wrist = at('hand_l');
  // rest positions of a finger's joints from the wrist, and its bones as offsets
  const chain = FINGERS.map((f) => [1, 2, 3, 4].map((j) => (j < 4 ? at(`${f}_0${j}_l`) : at(`${f}_04_leaf_l`)).sub(wrist)));
  const M = chain[1][0], small = M.x < 0.1, flesh = small ? 0.0075 : 0.0088;
  const grip = new THREE.Vector3(M.x - 0.013, M.y - 0.017 - radius, M.z);
  const down = new THREE.Vector3(0, 0, -1), up = new THREE.Vector3(0, 1, 0);

  /** Turn of each joint against the one before it, in T-pose axes. */
  const fingers = (f: Finger[]): THREE.Quaternion[] => f.flatMap(([a, b, c, s]) => [
    new THREE.Quaternion().setFromAxisAngle(up, -s * DEG).multiply(new THREE.Quaternion().setFromAxisAngle(down, a * DEG)),
    new THREE.Quaternion().setFromAxisAngle(down, b * DEG), new THREE.Quaternion().setFromAxisAngle(down, c * DEG),
  ]);
  const thumb = (aims: THREE.Vector3[], roll: number): THREE.Quaternion[] => {
    const c = chain[4], p = c[0].clone(), out: THREE.Quaternion[] = [], before = new THREE.Quaternion();
    for (let j = 0; j < 3; j++) {
      const bone = c[j + 1].clone().sub(c[j]), d = aims[j].clone().sub(p).normalize();
      const turn = new THREE.Quaternion().setFromAxisAngle(d, roll * (0.5 + j * 0.25)).multiply(new THREE.Quaternion().setFromUnitVectors(bone.clone().normalize(), d));
      out.push(before.clone().invert().multiply(turn));
      before.copy(turn);
      p.addScaledVector(d, bone.length());
    }
    return out;
  };
  /** Close each joint until the bone beyond it lies on the rod (`slack` metres off it). */
  const wrap = (slack: number): Finger[] => [0, 1, 2, 3].map((k) => {
    const c = chain[k], max = [92, 112, 78], ang: number[] = [];
    let x = c[0].x, y = c[0].y, a = 0;
    for (let j = 0; j < 3; j++) {
      const L = c[j + 1].distanceTo(c[j]), want = radius + flesh * (1 - j * 0.08) + slack;
      let q = 0;
      for (; q < max[j]; q++) {
        const t = a + q * DEG, dx = Math.cos(t), dy = -Math.sin(t);
        const u = Math.min(L, Math.max(L * 0.25, (grip.x - x) * dx + (grip.y - y) * dy));
        if (Math.hypot(x + dx * u - grip.x, y + dy * u - grip.y) <= want) break;
      }
      a += q * DEG; ang.push(q);
      x += Math.cos(a) * L; y -= Math.sin(a) * L;
    }
    return [ang[0], ang[1], ang[2], [-1, 0, 1, 3][k]];
  });
  const round = (deg: number, off: number, z: number) => new THREE.Vector3(grip.x + Math.cos(deg * DEG) * off, grip.y + Math.sin(deg * DEG) * off, M.z + z);
  const rod = (slack: number) => {
    const D = radius + flesh * 1.25 + slack;
    return [...fingers(wrap(slack)), ...thumb([new THREE.Vector3(M.x - 0.052, M.y - 0.046, M.z + 0.036), round(-122, D, 0.044), round(-36, D + 0.002, 0.043)], 0.45)];
  };

  const rests = FINGERS.flatMap((f) => [1, 2, 3].map((j) => `${f}_0${j}_`));
  const Q = (n: string) => { const q = new THREE.Quaternion(); rest.get(n)!.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q; };
  const k = small ? 0.94 : 1;
  const l: Float32Array[] = [], r: Float32Array[] = [];
  for (let s = 0; s < N; s++) {
    const def = (SHAPES as Record<number, Shape>)[s];
    const turns = def ? [...fingers(def.f), ...thumb(def.t.map(([x, y, z]) => new THREE.Vector3(M.x + x * k / 1000, M.y + y * k / 1000, M.z + z * k / 1000)), def.roll)] : rod(s === Hand.Grip ? 0 : 0.007);
    for (const [side, into] of [['l', l], ['r', r]] as const) {
      const out = new Float32Array(60);
      turns.forEach((t, j) => {
        const R = Q(rests[j] + side), m = side === 'l' ? t.clone() : new THREE.Quaternion(t.x, -t.y, -t.z, t.w);
        // from T-pose axes into the bone's own
        R.clone().invert().multiply(m).multiply(R).normalize().toArray(out, j * 4);
      });
      into.push(out);
    }
  }
  return { l, r, grip };
}

/**
 * One hand as it moves. Every finger has its own blend of shapes (`w`, five
 * rows of N) on its own spring, and sets off at its own moment (`due`); `lag`
 * is how far each finger is thrown by what the arm does.
 */
interface State {
  bones: (THREE.Bone | undefined)[]; q0: THREE.Quaternion[]; lib: Float32Array[];
  w: Float32Array; v: Float32Array; goal: Uint8Array; due: Float32Array; to: Hand;
  lag: Float32Array; lagV: Float32Array;
}
/** When each finger sets off, in turn: closing starts from the little finger with the thumb last, opening from the thumb and index. */
const CLOSING = [3, 2, 1, 0, 4.2], OPENING = [0.7, 1.4, 2.1, 2.8, 0];
/** How freely the fingers of a shape swing with the arm. */
const LOOSE = (() => { const l = new Float32Array(N).fill(1); l[Hand.Fist] = 0.12; l[Hand.Ready] = 0.4; l[Hand.Grip] = 0.08; l[Hand.Slide] = 0.25; l[Hand.Point] = 0.4; l[Hand.Carry] = 0.3; l[Hand.Claw] = 0.6; l[Hand.Brace] = 0.4; return l; })();

const _q = new THREE.Quaternion();
const smooth = (u: number) => u * u * (3 - 2 * u);
/** A repeatable random number for the n-th time something happens. */
export const chance = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

export class Hands {
  /** Middle of the gripped rod in the left hand, from the wrist, in the T-pose. */
  readonly grip: THREE.Vector3;
  private readonly s: [State, State];
  private fresh = true;

  /** `seed` keeps two heroes' fingers from moving together. */
  constructor(kind: string, bones: Map<string, THREE.Bone>, rest: Map<string, THREE.Matrix4>, radius: number, private readonly seed: number) {
    const key = `${kind}|${radius}`;
    let lib = libraries.get(key);
    if (!lib) { lib = build(rest, radius); libraries.set(key, lib); }
    this.grip = lib.grip;
    const side = (k: 'l' | 'r'): State => {
      const list = FINGERS.flatMap((f) => [1, 2, 3].map((j) => bones.get(`${f}_0${j}_${k}`)));
      return { bones: list, q0: list.map((b) => (b ? b.quaternion.clone() : new THREE.Quaternion())), lib: lib![k], w: new Float32Array(N * 5), v: new Float32Array(N * 5), goal: new Uint8Array(5), due: new Float32Array(5), to: Hand.Relaxed, lag: new Float32Array(5), lagV: new Float32Array(5) };
    };
    this.s = [side('l'), side('r')];
  }

  /** Take the next shapes at once instead of blending to them. */
  snap() { this.fresh = true; }

  /** The arm has been jerked: throw the fingers (+ = they curl, as when a forward swing stops). */
  jolt(i: 0 | 1, v: number) { const h = this.s[i]; for (let f = 0; f < 5; f++) h.lagV[f] = Math.max(-9, Math.min(9, h.lagV[f] + v * (f === 4 ? 0.5 : 1 - f * 0.06))); }

  /**
   * Move both hands towards the shapes asked for. `rate` (1/s) is how fast;
   * `life` (0…1) how much the fingers stir on their own; `flexL`, `flexR`
   * open (-1) or clench (+1) a hand on top of its shape.
   */
  step(dt: number, l: Hand, r: Hand, rate: number, time: number, life: number, flexL: number, flexR: number) {
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, k = Math.min(110, rate * 1.7);
    for (let i = 0; i < 2; i++) {
      const s = this.s[i], to = i ? r : l;
      if (this.fresh) {
        s.w.fill(0); s.v.fill(0); s.due.fill(0); s.lag.fill(0); s.lagV.fill(0); s.goal.fill(to); s.to = to;
        for (let f = 0; f < 5; f++) s.w[f * N + to] = 1;
      } else if (to !== s.to) {
        let shut = 0;
        for (let q = 0; q < N; q++) shut += s.w[N + q] * CLOSED[q];
        const order = CLOSED[to] > shut ? CLOSING : OPENING;
        for (let f = 0; f < 5; f++) s.due[f] = (order[f] * 0.24) / rate;
        s.to = to;
      }
      let loose = 0;
      for (let q = 0; q < N; q++) loose += s.w[N + q] * LOOSE[q];
      for (let f = 0; f < 5; f++) {
        s.due[f] -= dt;
        if (s.due[f] <= 0) s.goal[f] = s.to;
        const own = 25 - f * 1.6; // outer fingers are lazier
        for (let m = 0; m < n; m++) {
          // a little under-damped: a hand that opens or shuts fast goes slightly past, and settles
          for (let q = 0; q < N; q++) { const o = f * N + q; s.v[o] += (k * k * ((q === s.goal[f] ? 1 : 0) - s.w[o]) - 1.42 * k * s.v[o]) * h; s.w[o] += s.v[o] * h; }
          s.lagV[f] += (-own * own * s.lag[f] - 0.62 * own * s.lagV[f]) * h; s.lag[f] += s.lagV[f] * h;
        }
      }
      this.write(s, time + i * 3.1 + this.seed, life, i ? flexR : flexL, loose);
    }
    this.fresh = false;
  }

  private write(h: State, time: number, life: number, flex: number, loose: number) {
    for (let f = 0; f < 5; f++) {
      const W = h.w, row = f * N;
      // A slow ripple through the fingers, and now and then one of them taps or stretches.
      const slot = Math.floor(time / 1.7 + f * 0.37), u = time / 1.7 + f * 0.37 - slot, c = chance(slot * 7 + f + this.seed * 13);
      const tap = c > 0.72 && u < 0.3 ? Math.sin((u / 0.3) * Math.PI) * (c > 0.86 ? 0.3 : -0.26) : 0;
      let k = life * (0.09 * Math.sin(time * 1.15 - f * 0.6) + (f === 4 ? tap * 0.4 : tap)) + flex * (f === 4 ? 0.7 : 1) + h.lag[f] * loose;
      k = k < -1 ? -1 : k > 1 ? 1 : k;
      const extra = h.lib[k > 0 ? Hand.Fist : Hand.Spread], e = smooth(Math.abs(k)) * 0.5 + Math.abs(k) * 0.5;
      for (let j = f * 3; j < f * 3 + 3; j++) {
        const bone = h.bones[j];
        if (!bone) continue;
        let x = 0, y = 0, z = 0, q = 0;
        const o = j * 4;
        for (let s = 0; s < N; s++) {
          let v = W[row + s];
          if (v < 0.004 && v > -0.004) continue;
          const L = h.lib[s];
          if (x * L[o] + y * L[o + 1] + z * L[o + 2] + q * L[o + 3] < 0) v = -v;
          x += L[o] * v; y += L[o + 1] * v; z += L[o + 2] * v; q += L[o + 3] * v;
        }
        if (e > 0.002) {
          const n = 1 / (Math.sqrt(x * x + y * y + z * z + q * q) || 1), d = x * extra[o] + y * extra[o + 1] + z * extra[o + 2] + q * extra[o + 3] < 0 ? -e : e;
          x = x * n * (1 - e) + extra[o] * d; y = y * n * (1 - e) + extra[o + 1] * d; z = z * n * (1 - e) + extra[o + 2] * d; q = q * n * (1 - e) + extra[o + 3] * d;
        }
        bone.quaternion.copy(h.q0[j]).multiply(_q.set(x, y, z, q).normalize());
      }
    }
  }
}
