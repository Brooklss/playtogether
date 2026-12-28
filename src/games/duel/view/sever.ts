/**
 * The last blow of a match can take something off: a head, a forearm, or
 * everything above the waist. Cosmetic only, and part of the blood switch.
 *
 * The loser keeps the same body and skeleton: the bones of what was cut away
 * are folded into the stump every frame, after the pose is in place. What was
 * cut away is a second drawing of the same meshes on a copy of the skeleton,
 * frozen as it was at that moment, with everything else folded away; it flies,
 * tumbles, lands and lies there as one stiff piece.
 */
import * as THREE from 'three';

/** `arm`: the forearm; `hand`: at the wrist; `shoulder`: the whole arm; `leg`: below the knee. */
export type Cut = 'head' | 'armL' | 'armR' | 'half' | 'handL' | 'handR' | 'shoulderL' | 'shoulderR' | 'legL' | 'legR';
/** The bone each cut goes through; it and everything that hangs from it come away. */
const ROOT: Record<Cut, string> = { head: 'Head', armL: 'lowerarm_l', armR: 'lowerarm_r', half: 'spine_02', handL: 'hand_l', handR: 'hand_r', shoulderL: 'upperarm_l', shoulderR: 'upperarm_r', legL: 'calf_l', legR: 'calf_r' };
/** How high the piece lies when it has come to rest, how fast it tumbles, how hard it is thrown (along, up). */
const FLY: Record<Cut, { r: number; spin: number; out: number; up: number }> = {
  head: { r: 0.11, spin: 9, out: 2.6, up: 3.6 }, armL: { r: 0.05, spin: 12, out: 2.9, up: 3.0 }, armR: { r: 0.05, spin: 12, out: 2.9, up: 3.0 }, half: { r: 0.17, spin: 2.6, out: 1.5, up: 1.9 },
  handL: { r: 0.04, spin: 15, out: 3.2, up: 3.3 }, handR: { r: 0.04, spin: 15, out: 3.2, up: 3.3 }, shoulderL: { r: 0.06, spin: 8, out: 2.6, up: 2.8 }, shoulderR: { r: 0.06, spin: 8, out: 2.6, up: 2.8 },
  legL: { r: 0.07, spin: 7, out: 2.4, up: 2.2 }, legR: { r: 0.07, spin: 7, out: 2.4, up: 2.2 },
};
const TINY = 1e-4, EDGE = 8.6;
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(TINY, TINY, TINY), _q = new THREE.Quaternion(), _one = new THREE.Quaternion();

export class Severed {
  /** True once the piece has stopped moving. */
  rest = false;
  /** True in the frame it first touches the ground. */
  landed = false;
  private readonly root: THREE.Bone;
  private readonly gone: THREE.Bone[] = [];
  private readonly bones: THREE.Bone[];
  private readonly keep: boolean[];
  private readonly frozen: THREE.Matrix4[];
  private readonly skeleton: THREE.Skeleton;
  private readonly meshes: THREE.SkinnedMesh[] = [];
  /** What hangs on those bones without being skinned (a hair piece): hidden on the loser, and a copy of it goes with the piece. */
  private readonly loose: { from: THREE.Mesh; shown: boolean; copy: THREE.Mesh; frozen: THREE.Matrix4 }[] = [];
  private readonly pos = new THREE.Vector3(); private readonly vel = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion(); private readonly axis = new THREE.Vector3(); private readonly lie = new THREE.Quaternion();
  private spin: number; private touched = false; private down = false;

