/**
 * What a round does to a body and its costume. Cosmetic only, and part of the
 * blood switch: with blood off nothing is ever written here.
 *
 * Every fighter has one `Damage`: a dozen wounds, each at a place of the REST
 * pose (so it stays on the same bit of body or costume however they move), with
 * how much of a cut, a blunt blow, a burn and how much blood it holds. What a
 * wound looks like is up to the surface it lies on: the same blow is a bruise
 * on skin, a hole in cloth, a dent with cracks in plate, broken glaze on Kiln.
 *
 * The shaders of the body (suit.ts) and the costume (costumeMaterial.ts) both
 * take `DAMAGE_DECL`, one hook at the end of their colour, and `damageFinish`.
 * A fighter nobody has touched costs one comparison per pixel.
 */
import * as THREE from 'three';
import type { Marks } from './suit';

/** Blows, and after them the two marks everybody gets as their health goes: the face, and across the chest. */
const HITS = 12, N = HITS + 2;
/** A blow this near to a wound (m) makes that one worse and does not open another. */
const NEAR = 0.085;
/** Seconds until blood on them has dried, and to heal at full health (practice). */
const DRY = 14, HEAL = 1.5;

export interface Blow { /** With an edge or a point. */ cut: boolean; heavy: boolean; /** Fire, light, lightning. */ burn?: boolean; /** 1 = usual; the last blow of a match more. */ k?: number }
export interface SurfaceHit { skin: THREE.SkinnedMesh; index: number }
interface Entry { tick: number; p: THREE.Vector3; n: THREE.Vector3; b: Blow; seed: number }
interface Wound { on: boolean; p: THREE.Vector3; r: number; t: THREE.Vector3; b: THREE.Vector3; flow: number; cut: number; blunt: number; burn: number; blood: number; /** What `blood` soaks up to. */ soak: number; wet: number }

const newWound = (): Wound => ({ on: false, p: new THREE.Vector3(), r: 0.1, t: new THREE.Vector3(1, 0, 0), b: new THREE.Vector3(0, 1, 0), flow: 0, cut: 0, blunt: 0, burn: 0, blood: 0, soak: 0, wet: 0 });
const vec4s = () => Array.from({ length: N }, () => new THREE.Vector4());
/** For what is carried: a weapon has a space of its own, no wound is ever at home there. */
const NONE: Record<string, THREE.IUniform> = { uDmgP: { value: vec4s() }, uDmgK: { value: vec4s() }, uDmgT: { value: vec4s() }, uDmgB: { value: vec4s() }, uDmgN: { value: vec4s() }, uDmgC: { value: vec4s() }, uDmgD: { value: vec4s() }, uDmgS: { value: vec4s() }, uDmgW: { value: new THREE.Vector4() }, uDmgU: { value: new THREE.Vector4() } };
export const damageUniforms = (d?: Damage) => d?.uniforms ?? NONE;

/** Fighters who wear armour or a sealed suit all over: a hole in it shows padding, not skin. */
const SEALED: readonly string[] = ['ramjack', 'raze', 'tessel', 'highwire'];
const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Vector3(), _b = new THREE.Vector3();
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hash = (n: number) => { const s = Math.sin(n * 91.7 + 3.1) * 43758.5453; return s - Math.floor(s); };

export class Damage {
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly wounds: Wound[] = Array.from({ length: HITS }, newWound);
  private readonly late: Wound[] = [newWound(), newWound()];
  /** Every blow of the round, so that a replay can begin with what they looked like at that moment. */
  private log: Entry[] = [];
  private wear = 0; private whole = 0; private time = 0;
  private readonly bleeds: number;
  /** Just cut to another moment: how worn they look comes at once. */
  private cut = false;

  /** Fighter landmarks in the rest pose, in metres. */
  constructor(who: string, skin: THREE.Color, private readonly arm: Pick<Marks, 'shoulderX' | 'elbowX' | 'wristX' | 'chestY' | 'chinY' | 'eyeY' | 'faceZ' | 'emblemY' | 'chestFrontZ'>) {
    const [f, c] = this.late, side = hash(who.length + who.charCodeAt(0)) < 0.5 ? -1 : 1;
    f.p.set(0.032 * side, arm.eyeY + 0.012, arm.faceZ - 0.012); f.r = 0.044; f.t.set(0.9, 0.44 * side, 0).normalize(); f.b.set(-0.44 * side, 0.9, 0).normalize();
    c.p.set(-0.05 * side, arm.emblemY - 0.05, arm.chestFrontZ - 0.01); c.r = 0.115; c.t.set(0.86, -0.5 * side, 0).normalize(); c.b.set(0.5 * side, 0.86, 0).normalize();
    this.bleeds = who === 'kiln' ? 0.3 : 1; // (fired clay hardly does)
    const sealed = SEALED.includes(who), under = sealed ? new THREE.Color(0.035, 0.035, 0.04) : who === 'kiln' ? new THREE.Color(0.5, 0.43, 0.36) : skin.clone().multiplyScalar(0.8);
    this.uniforms = { uDmgP: { value: vec4s() }, uDmgK: { value: vec4s() }, uDmgT: { value: vec4s() }, uDmgB: { value: vec4s() }, uDmgN: { value: vec4s() }, uDmgC: { value: vec4s() }, uDmgD: { value: vec4s() }, uDmgS: { value: vec4s() }, uDmgW: { value: new THREE.Vector4() }, uDmgU: { value: new THREE.Vector4(under.r, under.g, under.b, sealed ? 1 : 0) } };
  }

