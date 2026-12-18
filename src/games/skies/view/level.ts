/**
 * Draws a Kindred Skies level: floating islands, clockwork, paper stage
 * props, switches, crystals, the sky and the Great Clock. Static blocks are
 * merged into a few meshes; moving ones get their own mesh.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { BodyRT, World } from '../sim/world';
import type { BodyDef, Style } from '../sim/types';

const STYLE_COLORS: Record<Style, [string, string]> = {
  grass: ['#7bd65a', '#8a5a3c'],
  stone: ['#a9b3c9', '#7d87a3'],
  wood: ['#c98b4e', '#9a643a'],
  brass: ['#e8b54c', '#b9852c'],
  metal: ['#5b6478', '#3c4356'],
  gate: ['#40485c', '#2a3040'],
  crystal: ['#9be7ff', '#6fb8ff'],
  cloud: ['#ffffff', '#e6ecff'],
  paper: ['#ff8fb1', '#ffffff'],
  paperB: ['#ffd166', '#ffffff'],
  paperC: ['#7ad7ff', '#ffffff'],
  crack: ['#c2b8a3', '#8f8574'],
  spikes: ['#ff4d6d', '#ffffff'],
  rubber: ['#ff5fa2', '#c23a7a'],
  gear: ['#d9a441', '#a87a26'],
};

/** Deterministic hash → 0..1 */
function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Box with a top colour and a side colour (vertex colours). */
function colorBox(w: number, h: number, d: number, top: string, side: string, seed = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const n = g.attributes.normal;
  const col = new Float32Array(n.count * 3);
  const ct = new THREE.Color(top), cs = new THREE.Color(side), c = new THREE.Color();
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i);
    c.copy(ny > 0.5 ? ct : cs);
    if (ny < -0.5) c.multiplyScalar(0.6);
    else if (ny <= 0.5) c.multiplyScalar(0.9 + 0.1 * Math.abs(n.getX(i)));
    c.multiplyScalar(0.94 + hash(seed + Math.floor(i / 6)) * 0.08);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function colorize(g: THREE.BufferGeometry, color: string) {
  const geo = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const col = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < geo.attributes.position.count; i++) col.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Geometry for one body, in its local space. */
function bodyGeometry(def: BodyDef, seed: number): THREE.BufferGeometry {
  const [w, h, d] = def.size;
  const style = def.style ?? 'stone';
  const [top, side] = STYLE_COLORS[style];
  if (def.shape === 'cyl') {
    const r = w / 2;
    const parts: THREE.BufferGeometry[] = [colorize(new THREE.CylinderGeometry(r, r, h, 40), side)];
    parts.push(colorize(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.04, 40).translate(0, h / 2 + 0.01, 0), top));
    if (style === 'gear' || style === 'brass') {
      const teeth = Math.round(r * 3);
      for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * Math.PI * 2;
        parts.push(colorize(new THREE.BoxGeometry(0.9, h * 0.8, 0.9).rotateY(-a).translate(Math.sin(a) * (r + 0.3), 0, Math.cos(a) * (r + 0.3)), side));
      }
      // Rings on the top face.
      parts.push(colorize(new THREE.TorusGeometry(r * 0.55, 0.12, 6, 40).rotateX(Math.PI / 2).translate(0, h / 2 + 0.03, 0), side));
    }
    return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  }
  if (style === 'grass') {
    const cap = colorBox(w + 0.25, 0.45, d + 0.25, top, '#5fb847', seed).translate(0, h / 2 - 0.2, 0);
    const dirt = colorBox(w, h - 0.4, d, side, side, seed + 7).translate(0, -0.2, 0);
    return mergeGeometries([cap, dirt])!;
  }
  if (style === 'wood') {
    // Planks.
    const parts: THREE.BufferGeometry[] = [];
    const along = w >= d;
    const n = Math.max(1, Math.round((along ? d : w) / 0.8));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n - 0.5;
      const shade = i % 2 ? top : '#d79a5c';
      const g = along ? colorBox(w, h, d / n - 0.06, shade, side, seed + i).translate(0, 0, f * d) : colorBox(w / n - 0.06, h, d, shade, side, seed + i).translate(f * w, 0, 0);
      parts.push(g);
    }
    return mergeGeometries(parts)!;
  }
  if (style === 'spikes') {
    const parts: THREE.BufferGeometry[] = [colorBox(w, 0.15, d, '#ffffff', '#ffffff').translate(0, -h / 2 + 0.07, 0)];
    const nx = Math.max(1, Math.round(w / 0.5)), nz = Math.max(1, Math.round(d / 0.5));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      parts.push(colorize(new THREE.ConeGeometry(0.2, h, 4).translate((i + 0.5) / nx * w - w / 2, 0.07, (j + 0.5) / nz * d - d / 2), (i + j) % 2 ? '#ff4d6d' : '#ffffff'));
    }
    return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  }
  if (style === 'paper' || style === 'paperB' || style === 'paperC') {
    // Cardboard with a white border on top.
    const body = colorBox(w, h, d, top, top, seed);
    const rim = colorBox(w + 0.12, 0.12, d + 0.12, '#ffffff', '#ffffff').translate(0, h / 2 - 0.04, 0);
    return mergeGeometries([body, rim])!;
  }
  return colorBox(w, h, d, top, side, seed);
}

