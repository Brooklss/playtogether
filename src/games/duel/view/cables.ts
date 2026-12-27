/**
 * Highwire's cable: steel strand in an orange sheath, and the hooks on the end
 * of it. Real things, lit like the heroes, not light.
 *
 * Everything here follows from the state on screen: what she is doing says
 * which lines are out, and each one runs out to its place or comes back to her
 * hand in a few frames. So it looks the same online, and after a rollback.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DuelState, FighterState } from '../sim/types';
import { MOVE_DATA } from '../sim/moves';
import type { AnchorName } from './anchors';
import { actAt, finalePlan, slotTick } from './finaleplan';
import type { Bin } from './bin';

type At = (who: number, name: AnchorName, out: THREE.Vector3) => THREE.Vector3;

/** Pieces a cable is drawn in; the most there can be of them; half the thickness of the cable (m). */
const PIECES = 12, CAP = 260, HOOKS = 20, THICK = 0.0135;
/** How high the lines go up: out of the picture. */
const ROOF = 7.6;
/** The lines of Cat's Cradle: where they are made fast, from the rival (m), and how high on them they are tied. */
const RIGGING: readonly (readonly [number, number, number, number])[] = [[-4.4, 6.6, -1.2, 1.35], [4.6, 6.4, -1.0, 1.3], [-3.2, 0.03, 0.7, 0.95], [3.3, 0.03, 0.8, 1.0], [0.5, ROOF, -0.9, 1.45], [-2.0, 6.9, 0.7, 1.1]];
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A forged hook with its eye, along +y from the point where the cable ends; about 17 cm. */
function hookGeo(): THREE.BufferGeometry {
  const v = (x: number, y: number) => new THREE.Vector3(x, y, 0);
  const bend = new THREE.CatmullRomCurve3([v(0, 0.045), v(0, 0.08), v(0.022, 0.105), v(0.05, 0.135), v(0.034, 0.178), v(-0.012, 0.186), v(-0.046, 0.158), v(-0.05, 0.12)]);
  const parts = [new THREE.TorusGeometry(0.022, 0.0085, 6, 14).translate(0, 0.022, 0), new THREE.TubeGeometry(bend, 22, 0.0125, 7), new THREE.ConeGeometry(0.0125, 0.03, 7).translate(-0.051, 0.107, 0).rotateZ(0), new THREE.CylinderGeometry(0.016, 0.0135, 0.035, 8).translate(0, 0.052, 0)];
  const flat = parts.map((g) => g.toNonIndexed()), out = mergeGeometries(flat)!;
  for (const g of [...parts, ...flat]) g.dispose();
  return out;
}

/** One line: how far it has run out (0…1), and where its far end is made fast. */
interface Line { on: number; x: number; y: number; z: number }

class Rig {
  readonly top: Line = { on: 0, x: 0, y: ROOF, z: -0.25 };
  readonly pins: Line[] = RIGGING.map(() => ({ on: 0, x: 0, y: 0, z: 0 }));
  /** Which hand is on the overhead line. */
  hand: AnchorName = 'handL';
}

export class Cables {
  readonly group = new THREE.Group();
  private readonly rope: THREE.InstancedMesh;
  private readonly hooks: THREE.InstancedMesh;
  private readonly rigs = [new Rig(), new Rig()];
  private n = 0; private h = 0;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private d = new THREE.Vector3(); private e = new THREE.Vector3(); private g = new THREE.Vector3();
  private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private m = new THREE.Matrix4(); private up = new THREE.Vector3(0, 1, 0);