  /** `meshes`: everything the loser is drawn with; `dir`: the way the blow went (-1 or 1). Null if this body has no such bone. */
  static make(to: THREE.Object3D, meshes: THREE.Mesh[], cut: Cut, dir: number): Severed | null {
    const body = meshes.find((m) => (m as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh | undefined;
    const root = body?.skeleton.bones.find((b) => b.name === ROOT[cut]);
    return body && root ? new Severed(to, meshes, body.skeleton, root, cut, dir) : null;
  }

  private constructor(to: THREE.Object3D, meshes: THREE.Mesh[], main: THREE.Skeleton, root: THREE.Bone, readonly cut: Cut, dir: number) {
    this.root = root;
    const part = new Set<THREE.Object3D>();
    root.traverse((o) => { part.add(o); });
    this.keep = main.bones.map((b) => part.has(b));
    main.bones.forEach((b, i) => { if (this.keep[i]) this.gone.push(b); });
    // As it is now, measured from where it was cut.
    const at = this.pos.setFromMatrixPosition(root.matrixWorld), back = _m.makeTranslation(-at.x, -at.y, -at.z);
    this.frozen = main.bones.map((b) => new THREE.Matrix4().multiplyMatrices(back, b.matrixWorld));
    this.bones = main.bones.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
    this.skeleton = new THREE.Skeleton(this.bones, main.boneInverses.map((m) => m.clone()));
    for (const o of meshes) {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || m.skeleton !== main) continue;
      const p = new THREE.SkinnedMesh(m.geometry, m.material);
      p.bind(this.skeleton, m.bindMatrix);
      p.frustumCulled = false; p.matrixAutoUpdate = false; p.name = `${m.name} (cut)`;
      // A hero who faces left is mirrored, and the bones carry that: say so on the mesh too, or it is drawn inside out.
      if (root.matrixWorld.determinant() < 0) { p.matrix.makeScale(-1, 1, 1); p.matrixWorldNeedsUpdate = true; }
      to.add(p); this.meshes.push(p);
    }
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
      const copy = new THREE.Mesh(m.geometry, m.material);
      copy.matrixAutoUpdate = false; copy.frustumCulled = false; copy.name = `${m.name} (cut)`;
      to.add(copy);
      this.loose.push({ from: m, shown: m.visible, copy, frozen: new THREE.Matrix4().multiplyMatrices(back, m.matrixWorld) });
      copy.visible = m.visible; m.visible = false;
    });
    const f = FLY[cut];
    this.vel.set(dir * (f.out + Math.random() * 1.2), f.up + Math.random() * 1.1, 0.25 + Math.random() * 0.7);
    // It turns over in the plane of the fight, a little askew.
    this.axis.set((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, -dir).normalize();
    this.spin = f.spin * (0.7 + Math.random() * 0.6);
    // What is above the waist ends on its back, head away from the blow.
    this.lie.setFromAxisAngle(_p.set(0, 0, 1), -dir * Math.PI / 2);
    this.place();
  }

  /** Fold what is gone into the stump. Call when the loser's bones are in place for this frame. */
  apply() {
    _p.setFromMatrixPosition(this.root.matrixWorld);
    _m.compose(_p, _one, _s);
    for (const b of this.gone) b.matrixWorld.copy(_m);
  }

  /** Where the loser's body was cut, and where the piece's cut end is. */
  stump(out: THREE.Vector3) { return out.setFromMatrixPosition(this.root.matrixWorld); }
  end(out: THREE.Vector3) { return out.copy(this.pos); }

  update(dt: number) {
    this.landed = false;
    if (this.rest || dt <= 0) return;
    const f = FLY[this.cut], p = this.pos, v = this.vel;
    if (!this.down) v.y -= 9.81 * dt;
    p.addScaledVector(v, dt);
    if (Math.abs(p.x) > EDGE) { p.x = Math.sign(p.x) * EDGE; v.x *= -0.4; }
    if (!this.down && p.y < f.r && v.y < 0) {
      p.y = f.r;
      if (!this.touched) { this.touched = true; this.landed = true; }
      // One bounce if it came down hard, then it stays down.
      if (v.y > -2.4) { this.down = true; v.y = 0; } else { v.y *= -0.3; v.x *= 0.55; v.z *= 0.4; this.spin *= 0.45; }
    }
    this.quat.premultiply(_q.setFromAxisAngle(this.axis, this.spin * dt));
    if (this.down) {
      // Sliding to a stop; the long piece settles onto its back.
      const k = Math.exp(-5 * dt); v.x *= k; v.z *= k; this.spin *= Math.exp(-7 * dt);
      if (this.cut === 'half') this.quat.slerp(this.lie, Math.min(1, dt * 6));
      if (Math.abs(v.x) < 0.03 && Math.abs(this.spin) < 0.08) this.rest = true;
    }
    this.place();
  }

  private place() {
    _r.compose(this.pos, this.quat, _p.set(1, 1, 1));
    _m.compose(this.pos, _one, _s);
    this.bones.forEach((b, i) => { if (this.keep[i]) b.matrixWorld.multiplyMatrices(_r, this.frozen[i]); else b.matrixWorld.copy(_m); });
    for (const l of this.loose) { l.copy.matrix.multiplyMatrices(_r, l.frozen); l.copy.matrixWorld.copy(l.copy.matrix); }
  }

  dispose() {
    for (const m of this.meshes) m.removeFromParent();
    for (const l of this.loose) { l.copy.removeFromParent(); l.from.visible = l.shown; }
    this.skeleton.dispose();
  }
}
