/**
 * Effects: pooled particles, spark streaks, hit flashes, floor rings, swing
 * trails, projectile visuals and the screen overlays for Crown Arts and KOs.
 * Everything is allocated up front; update() only writes into buffers.
 */
import * as THREE from 'three';
import type { Projectile, ProjectileKind } from '../sim/types';
import { Bin } from './bin';
import type { RenderCore } from '../../../platform/render/renderCore';

// ---------------------------------------------------------------- textures

function canvasTex(bin: Bin, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = bin.add(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const softDot = (g: CanvasRenderingContext2D, s: number) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, s, s);
};

const starTex = (g: CanvasRenderingContext2D, s: number) => {
  softDot(g, s);
  g.translate(s / 2, s / 2);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0 ? s * 0.5 : s * 0.3;
    g.save();
    g.rotate((i / 8) * Math.PI * 2 + 0.2);
    g.beginPath();
    g.moveTo(0, -s * 0.035); g.lineTo(long, 0); g.lineTo(0, s * 0.035);
    g.closePath(); g.fill();
    g.restore();
  }
};

const shieldTex = (g: CanvasRenderingContext2D, s: number) => {
  g.translate(s / 2, s / 2);
  const hex = (r: number) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); };
  const f = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.45);
  f.addColorStop(0, 'rgba(255,255,255,0.05)'); f.addColorStop(0.8, 'rgba(255,255,255,0.35)'); f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f; hex(s * 0.44); g.fill();
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = s * 0.035; hex(s * 0.4); g.stroke();
  g.lineWidth = s * 0.012; hex(s * 0.3); g.stroke();
};

const hexTex = (g: CanvasRenderingContext2D, s: number) => {
  g.translate(s / 2, s / 2);
  const hex = (r: number) => { g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); };
  const f = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.5);
  f.addColorStop(0, 'rgba(255,255,255,0.35)'); f.addColorStop(0.6, 'rgba(255,255,255,0.12)'); f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f; g.fillRect(-s / 2, -s / 2, s, s);
  g.fillStyle = 'rgba(255,255,255,0.55)'; hex(s * 0.3); g.fill();
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = s * 0.06; hex(s * 0.3); g.stroke();
};

const ringTex = (g: CanvasRenderingContext2D, s: number) => {
  const r = g.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.7, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, s, s);
};