  /** `hers`: which of the two sides is Highwire; `colour` its cable. */
  constructor(bin: Bin, private hers: readonly [boolean, boolean], colours: readonly [THREE.Color, THREE.Color], private at: At) {
    const mat = bin.add(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.25 }));
    // the lay of the strand: a fine spiral of light and dark along it, and enough of its own light to be seen on a dark stage
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec3 vLay;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLay = vec3(position.x, position.y * length(instanceMatrix[1].xyz), position.z);');
      sh.fragmentShader = 'varying vec3 vLay;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\nfloat lay = 0.5 + 0.5 * sin(vLay.y * 150.0 + atan(vLay.z, vLay.x) * 2.0); diffuseColor.rgb *= 0.55 + 0.6 * lay;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.38;');
    };
    this.rope = new THREE.InstancedMesh(bin.add(new THREE.CylinderGeometry(1, 1, 1, 7, 1, true)), mat, CAP);
    this.hooks = new THREE.InstancedMesh(bin.add(hookGeo()), bin.add(new THREE.MeshStandardMaterial({ color: '#c9ccce', roughness: 0.32, metalness: 0.9, emissive: '#3a3c3e', emissiveIntensity: 0.5 })), HOOKS);
    const one = new THREE.Color(1, 1, 1);
    for (let i = 0; i < CAP; i++) this.rope.setColorAt(i, one);
    this.colours = [colours[0].clone(), colours[1].clone()];
    for (const o of [this.rope, this.hooks]) { o.frustumCulled = false; o.count = 0; o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(o); }
    this.group.visible = hers[0] || hers[1];
  }
  private colours: [THREE.Color, THREE.Color];

  /** A line between two points; `slack` = how far its middle hangs (m). */
  private run(who: number, a: THREE.Vector3, b: THREE.Vector3, slack = 0, pieces = slack ? PIECES : 1) {
    const { d, e, s } = this;
    for (let i = 0; i < pieces && this.n < CAP; i++) {
      const u = i / pieces, v = (i + 1) / pieces;
      d.lerpVectors(a, b, u); d.y -= slack * 4 * u * (1 - u);
      e.lerpVectors(a, b, v); e.y -= slack * 4 * v * (1 - v);
      e.sub(d);
      const L = e.length(); if (L < 1e-4) continue;
      this.q.setFromUnitVectors(this.up, e.multiplyScalar(1 / L));
      d.addScaledVector(e, L / 2);
      this.rope.setColorAt(this.n, this.colours[who]);
      this.rope.setMatrixAt(this.n++, this.m.compose(d, this.q, s.set(THICK, L, THICK)));
    }
  }
  /** A hook at `p`, its shank along the line that comes from `from`. */
  private hook(p: THREE.Vector3, from: THREE.Vector3, size = 1.25) {
    if (this.h >= HOOKS) return;
    this.e.copy(p).sub(from); if (this.e.lengthSq() < 1e-6) this.e.set(0, -1, 0);
    this.q.setFromUnitVectors(this.up, this.e.normalize());
    this.hooks.setMatrixAt(this.h++, this.m.compose(p, this.q, this.s.setScalar(size)));
  }
  /** Turns of cable round a body at height `y`. */
  private wrap(who: number, x: number, y: number, z: number, r: number, tilt: number) {
    const n = 12;
    for (let i = 0; i < n; i++) {
      const p = (k: number, o: THREE.Vector3) => { const t = (k / n) * Math.PI * 2; return o.set(x + Math.cos(t) * r, y + Math.sin(t + 0.7) * tilt, z + Math.sin(t) * r * 0.8); };
      this.run(who, p(i, this.a), p(i + 1, this.b));
    }
  }

  update(state: DuelState, x: ArrayLike<number>, dt: number, time: number) {
    this.n = this.h = 0;
    for (let i = 0; i < 2; i++) if (this.hers[i]) this.rig(i, state, x[i], x[1 - i], dt, time);
    this.rope.count = this.n; this.hooks.count = this.h;
    this.rope.instanceMatrix.needsUpdate = this.hooks.instanceMatrix.needsUpdate = true;
    if (this.rope.instanceColor) this.rope.instanceColor.needsUpdate = true;
  }

  /** The hand on a line from the roof, if there is one, on this tick. */
  private overhead(f: FighterState): AnchorName | null {
    const t = f.stateTicks, M = MOVE_DATA.highwire;
    if (f.state === 'intro') return t < 44 ? 'handL' : null;
    if (f.state === 'win') return t > 25 ? 'handR' : null;
    if (f.state !== 'attack' || !f.move) return null;
    const m = M[f.move], S = m.def.startup, over = S + m.def.active;
    switch (f.move) {
      case 'heavy': case 'dashAttack': return t < over + 5 ? 'handL' : null;
      case 'heavy2': return t < S - 1 ? 'handL' : null;
      case 'airLight': return t < over + 3 ? 'handR' : null;
      case 'airHeavy': return t < over + 3 ? 'handL' : null;
      case 'special2': return t > 1 && t < over + 2 && (t < 20 || f.y > 0.02) ? 'handL' : null;
      case 'crownArt': { const P = m.passes!, end = P.from + P.every * P.count; return t >= P.from - P.lead && t < end && f.y > 0.02 ? 'handL' : null; }
      case 'finisher': {
        const p = finalePlan('highwire'), act = p.acts[actAt(p, t)], h = m.def.hitTicks!, last = h[h.length - 1];
        if (act.keys) return t > h[3] + 8 && t < last + 16 ? 'handL' : null; // hoisting: the other end of it is round the rival (below)
        const s = M[act.slot!].def, u = slotTick('highwire', act, h, t);
        return act.slot === 'heavy' && u > 1 && u < s.startup + s.active + 5 ? 'handL' : null;
      }
      default: return null;
    }
  }

  private rig(i: number, state: DuelState, x: number, rx: number, dt: number, time: number) {
    const R = this.rigs[i], f = state.fighters[i], r = state.fighters[1 - i], { a, b, c, g } = this, t = f.stateTicks, M = MOVE_DATA.highwire;
    // ---- the line overhead
    const hand = this.overhead(f), T = R.top;
    if (hand) {
      if (T.on <= 0.02) {
        R.hand = hand;
        const reach = f.move === 'special2' ? Math.min(3.2, 0.8 + Math.abs(rx - x) * 0.6) : f.move === 'crownArt' ? 0 : 0.25;
        T.x = (f.move === 'crownArt' ? rx : x) + f.facing * reach; T.y = ROOF; T.z = -0.25;
      }
      R.hand = hand;
      T.on = Math.min(1, T.on + dt * (f.state === 'intro' ? 60 : 15));
    } else T.on = Math.max(0, T.on - dt * 7);
    if (T.on > 0.02) {
      this.at(i, R.hand, a);
      b.set(T.x, T.y, T.z); b.lerpVectors(a, b, T.on);
      this.run(i, a, b, hand ? 0 : 0.5 * T.on);
      if (T.on < 1) this.hook(b, a);
      // and what is left of it, from the hand down to the drum
      this.drum(i, g); this.run(i, a, g, 0.12);
    }
    // ---- the hook on its way, and what it has caught
    for (const p of state.projectiles) if (p.kind === 'hook' && p.owner === i) {
      this.at(i, 'handR', a);
      const caught = r.state === 'pulled';
      if (caught) { this.at(1 - i, 'chest', b); b.x += (a.x - b.x > 0 ? 1 : -1) * 0.05; } else b.set(p.x, p.y, a.z);
      const far = a.distanceTo(b);
      this.run(i, a, b, caught ? 0 : 0.05 + 0.03 * far); this.hook(b, a, 1.5);
      this.drum(i, g); this.run(i, a, g, 0.1);
      if (caught) this.wrap(i, b.x, b.y - 0.02, b.z - 0.12, 0.2, 0.03);
    }
    // ---- the end of the match: thrown, wrapped, over a beam up there and back down to her hands
    if (f.state === 'attack' && f.move === 'finisher') {
      const h = M.finisher.def.hitTicks!, last = h[h.length - 1], out = clamp01((t - h[3] + 7) / 7);
      if (out > 0 && t <= last + 1) {
        this.at(1 - i, 'chest', b); const cx = b.x, cy = b.y - 0.12, cz = b.z - 0.08;
        const up = clamp01((t - h[3] - 5) / 7);
        if (up <= 0) { this.at(i, 'handR', a); b.set(cx, cy, cz); c.lerpVectors(a, b, out); this.run(i, a, c, 0.05); this.hook(c, a, 1.5); this.drum(i, g); this.run(i, a, g, 0.1); }
        else { a.set(cx, cy + 0.1, cz); b.set(cx, ROOF, cz); c.lerpVectors(a, b, up); this.run(i, a, c); if (up < 1) this.hook(c, a); }
        if (out >= 1) for (const [dy, rr] of [[0.05, 0.22], [-0.04, 0.215], [-0.13, 0.21]]) this.wrap(i, cx, cy + dy, cz, rr, 0.035);
      }
    }
    // ---- before it is thrown it swings from her hand
    const wind = f.state === 'attack' && ((f.move === 'special1' && t < M.special1.def.startup) || (f.move === 'crownArt' && t < M.crownArt.def.startup));
    if (wind) { this.at(i, 'handR', a); const w = Math.sin(t * 0.55) * 0.9; b.set(a.x + Math.sin(w) * 0.42, a.y - Math.cos(w) * 0.42, a.z + 0.05); this.run(i, a, b); this.hook(b, a); }
    if (f.state === 'taunt' && t > 5 && t < 32) {
      this.at(i, 'handR', a); const w = -t * 0.62 * f.facing, k = 0.62 * clamp01((t - 5) / 5) * clamp01((31 - t) / 3);
      b.set(a.x + Math.cos(w) * k, a.y + Math.sin(w) * k, a.z + 0.1 + 0.1 * Math.sin(w)); this.run(i, a, b); this.hook(b, a);
    }
    // ---- held taut between the fists
    if (f.state === 'clash' || (f.state === 'parry' && t < 9)) { this.at(i, 'handL', a); this.at(i, 'handR', b); this.run(i, a, b); }
    // ---- Cat's Cradle: lines from every side to the rival in the middle
    const P = M.crownArt.passes!, held = f.state === 'attack' && f.move === 'crownArt' && t >= M.crownArt.def.startup && t < P.from + P.every * P.count && (r.state === 'pulled' || r.state === 'hit' || (r.state === 'dazed' && f.y > 0.02));
    let any = false;
    R.pins.forEach((L, k) => {
      const [ox, y, z, tie] = RIGGING[k];
      if (held) { if (L.on <= 0) { L.x = Math.max(-11.5, Math.min(11.5, rx + ox)); L.y = y; L.z = z; } L.on = Math.min(1, L.on + dt * (10 - k * 1.1)); } else L.on = Math.max(0, L.on - dt * 9);
      if (L.on <= 0.01) return;
      any = true;
      this.at(1 - i, 'chest', b); b.y += tie - 1.3; b.z -= 0.08; b.x += Math.sign(L.x - b.x) * 0.14;
      a.set(L.x, L.y, L.z); c.lerpVectors(a, b, L.on);
      // They hum when she swings past.
      c.y += held && L.on >= 1 ? 0.012 * Math.sin(time * 90 + k) : 0;
      this.run(i, a, c, held ? 0.02 : 0.4 * (1 - L.on)); if (L.on < 1) this.hook(c, a);
      if (y < 1) this.hook(g.set(L.x, 0.16, L.z), a.set(L.x - Math.sign(ox) * 0.1, 0.35, L.z));
    });
    if (any && held) { this.at(1 - i, 'chest', c); const [cx, cy, cz] = [c.x, c.y, c.z]; for (const [dy, rr] of [[0.04, 0.23], [-0.1, 0.22], [-0.27, 0.2]]) this.wrap(i, cx - r.facing * 0.1, cy + dy, cz, rr, 0.04); }
  }

  /** Where the cable leaves the drum on her right hip, near enough. */
  private drum(i: number, out: THREE.Vector3) { this.at(i, 'chest', out); this.at(i, 'back', this.c); out.lerp(this.c, 0.5); out.y -= 0.36; out.z += 0.2; return out; }
}