  /** Unhurt: a new round. */
  clear() { this.log.length = 0; this.wipe(); }
  private wipe() { for (const w of this.wounds) w.on = false; this.wear = 0; this.whole = 0; this.write(); }

  /** As they were at `tick`: into a replay and back. Blood that was there by then has soaked in. */
  rewind(tick: number) {
    this.wipe();
    for (const e of this.log) if (e.tick <= tick) { this.put(e); }
    for (const w of this.wounds) { w.blood = w.soak; w.wet *= 0.5; }
    this.cut = true;
    this.write();
  }

  /**
   * A blow at a world point, on the body as it is drawn now: it goes to the piece of body or costume nearest to it.
   * `keep`: false while a replay runs (those blows are known already).
   */
  hit(meshes: readonly THREE.Mesh[], at: THREE.Vector3, blow: Blow, tick: number, keep = true) {
    let best = Infinity, skin: THREE.SkinnedMesh | undefined, index = 0;
    for (const m of meshes) {
      if (!(m instanceof THREE.SkinnedMesh) || !m.visible || (m.name !== 'Costume' && m.name !== 'Body')) continue;
      // (the same places `FighterModel.touch` looks at: a point that came from there is found again exactly)
      const g = m.geometry, count = g.index?.count ?? g.attributes.position.count, stride = Math.max(1, Math.floor(count / 420));
      const rest = g.getAttribute('restPos') ?? g.attributes.position;
      for (let i = 0; i < count; i += stride) {
        const j = g.index ? g.index.getX(i) : i, d = m.getVertexPosition(j, _q).applyMatrix4(m.matrixWorld).distanceToSquared(at);
        if (d < best) { best = d; skin = m; index = j; _p.fromBufferAttribute(rest, j); _n.fromBufferAttribute(g.attributes.normal, j); }
      }
    }
    if (!skin) return;
    if (_n.lengthSq() < 0.1) _n.set(0, 0, 1);
    const e: Entry = { tick, p: _p.clone(), n: _n.clone().normalize(), b: { ...blow }, seed: hash(tick + this.log.length * 0.37) };
    if (keep) this.log.push(e);
    this.put(e);
    return { skin, index };
  }

  /** Straight at a place of the rest pose (tests and pictures). */
  mark(p: THREE.Vector3, n: THREE.Vector3, blow: Blow, seed = 0.5) { this.put({ tick: 0, p, n: n.clone().normalize(), b: blow, seed }); }

  private put({ p, n, b, seed }: Entry) {
    const k = b.k ?? 1, heavy = b.heavy;
    let near: Wound | null = null, d = Infinity, weak = this.wounds[0], least = Infinity, w: Wound;
    for (const o of this.wounds) {
      const sum = o.on ? o.cut + o.blunt + o.burn + o.soak : -1;
      if (sum < least) { least = sum; weak = o; }
      // Close points can be on opposite sides of a wrist. Keep the first contact fixed.
      if (!o.on || _q.crossVectors(o.t, o.b).dot(n) <= 0.5) continue;
      const distance = o.p.distanceTo(p);
      if (distance < d) { d = distance; near = o; }
    }
    if (near && (d < NEAR || (least >= 0 && d < NEAR * 1.8))) {
      w = near;
      w.r += (heavy ? 0.012 : 0.006) * k;
    } else {
      w = weak; w.on = true; w.p.copy(p); w.cut = w.blunt = w.burn = w.blood = w.soak = 0;
      w.r = (heavy ? 0.095 : 0.068) * (b.cut ? 1.12 : 1) * (0.9 + 0.25 * seed) * Math.min(1.4, 0.6 + 0.4 * k);
      // A cut runs across and a little up or down; the frame is that of the surface.
      const a = (seed - 0.5) * 2.2;
      w.t.set(0, 1, 0).cross(n); if (w.t.lengthSq() < 0.01) w.t.set(1, 0, 0); w.t.normalize();
      _b.crossVectors(n, w.t);
      w.t.multiplyScalar(Math.cos(a)).addScaledVector(_b, Math.sin(a)); w.b.crossVectors(n, w.t);
      // Down, for somebody who stands with the guard up: the upper arm hangs outwards from where it was at rest, the forearm points back up.
      const ax = Math.abs(p.x), on = ax > this.arm.shoulderX + 0.03 && p.y > this.arm.chestY;
      w.flow = on ? Math.sign(p.x) * (ax < this.arm.elbowX ? 0.95 : -0.95) : 0;
    }
    // A chest-length slash would cross the entire face or wrap around a hand.
    const face = w.p.y > this.arm.chinY && Math.abs(w.p.x) < this.arm.shoulderX;
    const hand = Math.abs(w.p.x) > this.arm.wristX;
    w.r = Math.min(w.r, face ? 0.046 : hand ? 0.055 : 0.125);
    if (b.burn) w.burn = Math.min(1, w.burn + (heavy ? 0.85 : 0.6) * k);
    if (b.cut) w.cut = Math.min(1, w.cut + (heavy ? 0.9 : 0.6) * k);
    else {
      w.blunt = Math.min(1, w.blunt + (heavy ? 0.75 : 0.42) * (b.burn ? 0.5 : 1) * k);
      // A heavy blow with no edge to it still splits what it lands on.
      if (heavy && !b.burn) w.cut = Math.min(1, w.cut + 0.34 * k);
    }
    w.soak = Math.min(1, w.soak + (b.cut ? (heavy ? 0.85 : 0.6) : (heavy ? 0.52 : 0.3) * (b.burn ? 0.5 : 1)) * k);
    w.wet = 1;
  }

