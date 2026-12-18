/**
 * Small pooled effects: dust puffs, sparkles, expanding rings.
 */
import * as THREE from 'three';

interface Puff { alive: number; life: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; color: THREE.Color }
interface Ring { mesh: THREE.Mesh; t: number; life: number; radius: number }

const MAX = 400;

export class Fx {
  private puffs: Puff[] = [];
  private mesh: THREE.InstancedMesh;
  private rings: Ring[] = [];
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    const geo = new THREE.IcosahedronGeometry(0.5, 0);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  burst(x: number, y: number, z: number, color: string, n = 12, speed = 4, size = 0.35, up = 2) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      if (this.puffs.length >= MAX) this.puffs.shift();
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.6);
      this.puffs.push({ alive: 0, life: 0.5 + Math.random() * 0.4, x, y, z, vx: Math.cos(a) * sp, vy: up * (0.5 + Math.random()), vz: Math.sin(a) * sp, size: size * (0.6 + Math.random() * 0.8), color: c });
    }
  }

  ring(x: number, y: number, z: number, color: string, radius: number, life = 0.5, thick = 0.15) {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(1, thick, 6, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0, life, radius });
  }

  update(dt: number) {
    let n = 0;
    this.puffs = this.puffs.filter((p) => (p.alive += dt) < p.life);
    for (const p of this.puffs) {
      p.vy -= 6 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vx *= 1 - dt * 3; p.vz *= 1 - dt * 3;
      const k = 1 - p.alive / p.life;
      this.s.setScalar(p.size * (0.4 + k));
      this.mesh.setMatrixAt(n, this.m4.compose(this.v.set(p.x, p.y, p.z), this.q, this.s));
      this.mesh.setColorAt(n, p.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.rings = this.rings.filter((r) => {
      r.t += dt;
      const k = r.t / r.life;
      if (k >= 1) {
        r.mesh.removeFromParent();
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        return false;
      }
      const s = 0.2 + (1 - (1 - k) ** 3) * r.radius;
      r.mesh.scale.set(s, 1 + k, s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      return true;
    });
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
    for (const r of this.rings) {
      r.mesh.removeFromParent();
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
  }
}
