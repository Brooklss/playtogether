/**
 * GPU-friendly particles: one THREE.Points draw call for all dust, sparks,
 * boost flames, explosions, snow and smoke. Particles live in a ring buffer
 * sized by the quality preset's particle budget.
 */
import * as THREE from 'three';

export interface ParticleOpts {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life: number;
  size: number;
  color: THREE.ColorRepresentation;
  /** Additive (glowy) vs normal blending is per system; this fades alpha. */
  alpha?: number;
  gravity?: number;
  drag?: number;
  grow?: number;
}

const VERT = `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uScale;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(-mv.z, 0.1);
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float a = vAlpha * smoothstep(0.5, 0.15, d);
    gl_FragColor = vec4(vColor, a);
    #include <colorspace_fragment>
  }`;

class ParticleSystem {
  readonly points: THREE.Points;
  private n: number;
  private pos: Float32Array;
  private vel: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private baseAlpha: Float32Array;
  private phys: Float32Array; // gravity, drag, grow
  private next = 0;
  private geo: THREE.BufferGeometry;
  private uniforms = { uScale: { value: 400 } };

  constructor(count: number, additive: boolean) {
    this.n = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    this.alpha = new Float32Array(count);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count).fill(1);
    this.baseAlpha = new Float32Array(count);
    this.phys = new Float32Array(count * 3);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  emit(o: ParticleOpts) {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.pos[i * 3] = o.x; this.pos[i * 3 + 1] = o.y; this.pos[i * 3 + 2] = o.z;
    this.vel[i * 3] = o.vx ?? 0; this.vel[i * 3 + 1] = o.vy ?? 0; this.vel[i * 3 + 2] = o.vz ?? 0;
    const c = tmpColor.set(o.color);
    this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
    this.size[i] = o.size;
    this.life[i] = o.life;
    this.maxLife[i] = o.life;
    this.baseAlpha[i] = o.alpha ?? 1;
    this.phys[i * 3] = o.gravity ?? 0;
    this.phys[i * 3 + 1] = o.drag ?? 0;
    this.phys[i * 3 + 2] = o.grow ?? 0;
  }

  update(dt: number, viewportHeight: number) {
    this.uniforms.uScale.value = viewportHeight * 0.9;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = i * 3;
      const drag = Math.max(0, 1 - this.phys[k + 1] * dt);
      this.vel[k] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - this.phys[k] * dt;
      this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] += this.phys[k + 2] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = this.baseAlpha[i] * Math.min(1, t * 2.5);
    }
    for (const name of ['position', 'aColor', 'aSize', 'aAlpha']) (this.geo.attributes[name] as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

const tmpColor = new THREE.Color();

export class Effects {
  readonly glow: ParticleSystem;
  readonly smoke: ParticleSystem;
  private rings: { mesh: THREE.Mesh; t: number; dur: number; max: number }[] = [];
  private ringGeo = new THREE.RingGeometry(0.85, 1, 48);
  private weather: 'snow' | 'dust' | 'none';
  private weatherAcc = 0;

  constructor(private scene: THREE.Scene, budget: number, weather: 'snow' | 'dust' | 'none' | undefined) {
    this.glow = new ParticleSystem(Math.max(64, Math.floor(budget * 0.45)), true);
    this.smoke = new ParticleSystem(Math.max(64, Math.floor(budget * 0.55)), false);
    scene.add(this.glow.points, this.smoke.points);
    this.weather = weather ?? 'none';
    this.budget = budget;
  }
  private budget: number;

  /** Expanding ring (shockwave, item pickup). */
  ring(x: number, y: number, z: number, color: THREE.ColorRepresentation, max: number, dur: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.5, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0, dur, max });
  }

  explosion(x: number, y: number, z: number, color = '#ffa040') {
    const n = Math.min(40, this.budget / 30);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const s = 8 + Math.random() * 14;
      const r = Math.sqrt(1 - u * u);
      this.glow.emit({ x, y, z, vx: Math.cos(a) * r * s, vy: Math.abs(u) * s, vz: Math.sin(a) * r * s, life: 0.5 + Math.random() * 0.4, size: 2.5, color: i % 3 ? color : '#fff3b0', gravity: 12, drag: 2 });
      this.smoke.emit({ x, y, z, vx: Math.cos(a) * s * 0.3, vy: 2 + Math.random() * 3, vz: Math.sin(a) * s * 0.3, life: 1.2 + Math.random(), size: 3, color: '#555560', alpha: 0.5, drag: 1.5, grow: 4 });
    }
  }

  sparks(x: number, y: number, z: number, color: THREE.ColorRepresentation, n = 10) {
    for (let i = 0; i < n; i++) {
      this.glow.emit({ x, y, z, vx: (Math.random() - 0.5) * 12, vy: Math.random() * 8, vz: (Math.random() - 0.5) * 12, life: 0.3 + Math.random() * 0.3, size: 0.9, color, gravity: 25 });
    }
  }

  update(dt: number, cam: THREE.Vector3, viewportHeight: number) {
    // Ambient weather around the camera.
    if (this.weather !== 'none') {
      this.weatherAcc += dt * (this.weather === 'snow' ? this.budget * 0.12 : this.budget * 0.03);
      while (this.weatherAcc >= 1) {
        this.weatherAcc--;
        const x = cam.x + (Math.random() - 0.5) * 120;
        const z = cam.z + (Math.random() - 0.5) * 120;
        if (this.weather === 'snow') this.smoke.emit({ x, y: cam.y + 15 + Math.random() * 15, z, vx: 1.5, vy: -4, vz: 0.5, life: 6, size: 0.35, color: '#ffffff', alpha: 0.9 });
        else this.smoke.emit({ x, y: cam.y - 2 + Math.random() * 6, z, vx: 6, vy: 0.3, vz: 2, life: 3, size: 2.5, color: '#e8c79a', alpha: 0.18, grow: 1 });
      }
    }
    this.glow.update(dt, viewportHeight);
    this.smoke.update(dt, viewportHeight);
    for (const r of this.rings) {
      r.t += dt;
      const k = r.t / r.dur;
      const s = 1 + k * r.max;
      r.mesh.scale.set(s, s, s);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
    }
    this.rings = this.rings.filter((r) => {
      if (r.t < r.dur) return true;
      this.scene.remove(r.mesh);
      (r.mesh.material as THREE.Material).dispose();
      return false;
    });
  }

  dispose() {
    this.glow.dispose();
    this.smoke.dispose();
    this.ringGeo.dispose();
    for (const r of this.rings) (r.mesh.material as THREE.Material).dispose();
  }
}
