/**
 * One car on screen. Takes the simulated state (position, speed, drift…) and
 * adds everything that makes it feel like 1.4 tonnes on four springs: the body
 * squats, dives and leans, wheels follow the ground on their own, tyres smoke
 * and leave rubber, and hits rock the car and bend the metal where they land.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { CAR, type CarState } from '../sim/car';
import type { Track } from '../sim/track';
import { emptyHit } from '../sim/track';
import type { Effects, SkidMarks } from './effects';
import { CarModel, PARTS, type CarAssets } from './cars';
import type { Look } from './shading';
import { kerbSamples } from './trackside';

export interface CarFrame {
  steer: number;
  throttle: number;
  brake: number;
  cam: THREE.Vector3;
  /** The car the camera follows. */
  own: boolean;
  /** The camera is fixed to this car: no lens flares from its own lamps. */
  mounted?: boolean;
  fx: Effects | null;
  skids: SkidMarks | null;
  showTag: boolean;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const DRIFT_TINT = [null, new THREE.Color('#7fc4ff'), new THREE.Color('#ffb45e'), new THREE.Color('#d59bff')];

/** A damped spring: x follows `target`, v is its speed. */
class Spring {
  x = 0;
  v = 0;
  constructor(private k: number, private c: number) {}
  step(target: number, dt: number) {
    this.v += (-(this.x - target) * this.k - this.v * this.c) * dt;
    this.x += this.v * dt;
  }
}

export class CarView {
  readonly model: CarModel;
  /** How far the body is off its rest position (read by the camera). */
  readonly heave = new Spring(210, 11);
  private pitch = new Spring(150, 9);
  private roll = new Spring(140, 8.5);
  private slew = new Spring(90, 16);
  private planePitch = 0;
  private planeRoll = 0;
  private spin = [0, 0, 0, 0];
  private wheelY = [0, 0, 0, 0];
  private steerVis = 0;
  private last = { vx: 0, vy: 0, vz: 0, ok: false };
  private gx = 0;
  private gz = 0;
  private grounded = true;
  private airVy = 0;
  private dist = 0;
  private smokeAcc = 0;
  private popAcc = 0;
  private lastThrottle = 0;
  private tag: THREE.Sprite | null = null;
  private hit = emptyHit();
  private mats = [0, 1, 2, 3].map(() => new THREE.Matrix4());
  private flat = [0, 1, 2, 3].map(() => new THREE.Matrix4());
  private blurOut: THREE.Matrix4;
  private snowy: boolean;
  private rainy: boolean;
  /** How hard the wheels rattle over a kerb right now, 0..1. */
  kerbing = 0;
  private kerbs: Uint8Array;
  /** Sideways slip of the tyres 0..1 (drives the tyre sound). */
  slip = 0;
  /** Set for one frame when the suspension hits its stops. */
  bottomed = 0;

  constructor(core: RenderCore, private scene: THREE.Scene, look: Look, assets: CarAssets, color: string, name: string | null, private track: Track, style: number, env: THREE.Texture | null, index: number) {
    const def = track.def;
    this.key = index * 8;
    this.kerbs = kerbSamples(track);
    this.snowy = def.sky.weather === 'snow';
    this.rainy = def.sky.weather === 'rain';
    // Rain and ash: everyone drives with their lights on.
    const dusky = this.rainy || def.sky.weather === 'ash';
    this.model = new CarModel(core, look, assets, style, color, {
      env, night: !!def.sky.night || dusky, neon: def.sky.night ? 0.9 : dusky ? 0.55 : 2.4, dust: this.snowy ? '#cfd8e2' : new THREE.Color(def.colors.ground[0]).lerp(new THREE.Color('#8a7a62'), 0.5), envStrength: 1,
    });
    const r = this.model.wheelRadius;
    const [at, size] = this.model.rimDisc ?? [0.118, r * 0.74];
    this.blurOut = new THREE.Matrix4().makeTranslation(at, 0, 0).multiply(new THREE.Matrix4().makeScale(1, size, size));
    scene.add(this.model.root);
    if (name) {
      this.tag = makeTag(name, color);
      this.tag.position.y = this.model.anchors.roof + 0.75;
      this.model.root.add(this.tag);
    }
  }
  private key: number;