  /** Once a frame. `health`: 0…1 of what they started with. */
  update(dt: number, health: number) {
    this.time = (this.time + dt) % 600;
    const to = clamp01((0.92 - health) / 0.85);
    this.wear += (to - this.wear) * (this.cut ? 1 : 1 - Math.exp(-dt * 1.6)); this.cut = false;
    // Nobody at full health has a mark on them: in practice they mend with it.
    this.whole = health >= 0.999 ? this.whole + dt : 0;
    const heal = this.whole > 1 ? Math.exp(-dt * 4 / HEAL) : 1;
    for (const w of this.wounds) {
      if (!w.on) continue;
      w.blood += (w.soak - w.blood) * (1 - Math.exp(-dt * 1.1)); w.wet = Math.max(0, w.wet - dt / DRY);
      if (heal < 1) { w.cut *= heal; w.blunt *= heal; w.burn *= heal; w.soak *= heal; w.blood *= heal; if (w.cut + w.blunt + w.burn + w.soak < 0.03) w.on = false; }
    }
    if (heal < 1) this.log.length = 0;
    this.write();
  }

  private write() {
    const u = this.uniforms, P = u.uDmgP.value as THREE.Vector4[], K = u.uDmgK.value as THREE.Vector4[], T = u.uDmgT.value as THREE.Vector4[], B = u.uDmgB.value as THREE.Vector4[], W = u.uDmgN.value as THREE.Vector4[], C = u.uDmgC.value as THREE.Vector4[], D = u.uDmgD.value as THREE.Vector4[], S = u.uDmgS.value as THREE.Vector4[];
    // Everything opens up as they tire: the wound of the first exchange looks worse at the end of the round.
    let n = 0; const more = 1 + 0.35 * this.wear, wide = 1 + 0.12 * this.wear, [f, c] = this.late, s = clamp01((this.wear - 0.3) / 0.45), t = clamp01((this.wear - 0.5) / 0.4);
    f.on = s > 0; f.cut = 0.55 * s; f.blunt = 0.6 * s; f.blood = 0.62 * s; f.wet = 0.6; c.on = t > 0; c.cut = 0.62 * t; c.blunt = 0.35 * t; c.blood = 0.5 * t; c.wet = 0.6;
    for (const w of [...this.wounds, ...this.late]) {
      if (!w.on) continue;
      P[n].set(w.p.x, w.p.y, w.p.z, w.r * wide); K[n].set(Math.min(1, w.cut * more), Math.min(1, w.blunt * more), Math.min(1, w.burn * more), Math.min(1, w.blood * more) * this.bleeds); T[n].set(w.t.x, w.t.y, w.t.z, w.wet); B[n].set(w.b.x, w.b.y, w.b.z, 0);
      // (blood runs down the surface, or along the arm: see `put`)
      const id = n + Math.floor((w.p.x + 2) * 91), o = _n.crossVectors(w.t, w.b), g = _q.set(w.flow, Math.abs(w.flow) - 1, 0); g.addScaledVector(o, -g.dot(o)); g.y -= 1e-4; g.normalize(); _b.crossVectors(o, g);
      W[n].set(o.x, o.y, o.z, id); D[n].set(g.x, g.y, g.z, 0);
      const core = P[n].w * 1.5, end = Math.max(core, 0.23 * K[n].w), mid = (end - core) / 2, far = (end + core) / 2;
      C[n].set(w.p.x + g.x * mid, w.p.y + g.y * mid, w.p.z + g.z * mid, far * far); S[n].set(_b.x, _b.y, _b.z, 4 + (id % 2)); n++;
    }
    for (let i = n; i < N; i++) C[i].w = 0;
    (u.uDmgW.value as THREE.Vector4).set(this.wear, n, this.time, 0);
  }
}

