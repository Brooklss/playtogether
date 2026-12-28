/**
 * Kiln's chain: the length of forged links still hanging from his broken
 * shackle, which his Crown Art, Fired Again, throws out and hauls a rival in
 * on. Real iron, lit like the heroes.
 *
 * Like the cables, it follows from the state on screen alone: while he is in
 * the move it runs out ahead of his hand; once somebody is caught it is taut
 * between his fist and their chest until he lets go. So it looks the same
 * online, and after a rollback.
 */
import * as THREE from 'three';
import type { DuelState } from '../sim/types';
import type { AnchorName } from './anchors';
import type { Bin } from './bin';

type At = (who: number, name: AnchorName, out: THREE.Vector3) => THREE.Vector3;

/** The most links there can be, the length of one (m), and how far the throw reaches. */
const LINKS = 34, LINK = 0.078, REACH = 2.3;
/** The throw, in ticks of the move: when the chain leaves his hand, when it is out, and when a miss is back. */
const CAST = { from: 9, out: 21, back: 44 };
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Chain {
  readonly mesh: THREE.InstancedMesh;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private p = new THREE.Vector3(); private n = new THREE.Vector3();
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private roll = new THREE.Quaternion(); private s = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);

  /** `who`: which side is Kiln. */
  constructor(bin: Bin, private who: number, private at: At) {
    // One link: an oval of round bar, long way along +y.
    const geo = bin.add(new THREE.TorusGeometry(0.03, 0.0095, 6, 12).scale(0.72, 1.3, 1));
    const mat = bin.add(new THREE.MeshStandardMaterial({ color: '#4a4540', metalness: 0.85, roughness: 0.48 }));
    this.mesh = new THREE.InstancedMesh(geo, mat, LINKS);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.name = 'kiln-chain';
    // (one link of no size is always drawn, so that its shader is made with everybody else's and not in the middle of a fight)
    this.rest();
  }

  private rest() { this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(0, this.m); this.mesh.count = 1; this.mesh.instanceMatrix.needsUpdate = true; }

  update(state: DuelState) {
    const me = state.fighters[this.who], them = state.fighters[1 - this.who];
    if (me.state !== 'attack' || me.move !== 'crownArt') { if (this.mesh.count !== 1) this.rest(); return; }
    const caught = them.state === 'thrown', t = me.stateTicks;
    if (!caught && (t < CAST.from || t > CAST.back)) { if (this.mesh.count !== 1) this.rest(); return; }
    this.at(this.who, 'handR', this.a);
    let sag: number;
    if (caught) { this.at(1 - this.who, 'chest', this.b); sag = 0.04; }
    else {
      // Thrown flat and a little down, out to its reach; a miss is dragged back along the floor.
      const out = t <= CAST.out ? clamp01((t - CAST.from) / (CAST.out - CAST.from)) : 1 - clamp01((t - CAST.out - 4) / (CAST.back - CAST.out - 4));
      this.b.set(this.a.x + me.facing * REACH * out, Math.max(0.06, this.a.y - 0.25 - 0.7 * (t > CAST.out ? 1 - out : 0)), this.a.z);
      sag = 0.05 + 0.3 * (t > CAST.out ? 1 - out : 0);
    }
    const len = this.a.distanceTo(this.b), n = Math.max(1, Math.min(LINKS, Math.round(len / LINK)));
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n, dip = sag * len * 4 * k * (1 - k);
      this.p.lerpVectors(this.a, this.b, k); this.p.y = Math.max(0.02, this.p.y - dip);
      // Each link lies along the chain, and every other one is turned a quarter round, as links are.
      const k2 = Math.min(1, k + 0.5 / n); this.n.lerpVectors(this.a, this.b, k2); this.n.y = Math.max(0.02, this.n.y - sag * len * 4 * k2 * (1 - k2)); this.n.sub(this.p);
      if (this.n.lengthSq() < 1e-8) this.n.set(me.facing, 0, 0);
      this.q.setFromUnitVectors(this.up, this.n.normalize());
      if (i & 1) { this.roll.setFromAxisAngle(this.up, Math.PI / 2); this.q.multiply(this.roll); }
      this.m.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