  /** Something hit this car at a world position with closing speed `v`. */
  impact(x: number, y: number, z: number, v: number, c: CarState) {
    const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
    const dx = x - c.x, dz = z - c.z;
    let fwd = dx * s + dz * co;
    let left = dx * co - dz * s;
    const [hw, hl] = this.model.half;
    // Move the point onto the bodywork.
    const k = Math.max(Math.abs(fwd) / hl, Math.abs(left) / hw, 1e-3);
    fwd /= k; left /= k;
    const power = Math.min(1, v / 22);
    this.pitch.v += (fwd / hl) * power * 2.6;
    this.roll.v -= (left / hw) * power * 3;
    this.heave.v += power * 0.9;
    const dent = smooth(3, 24, v);
    if (dent > 0.03) {
      this.model.dent(left, clamp(y - c.y, 0.35, 0.8), fwd, 0.18 + dent * 0.75);
    }
  }

  repair() {
    this.model.repair();
    this.gone.fill(false);
    for (let i = 0; i < PARTS; i++) this.model.setGone(i, false);
  }

  /** Parts that have come off, and the ones still tumbling. */
  private gone: boolean[] = new Array(PARTS).fill(false);
  private flying: { part: number; mesh: THREE.Mesh; p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; life: number }[] = [];

  /** Bend the bodywork to match the car's damage and drop what no longer holds. */
  private wear(c: CarState, dt: number, f: CarFrame) {
    const m = this.model, k = 1 - Math.exp(-dt * 16);
    const now = this.crush, want = [c.hurtF, c.hurtB, c.hurtL, c.hurtR];
    for (let i = 0; i < 4; i++) now[i] = want[i] === 0 ? 0 : now[i] + (want[i] - now[i]) * k;
    m.setCrush(now[0], now[1], now[2], now[3]);
    const loose = [c.hurtF > 0.2, c.hurtF > 0.45, c.hurtB > 0.2, c.hurtL > 0.12, c.hurtR > 0.12, c.hurtB > 0.45];
    for (let i = 0; i < PARTS; i++) if (loose[i] !== this.gone[i]) {
      this.gone[i] = loose[i];
      m.setGone(i, loose[i]);
      if (loose[i] && f.fx) this.drop(i, c);
    }
  }
  private crush = [0, 0, 0, 0];

  /** Send a part flying from where it sits on the car. */
  private drop(part: number, c: CarState, blast = 0) {
    this.flying = this.flying.filter((x) => x.part !== part);
    const mesh = this.model.loosePart(part), at = this.model.partAt[part];
    const s = Math.sin(c.yaw), co = Math.cos(c.yaw), r = () => Math.random() - 0.5;
    this.scene.add(mesh);
    const p = new THREE.Vector3(...at).applyMatrix4(this.model.root.matrixWorld);
    const out = part === 0 || part === 1 ? 2.5 : part === 2 || part === 5 ? -2.5 : 0, side = part === 3 ? 3 : part === 4 ? -3 : r() * 2;
    this.flying.push({
      part, mesh, p, q: this.model.root.quaternion.clone(), life: 9,
      v: new THREE.Vector3(c.vx * 0.75 + s * out + co * side + r() * blast, 3 + Math.random() * 2.5 + (part === 1 ? 3 : 0) + blast * 0.6, c.vz * 0.75 + co * out - s * side + r() * blast),
      w: new THREE.Vector3(r(), r() * 0.6, r()).multiplyScalar(13 + blast),
    });
  }