// ---------------------------------------------------------------- the shader

/**
 * `dmgRead(p, px, na, nb, what)`: p = rest position, px = metres per pixel, na/nb = the wear picture, coarse and fine, as
 * the material has already read it; what: 0 skin, 1 cloth and leather, 2 what is hard. Leaves behind what the wounds do at this point, whatever it is made of.
 * No texture is read in here and no derivative taken, so the loop may leave early.
 */
export const DAMAGE_DECL = /* glsl */ `
uniform vec4 uDmgP[${N}], uDmgK[${N}], uDmgT[${N}], uDmgB[${N}];  // place + radius; cut, blunt, burn, blood; along the cut + wet; across it
uniform vec4 uDmgC[${N}];  // a ball round all that a wound does + its radius squared (0: no wound)
uniform vec4 uDmgN[${N}], uDmgD[${N}], uDmgS[${N}];  // out of the body + a number of its own; the way blood runs; across that + how many cracks
uniform vec4 uDmgW;  // wear, how many, seconds
uniform vec4 uDmgU;  // what is under the costume; 1 = padding, not skin
float dDeep = 0.0, dGash = 0.0, dRim = 0.0, dBruise = 0.0, dChar = 0.0, dBlood = 0.0, dWet = 0.0, dHole = 0.0, dFray = 0.0, dDent = 0.0, dCrack = 0.0, dEdge = 0.0, dHit = 0.0, dEmber = 0.0, dRough = 0.0, dMetal = 0.0, dShow = 0.0;
vec3 dAt = vec3(0.0);  // the strongest wound's own plane, and which it is
float dH1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec2 dH2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// Which wounds are anywhere near, as bits. Written out one by one: looking them up by number is what costs.
int dmgNear(vec3 p) { int m = 0; vec3 d;
${Array.from({ length: N }, (_, i) => `  d = p - uDmgC[${i}].xyz; if (dot(d, d) < uDmgC[${i}].w) m |= ${1 << i};`).join('\n')}
  return m; }
// Limit the projection in both directions so a cut cannot print through a wrist or onto a nearby limb.
float dmgSide(vec3 d, vec3 normal, float radius) {
  return 1.0 - smoothstep(0.018, min(0.055, 0.024 + 0.28 * radius), abs(dot(d, normal)));
}
// The same incision and narrow lip at both quality levels. Keep a dark centre at fight-camera distance.
void dmgCut(float along, float across, float radius, float strength, float side, float rag, float px) {
  float t = along / (radius * (0.52 + 0.48 * strength));
  if (abs(t) >= 1.0) return;
  float taper = 1.0 - t * t;
  float aa = clamp(px * 0.50, 0.0005, 0.005);
  float scale = min(1.0, radius * 11.0);
  float width = (0.0016 + 0.0056 * strength) * taper * (0.92 + 0.24 * t + 0.75 * rag) * scale;
  float dist = abs(across + (0.005 * t + 0.008 * rag) * taper);
  float fade = side * smoothstep(0.0, 0.20, taper) * smoothstep(0.0, 0.30, strength);
  float slit = 1.0 - smoothstep(width - aa, width + aa, dist);
  float lip = width + (0.002 + 0.003 * strength) * taper * scale;
  dGash = max(dGash, fade * slit);
  dDeep = max(dDeep, fade * (1.0 - smoothstep(0.0, width + aa * 0.6, dist)));
  dRim = max(dRim, fade * (1.0 - smoothstep(lip - aa, lip + aa, dist)));
}
#ifdef DMG_LOW
vec3 dmgSimple(vec3 color, bool hard) {
  vec3 c = mix(color, vec3(0.080, 0.005, 0.006), dBlood * 0.75);
  c = mix(c, hard ? vec3(0.38) : vec3(0.30, 0.016, 0.012), dRim * 0.85);
  return mix(c, vec3(0.024, 0.004, 0.005), dGash);
}
#endif
void dmgRead(vec3 p, float px, vec4 na, vec4 nb, int what) {
  float rag = nb.b - 0.5, slow = na.b - 0.5, top = 0.0, clean = 1.0, whole = 1.0, e1 = max(px, 0.0008);
  int near = dmgNear(p);
  for (int i = 0; i < ${N}; i++) {
    if ((near >> i) == 0) break;
    if (((near >> i) & 1) == 0) continue;
    vec4 P = uDmgP[i], K = uDmgK[i]; vec3 d = p - P.xyz; float R = P.w, q = dot(d, d);
    float side = dmgSide(d, uDmgN[i].xyz, R);
    if (side <= 0.0) continue;
    bool core = q < 2.25 * R * R;
    float al = dot(d, uDmgT[i].xyz), ac = dot(d, uDmgB[i].xyz);
    if (core && K.x > 0.01) dmgCut(al, ac, R, K.x, side, rag, px);
#ifdef DMG_LOW
    float stain = 1.0 - smoothstep(0.12, 0.80, length(vec2(al, ac * (1.0 + K.x))) / R + rag * 0.48);
    dBlood = max(dBlood, stain * K.w * side);
#else
    float v = dot(d, uDmgD[i].xyz), s = dot(d, uDmgS[i].xyz);
    bool runs = v > 0.0 && v < 0.23 * K.w && abs(s) < R * 0.55;
    if (!core && !runs) continue;
    float id = uDmgN[i].w, b = 0.0;
    if (runs) {
      float x = s * 46.0 + id * 1.7 + slow * 1.1, c = floor(x), h = dH1(c + id * 5.1);
      float m = v / ((0.035 + 0.19 * h * h) * K.w), w = (0.06 + 0.08 * h) * (1.0 - 0.45 * m) + 0.06 * smoothstep(0.86, 0.97, m), e = px * 32.0;
      if (h > 0.6 && m < 1.0) b = 0.65 * K.w * (1.0 - smoothstep(w - e * 0.4, w + e, abs(fract(x) - 0.5 + 0.2 * (h - 0.5)))) * (1.0 - smoothstep(0.94, 1.0, m)) * (1.0 - smoothstep(R * 0.32, R * 0.55, abs(s)));
    }
    if (core) {
      float r = length(vec2(al, ac)), rn = r / R, bell = max(0.0, 1.0 - rn * rn * 0.5); bell *= bell * side; bell *= bell;
      float stain = length(vec2(al, ac * (1.0 + K.x))) / R + rag * 0.48 + slow * 0.32;
      b = max(b, 0.74 * K.w * (1.0 - smoothstep(0.12, 0.32 + 0.48 * K.w, stain)));
      // Torn cloth follows the blade. A blunt hit only breaks through at the centre.
      if (what == 1) {
        float beat = max(K.y, K.z * 1.1), h = 9.0;
        if (K.x > 0.15) h = length(vec2(al, ac * 7.0)) / (R * (0.52 + 0.48 * K.x));
        if (beat > 0.45) h = min(h, rn / ((beat - 0.42) * 0.55));
        h += rag * 0.45 + slow * 0.18; float e = min(0.42, px * 3.0 / R);
        dHole = max(dHole, (1.0 - smoothstep(0.94 - e, 1.0 + e, h)) * side);
        dFray = max(dFray, (1.0 - smoothstep(1.0, 1.35, h)) * side);
      }
      // --- beaten: soft, uneven; burnt
      whole *= 1.0 - clamp(K.y * bell * (0.94 + 1.4 * slow), 0.0, 0.95);
      if (K.z > 0.01) dChar = max(dChar, K.z * side * smoothstep(1.25, 0.25, rn + rag * 0.8 + slow * 0.4));
      dHit = max(dHit, max(max(K.x, K.y), K.z) * side * smoothstep(1.35, 0.5, rn + rag * 0.9));
      // --- cracks: spokes that wander outwards and fork
      if (what == 2) {
        dDent += K.y * bell;
        float hard = min(1.0, 1.25 * max(K.y, 0.6 * K.x)), n = uDmgS[i].w, k = (atan(ac, al) * 0.15915494 + (rag * 0.24 + slow * 0.22) * min(1.0, rn * 1.6)) * n, c = floor(k), hs = dH1(mod(c, n) + id * 3.7), len = R * (0.24 + 1.6 * hs * hs) * hard + 1e-4;
        if (r < len) {
          float off = (fract(k) - 0.5 + (hs - 0.5) * 0.8) * 6.2831853 / n * r, w = 0.0052 * (1.0 - r / len) + 0.0005, in1 = smoothstep(len, len * 0.8, r) * side;
          float fork = r > len * 0.35 ? abs(off - (r - len * 0.35) * (hs > 0.5 ? 0.55 : -0.55)) : 9.0;
          dCrack = max(dCrack, in1 * smoothstep(w + e1, w - e1, min(abs(off), fork)));
          dEdge = max(dEdge, in1 * smoothstep(w * 3.0 + e1 * 2.0, w, abs(off - w * 1.5)));
        }
        if (hard * bell > top) { top = hard * bell; dAt = vec3(al, ac, id); }
      }
    }
    b *= side; dWet = max(dWet, b * uDmgT[i].w); clean *= 1.0 - b;
#endif
  }
#ifndef DMG_LOW
  dBlood = 1.0 - clean; dBruise = 1.0 - whole;
  // Keep spatter local to impacts. Projecting it across the whole body streaks at grazing angles.
  float w = uDmgW.x, thin = w > 0.3 ? dHit * smoothstep(0.46, 0.62, na.b + 0.10 * w) : 0.0;
  if (thin > 0.0) { vec2 g = vec2(p.x + p.z * 0.7, p.y + p.z * 0.3) * 34.0, h = dH2(floor(g)), o = fract(g) - 0.5 + (h - 0.5) * 0.45; o.x *= 1.0 + h.x; float rr = 0.30 * h.x * h.x + 0.05;
    dBlood = max(dBlood, step(1.0 - 0.38 * (w - 0.3) * thin, h.y) * smoothstep(rr + px * 34.0, rr - 0.03, length(o) + rag * 0.30) * 0.85); }
  dBlood = min(dBlood, 0.96);
#endif
}
// Blood is dark and thick where it is wet, brown and thin where it has dried; it darkens what it soaks into.
vec3 dmgBloody(vec3 c, float soak) { vec3 thick = mix(vec3(0.036, 0.007, 0.006), vec3(0.088, 0.003, 0.005), dWet), thin = c * mix(vec3(0.34, 0.10, 0.08), vec3(0.50, 0.06, 0.05), dWet) + vec3(0.012, 0.0, 0.0);
  return mix(c, mix(thin, thick, smoothstep(0.25, 0.95, dBlood)), smoothstep(0.0, 0.45, dBlood) * mix(0.9, 1.0, soak)); }
// Crazed glaze: x = distance to the nearest crack (in cells), y = a number for the flake one is on.
vec2 dmgCraze(vec2 p) { vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = dH2(i + g), r = g + 0.1 + 0.8 * o - f; float d = dot(r, r); if (d < a) { b = a; a = d; id = o.x; } else if (d < b) b = d; }
  return vec2(sqrt(b) - sqrt(a), id); }
`;

