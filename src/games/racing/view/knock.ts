/**
 * Light things beside the road (cones, crates, snowmen) that cars send flying.
 * Purely visual: they weigh next to nothing, so they don't change the race and
 * need no network traffic. Every player sees them hit by the same cars.
 */
import * as THREE from 'three';
import type { CarState } from '../sim/car';
import { CAR } from '../sim/car';
import type { Track } from '../sim/track';
import type { Item, Scatter } from './scatter';

/** Radius, and whether it bursts instead of flying. */
export const LIGHT = new Map<string, { r: number; bursts?: boolean }>([
  ['cone', { r: 0.25 }], ['crate', { r: 0.5 }], ['snowman', { r: 0.5, bursts: true }],
]);

export interface Knock { kind: string; x: number; y: number; z: number; v: number; car: number }

interface Prop {
  key: string; kind: string; item: Item; r: number; bursts: boolean;
  flying: boolean; gone: boolean;
  p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3;
  v: THREE.Vector3; w: THREE.Vector3;
}

export class Knockables {
  private props: Prop[] = [];

  constructor(private track: Track, private scatter: Scatter) {}

  add(key: string, kind: string, item: Item) {
    const l = LIGHT.get(kind);
    if (!l) return;
    const o: Prop = {
      key, kind, item, r: l.r * item.size, bursts: !!l.bursts, flying: false, gone: false,
      p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3(),
    };
    item.matrix.decompose(o.p, o.q, o.s);
    this.props.push(o);
  }

  drop(key: string) {
    this.props = this.props.filter((o) => o.key !== key);
  }

  update(cars: CarState[], dt: number, onHit: (k: Knock) => void) {
    let moved = false;
    dt = Math.min(dt, 0.05);
    for (const o of this.props) {
      if (o.gone) continue;
      cars.forEach((c, car) => {
        const dx = o.p.x - c.x, dz = o.p.z - c.z;
        if (dx * dx + dz * dz > 9 || Math.abs(o.p.y - c.y) > 1.6 || c.respawnTime > 0) return;
        const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
        const f = dx * s + dz * k, l = dx * k - dz * s;
        const speed = Math.hypot(c.vx, c.vz);
        if (Math.abs(f) > CAR.halfLength + o.r || Math.abs(l) > CAR.halfWidth + o.r || speed < 1.5) return;
        // Already flying away from this car faster than it drives.
        if (o.flying && o.v.x * c.vx + o.v.z * c.vz > speed * speed * 0.9) return;
        onHit({ kind: o.kind, x: o.p.x, y: o.p.y, z: o.p.z, v: speed, car });
        if (o.bursts) {
          o.gone = true;
          o.item.matrix.makeScale(0, 0, 0);
          moved = true;
          return;
        }
        const side = Math.sign(l || 1) * (0.5 + Math.random());
        o.flying = true;
        o.v.set(c.vx * (1 + Math.random() * 0.25) + k * side * speed * 0.16, 1.5 + speed * (0.09 + Math.random() * 0.09), c.vz * (1 + Math.random() * 0.25) - s * side * speed * 0.16);
        o.w.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.6, Math.random() - 0.5).multiplyScalar(8 + speed * 0.7);
      });
      if (!o.flying || o.gone) continue;
      moved = true;
      o.v.y -= 16 * dt;
      o.p.addScaledVector(o.v, dt);
      const a = o.w.length();
      if (a > 0.01) o.q.premultiply(Q.setFromAxisAngle(A.copy(o.w).divideScalar(a), a * dt));
      const ground = this.track.terrainHeightOrRoad(o.p.x, o.p.z) + 0.05;
      if (o.p.y < ground) {
        o.p.y = ground;
        if (o.v.y < -1) {
          o.v.y *= -0.38;
          o.v.x *= 0.72; o.v.z *= 0.72;
          o.w.multiplyScalar(0.7);
        } else {
          o.v.y = 0;
          const slow = Math.exp(-dt * 3.2);
          o.v.x *= slow; o.v.z *= slow;
          o.w.multiplyScalar(Math.exp(-dt * 4));
          if (Math.hypot(o.v.x, o.v.z) < 0.25) o.flying = false;
        }
      }
      o.item.x = o.p.x; o.item.y = o.p.y; o.item.z = o.p.z;
      o.item.matrix.compose(o.p, o.q, o.s);
    }
    if (moved) this.scatter.touch();
  }
}
const Q = new THREE.Quaternion();
const A = new THREE.Vector3();