/** Rocky cone under a floating island. */
function islandUnderside(def: BodyDef, seed: number) {
  const [w, h, d] = def.size;
  const r = Math.max(w, d) * 0.62;
  const depth = Math.min(w, d) * 0.7 + 3;
  const g = new THREE.ConeGeometry(r, depth, 8, 3).rotateX(Math.PI).toNonIndexed();
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // Wobble the rock (same corners get the same offset).
    const k = hash(Math.round(p.getX(i) * 3) * 7 + Math.round(p.getZ(i) * 3) * 13 + seed);
    if (y < depth / 2 - 0.01) {
      p.setX(i, p.getX(i) * (0.85 + k * 0.3));
      p.setZ(i, p.getZ(i) * (0.85 + k * 0.3));
    }
    const t = (y + depth / 2) / depth;
    c.set('#6b4a3a').lerp(new THREE.Color('#3d2d3f'), 1 - t);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
  g.translate(0, -h / 2 - depth / 2 + 0.2, 0);
  g.computeVertexNormals();
  return g;
}

/** Trees, bushes, flowers and rocks on top of an island (decor). */
function islandDecor(def: BodyDef, seed: number, avoid: (x: number, z: number) => boolean) {
  const [w, h, d] = def.size;
  const parts: THREE.BufferGeometry[] = [];
  const count = Math.round((w * d) / 40);
  for (let i = 0; i < count; i++) {
    const fx = (hash(seed + i * 3.1) - 0.5) * (w - 2);
    const fz = (hash(seed + i * 5.7) - 0.5) * (d - 2);
    const wx = def.pos[0] + fx, wz = def.pos[2] + fz;
    if (avoid(wx, wz)) continue;
    const kind = hash(seed + i * 9.3);
    // Keep the walking lane clear of anything big (flowers are fine).
    if (Math.abs(fx) < 5.5 && (kind < 0.6 || kind >= 0.85)) continue;
    const y = h / 2;
    if (kind < 0.3) {
      const s = 0.8 + hash(i + seed) * 0.8;
      parts.push(colorize(new THREE.CylinderGeometry(0.15 * s, 0.22 * s, 1.4 * s, 6).translate(fx, y + 0.7 * s, fz), '#7a4e33'));
      parts.push(colorize(new THREE.IcosahedronGeometry(1.0 * s, 0).translate(fx, y + 1.9 * s, fz), hash(i + 2) < 0.5 ? '#4fbf6a' : '#76d66b'));
      parts.push(colorize(new THREE.IcosahedronGeometry(0.7 * s, 0).translate(fx + 0.4 * s, y + 2.5 * s, fz - 0.2), '#8ee07a'));
    } else if (kind < 0.6) {
      parts.push(colorize(new THREE.IcosahedronGeometry(0.55, 0).scale(1, 0.7, 1).translate(fx, y + 0.3, fz), '#5cc265'));
    } else if (kind < 0.85) {
      const c = ['#ff6fa1', '#ffd166', '#ffffff', '#b39dff'][Math.floor(hash(i * 4 + seed) * 4)];
      parts.push(colorize(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 4).translate(fx, y + 0.2, fz), '#3f9a4a'));
      parts.push(colorize(new THREE.OctahedronGeometry(0.14, 0).translate(fx, y + 0.45, fz), c));
    } else {
      parts.push(colorize(new THREE.DodecahedronGeometry(0.5 + hash(i) * 0.4, 0).translate(fx, y + 0.25, fz), '#9aa3b8'));
    }
  }
  if (!parts.length) return null;
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