/** The hook in the body's shader, at the end of its colour. Skin, clay, and the suit that is painted on. */
export const DAMAGE_BODY = /* glsl */ `
if (uDmgW.x + uDmgW.y > 0.004) {
  dmgRead(P, pxm, wr, wf, suitM > 0.5 ? 1 : SUIT_CLAY == 1 ? 2 : 0);
#ifdef DMG_LOW
  diffuseColor.rgb = dmgSimple(diffuseColor.rgb, SUIT_CLAY == 1 || uDmgU.w > 0.5);
#else
  float dW = uDmgW.x, dirt = dW * smoothstep(0.72 - 0.38 * dW, 0.95 - 0.3 * dW, wr.b * 0.6 + wf.b * 0.5);
  vec3 sk = mix(diffuseColor.rgb, skinC, suitM); float m0 = suitM;  // (with the tattoos, if there are any)
  #if SUIT_CLAY == 1
  { // Fired clay does not bruise: the glaze crazes, lets go in flakes, and what burns inside shows through.
    float mask = smoothstep(0.03, 0.42, dHit), core = smoothstep(0.35, 0.8, dHit);
    vec2 cz = mask < 0.01 ? vec2(1.0) : dmgCraze(dAt.xy * 34.0 + dAt.z * 3.1 + (wf.rb - 0.5) * 0.4); float aa = pxm * 34.0, line = max(smoothstep(0.035 + 0.05 * core + aa * 0.6, 0.015, cz.x) * mask * smoothstep(0.75, 0.35, cz.y * (1.0 - mask)), dCrack);
    float gone = step(cz.y, 0.45 * core) * smoothstep(0.04, 0.09, cz.x);
    sk = mix(sk, sk * vec3(0.30, 0.235, 0.20) * (0.7 + 0.6 * wf.b), gone);
    sk = mix(sk, sk * 1.35 + 0.03, dEdge * (1.0 - gone) * 0.6);
    sk = mix(sk, vec3(0.03, 0.018, 0.014), line * 0.95);
    dEmber = line * smoothstep(0.15, 0.7, dHit) * (0.55 + 0.45 * sin(uDmgW.z * 2.1 + cz.y * 9.0)) + 0.012 * gone * core; dEmber *= 1.0 - m0 * (1.0 - dHole);
    suitH -= (0.0030 * gone + 0.0025 * line) * (1.0 - smoothstep(0.0012, 0.0032, pxm)); dRough = 0.35 * gone; dBlood *= 0.18; dGash = dRim = 0.0;
    sk = mix(sk, sk * vec3(0.52, 0.46, 0.42), dirt * 0.8 + dChar * 0.8);
  }
  #else
  {
    // Bruise: red at first, plum in the middle, and the skin rubbed raw where it took the most.
    sk *= mix(vec3(1.0), vec3(0.86, 0.46, 0.44), smoothstep(0.02, 0.4, dBruise)); sk *= mix(vec3(1.0), vec3(0.50, 0.42, 0.66), smoothstep(0.35, 0.95, dBruise));
    float raw = smoothstep(0.35, 0.8, dBruise) * smoothstep(0.50, 0.66, wf.g * 0.5 + wf.b * 0.55); sk = mix(sk, vec3(0.24, 0.022, 0.020), raw * 0.75);
    sk = mix(sk, vec3(0.055, 0.035, 0.030) + sk * 0.25, dChar * 0.85); sk = mix(sk, vec3(0.30, 0.035, 0.025), dChar * (1.0 - dChar) * 1.6 * smoothstep(0.4, 0.6, wf.b));
    sk = mix(sk, sk * vec3(0.50, 0.42, 0.36), dirt * 0.75);
    suitH += 0.0045 * dBruise * (1.0 - suitM);
  }
  #endif
  // The suit: worn dull, burnt, frayed round a hole, and through the hole what is under it.
  vec3 su = cloth * (1.0 - 0.30 * dW) * (1.0 - 0.45 * smoothstep(0.7, 1.0, dFray) * (1.0 - dHole)); su = mix(su, su * vec3(0.55, 0.47, 0.40) + 0.008, dirt * 0.8); su = mix(su, vec3(0.022, 0.019, 0.018), dChar * 0.9);
  float thread = 0.5 + 0.5 * sin((P.x + P.z) * 520.0 + wf.b * 9.0) * sin(P.y * 520.0); thread = mix(0.5, thread, 1.0 - smoothstep(0.0012, 0.004, pxm));
  su = mix(su, su * (0.42 + 0.5 * thread) + 0.012 * thread, dFray * 0.85);
  dBlood *= 1.0 - 0.72 * dHole; dRim *= 1.0 - 0.6 * dHole;
  vec3 un = mix(sk, uDmgU.rgb * (0.7 + 0.6 * wf.g), uDmgU.w) * (0.45 + 0.55 * smoothstep(0.55, 1.0, dHole));
  suitH -= 0.0022 * dHole * suitM; su = mix(su, un, dHole);
  suitM = m0 * (1.0 - dHole * (1.0 - uDmgU.w));
  diffuseColor.rgb = dmgBloody(mix(sk, su, m0), suitM);
  float cutS = 1.0 - suitM;
  vec3 lip = mix(vec3(0.16, 0.11, 0.09), vec3(0.32, 0.016, 0.014), cutS);
  diffuseColor.rgb = mix(diffuseColor.rgb, lip, dRim * 0.85);
  vec3 groove = mix(vec3(0.14, 0.007, 0.008), vec3(0.018, 0.001, 0.002), dDeep);
  diffuseColor.rgb = mix(diffuseColor.rgb, groove, dGash);
  suitH -= 0.0025 * dGash + 0.002 * dDeep;
  suitH += 0.0008 * dRim * (1.0 - dGash) * cutS;
  dWet = max(dWet, max(dRim * 0.8, dGash)); dRough += dW * (0.10 * suitM) + 0.2 * dirt + 0.2 * dChar;
  #if SUIT_CLAY == 0
  dRough -= (1.0 - suitM) * dW * 0.20 * smoothstep(0.35, 0.65, wr.g + 0.15) * (1.0 - dirt);  // sweat
  #endif
  glowE *= (1.0 - dBlood) * (1.0 - dHole);
#endif
  plateM = suitM;
}
`;