  /** The car blew up: everything comes off at once. */
  explode(c: CarState) {
    this.model.root.updateMatrixWorld();
    for (let i = 0; i < PARTS; i++) {
      this.gone[i] = true;
      this.model.setGone(i, true);
      this.drop(i, c, 14);
    }
  }

  private fly(dt: number) {
    if (!this.flying.length) return;
    this.flying = this.flying.filter((b) => {
      b.life -= dt;
      b.mesh.visible = b.life > 0;
      if (b.life <= 0) { b.mesh.removeFromParent(); return false; }
      b.v.y -= 20 * dt;
      b.p.addScaledVector(b.v, dt);
      const floor = this.track.terrainHeightOrRoad(b.p.x, b.p.z, this.hit) + 0.16;
      if (b.p.y < floor) {
        b.p.y = floor;
        b.v.y = b.v.y < -1.5 ? -b.v.y * 0.32 : 0;
        const drag = Math.exp(-dt * 3.2);
        b.v.x *= drag; b.v.z *= drag;
        b.w.multiplyScalar(Math.exp(-dt * 7));
      }
      const a = b.w.length();
      if (a > 0.02) b.q.premultiply(Q.setFromAxisAngle(V.copy(b.w).divideScalar(a), a * dt));
      const at = this.model.partAt[b.part];
      b.mesh.matrix.compose(b.p, b.q, ONE).multiply(R.makeTranslation(-at[0], -at[1], -at[2]));
      return true;
    });
  }