interface Dyn { body: BodyRT; mesh: THREE.Object3D; mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial; ice: THREE.Mesh | null }

export class LevelView {
  readonly group = new THREE.Group();
  private dyn: Dyn[] = [];
  private plates: { mesh: THREE.Mesh; base: number; signal: string; heavy: boolean; ring: THREE.Mesh }[] = [];
  private levers: { pivot: THREE.Object3D; signal: string; id: string }[] = [];
  private vents: { col: THREE.Mesh; parts: THREE.InstancedMesh; when?: string; h: number }[] = [];
  private shards!: THREE.InstancedMesh;
  private lamps: THREE.Mesh[] = [];
  private clockHands: THREE.Object3D[] = [];
  private sky!: THREE.Mesh;
  private clouds!: THREE.InstancedMesh;
  private disposables: { dispose(): void }[] = [];
  private iceGeo = new THREE.BoxGeometry(1, 1, 1);
  private iceMat = new THREE.MeshBasicMaterial({ color: '#bff3ff', transparent: true, opacity: 0.35, depthWrite: false });
  private m4 = new THREE.Matrix4();
  clockRunning = false;

  constructor(private core: RenderCore, private world: World, scene: THREE.Scene) {
    scene.add(this.group);
    this.buildSky();
    this.buildBodies();
    this.buildProps();
    this.buildClock();
  }

  private mat(o: Parameters<RenderCore['material']>[0]) {
    const m = this.core.material(o);
    this.disposables.push(m);
    return m;
  }