/** The hook in the costume's shader, at the end of its colour. By kind: see garment.ts `Kind`. */
export const DAMAGE_WORN = /* glsl */ `
if (uDmgW.x + uDmgW.y > 0.004) {
  dmgRead(vP, px, wr, wf, kind == 1 || kind == 8 || kind == 2 || kind == 4 ? 1 : 2);
#ifdef DMG_LOW
  diffuseColor.rgb = dmgSimple(col, kind != 1 && kind != 8 && kind != 2 && kind != 4);
#else
  float dW = uDmgW.x, dirt = dW * smoothstep(0.72 - 0.38 * dW, 0.95 - 0.3 * dW, wr.b * 0.6 + wf.b * 0.5), soft = kind == 1 || kind == 8 ? 1.0 : kind == 2 || kind == 4 ? 0.6 : 0.0;
  vec3 c0 = col * (1.0 - 0.28 * dW * soft) * (1.0 - 0.45 * soft * smoothstep(0.7, 1.0, dFray) * (1.0 - dHole)); c0 = mix(c0, c0 * vec3(0.55, 0.47, 0.40) + 0.008, dirt * (0.45 + 0.35 * soft));
  float streak = texture2D(uWear, vec2(wu.x * 1.1 + wu.y * 0.7, (wu.y - wu.x * 0.6) * 15.0)).g;  // drawn-out scratches
  if (soft > 0.0) {
    // Cloth and leather: burnt, frayed, open.
    float hole = dHole * (soft > 0.9 ? 1.0 : smoothstep(0.55, 0.8, dHole)), thread = 0.5 + 0.5 * sin((vP.x + vP.z) * 520.0 + wf.b * 9.0) * sin(vP.y * 520.0); thread = mix(0.5, thread, 1.0 - smoothstep(0.0012, 0.004, px));
    c0 = mix(c0, vec3(0.022, 0.019, 0.018), dChar * 0.9);
    c0 = mix(c0, soft > 0.9 ? c0 * (0.42 + 0.5 * thread) + 0.012 * thread : c0 * 0.6 + 0.02 * wf.g, dFray * 0.85);
    c0 = mix(c0, uDmgU.rgb * (0.75 + 0.5 * wf.b) * mix(vec3(1.0), vec3(0.8, 0.45, 0.42), dBruise * (1.0 - uDmgU.w)) * (0.45 + 0.55 * smoothstep(0.55, 1.0, hole)), hole);
    dBlood *= 1.0 - 0.72 * hole; dRim *= 1.0 - 0.6 * hole; cHeight -= 0.0024 * hole; dShow = hole * (1.0 - uDmgU.w); dRough = 0.15 * dChar;
  } else {
    // Plate, metal, stone: knocked in, cracked, the paint off along the cracks and where it was scraped.
    float scrape = smoothstep(0.12, 0.6, dHit) * smoothstep(0.62, 0.78, streak * 0.75 + wf.b * 0.35 + 0.10 * dHit), rub = dW * 0.8 * smoothstep(0.55, 0.75, wr.a + wf.b * 0.45), gouge = dGash;
    float bare = clamp(max(max(scrape * 0.9, rub * 0.7), dEdge * 0.8), 0.0, 1.0);
    vec3 metal = kind == 6 || kind == 3 ? vec3(0.38, 0.40, 0.43) * (0.65 + 0.6 * wf.g) : c0 * 1.5 + 0.03;
    c0 *= 1.0 - 0.28 * clamp(dDent, 0.0, 1.0);
    c0 = mix(c0, metal, bare * 0.85);
    c0 = mix(c0, vec3(0.020, 0.018, 0.018), dChar * 0.85); c0 = mix(c0, vec3(0.62, 0.60, 0.58), dRim * 0.7); c0 = mix(c0, vec3(0.012, 0.011, 0.012), max(dCrack, gouge) * 0.95);
    cHeight -= 0.011 * min(dDent, 1.3) + 0.0007 * max(dCrack, gouge) * (1.0 - smoothstep(0.002, 0.005, px)); dRim = 0.0;
    dMetal = kind == 6 ? bare * (1.0 - dChar) : -0.5 * dChar * vMat.w; dRough = 0.35 * dChar - 0.12 * bare + 0.25 * dirt; cBare = max(cBare, bare * 0.5);
    dBlood *= 0.35 + 0.65 * smoothstep(0.40, 0.62, wf.b + 0.25 * dBlood); cGlow *= (1.0 - dCrack) * (1.0 - 0.8 * dBlood);
  }
  c0 = dmgBloody(c0, soft);
  float cutS = soft * (0.35 + 0.65 * dHole); c0 = mix(c0, vec3(0.30, 0.012, 0.014), dRim * cutS * (1.0 - uDmgU.w * 0.6)); c0 = mix(c0, vec3(0.030, 0.003, 0.004), dGash * cutS);
  cHeight -= soft * (0.0025 * dGash + 0.002 * dDeep);
  dWet = max(dWet, dRim * cutS * 0.8);
  hSoft *= 1.0 - dHole * step(0.1, dShow); hSkin = 0.7 * dShow; diffuseColor.rgb = c0;
#endif
}
`;

/** After roughness, metal and glow are known, before the lights: blood shines while it is wet, and is never metal. Call before `heroLight`. */
export function damageFinish(f: string): string {
  return f.replace('#include <lights_physical_fragment>', () => /* glsl */ `
#if !defined( DMG_LOW )
{ float film = dWet * smoothstep(0.35, 0.9, dBlood + dWet * 0.3);
  roughnessFactor = clamp(roughnessFactor + dRough, 0.16, 1.0); roughnessFactor = mix(roughnessFactor, 0.62, dBlood * 0.6); roughnessFactor = mix(roughnessFactor, 0.36, film * 0.8);
  metalnessFactor = clamp(metalnessFactor + dMetal, 0.0, 1.0) * (1.0 - dBlood); hSoft *= 1.0 - 0.85 * film; hSkin *= 1.0 - 0.8 * max(dBlood, dChar);
  totalEmissiveRadiance += vec3(1.0, 0.26, 0.045) * dEmber * 1.7; }
#endif
#include <lights_physical_fragment>`);
}

/** Low keeps the cut and stain without the extra surface detail. Before the material is first compiled. */
export function damageDefine(m: THREE.Material, low: boolean) { if (low) m.defines = { ...(m.defines ?? {}), DMG_LOW: 1 }; }