  update(c: CarState, dt: number, f: CarFrame) {
    const m = this.model;
    const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
    const hidden = c.respawnTime > 0;
    this.fly(Math.min(dt, 0.05));
    // An exploded car stays behind as a burning wreck until the new one arrives.
    m.root.visible = !hidden || c.health <= 0;
    if (hidden) {
      if (c.health <= 0 && f.fx && Math.random() < dt * 40) f.fx.fire(c.x + s, c.y + 0.8, c.z + co, 0, 0);
      this.last.ok = false;
      this.liftPens(f.skids);
      return;
    }
    dt = Math.min(dt, 0.05);
    this.wear(c, dt, f);
    const camDist = Math.hypot(c.x - f.cam.x, c.y - f.cam.y, c.z - f.cam.z);
    m.setLevel(f.own ? 0 : camDist < 16 ? 0 : camDist < 65 ? 1 : 2);
    const near = camDist < 65 || f.own;
    const speed = Math.hypot(c.vx, c.vz);
    const fwd = c.vx * s + c.vz * co;
    const side = -c.vx * co + c.vz * s; // + = sliding right

    // ---- forces on the body, from how the speed really changes
    if (this.last.ok && dt > 0) {
      const ax = (c.vx - this.last.vx) / dt, az = (c.vz - this.last.vz) / dt;
      const k = 1 - Math.exp(-dt * 14);
      this.gz += (clamp(ax * s + az * co, -55, 40) - this.gz) * k;
      this.gx += (clamp(-ax * co + az * s, -45, 45) - this.gx) * k;
    }
    // ---- landing
    if (!c.grounded) this.airVy = c.vy;
    else if (!this.grounded) {
      this.heave.v += clamp(this.airVy * 0.42, -4.5, 0);
      this.pitch.v += clamp(-this.airVy * 0.06, 0, 0.8);
    }
    this.grounded = c.grounded;
    Object.assign(this.last, { vx: c.vx, vy: c.vy, vz: c.vz, ok: true });

    // ---- ground under each wheel
    const homes = m.wheelHome;
    const h = this.wheelY;
    if (c.grounded && near) {
      const g = homes.map((w) => this.track.terrainHeightOrRoad(c.x + s * w[2] + co * w[0], c.z + co * w[2] - s * w[0], this.hit) - c.y);
      const base = homes[0][2] - homes[2][2], wide = homes[0][0] - homes[1][0];
      const tp = -Math.atan2((g[0] + g[1] - g[2] - g[3]) / 2, base);
      const tr = Math.atan2((g[0] + g[2] - g[1] - g[3]) / 2, wide);
      const k = 1 - Math.exp(-dt * 22);
      this.planePitch += (clamp(tp, -0.5, 0.5) - this.planePitch) * k;
      this.planeRoll += (clamp(tr, -0.62, 0.62) - this.planeRoll) * k;
      // Fine road texture the wheels rattle over.
      this.dist += speed * dt;
      const rough = c.offroad ? 0.034 : 0.0045;
      const main = this.track.main, i0 = c.hint % main.n;
      const kerbed = c.path === 0 && this.kerbs[i0] === 1 && Math.abs(Math.abs(c.lateral) - main.width / 2) < 3;
      const step = main.length / main.n, dir = main.tx[i0] * s + main.tz[i0] * co;
      const cross = -main.tz[i0] * s + main.tx[i0] * co, rx = main.tz[i0] * co + main.tx[i0] * s;
      let onKerb = 0;
      for (let i = 0; i < 4; i++) {
        const w = homes[i];
        const plane = -Math.tan(this.planePitch) * w[2] + Math.tan(this.planeRoll) * w[0];
        const q = this.dist + w[2] * 1 + (i % 2) * 31.7;
        const bump = (Math.sin(q * 1.9) * 0.5 + Math.sin(q * 4.3 + 1.2) * 0.35 + Math.sin(q * 9.1) * 0.15) * rough * smooth(1, 12, speed);
        let kerb = 0;
        if (kerbed) {
          // Where this wheel is across the road; red and white blocks are raised in turns.
          const lat = Math.abs(c.lateral + cross * w[2] - rx * w[0]) - main.width / 2;
          if (lat > -0.25 && lat < 0.85) {
            const along = (c.hint * step + dir * w[2] + this.dist) * (Math.PI / 0.62);
            kerb = 0.03 + smooth(-0.25, 0.6, lat) * 0.03 + Math.abs(Math.sin(along)) * 0.026;
            onKerb++;
          }
        }
        h[i] += (clamp(g[i] - plane + bump + kerb, -0.09, 0.11) - h[i]) * Math.min(1, dt * 45);
      }
      this.kerbing = Math.min(1, onKerb / 2) * smooth(3, 22, speed);
    } else if (!c.grounded) {
      this.kerbing = 0;
      const tp = -Math.atan2(c.vy, Math.max(12, speed)) * 0.55;
      this.planePitch += (tp - this.planePitch) * Math.min(1, dt * 2.2);
      this.planeRoll *= Math.exp(-dt * 1.5);
      for (let i = 0; i < 4; i++) h[i] += (-0.1 - h[i]) * Math.min(1, dt * 14);
    }
    const spinning = c.spinTime > 0;
    m.root.position.set(c.x, c.y, c.z);
    m.root.rotation.set(this.planePitch, c.yaw, this.planeRoll, 'YXZ');
    // Barrel roll off a ramp, around the middle of the car.
    let turn = 0;
    if (c.stunt > 1 && !c.grounded && c.rollTime > 0) {
      const t = Math.min(1, c.airTime / c.rollTime);
      turn = (c.stunt === 2 ? -1 : 1) * Math.PI * 2 * (t * t * (3 - 2 * t) * 0.6 + t * 0.4);
      m.root.rotation.z += turn;
      m.root.position.x += co * 0.6 * Math.sin(turn);
      m.root.position.y += 0.6 * (1 - Math.cos(turn));
      m.root.position.z -= s * 0.6 * Math.sin(turn);
    }
    m.shadow.visible = c.grounded || turn === 0;

    // ---- springs
    const rough = (h[0] + h[1] + h[2] + h[3]) * 0.25;
    const n = Math.max(1, Math.ceil(dt / 0.009));
    for (let k = 0; k < n; k++) {
      const q = dt / n;
      this.heave.step(c.grounded ? rough * 0.6 - Math.min(0.025, speed * 0.0005) : 0.06, q);
      this.pitch.step(c.grounded ? clamp(-this.gz * 0.0019, -0.055, 0.075) + (h[2] + h[3] - h[0] - h[1]) * 0.09 : 0, q);
      this.roll.step(c.grounded ? clamp(-this.gx * 0.0021, -0.085, 0.085) + (h[0] + h[2] - h[1] - h[3]) * 0.14 : 0, q);
      this.slew.step(spinning ? 0 : -c.driftDir * 0.13 * c.slide, q);
    }
    this.bottomed = 0;
    if (this.heave.x < -0.095) {
      this.heave.x = -0.095;
      if (this.heave.v < -0.9) this.bottomed = -this.heave.v;
      this.heave.v *= -0.3;
    }
    this.pitch.x = clamp(this.pitch.x, -0.13, 0.13);
    this.roll.x = clamp(this.roll.x, -0.15, 0.15);
    m.body.position.y = this.heave.x;
    m.body.rotation.set(this.pitch.x, this.slew.x, this.roll.x, 'YXZ');

    // ---- wheels
    const slideAngle = speed > 4 && !spinning ? Math.atan2(-side, Math.abs(fwd)) - this.slew.x : 0;
    // Opposite lock: in a slide the front wheels point where the car is going.
    const wantSteer = c.slide > 0.25 ? clamp(slideAngle * 1.05 - f.steer * 0.1, -0.62, 0.62) : -f.steer * (0.52 - 0.3 * smooth(8, 42, speed));
    this.steerVis += (wantSteer - this.steerVis) * Math.min(1, dt * 13);
    const launch = c.grounded && f.throttle > 0.6 && fwd < 10 ? 1 - fwd / 10 : 0;
    const lock = f.brake > 0.7 && fwd > 6 ? 1 : 0;
    const r = m.wheelRadius;
    for (let i = 0; i < 4; i++) {
      const w = homes[i], front = i < 2, right = i % 2 === 1;
      let rate = fwd / r;
      if (!front) rate += launch * 55 + (c.slide > 0.4 ? 18 : 0);
      if (lock) rate *= front ? 0.35 : 0.6;
      this.spin[i] = (this.spin[i] + rate * dt) % (Math.PI * 200);
      E.set(0, (front ? this.steerVis : 0) + (this.slew.x * (front ? 0.9 : 0.9)) + (right ? Math.PI : 0), this.camber(c, i), 'YXZ');
      // Wheels move with the body's slew so they stay in their arches.
      const wx = w[0] * Math.cos(this.slew.x) + w[2] * Math.sin(this.slew.x), wz = w[2] * Math.cos(this.slew.x) - w[0] * Math.sin(this.slew.x);
      this.flat[i].compose(P.set(wx, w[1] + h[i], wz), Q.setFromEuler(E), WIDE.set(m.wheelWide[front ? 0 : 1], 1, 1));
      this.mats[i].copy(this.flat[i]).multiply(R.makeRotationX((right ? -1 : 1) * this.spin[i]));
      m.setWheel(i, this.mats[i]);
      this.flat[i].multiply(this.blurOut);
    }
    m.setBlur(smooth(12, 30, Math.abs(fwd) + launch * 20), this.flat);

    // ---- lights, shield, flames
    const toCam = V.subVectors(f.cam, m.root.position).normalize();
    m.setLights(f.brake > 0.1 && fwd > -1 ? 1 : 0, f.mounted ? 0 : toCam.x * s + toCam.z * co);
    m.setBeams(c.grounded && camDist < 160);
    m.shield.visible = c.shieldTime > 0;
    m.flame.visible = c.boostTime > 0;
    if (m.flame.visible) for (const jet of m.flame.children) {
      const k = 0.8 + Math.random() * 0.5;
      jet.scale.set(k, k, 0.7 + Math.random() * 0.7 + Math.min(1, c.boostTime) * 0.4);
    }
    if (this.tag) this.tag.visible = f.showTag && camDist < 130;

    // ---- tyres: smoke, dust, rubber
    this.slip = c.grounded ? Math.max(smooth(2.2, 9, Math.abs(side)), launch * 0.8, lock * 0.75, spinning ? 0.8 : 0) : 0;
    if (!f.fx || !near) {
      this.liftPens(f.skids);
      return;
    }
    const fx = f.fx;
    const soft = c.offroad || this.snowy;
    if (f.skids) {
      for (let i = 0; i < 4; i++) {
        const w = homes[i], front = i < 2;
        const amount = !c.grounded ? 0 : soft ? (speed > 3 ? 0.3 + this.slip * 0.4 : 0) : front ? Math.max(lock * 0.5, smooth(5, 12, Math.abs(side)) * 0.45, spinning ? 0.6 : 0) : this.slip * 0.8;
        if (!amount) { f.skids.mark(this.key + i, 0, 0, 0, 0); continue; }
        const lx = w[0], lz = w[2];
        f.skids.mark(this.key + i, c.x + s * lz + co * lx, c.y + h[i], c.z + co * lz - s * lx, amount, 0.23);
      }
    }
    this.smokeAcc += dt * 60;
    const budget = f.own ? 1 : 0.5;
    for (; this.smokeAcc >= 1; this.smokeAcc--) {
      const i = 2 + (Math.random() < 0.5 ? 1 : 0);
      const at = (k: number): [number, number, number] => {
        const w = homes[k];
        return [c.x + s * (w[2] - 0.15) + co * w[0], c.y + h[k] + 0.03, c.z + co * (w[2] - 0.15) - s * w[0]];
      };
      // A plume of water behind every wheel.
      if (this.rainy && c.grounded && !c.offroad && speed > 9 && Math.random() < smooth(8, 34, speed) * budget) {
        const [x, y, z] = at(Math.random() < 0.7 ? i : i - 2);
        fx.plume(x, y, z, c.vx, c.vz, smooth(8, 45, speed) * (f.mounted ? 0.4 : 1));
      }
      if (soft && c.grounded && speed > 6) {
        if (Math.random() < (0.25 + smooth(8, 30, speed) * 0.6 + this.slip * 0.4) * budget) {
          const [x, y, z] = at(Math.random() < 0.75 ? i : i - 2);
          fx.dust(x, y, z, c.vx - s * 5, c.vz - co * 5, c.offroad ? 0.5 + this.slip * 0.5 : 0.2);
        }
        if (c.offroad) m.u.uDirt.value = Math.min(1, m.u.uDirt.value + 0.0022);
      } else if (this.slip > 0.12 && Math.random() < (0.3 + this.slip) * budget * (0.3 + 0.7 * smooth(1, 9, speed))) {
        const [x, y, z] = at(lock && Math.random() < 0.6 ? i - 2 : i);
        fx.tyreSmoke(x, y, z, c.vx, c.vz, this.slip, DRIFT_TINT[c.driftLevel] ?? undefined);
        if (c.driftLevel > 0 && Math.random() < 0.3) fx.burst(x, y + 0.05, z, ['#fff', '#4fa8ff', '#ff9020', '#b45cff'][c.driftLevel], 1, 5);
      }
      if (c.health < 0.65 && Math.random() < (0.75 - c.health) * budget) {
        fx.engineSmoke(c.x + s * 1.5, c.y + 0.9, c.z + co * 1.5, c.vx, c.vz, 1 - smooth(0.3, 0.65, c.health));
      }
      if (c.health < CAR.burning && Math.random() < (1 - c.health * 2.2) * budget * (f.mounted ? 0.5 : 1)) {
        // Seen from the driver's seat the flames stay low enough to see the road.
        const ahead = f.mounted ? 1.95 : 1.55;
        fx.fire(c.x + s * ahead, c.y + (f.mounted ? 0.55 : 0.8), c.z + co * ahead, c.vx, c.vz);
      }
      if (c.repairTime > 0 && Math.random() < 0.5) fx.sparks(c.x + s * (Math.random() * 3 - 1.5) + co * 0.9, c.y + 0.5, c.z + co * (Math.random() * 3 - 1.5) - s * 0.9, c.vx, 1.5, c.vz, 2, 2);
      // Scraping along a guard rail.
      const p = this.track.main;
      const gap = this.track.main.width / 2 - Math.abs(c.lateral);
      if (c.path === 0 && p.barrier[c.hint] && gap < 1.12 && Math.abs(fwd) > 9 && Math.random() < 0.8) {
        const d = Math.sign(c.lateral);
        const rx = -p.tz[c.hint] * d, rz = p.tx[c.hint] * d;
        const l = (Math.random() - 0.5) * 3.6;
        fx.sparks(c.x + rx * 0.98 + s * l, c.y + 0.4 + Math.random() * 0.35, c.z + rz * 0.98 + co * l, c.vx * 0.55 - rx * 2, 1.5, c.vz * 0.55 - rz * 2, 2, 2.6);
      }
    }
    // Unburnt fuel popping in the exhaust when you lift off at speed.
    if (this.lastThrottle > 0.7 && f.throttle < 0.2 && speed > 22) this.popAcc = 0.3;
    this.lastThrottle = f.throttle;
    if (this.popAcc > 0) {
      this.popAcc -= dt;
      if (Math.random() < 0.22) for (const e of m.anchors.exhausts.slice(0, 2)) {
        for (let k = 0; k < 3; k++) fx.exhaust(c.x + s * (e[2] - 0.1) + co * e[0], c.y + e[1], c.z + co * (e[2] - 0.1) - s * e[0], c.vx - s * 3, 0.2, c.vz - co * 3, false);
      }
    }
    if (this.bottomed && !soft && speed > 10) fx.sparks(c.x - s * 1.2, c.y + 0.08, c.z - co * 1.2, c.vx * 0.6, 1, c.vz * 0.6, 14, 3);
  }