  private buildSky() {
    const geo = new THREE.SphereGeometry(1200, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color('#4f7dff') }, mid: { value: new THREE.Color('#9ec9ff') }, low: { value: new THREE.Color('#ffd6e8') } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP;
        void main(){ float h = normalize(vP).y; vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.7)) : mix(mid, low, pow(min(1.0, -h * 3.0), 0.6));
        vec3 sd = normalize(vec3(-0.5, 0.35, -0.8)); float sun = pow(max(0.0, dot(normalize(vP), sd)), 400.0) * 2.0 + pow(max(0.0, dot(normalize(vP), sd)), 8.0) * 0.25;
        gl_FragColor = vec4(c + vec3(1.0, 0.9, 0.7) * sun, 1.0); }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.group.add(this.sky);
    this.disposables.push(geo, mat);
    // Cloud sea and floating puffs.
    const puff = new THREE.IcosahedronGeometry(1, 1);
    const cloudMat = this.mat({ color: '#ffffff', flat: true, roughness: 1, emissive: '#d8e4ff', emissiveIntensity: 0.35 });
    const N = 260;
    this.clouds = new THREE.InstancedMesh(puff, cloudMat, N);
    const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const sea = i < 170;
      const x = (hash(i * 1.3) - 0.5) * (sea ? 520 : 700) - 50;
      const z = (hash(i * 2.9) - 0.5) * (sea ? 520 : 700) - 130;
      const y = sea ? -36 + hash(i * 5.1) * 6 : -10 + hash(i * 7.7) * 60;
      if (!sea && Math.abs(x + 50) < 60 && z > -230 && z < 20) continue;
      const r = sea ? 10 + hash(i * 3.3) * 14 : 4 + hash(i * 3.3) * 7;
      s.set(r * 1.6, r * 0.55, r);
      this.clouds.setMatrixAt(i, this.m4.compose(p.set(x, y, z), q, s));
    }
    this.clouds.instanceMatrix.needsUpdate = true;
    this.group.add(this.clouds);
    this.disposables.push(puff);
    // Far-away floating islands for depth.
    const far: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + hash(i) * 0.3;
      const dist = 170 + hash(i * 3) * 160;
      const x = -50 + Math.cos(a) * dist, z = -120 + Math.sin(a) * dist;
      const r = 6 + hash(i * 9) * 14;
      const y = -10 + hash(i * 11) * 40;
      far.push(colorize(new THREE.CylinderGeometry(r, r, 2, 7).translate(x, y, z), '#79c95a'));
      far.push(colorize(new THREE.ConeGeometry(r, r * 1.6, 7).rotateX(Math.PI).translate(x, y - 1 - r * 0.8, z), '#6b4a3a'));
    }
    const farGeo = mergeGeometries(far.map((g) => (g.index ? g.toNonIndexed() : g)))!;
    const farMesh = new THREE.Mesh(farGeo, this.mat({ vertexColors: true }));
    this.group.add(farMesh);
    this.disposables.push(farGeo);
  }

  private buildBodies() {
    const level = this.world.level;
    const isMoving = (d: BodyDef) => !!(d.move || d.spin || d.door || d.blink || d.crack);
    const groups = new Map<string, THREE.BufferGeometry[]>();
    const push = (key: string, g: THREE.BufferGeometry) => {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(g);
    };
    const avoid = (x: number, z: number) =>
      [...level.plates.map((p) => p.pos), ...level.levers.map((l) => l.pos), ...level.launches.flatMap((l) => [l.stomp, l.target]), ...level.vents.map((v) => v.pos), ...level.checkpoints.flatMap((c) => c.spawn)]
        .some((p) => Math.hypot(p[0] - x, p[2] - z) < 3);
    for (const b of this.world.bodies) {
      const def = b.def;
      const key = matKey(def.style ?? 'stone');
      const geo = bodyGeometry(def, b.index * 17);
      if (!isMoving(def)) {
        geo.applyMatrix4(this.m4.compose(new THREE.Vector3(...def.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), def.yaw ?? 0), new THREE.Vector3(1, 1, 1)));
        push(key, geo);
        if (def.style === 'grass' && def.float !== false) {
          push('rock', islandUnderside(def, b.index).translate(...def.pos));
          const deco = islandDecor(def, b.index * 31, avoid);
          if (deco) push('deco', deco.translate(...def.pos));
        }
        continue;
      }
      const mat = this.materialFor(key, true) as THREE.MeshStandardMaterial;
      let mesh: THREE.Object3D;
      if (def.style === 'gate') mesh = this.gateMesh(def, mat);
      else {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = m.receiveShadow = true;
        mesh = m;
        this.disposables.push(geo);
      }
      let ice: THREE.Mesh | null = null;
      if (def.freezable) {
        ice = new THREE.Mesh(this.iceGeo, this.iceMat);
        ice.scale.set(def.size[0] + 0.3, def.size[1] + 0.3, def.size[2] + 0.3);
        ice.visible = false;
        mesh.add(ice);
      }
      this.group.add(mesh);
      this.dyn.push({ body: b, mesh, mat, ice });
    }
    for (const [key, list] of groups) {
      const g = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)))!;
      const mesh = new THREE.Mesh(g, this.materialFor(key, false));
      mesh.receiveShadow = true;
      mesh.castShadow = key !== 'rock';
      this.group.add(mesh);
      this.disposables.push(g);
    }
  }

  private matCache = new Map<string, THREE.Material>();
  private materialFor(key: string, own: boolean) {
    if (!own && this.matCache.has(key)) return this.matCache.get(key)!;
    const metal = key === 'brass' || key === 'metal';
    const m = this.mat({ vertexColors: true, flat: key !== 'paper', roughness: metal ? 0.35 : key === 'paper' ? 0.95 : 0.85, metalness: metal ? 0.55 : 0 });
    if (!own) this.matCache.set(key, m);
    return m;
  }

  private gateMesh(def: BodyDef, mat: THREE.Material) {
    const [w, h, d] = def.size;
    const g = new THREE.Group();
    const parts: THREE.BufferGeometry[] = [];
    parts.push(colorBox(w, 0.35, d, '#2a3040', '#2a3040').translate(0, h / 2 - 0.17, 0));
    parts.push(colorBox(w, 0.35, d, '#2a3040', '#2a3040').translate(0, -h / 2 + 0.17, 0));
    const n = Math.max(3, Math.round(w / 0.55));
    for (let i = 0; i < n; i++) parts.push(colorize(new THREE.CylinderGeometry(0.09, 0.09, h, 6).translate((i + 0.5) / n * w - w / 2, 0, 0), '#4a5368'));
    parts.push(colorize(new THREE.TorusGeometry(Math.min(w, h) * 0.22, 0.12, 6, 20).translate(0, 0, d / 2 + 0.05), '#e8b54c'));
    const geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    g.add(mesh);
    this.disposables.push(geo);
    return g;
  }

  private buildProps() {
    const level = this.world.level;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      this.group.add(m);
      this.disposables.push(geo);
      return m;
    };
    const glowCyan = this.mat({ color: '#2ee6c8', emissive: '#2ee6c8', emissiveIntensity: 0.6, flat: false });
    const glowOrange = this.mat({ color: '#ff8a3d', emissive: '#ff8a3d', emissiveIntensity: 0.6, flat: false });
    const dark = this.mat({ color: '#3c4356', flat: false, roughness: 0.5, metalness: 0.4 });
    const brass = this.mat({ color: '#e8b54c', flat: false, roughness: 0.35, metalness: 0.6 });
    // Pressure plates.
    for (const p of level.plates) {
      add(new THREE.CylinderGeometry(1.25, 1.35, 0.12, 28), dark, p.pos[0], p.pos[1] + 0.06, p.pos[2]);
      const ring = add(new THREE.TorusGeometry(1.15, 0.07, 6, 32).rotateX(Math.PI / 2), p.heavy ? glowOrange : glowCyan, p.pos[0], p.pos[1] + 0.13, p.pos[2]);
      const top = add(new THREE.CylinderGeometry(1.0, 1.05, 0.2, 28), p.heavy ? glowOrange : glowCyan, p.pos[0], p.pos[1] + 0.12, p.pos[2]);
      if (p.heavy) add(new THREE.BoxGeometry(0.7, 0.18, 0.7), dark, p.pos[0], p.pos[1] + 0.3, p.pos[2]);
      this.plates.push({ mesh: top, base: p.pos[1] + 0.12, signal: p.signal, heavy: !!p.heavy, ring });
    }
    // Levers.
    for (const l of level.levers) {
      add(new THREE.BoxGeometry(0.9, 0.35, 0.6), dark, l.pos[0], l.pos[1] + 0.17, l.pos[2]);
      const pivot = new THREE.Group();
      pivot.position.set(l.pos[0], l.pos[1] + 0.35, l.pos[2]);
      pivot.rotation.y = l.yaw ?? 0;
      this.group.add(pivot);
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8).translate(0, 0.55, 0), brass);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8).translate(0, 1.12, 0), this.mat({ color: '#ff4d6d', emissive: '#ff4d6d', emissiveIntensity: 0.4, flat: false }));
      stick.castShadow = knob.castShadow = true;
      pivot.add(stick, knob);
      this.disposables.push(stick.geometry, knob.geometry);
      this.levers.push({ pivot, signal: l.signal, id: l.id });
    }
    // Launch pads: orange stomp button → teal spring pad.
    for (const l of level.launches) {
      add(new THREE.CylinderGeometry(1.2, 1.35, 0.25, 24), dark, l.stomp[0], l.stomp[1] + 0.12, l.stomp[2]);
      add(new THREE.CylinderGeometry(0.95, 1.0, 0.3, 24), glowOrange, l.stomp[0], l.stomp[1] + 0.3, l.stomp[2]);
      add(new THREE.ConeGeometry(0.4, 0.4, 4).rotateX(Math.PI), dark, l.stomp[0], l.stomp[1] + 0.75, l.stomp[2]);
      add(new THREE.CylinderGeometry(1.2, 1.35, 0.25, 24), dark, l.target[0], l.target[1] + 0.12, l.target[2]);
      add(new THREE.CylinderGeometry(0.95, 1.0, 0.18, 24), glowCyan, l.target[0], l.target[1] + 0.28, l.target[2]);
      for (let i = 0; i < 3; i++) add(new THREE.ConeGeometry(0.35, 0.3, 4), glowCyan, l.target[0], l.target[1] + 0.7 + i * 0.35, l.target[2]).userData.chevron = i;
    }
    // Vents: a grate with wind rising out of it.
    const windMat = new THREE.MeshBasicMaterial({ color: '#d8fbff', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    const partMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false });
    this.disposables.push(windMat, partMat);
    for (const v of level.vents) {
      const [sx, sz] = v.size;
      add(new THREE.BoxGeometry(sx, 0.2, sz), dark, v.pos[0], v.pos[1] + 0.1, v.pos[2]);
      for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(sx * 0.9, 0.08, 0.12), brass, v.pos[0], v.pos[1] + 0.22, v.pos[2] - sz / 2 + (i + 0.5) * sz / 4);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(sx * 0.55, sx * 0.6, v.height, 20, 1, true), windMat);
      col.position.set(v.pos[0], v.pos[1] + v.height / 2, v.pos[2]);
      this.group.add(col);
      const parts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.6, 0.06), partMat, 40);
      parts.position.set(v.pos[0], v.pos[1], v.pos[2]);
      this.group.add(parts);
      this.disposables.push(col.geometry, parts.geometry);
      this.vents.push({ col, parts, when: v.when, h: v.height });
    }
    // Shards.
    const shardGeo = new THREE.OctahedronGeometry(0.42, 0).scale(0.75, 1.2, 0.75);
    this.shards = new THREE.InstancedMesh(shardGeo, this.mat({ color: '#ffd84d', emissive: '#ffb020', emissiveIntensity: 1.1, flat: true, roughness: 0.2, metalness: 0.3 }), level.shards.length);
    this.shards.castShadow = true;
    this.group.add(this.shards);
    this.disposables.push(shardGeo);
    // Checkpoint lanterns.
    const lampMat = () => this.mat({ color: '#fff2c4', emissive: '#ffcf6b', emissiveIntensity: 0.1, flat: false });
    level.checkpoints.forEach((c, i) => {
      if (i === 0) return;
      const [, y, z] = c.spawn[0];
      // Stand at the side of the checkpoint area (or behind it on the 2D stage).
      const side = c.yaw !== 0;
      const px = side ? c.spawn[0][0] - 1 : c.pos[0] - c.size[0] / 2 + 1.2;
      const pz = side ? z + 3.8 : z;
      add(new THREE.CylinderGeometry(0.08, 0.1, 2.2, 8), dark, px, y + 1.1, pz);
      this.lamps.push(add(new THREE.SphereGeometry(0.3, 12, 8), lampMat(), px, y + 2.35, pz));
    });
  }

  private buildClock() {
    const pos = this.world.level.clockTower;
    if (!pos) return;
    const [x, y, z] = pos;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    this.group.add(g);
    const stone = this.mat({ color: '#e7dcc8', flat: true });
    const roof = this.mat({ color: '#6c5ce7', flat: true });
    const brass = this.mat({ color: '#e8b54c', flat: false, roughness: 0.3, metalness: 0.6 });
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, px: number, py: number, pz: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz);
      g.add(m);
      this.disposables.push(geo);
      return m;
    };
    mk(new THREE.ConeGeometry(34, 50, 8).rotateX(Math.PI), this.mat({ color: '#6b4a3a', flat: true }), 0, -28, 0);
    mk(new THREE.CylinderGeometry(30, 32, 6, 8), this.mat({ color: '#7bd65a', flat: true }), 0, 0, 0);
    mk(new THREE.BoxGeometry(18, 60, 18), stone, 0, 32, 0);
    mk(new THREE.ConeGeometry(15, 22, 4).rotateY(Math.PI / 4), roof, 0, 73, 0);
    // Clock face with a drawn dial.
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff8e6';
    ctx.beginPath(); ctx.arc(128, 128, 124, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 10; ctx.strokeStyle = '#e8b54c'; ctx.stroke();
    ctx.fillStyle = '#3c4356';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath(); ctx.arc(128 + Math.sin(a) * 100, 128 - Math.cos(a) * 100, i % 3 ? 6 : 11, 0, Math.PI * 2); ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.disposables.push(tex);
    const face = mk(new THREE.CircleGeometry(7.5, 40), new THREE.MeshBasicMaterial({ map: tex }), 0, 48, 9.05);
    this.disposables.push(face.material as THREE.Material);
    for (const [len, w] of [[5.5, 0.5], [4, 0.8]]) {
      const hand = new THREE.Group();
      hand.position.set(0, 48, 9.2);
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.2).translate(0, len / 2 - 0.5, 0), brass);
      hand.add(m);
      g.add(hand);
      this.disposables.push(m.geometry);
      this.clockHands.push(hand);
    }
    this.clockHands[0].rotation.z = -0.4;
    this.clockHands[1].rotation.z = 2.1;
    // Big gears on the sides.
    for (const s of [-1, 1]) {
      const gear = mk(colorize(new THREE.CylinderGeometry(6, 6, 1.2, 12), '#d9a441').rotateZ(Math.PI / 2), this.mat({ vertexColors: true, roughness: 0.4, metalness: 0.5 }), s * 9.7, 30, 0);
      gear.userData.spin = s;
      this.clockHands.push(gear);
    }
  }

  /** Per-frame update (moving bodies, switches, effects). */
  update(dt: number, time: number) {
    const w = this.world;
    for (const d of this.dyn) {
      const b = d.body;
      d.mesh.position.set(b.x, b.y, b.z);
      d.mesh.rotation.y = b.yaw;
      d.mesh.visible = !b.broken && (!b.def.blink || b.solid || b.frozen > 0);
      if (b.def.blink && !b.solid && b.frozen <= 0) {
        // Show a faint outline of a blinking platform that is "off".
        d.mesh.visible = true;
        d.mesh.scale.set(1, 0.15, 1);
      } else d.mesh.scale.set(1, 1, 1);
      if (d.ice) d.ice.visible = b.frozen > 0;
      const mat = d.mat as THREE.MeshStandardMaterial;
      if ('emissive' in mat) {
        if (b.frozen > 0) mat.emissive.set('#5fd6ff').multiplyScalar(0.55 + 0.25 * Math.sin(time * 8));
        else mat.emissive.set('#000000');
      }
    }
    for (const p of this.plates) {
      const on = !!w.signals.get(p.signal);
      p.mesh.position.y += ((on ? p.base - 0.1 : p.base) - p.mesh.position.y) * Math.min(1, dt * 12);
      const m = p.mesh.material as THREE.MeshStandardMaterial;
      if ('emissiveIntensity' in m) m.emissiveIntensity = on ? 1.6 : 0.4;
    }
    for (const l of this.levers) {
      const on = !!w.signals.get(l.signal);
      l.pivot.rotation.x += ((on ? 0.7 : -0.7) - l.pivot.rotation.x) * Math.min(1, dt * 10);
    }
    for (const v of this.vents) {
      const on = w.test(v.when);
      v.col.visible = on;
      v.parts.visible = on;
      if (on) {
        for (let i = 0; i < 40; i++) {
          const t = (time * 0.9 + hash(i)) % 1;
          this.m4.makeTranslation((hash(i * 3) - 0.5) * 2.4, t * v.h, (hash(i * 7) - 0.5) * 2.4);
          v.parts.setMatrixAt(i, this.m4);
        }
        v.parts.instanceMatrix.needsUpdate = true;
      }
    }
    // Shards spin and bob; collected ones vanish.
    const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    w.level.shards.forEach((pos, i) => {
      const got = w.shards[i];
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), time * 2 + i);
      s.setScalar(got ? 0 : 1);
      p.set(pos[0], pos[1] + Math.sin(time * 2.5 + i) * 0.15, pos[2]);
      this.shards.setMatrixAt(i, this.m4.compose(p, q, s));
    });
    this.shards.instanceMatrix.needsUpdate = true;
    this.lamps.forEach((l, i) => {
      const m = l.material as THREE.MeshStandardMaterial;
      if ('emissiveIntensity' in m) m.emissiveIntensity = w.checkpoint >= i + 1 ? 0.8 : 0.05;
    });
    this.group.traverse((o) => {
      if (o.userData.chevron !== undefined) (o as THREE.Mesh).position.y += Math.sin(time * 6 - o.userData.chevron) * 0.004;
    });
    if (this.clockHands.length) {
      const k = this.clockRunning ? 1 : 0.02;
      this.clockHands[0].rotation.z -= dt * 0.8 * k;
      this.clockHands[1].rotation.z -= dt * 0.07 * k;
      for (const h of this.clockHands.slice(2)) h.rotation.x += dt * 0.3 * h.userData.spin * k;
    }
    this.clouds.rotation.y = Math.sin(time * 0.01) * 0.02;
  }

  /** Follow the camera so the sky never clips. */
  centerSky(x: number, y: number, z: number) {
    this.sky.position.set(x, y, z);
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.iceGeo.dispose();
    this.iceMat.dispose();
    this.group.removeFromParent();
  }
}

function matKey(style: Style) {
  if (style === 'brass' || style === 'gear') return 'brass';
  if (style === 'metal' || style === 'gate') return 'metal';
  if (style.startsWith('paper')) return 'paper';
  return 'solid';
}