const smokeTex = (g: CanvasRenderingContext2D, s: number) => {
  for (let i = 0; i < 7; i++) {
    const x = s * (0.3 + 0.4 * Math.sin(i * 2.1) * 0.5 + 0.2), y = s * (0.35 + 0.3 * Math.cos(i * 1.7) * 0.5 + 0.15), rr = s * (0.18 + (i % 3) * 0.05);
    const r = g.createRadialGradient(x, y, 0, x, y, rr);
    r.addColorStop(0, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }
};

// ---------------------------------------------------------------- particles

const VERT = /* glsl */ `
attribute float size; attribute float alpha; attribute vec3 tint;
varying vec3 vC; varying float vA;
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
  vC = tint; vA = alpha;
}`;
const FRAG = /* glsl */ `
uniform sampler2D map;
varying vec3 vC; varying float vA;
void main() {
  vec4 t = texture2D(map, gl_PointCoord);
  if (t.a * vA < 0.01) discard;
  gl_FragColor = vec4(vC, t.a * vA);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface PartOpts { size?: number; grow?: number; life?: number; speed?: number; up?: number; grav?: number; drag?: number; spread?: number; alpha?: number; dirX?: number; vz?: number }

class Particles {
  readonly points: THREE.Points;
  readonly mat: THREE.ShaderMaterial;
  private n: number;
  private next = 0;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array; private s0: Float32Array; private s1: Float32Array;
  private a0: Float32Array; private grav: Float32Array; private drag: Float32Array;
  private geo: THREE.BufferGeometry;
  private alive = 0;

  constructor(bin: Bin, n: number, map: THREE.Texture, additive: boolean) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.s0 = new Float32Array(n); this.s1 = new Float32Array(n);
    this.a0 = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    this.geo = bin.add(new THREE.BufferGeometry());
    const attr = (a: Float32Array, k: number) => { const b = new THREE.BufferAttribute(a, k); b.setUsage(THREE.DynamicDrawUsage); return b; };
    this.geo.setAttribute('position', attr(this.pos, 3));
    this.geo.setAttribute('tint', attr(this.col, 3));
    this.geo.setAttribute('size', attr(this.size, 1));
    this.geo.setAttribute('alpha', attr(this.alpha, 1));
    this.mat = bin.add(new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, uScale: { value: 400 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
  }

  emit(x: number, y: number, z: number, count: number, color: THREE.Color, o: PartOpts = {}) {
    const sp = o.speed ?? 2, spread = o.spread ?? Math.PI * 2;
    for (let c = 0; c < count; c++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const a = (o.dirX !== undefined ? (o.dirX > 0 ? 0 : Math.PI) : Math.PI / 2) + (Math.random() - 0.5) * spread;
      const v = sp * (0.35 + Math.random() * 0.65);
      this.pos[i * 3] = x + (Math.random() - 0.5) * 0.1;
      this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * 0.1;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.2;
      this.vel[i * 3] = Math.cos(a) * v;
      this.vel[i * 3 + 1] = Math.sin(a) * v + (o.up ?? 0);
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * (o.vz ?? v * 0.6);
      this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
      const life = (o.life ?? 0.6) * (0.6 + Math.random() * 0.6);
      this.life[i] = life; this.max[i] = life;
      this.s0[i] = (o.size ?? 0.12) * (0.6 + Math.random() * 0.8);
      this.s1[i] = this.s0[i] * (o.grow ?? 1);
      this.a0[i] = o.alpha ?? 1;
      this.grav[i] = o.grav ?? 0;
      this.drag[i] = o.drag ?? 1.5;
    }
    this.alive = this.n;
  }

  update(dt: number) {
    if (this.alive === 0) return;
    let any = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      any++;
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      const dr = Math.exp(-this.drag[i] * dt);
      const o = i * 3;
      this.vel[o] *= dr; this.vel[o + 1] = this.vel[o + 1] * dr + this.grav[i] * dt; this.vel[o + 2] *= dr;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      if (this.pos[o + 1] < 0.01) { this.pos[o + 1] = 0.01; this.vel[o + 1] *= -0.3; }
      this.size[i] = this.s1[i] + (this.s0[i] - this.s1[i]) * k;
      this.alpha[i] = this.a0[i] * Math.min(1, k * 2.5) * (k > 0.9 ? (1 - k) * 10 : 1);
    }
    this.alive = any;
    for (const name of ['position', 'tint', 'size', 'alpha']) (this.geo.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
  }

  clear() { this.life.fill(0); this.alive = this.n; }
}

// ---------------------------------------------------------------- streaks

class Streaks {
  readonly mesh: THREE.InstancedMesh;
  private n = 96;
  private next = 0;
  private d: Float32Array; // x y z vx vy life max len r g b
  private m = new THREE.Matrix4();
  private c = new THREE.Color();
  private alive = 0;

  constructor(bin: Bin) {
    const geo = bin.add(new THREE.PlaneGeometry(1, 1).translate(-0.5, 0, 0));
    const mat = bin.add(new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh = new THREE.InstancedMesh(geo, mat, this.n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.d = new Float32Array(this.n * 11);
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < this.n; i++) { this.mesh.setMatrixAt(i, this.m); this.mesh.setColorAt(i, this.c.setRGB(0, 0, 0)); }
  }

  emit(x: number, y: number, z: number, count: number, color: THREE.Color, speed: number, dirX: number, spread: number) {
    for (let k = 0; k < count; k++) {
      const i = this.next, o = i * 11;
      this.next = (this.next + 1) % this.n;
      const a = (dirX >= 0 ? 0 : Math.PI) + (Math.random() - 0.5) * spread;
      const v = speed * (0.5 + Math.random() * 0.8);
      const life = 0.14 + Math.random() * 0.16;
      this.d.set([x, y, z + 0.3, Math.cos(a) * v, Math.sin(a) * v, life, life, 0.15 + Math.random() * 0.25, color.r, color.g, color.b], o);
    }
    this.alive = this.n;
  }

  update(dt: number) {
    if (!this.alive) return;
    let any = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 11, d = this.d;
      if (d[o + 5] <= 0) continue;
      any++;
      d[o + 5] -= dt;
      const k = Math.max(0, d[o + 5] / d[o + 6]);
      d[o + 4] -= 9 * dt;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt;
      const sp = Math.hypot(d[o + 3], d[o + 4]) || 1;
      const cx = -d[o + 3] / sp, sy = -d[o + 4] / sp; // streak points back along its path
      const len = d[o + 7] * (0.4 + k), w = 0.035 * k + 0.01;
      this.m.set(cx * len, -sy * w, 0, d[o], sy * len, cx * w, 0, d[o + 1], 0, 0, 1, d[o + 2], 0, 0, 0, 1);
      if (k <= 0) this.m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.c.setRGB(d[o + 8] * k * 2, d[o + 9] * k * 2, d[o + 10] * k * 2));
    }
    this.alive = any + (any ? 0 : 1);
    if (!any) { this.m.makeScale(0, 0, 0); for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, this.m); this.alive = 0; }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { for (let i = 0; i < this.n; i++) this.d[i * 11 + 5] = 0; this.alive = 1; }
}

// ---------------------------------------------------------------- flashes

interface Flash { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number; size: number; grow: number; spin: number; floor: boolean }

// ---------------------------------------------------------------- trails

/** A ribbon between two moving points (an elbow and fist, a knee and toe) over the last frames. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private n = 14;
  private pts: Float32Array; // base xyz, tip xyz per sample
  private on: Float32Array;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private live = false;

  constructor(bin: Bin, private color: THREE.Color) {
    const n = this.n;
    this.pts = new Float32Array(n * 6);
    this.on = new Float32Array(n);
    const geo = bin.add(new THREE.BufferGeometry());
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 6), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(n * 6), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage); this.col.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('color', this.col);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    geo.setIndex(idx);
    const mat = bin.add(new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  /** Push this frame's ends. `strength` 0 lets the trail fade out. */
  push(base: THREE.Vector3, tip: THREE.Vector3, strength: number) {
    const n = this.n, p = this.pts;
    p.copyWithin(6, 0, (n - 1) * 6);
    this.on.copyWithin(1, 0, n - 1);
    p[0] = base.x; p[1] = base.y; p[2] = base.z + 0.05; p[3] = tip.x; p[4] = tip.y; p[5] = tip.z + 0.05;
    this.on[0] = strength;
    if (!this.live && strength > 0) {
      // Start collapsed at the current position rather than from old samples.
      for (let i = 1; i < n; i++) { p.copyWithin(i * 6, 0, 6); this.on[i] = 0; }
    }
    let any = false;
    const pa = this.pos.array as Float32Array, ca = this.col.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const k = this.on[i] * (1 - i / (n - 1));
      if (this.on[i] > 0) any = true;
      for (let j = 0; j < 6; j++) pa[i * 6 + j] = p[i * 6 + j];
      const kb = k * 0.25, kt = k * 1.4;
      ca[i * 6] = this.color.r * kb; ca[i * 6 + 1] = this.color.g * kb; ca[i * 6 + 2] = this.color.b * kb;
      ca[i * 6 + 3] = this.color.r * kt; ca[i * 6 + 4] = this.color.g * kt; ca[i * 6 + 5] = this.color.b * kt;
    }
    this.live = any;
    this.mesh.visible = any;
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }

  clear() { this.on.fill(0); this.live = false; this.mesh.visible = false; }
}

// ---------------------------------------------------------------- projectiles

interface ProjView { id: number; kind: ProjectileKind; owner: number; group: THREE.Group; seen: boolean; age: number; bees?: { geo: THREE.BufferGeometry; seeds: Float32Array; pos: Float32Array; alpha: Float32Array }; parts: THREE.Object3D[]; lastX: number; dir: number }

// ---------------------------------------------------------------- the whole lot

export class Fx {
  readonly group = new THREE.Group();
  private bin = new Bin();
  private glow: Particles;
  private soft: Particles;
  private streaks: Streaks;
  private flashes: Flash[] = [];
  private starTex: THREE.Texture; private shieldTex: THREE.Texture; private ringTex: THREE.Texture; private smokeTex: THREE.Texture; private dotTex: THREE.Texture; private hexTex: THREE.Texture;
  private projs = new Map<number, ProjView>();
  private tmpC = new THREE.Color();
  private white = new THREE.Color(1, 1, 1);
  // shared projectile assets
  private torus: THREE.BufferGeometry; private orbGeo: THREE.BufferGeometry; private shellGeo: THREE.BufferGeometry; private glassGeo: THREE.BufferGeometry;
  private caseGeo: THREE.BufferGeometry; private bandGeo: THREE.BufferGeometry; private rockGeo: THREE.BufferGeometry; private planeGeo: THREE.BufferGeometry; private beeMat: THREE.ShaderMaterial;
  /** Per-owner projectile materials, in that player's glow colour. */
  private ownMats: Record<string, THREE.Material>[] = [];
  /** Screen overlays (children of the camera). */
  private dim: THREE.Mesh; private dimMat: THREE.MeshBasicMaterial;
  private flashQuad: THREE.Mesh; private flashMat: THREE.MeshBasicMaterial;
  private dimLevel = 0; private dimTarget = 0; private whiteLevel = 0;
  private crown: THREE.Mesh; private crownMat: THREE.MeshBasicMaterial; private crownT = 0; private crownX = 0; private crownY = 0;
  private time = 0;
  readonly budget: number;

  constructor(private core: RenderCore, scene: THREE.Scene, private camera: THREE.PerspectiveCamera, private ownerGlow: [THREE.Color, THREE.Color]) {
    scene.add(this.group);
    this.budget = Math.max(240, Math.min(1400, Math.round(core.preset.particleBudget * 0.6)));
    const b = this.bin;
    this.dotTex = canvasTex(b, 64, softDot);
    this.starTex = canvasTex(b, 128, starTex);
    this.shieldTex = canvasTex(b, 128, shieldTex);
    this.ringTex = canvasTex(b, 128, ringTex);
    this.smokeTex = canvasTex(b, 128, smokeTex);
    this.hexTex = canvasTex(b, 64, hexTex);
    this.glow = new Particles(b, this.budget, this.dotTex, true);
    this.soft = new Particles(b, Math.round(this.budget * 0.6), this.smokeTex, false);
    this.streaks = new Streaks(b);
    this.group.add(this.glow.points, this.soft.points, this.streaks.mesh);
    const plane = b.add(new THREE.PlaneGeometry(1, 1));
    this.planeGeo = plane;
    for (let i = 0; i < 12; i++) {
      const mat = b.add(new THREE.MeshBasicMaterial({ map: this.starTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
      const mesh = new THREE.Mesh(plane, mat);
      mesh.visible = false;
      mesh.renderOrder = 9;
      this.group.add(mesh);
      this.flashes.push({ mesh, mat, life: 0, max: 1, size: 1, grow: 1, spin: 0, floor: false });
    }
    // projectile shared bits
    this.torus = b.add(new THREE.TorusGeometry(1, 0.05, 6, 32));
    this.orbGeo = b.add(new THREE.IcosahedronGeometry(0.15, 2));
    this.shellGeo = b.add(new THREE.IcosahedronGeometry(0.24, 2));
    this.glassGeo = b.add(new THREE.CapsuleGeometry(0.07, 0.42, 3, 10).rotateZ(Math.PI / 2));
    this.caseGeo = b.add(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 12).rotateX(Math.PI / 2));
    this.bandGeo = b.add(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 12, 1, true).rotateX(Math.PI / 2));
    this.rockGeo = b.add(new THREE.DodecahedronGeometry(0.07, 0));
    for (const c of ownerGlow) {
      const basic = (col: THREE.Color, o: THREE.MeshBasicMaterialParameters = {}) => b.add(new THREE.MeshBasicMaterial({ color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, ...o }));
      const hot = c.clone().lerp(this.white, 0.55);
      this.ownMats.push({
        ring: basic(c.clone().multiplyScalar(1.3)),
        orbCore: b.add(new THREE.MeshBasicMaterial({ color: hot.clone().multiplyScalar(2.2), toneMapped: false })),
        orbShell: basic(c.clone(), { opacity: 0.45 }),
        glass: b.add(new THREE.MeshBasicMaterial({ color: hot.clone().multiplyScalar(2), toneMapped: false })),
        halo: basic(c.clone(), { map: this.dotTex }),
        caseBand: b.add(new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2), toneMapped: false })),
      });
    }
    this.ownMats[0].rock = this.ownMats[1].rock = b.add(new THREE.MeshLambertMaterial({ color: '#6f6a64' }));
    this.ownMats[0].case = this.ownMats[1].case = b.add(new THREE.MeshStandardMaterial({ color: '#9aa3ad', metalness: 0.8, roughness: 0.28 }));
    this.beeMat = b.add(new THREE.ShaderMaterial({
      uniforms: { map: { value: this.hexTex }, uScale: { value: 400 } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    // overlays
    this.dimMat = b.add(new THREE.MeshBasicMaterial({
      color: 0xffffff, depthTest: false, depthWrite: false, transparent: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, toneMapped: false,
    }));
    this.dim = new THREE.Mesh(plane, this.dimMat);
    this.dim.renderOrder = 1;
    this.dim.frustumCulled = false;
    this.dim.visible = false;
    this.flashMat = b.add(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.flashQuad = new THREE.Mesh(plane, this.flashMat);
    this.flashQuad.renderOrder = 999;
    this.flashQuad.frustumCulled = false;
    this.flashQuad.visible = false;
    camera.add(this.dim, this.flashQuad);
    // crown emblem: a ring of spikes
    const spikes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const h = i % 2 === 0 ? 0.55 : 0.38;
      spikes.push(new THREE.ConeGeometry(0.07, h, 4).translate(0, h / 2, 0).rotateY(a).translate(Math.sin(a) * 0.42, 0, Math.cos(a) * 0.42));
    }
    spikes.push(new THREE.TorusGeometry(0.42, 0.04, 5, 28).rotateX(Math.PI / 2));
    const crownGeo = b.add(mergeAll(spikes));
    this.crownMat = b.add(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.crown = new THREE.Mesh(crownGeo, this.crownMat);
    this.crown.visible = false;
    this.crown.renderOrder = 9;
    this.group.add(this.crown);
  }

  /** Is the multiply overlay up (Crown Art)? */
  get dimmed() { return this.dimLevel > 0.02; }

  // ---------------------------------------------------------- triggers

  emitGlow(x: number, y: number, z: number, n: number, color: THREE.Color, o?: PartOpts) { this.glow.emit(x, y, z, n, color, o); }
  emitSoft(x: number, y: number, z: number, n: number, color: THREE.Color, o?: PartOpts) { this.soft.emit(x, y, z, n, color, o); }

  private flash(x: number, y: number, z: number, tex: THREE.Texture, color: THREE.Color, size: number, life: number, grow: number, floor = false) {
    let f = this.flashes[0];
    for (const c of this.flashes) if (c.life <= 0) { f = c; break; } else if (c.life < f.life) f = c;
    f.mat.map = tex;
    f.mat.color.copy(color);
    f.life = f.max = life; f.size = size; f.grow = grow; f.spin = (Math.random() - 0.5) * 3; f.floor = floor;
    f.mesh.position.set(x, floor ? 0.02 : y, z);
    f.mesh.rotation.set(floor ? -Math.PI / 2 : 0, 0, Math.random() * Math.PI);
    f.mesh.visible = true;
  }

  hit(x: number, y: number, heavy: boolean, blocked: boolean, dir: number, color: THREE.Color) {
    if (blocked) {
      this.tmpC.set('#a6ecff');
      this.flash(x, y, 0.35, this.shieldTex, this.tmpC, heavy ? 1.3 : 0.9, 0.22, 1.25);
      this.streaks.emit(x, y, 0.3, heavy ? 10 : 6, this.tmpC, 5, -dir, 1.6);
      this.glow.emit(x, y, 0.3, 6, this.tmpC, { size: 0.08, life: 0.3, speed: 2 });
      return;
    }
    this.tmpC.copy(color).lerp(this.white, 0.45);
    this.flash(x, y, 0.4, this.starTex, this.tmpC, heavy ? 1.9 : 1.0, heavy ? 0.2 : 0.13, 1.5);
    this.flash(x, y, 0.38, this.ringTex, color, heavy ? 1.2 : 0.6, heavy ? 0.3 : 0.18, 3);
    this.streaks.emit(x, y, 0.3, heavy ? 22 : 11, this.tmpC, heavy ? 11 : 7, dir, 1.5);
    this.glow.emit(x, y, 0.3, heavy ? 16 : 7, color, { size: 0.1, life: 0.45, speed: heavy ? 4 : 2.5, grav: -4 });
    if (heavy) this.flash(x, 0, 0, this.ringTex, color, 1.4, 0.4, 3.5, true);
  }

  dust(x: number, n: number, color: THREE.Color, speed = 1.6, dirX?: number) {
    this.soft.emit(x, 0.08, 0, n, color, { size: 0.55, grow: 2.4, life: 0.7, speed, spread: dirX === undefined ? Math.PI * 0.9 : 1.2, dirX, up: 0.4, drag: 3.5, alpha: 0.55, vz: 1 });
  }

  floorRing(x: number, color: THREE.Color, size: number) { this.flash(x, 0, 0, this.ringTex, color, size, 0.5, 4, true); }

  burst(x: number, y: number, z: number, color: THREE.Color, n: number, size = 0.14) {
    this.glow.emit(x, y, z, n, color, { size, life: 0.7, speed: 3, grav: 1.5 });
    this.flash(x, y, z + 0.1, this.dotTex, color, 1.4, 0.3, 1.8);
  }

  crownArt(x: number, y: number, color: THREE.Color) {
    this.dimTarget = 1;
    this.crownT = 1.6;
    this.crownX = x; this.crownY = y;
    this.crownMat.color.copy(color).multiplyScalar(1.6);
    this.floorRing(x, color, 3);
    this.glow.emit(x, y, 0, 40, color, { size: 0.16, life: 1.1, speed: 3.5, up: 1.5, grav: 1 });
  }

  endCrown() { this.dimTarget = 0; }

  koFlash() { this.whiteLevel = 0.85; }

  // ---------------------------------------------------------- projectiles

  syncProjectiles(list: readonly Projectile[], dt: number) {
    for (const v of this.projs.values()) v.seen = false;
    for (const p of list) {
      let v = this.projs.get(p.id);
      if (!v || v.kind !== p.kind) {
        if (v) this.dropProj(v);
        v = this.makeProj(p);
        this.projs.set(p.id, v);
      }
      v.seen = true;
      this.animProj(v, p, dt);
    }
    for (const v of this.projs.values()) if (!v.seen) this.dropProj(v);
  }

  private makeProj(p: Projectile): ProjView {
    const g = new THREE.Group();
    const v: ProjView = { id: p.id, kind: p.kind, owner: p.owner, group: g, seen: true, age: 0, parts: [], lastX: p.x, dir: p.vx >= 0 ? 1 : -1 };
    const M = this.ownMats[p.owner] ?? this.ownMats[0];
    const add = (o: THREE.Object3D) => { g.add(o); v.parts.push(o); return o; };
    const glowC = this.ownerGlow[p.owner] ?? this.white;
    const tiles = (n: number, spread: number) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n), seeds = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const k = 0.6 + Math.random() * 0.6;
        col.set([glowC.r * k, glowC.g * k, glowC.b * k], i * 3);
        size[i] = (0.07 + Math.random() * 0.05) * spread; alpha[i] = 1;
        seeds.set([Math.random() * 6.28, 0.6 + Math.random() * 1.6, Math.random() * 6.28, Math.random()], i * 4);
      }
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('tint', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
      geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
      const pts = new THREE.Points(geo, this.beeMat);
      pts.frustumCulled = false;
      add(pts);
      v.bees = { geo, seeds, pos, alpha };
    };
    switch (p.kind) {
      case 'ring': {
        // A shockwave rolling along the floor: a flat ring, a standing crest and hopping debris.
        const flat = add(new THREE.Mesh(this.torus, M.ring)); flat.rotation.x = Math.PI / 2;
        const crest = add(new THREE.Mesh(this.torus, M.ring)); crest.rotation.y = Math.PI / 2;
        for (let i = 0; i < 5; i++) { const r = add(new THREE.Mesh(this.rockGeo, M.rock)); r.scale.setScalar(0.6 + Math.random() * 0.8); }
        break;
      }
      case 'orb': {
        add(new THREE.Mesh(this.orbGeo, M.orbCore));
        add(new THREE.Mesh(this.shellGeo, M.orbShell));
        const h = add(new THREE.Mesh(this.planeGeo, M.halo)); h.scale.setScalar(1.4);
        break;
      }
      case 'glass': {
        add(new THREE.Mesh(this.glassGeo, M.glass));
        const h = add(new THREE.Mesh(this.planeGeo, M.halo)); h.scale.set(1.5, 0.55, 1);
        break;
      }
      case 'smoke': tiles(40, 1.2); break;
      case 'swarm': tiles(34, 1); break;
      case 'hive': tiles(110, 1.1); break;
      case 'case': {
        const c = add(new THREE.Group());
        c.rotation.y = 0.7;
        c.add(new THREE.Mesh(this.caseGeo, M.case));
        for (const z of [-0.09, 0.09]) { const band = new THREE.Mesh(this.bandGeo, M.caseBand); band.position.z = z; c.add(band); }
        const h = add(new THREE.Mesh(this.planeGeo, M.halo)); h.scale.setScalar(0.9);
        break;
      }
    }
    this.group.add(g);
    this.glow.emit(p.x, Math.max(0.3, p.y), 0, 10, glowC, { size: 0.12, life: 0.4, speed: 2.5 });
    return v;
  }

  private animProj(v: ProjView, p: Projectile, dt: number) {
    v.age += dt;
    const t = v.age, g = v.group;
    if (Math.abs(p.vx) > 0.01) v.dir = p.vx > 0 ? 1 : -1;
    g.position.set(p.x, p.y, 0);
    const glowC = this.ownerGlow[v.owner] ?? this.white;
    switch (v.kind) {
      case 'ring': {
        g.position.y = 0.05;
        const ph = (t * 4) % 1;
        v.parts[0].scale.set(0.35 + ph * 0.35, 0.35 + ph * 0.35, 1.5);
        v.parts[0].position.y = 0.02;
        v.parts[1].scale.set(0.45 + Math.sin(t * 20) * 0.04, 0.45, 1.5);
        v.parts[1].position.y = 0;
        for (let i = 2; i < v.parts.length; i++) {
          const k = i - 2, q = (t * 3.2 + k * 0.21) % 1;
          const r = v.parts[i];
          r.position.set(-v.dir * (0.05 + q * 0.45), Math.max(0, Math.sin(q * Math.PI)) * (0.25 + k * 0.05), (k % 2 ? 1 : -1) * (0.08 + k * 0.03));
          r.rotation.set(t * 7 + k, t * 5, 0);
        }
        if (Math.random() < dt * 25) this.dust(p.x - v.dir * 0.3, 1, this.tmpC.set('#8a7c6a'), 0.8);
        break;
      }
      case 'orb':
        v.parts[0].scale.setScalar(1 + Math.sin(t * 9) * 0.08);
        v.parts[1].rotation.set(t * 1.3, t * 2, 0);
        v.parts[1].scale.setScalar(1 + Math.sin(t * 5) * 0.06);
        if (Math.random() < dt * 30) this.glow.emit(p.x - v.dir * 0.15, p.y, 0, 1, glowC, { size: 0.08, life: 0.5, speed: 0.4, grav: 1 });
        break;
      case 'glass':
        g.rotation.z = Math.atan2(p.vy, p.vx || v.dir);
        v.parts[0].scale.set(1 + Math.sin(t * 25) * 0.1, 1 + Math.sin(t * 31) * 0.15, 1);
        if (Math.random() < dt * 20) this.glow.emit(p.x, p.y, 0, 1, glowC, { size: 0.06, life: 0.3, speed: 1 });
        break;
      case 'case':
        v.parts[0].rotation.set(t * 3, 0.7, -v.dir * t * 11);
        if (Math.random() < dt * 20) this.glow.emit(p.x, p.y, 0, 1, glowC, { size: 0.07, life: 0.35, speed: 0.5 });
        break;
      case 'swarm': case 'hive': case 'smoke': {
        const b = v.bees!;
        const n = b.pos.length / 3;
        const wide = v.kind === 'hive' ? 1.4 : v.kind === 'smoke' ? 0.55 * Math.min(1, 0.4 + t * 3) : 0.5;
        const speed = v.kind === 'smoke' ? 0.8 : 3;
        for (let i = 0; i < n; i++) {
          const s = b.seeds, o = i * 4;
          const a = s[o] + t * s[o + 1] * speed, r = wide * (0.3 + s[o + 3] * 0.75);
          if (v.kind === 'hive') {
            // A wall: tiles lock into a loose grid that shimmers.
            const col = i % 10, row = Math.floor(i / 10);
            b.pos[i * 3] = (col - 4.5) * 0.1 + (row % 2) * 0.05 + Math.sin(t * 6 + s[o + 2]) * 0.03;
            b.pos[i * 3 + 1] = (row - 5) * 0.12 + Math.sin(t * 4 + i) * 0.03;
            b.pos[i * 3 + 2] = Math.sin(a) * 0.15;
          } else {
            b.pos[i * 3] = Math.cos(a) * r + Math.sin(t * 7 + s[o + 2]) * 0.05;
            b.pos[i * 3 + 1] = Math.sin(a * 1.3 + s[o + 2]) * r * 0.6 + Math.sin(t * 5 + i) * 0.04;
            b.pos[i * 3 + 2] = Math.sin(a + s[o + 2]) * r * 0.4;
          }
          b.alpha[i] = 0.6 + 0.4 * Math.sin(t * 9 + s[o + 2] * 3);
        }
        (b.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        (b.geo.getAttribute('alpha') as THREE.BufferAttribute).needsUpdate = true;
        break;
      }
    }
    v.lastX = p.x;
  }

  private dropProj(v: ProjView) {
    const glowC = this.ownerGlow[v.owner] ?? this.white;
    this.glow.emit(v.group.position.x, v.group.position.y, 0, 8, glowC, { size: 0.1, life: 0.35, speed: 2 });
    v.group.removeFromParent();
    v.bees?.geo.dispose();
    this.projs.delete(v.id);
  }

  /** Forget everything in flight (new round, rematch). */
  clear() {
    for (const v of [...this.projs.values()]) { v.group.removeFromParent(); v.bees?.geo.dispose(); }
    this.projs.clear();
    this.glow.clear(); this.soft.clear(); this.streaks.clear();
    for (const f of this.flashes) { f.life = 0; f.mesh.visible = false; }
    this.dimTarget = 0; this.dimLevel = 0; this.whiteLevel = 0; this.crownT = 0;
  }

  // ---------------------------------------------------------- per frame

  update(dt: number) {
    this.time += dt;
    const cam = this.camera;
    const ph = this.core.renderer.getPixelRatio() * innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    this.glow.mat.uniforms.uScale.value = ph;
    this.soft.mat.uniforms.uScale.value = ph;
    this.beeMat.uniforms.uScale.value = ph;
    this.glow.update(dt);
    this.soft.update(dt);
    this.streaks.update(dt);
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const k = Math.max(0, f.life / f.max);
      f.mesh.visible = f.life > 0;
      f.mesh.scale.setScalar(f.size * (1 + (1 - k) * (f.grow - 1)));
      f.mat.opacity = k * k;
      if (!f.floor) f.mesh.rotation.z += f.spin * dt;
    }
    // overlays sized to cover the view
    const d = 0.2, h = 2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * 1.05, w = h * cam.aspect;
    for (const q of [this.dim, this.flashQuad]) { q.position.set(0, 0, -d); q.scale.set(w, h, 1); }
    this.dimLevel += (this.dimTarget - this.dimLevel) * Math.min(1, dt * (this.dimTarget > this.dimLevel ? 8 : 3));
    this.dim.visible = this.dimLevel > 0.02;
    const lv = 1 - this.dimLevel * 0.68;
    this.dimMat.color.setRGB(lv, lv * 0.97, lv * 1.04);
    this.whiteLevel = Math.max(0, this.whiteLevel - dt * 1.6);
    this.flashQuad.visible = this.whiteLevel > 0.01;
    this.flashMat.opacity = this.whiteLevel;
    if (this.crownT > 0) {
      this.crownT -= dt;
      const k = Math.max(0, this.crownT / 1.6);
      this.crown.visible = this.crownT > 0;
      this.crown.position.set(this.crownX, this.crownY + 0.4 + (1 - k) * 0.9, 0);
      this.crown.rotation.y += dt * 2.5;
      this.crown.scale.setScalar(0.7 + (1 - k) * 0.9);
      this.crownMat.opacity = Math.min(1, (1 - k) * 6) * k;
      if (this.crownT <= 0) this.dimTarget = 0;
    }
  }

  dispose() {
    this.clear();
    this.dim.removeFromParent();
    this.flashQuad.removeFromParent();
    this.group.removeFromParent();
    this.bin.dispose();
  }
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = list.map((g) => { const n = g.index ? g.toNonIndexed() : g; if (n !== g) g.dispose(); n.deleteAttribute('uv'); return n; });
  let count = 0;
  for (const g of parts) count += g.getAttribute('position').count;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