  private liftPens(sk: SkidMarks | null) {
    if (sk) for (let i = 0; i < 4; i++) sk.mark(this.key + i, 0, 0, 0, 0);
  }

  /** Bent suspension: a wheel near a crumpled corner stands crooked. */
  private camber(c: CarState, i: number) {
    const end = i < 2 ? c.hurtF : c.hurtB, side = i % 2 ? c.hurtR : c.hurtL;
    const bent = Math.min(0.24, Math.max(0, end * 0.5 + side - 0.2) * 0.3);
    return i % 2 ? -bent : bent;
  }

  /** Angle of the front wheels, + = left. */
  get steering() { return this.steerVis; }

  /** Body lean, for the camera. */
  get lean() { return this.roll.x; }

  dispose() {
    this.model.dispose();
    this.scene.remove(this.model.root);
    if (this.tag) {
      (this.tag.material as THREE.SpriteMaterial).map?.dispose();
      this.tag.material.dispose();
    }
  }
}
const E = new THREE.Euler();
const P = new THREE.Vector3();
const V = new THREE.Vector3();
const Q = new THREE.Quaternion();
const R = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1), WIDE = new THREE.Vector3();

function makeTag(name: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'italic 700 34px "Barlow Condensed", "Segoe UI", system-ui, sans-serif';
  const label = name.length > 16 ? `${name.slice(0, 15)}…` : name;
  const w = Math.min(312, g.measureText(label).width + 52);
  g.fillStyle = 'rgba(8,10,14,0.55)';
  g.beginPath();
  g.roundRect((320 - w) / 2, 10, w, 44, 22);
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.arc((320 - w) / 2 + 22, 32, 7, 0, 7);
  g.fill();
  g.fillStyle = '#fff';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(label, (320 - w) / 2 + 37, 33, 260);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false }));
  s.scale.set(0.2, 0.04, 1);
  s.renderOrder = 20;
  return s;
}
