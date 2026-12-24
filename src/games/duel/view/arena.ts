/**
 * The four stages, in STAGE_LIST order. Each is a strip of floor the fight
 * happens on (x within ±9, z = 0), a background built in layers at
 * increasing depth (so the side-on camera gets real parallax), a little life
 * (drifting motes, swinging bells, kites, lanterns) and its own lighting.
 *
 * Kept cheap: canvas textures made once, instancing for anything repeated,
 * ambient motes animated on the GPU, a handful of matrices updated per frame.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { FinishLook } from '../../../platform/render/film';
import { Bin } from './bin';

export interface ArenaLook {
  /** Direction the key light shines (pointing down into the stage). */
  keyDir: THREE.Vector3; keyColor: string; keyIntensity: number;
  sky: string; ground: string; hemiIntensity: number;
  rimDir: THREE.Vector3; rimColor: string; rimIntensity: number;
  /** Colour of the shader rim on the fighters. */
  edge: string; edgeStrength: number;
  fog: string; fogNear: number; fogFar: number;
  background: string;
  env: [string, string, string];
  finish: FinishLook;
  exposure: number;
  dust: string;
  /** Hit sparks lean towards this colour. */
  spark: string;
}

export interface Arena {
  group: THREE.Group;
  look: ArenaLook;
  update(dt: number, time: number, camX: number): void;
  dispose(): void;
}

// ---------------------------------------------------------------- helpers

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

function tex(bin: Bin, w: number, h: number, draw: Draw, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = bin.add(new THREE.CanvasTexture(c));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

/** Deterministic noise so stages look the same every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const vgrad = (g: CanvasRenderingContext2D, h: number, stops: [number, string][]) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  for (const [o, c] of stops) gr.addColorStop(o, c);
  return gr;
};

type T9 = [number, number, number, number?, number?, number?, number?, number?, number?];

class Builder {
  readonly group = new THREE.Group();
  readonly bin = new Bin();
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3();
  constructor(readonly core: RenderCore) {}

  mat(o: Parameters<RenderCore['material']>[0]) { return this.bin.add(this.core.material({ flat: false, ...o })); }
  basic(o: THREE.MeshBasicMaterialParameters) { return this.bin.add(new THREE.MeshBasicMaterial(o)); }
  geo<G extends THREE.BufferGeometry>(g: G) { return this.bin.add(g); }

  mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(this.geo(geo), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    this.group.add(m);
    return m;
  }

  matrix(t: T9) {
    return this.m4.compose(this.v.set(t[0], t[1], t[2]), this.q.setFromEuler(this.e.set(t[3] ?? 0, t[4] ?? 0, t[5] ?? 0)), this.s.set(t[6] ?? 1, t[7] ?? t[6] ?? 1, t[8] ?? t[6] ?? 1));
  }

  inst(geo: THREE.BufferGeometry, mat: THREE.Material, list: T9[], colours?: THREE.ColorRepresentation[]) {
    const m = new THREE.InstancedMesh(this.geo(geo), mat, Math.max(1, list.length));
    list.forEach((t, i) => m.setMatrixAt(i, this.matrix(t)));
    if (colours) list.forEach((_, i) => m.setColorAt(i, new THREE.Color(colours[i % colours.length])));
    m.count = list.length;
    this.group.add(m);
    return m;
  }

  /** A flat picture far away (sky, skyline). Unlit and unfogged. */
  backdrop(t: THREE.Texture, w: number, h: number, x: number, y: number, z: number, transparent = false) {
    const m = this.mesh(new THREE.PlaneGeometry(w, h), this.basic({ map: t, transparent, fog: false, depthWrite: !transparent }), x, y, z);
    return m;
  }

  floor(t: THREE.Texture, colour: string, rough = 0.85, metal = 0, w = 70, zNear = 9, zFar = -10) {
    const m = this.mesh(new THREE.PlaneGeometry(w, zNear - zFar).rotateX(-Math.PI / 2), this.mat({ color: colour, roughness: rough, metalness: metal }), 0, 0, (zNear + zFar) / 2);
    (m.material as THREE.MeshStandardMaterial).map = t;
    m.receiveShadow = true;
    return m;
  }

  /** Glowing additive card (furnace mouths, window light, lantern halos). */
  glowCard(t: THREE.Texture, colour: string, w: number, h: number, x: number, y: number, z: number, strength = 1.6, rx = 0) {
    const mat = this.basic({ map: t, color: new THREE.Color(colour).multiplyScalar(strength), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
    const m = this.mesh(new THREE.PlaneGeometry(w, h), mat, x, y, z, rx);
    m.renderOrder = 3;
    return m;
  }
}

/** Ambient motes (embers, dust, petals, glitter) animated entirely in the shader. */
function motes(b: Builder, n: number, colour: string, center: [number, number, number], area: [number, number, number], rise: number, size: number, additive = true) {
  const r = rng(n * 31 + 7);
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) seed[i] = r();
  const geo = b.geo(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const dot = tex(b.bin, 32, 32, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
  const mat = b.bin.add(new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(colour) }, uCenter: { value: new THREE.Vector3(...center) }, uArea: { value: new THREE.Vector3(...area) }, uRise: { value: rise }, uSize: { value: size }, uScale: { value: 500 }, map: { value: dot } },
    vertexShader: /* glsl */ `
      attribute vec4 seed; uniform float uTime, uRise, uSize, uScale; uniform vec3 uCenter, uArea; varying float vA;
      void main() {
        float h = uArea.y;
        float y = mod(seed.y * h + uTime * uRise * (0.5 + seed.z), h);
        vec3 p = vec3(uCenter.x + (seed.x - 0.5) * uArea.x + sin(uTime * 0.7 + seed.w * 6.28) * 0.4,
                      uCenter.y + y,
                      uCenter.z + (seed.z - 0.5) * uArea.z + cos(uTime * 0.5 + seed.x * 6.28) * 0.3);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vA = sin(y / h * 3.14159) * (0.55 + 0.45 * sin(uTime * (2.0 + seed.w * 4.0) + seed.x * 20.0));
        gl_PointSize = uSize * (0.6 + seed.w) * uScale / max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform vec3 uColor; varying float vA;
      void main() { float a = texture2D(map, gl_PointCoord).a * vA; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  }));
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  b.group.add(pts);
  return (time: number) => { mat.uniforms.uTime.value = time; mat.uniforms.uScale.value = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(15))) * b.core.renderer.getPixelRatio(); };
}

const archGlow: Draw = (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h * 0.62, 0, w / 2, h * 0.62, w * 0.55);
  gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.35, 'rgba(255,160,60,0.95)'); gr.addColorStop(0.75, 'rgba(200,60,10,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(w * 0.15, h); g.lineTo(w * 0.15, h * 0.4); g.arc(w / 2, h * 0.4, w * 0.35, Math.PI, 0); g.lineTo(w * 0.85, h); g.closePath(); g.fill();
};
const roundGlow: Draw = (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
};
const shaft: Draw = (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const side = g.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(0,0,0,1)'); side.addColorStop(0.3, 'rgba(0,0,0,0)'); side.addColorStop(0.7, 'rgba(0,0,0,0)'); side.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = side; g.fillRect(0, 0, w, h);
};

function bricks(base: string, mortar: string, seed: number): Draw {
  return (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = mortar; g.fillRect(0, 0, w, h);
    const bw = w / 8, bh = h / 16;
    for (let row = 0; row < 16; row++) for (let col = -1; col < 9; col++) {
      const x = col * bw + (row % 2) * bw * 0.5, y = row * bh;
      const c = new THREE.Color(base).offsetHSL(0, 0, (r() - 0.5) * 0.08);
      g.fillStyle = `#${c.getHexString()}`;
      g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
    }
  };
}

function flags(base: string, line: string, seed: number, cells = 6): Draw {
  return (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = line; g.fillRect(0, 0, w, h);
    const s = w / cells;
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
      const c = new THREE.Color(base).offsetHSL((r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.1);
      g.fillStyle = `#${c.getHexString()}`;
      const j = (r() - 0.5) * s * 0.08;
      g.fillRect(x * s + 3 + j, y * s + 3, s - 6, s - 6 + j);
    }
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.12})`; g.fillRect(r() * w, r() * h, 2 + r() * 6, 2 + r() * 6); }
  };
}

function skyline(colour: string, seed: number, peaks: number, maxH: number, chimneys: boolean): Draw {
  return (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = colour;
    let x = 0;
    while (x < w) {
      const bw = w / peaks * (0.5 + r()), bh = h * (0.25 + r() * maxH);
      g.fillRect(x, h - bh, bw + 1, bh);
      if (r() < 0.55) { g.beginPath(); g.moveTo(x - 2, h - bh); g.lineTo(x + bw / 2, h - bh - bw * 0.35); g.lineTo(x + bw + 2, h - bh); g.fill(); }
      if (chimneys && r() < 0.4) g.fillRect(x + bw * 0.6, h - bh - h * 0.12, bw * 0.1, h * 0.12);
      x += bw;
    }
  };
}

// ---------------------------------------------------------------- stages

export function buildArena(core: RenderCore, index: number): Arena {
  const b = new Builder(core);
  const i = ((index % 4) + 4) % 4;
  const anim = [foundry, rooftops, glassworks, crownHall][i](b);
  return {
    group: b.group,
    look: anim.look,
    update: anim.update,
    dispose: () => { b.group.removeFromParent(); b.bin.dispose(); },
  };
}

interface Built { look: ArenaLook; update(dt: number, time: number, camX: number): void }

function foundry(b: Builder): Built {
  const r = rng(11);
  const sky = b.backdrop(tex(b.bin, 8, 256, (g, w, h) => { g.fillStyle = vgrad(g, h, [[0, '#1d1530'], [0.45, '#5b2c48'], [0.75, '#c2553f'], [1, '#f39a54']]); g.fillRect(0, 0, w, h); }), 260, 70, 0, 22, -70);
  const sun = b.glowCard(tex(b.bin, 64, 64, roundGlow), '#ffb070', 14, 14, -14, 6, -68, 1.4);
  const far = b.backdrop(tex(b.bin, 1024, 128, skyline('#2a1a2c', 5, 28, 0.6, true)), 180, 14, 0, 5.5, -48, true);
  const near = b.backdrop(tex(b.bin, 1024, 128, skyline('#1c1220', 9, 18, 0.7, true)), 140, 16, 0, 4, -30, true);
  // The foundry wall with three furnaces.
  const wallT = tex(b.bin, 256, 256, bricks('#5a2b20', '#2a1712', 3), [10, 3]);
  const wall = b.mesh(new THREE.BoxGeometry(60, 9, 1), b.mat({ color: '#b08070', roughness: 0.95 }), 0, 4.5, -9);
  (wall.material as THREE.MeshStandardMaterial).map = wallT;
  const roof = b.mesh(new THREE.BoxGeometry(62, 0.6, 3.5), b.mat({ color: '#2b2024', roughness: 0.8 }), 0, 9.2, -8.5, 0.12);
  void roof;
  const arch = tex(b.bin, 128, 160, archGlow);
  const glowDot = tex(b.bin, 64, 64, roundGlow);
  for (const x of [-9, 0, 9]) {
    b.mesh(new THREE.BoxGeometry(3.4, 4, 0.6), b.mat({ color: '#3a2620', roughness: 0.9 }), x, 2, -8.4);
    b.glowCard(arch, '#ff8a3a', 2.5, 3.2, x, 1.65, -8.08, 1.8);
    b.glowCard(glowDot, '#ff6a20', 7, 3, x, 0.02, -6.4, 0.55, -Math.PI / 2);
  }
  // Sand pits with bells cooling in them, still hot.
  const sand = b.mat({ color: '#b08a5a', roughness: 1 });
  for (const x of [-12.5, 4.5, 13]) b.mesh(new THREE.BoxGeometry(4.2, 0.35, 2.2), sand, x, 0.17, -5);
  const hot = b.mat({ color: '#8a4a22', roughness: 0.4, metalness: 0.6, emissive: '#ff5a1a', emissiveIntensity: 0.55 });
  const bell = bellGeometry(5);
  b.inst(bell, hot, [[-13.4, 1.6, -5, 0, 0, 0, 1.1], [-11.6, 1.35, -4.8, 0, 0.5, 0, 0.9], [3.7, 1.5, -5.1, 0, 0, 0.1, 1], [5.4, 1.3, -4.8, 0, 0, -0.08, 0.85], [13, 1.7, -5, 0, 0, 0, 1.15]]);
  // Gantry beam with hanging bells that swing.
  const wood = b.mat({ color: '#3b2a1f', roughness: 0.85 });
  b.mesh(new THREE.BoxGeometry(46, 0.45, 0.45), wood, 0, 6.6, -4);
  for (const x of [-16, 0, 16]) b.mesh(new THREE.BoxGeometry(0.45, 6.6, 0.45), wood, x, 3.3, -4);
  const bronze = b.mat({ color: '#b07a3a', roughness: 0.35, metalness: 0.8 });
  const hangX = [-12, -6.5, -2, 3, 7.5, 12];
  const hang = b.inst(bellGeometry(2.6 + r() * 0.01), bronze, hangX.map((x) => [x, 5, -4] as T9));
  const ropes = b.inst(new THREE.CylinderGeometry(0.03, 0.03, 1, 5).translate(0, -0.5, 0), wood, hangX.map((x) => [x, 6.4, -4] as T9));
  // Foreground: a brick curb with coal along the bottom of the screen.
  b.mesh(new THREE.BoxGeometry(70, 0.22, 0.6), b.mat({ color: '#2a1a16', roughness: 0.9 }), 0, 0.11, 4.1);
  const coal = [] as T9[];
  for (let k = 0; k < 40; k++) coal.push([(r() - 0.5) * 60, 0.24, 4.0 + r() * 0.3, r() * 3, r() * 3, 0, 0.06 + r() * 0.08]);
  b.inst(new THREE.DodecahedronGeometry(1, 0), b.mat({ color: '#18120f', roughness: 0.6 }), coal);
  b.floor(tex(b.bin, 256, 256, flags('#6a5444', '#2e241d', 4), [14, 4]), '#c9b6a2');
  const embers = motes(b, 110, '#ff9a3c', [0, 0, -4], [36, 9, 8], 0.9, 0.09);
  const smoke = [] as THREE.Mesh[];
  const smokeT = tex(b.bin, 128, 128, roundGlow);
  for (let k = 0; k < 5; k++) {
    const m = b.mesh(new THREE.PlaneGeometry(1, 1), b.basic({ map: smokeT, color: '#4a3a44', transparent: true, opacity: 0.4, depthWrite: false, fog: false }), -20 + k * 10, 12, -28);
    smoke.push(m);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  return {
    look: {
      keyDir: new THREE.Vector3(0.45, -0.7, -0.55), keyColor: '#ffc796', keyIntensity: 2.6,
      sky: '#6d5a8e', ground: '#3a2218', hemiIntensity: 0.85,
      rimDir: new THREE.Vector3(-0.3, -0.25, 1), rimColor: '#ff7a3a', rimIntensity: 2.6,
      edge: '#ff8a4a', edgeStrength: 0.55,
      fog: '#3a2533', fogNear: 30, fogFar: 95, background: '#1d1530',
      env: ['#2a1d3a', '#c2553f', '#2a1a14'],
      finish: { saturation: 1.1, contrast: 1.08, warmth: 0.12, vignette: 0.5, grain: 0.02, motionBlur: 0, bloom: 0.7 },
      exposure: 1.05, dust: '#8a7660', spark: '#ffd08a',
    },
    update(_dt, time, camX) {
      sky.position.x = camX * 0.95; sun.position.x = -14 + camX * 0.95;
      far.position.x = camX * 0.6; near.position.x = camX * 0.3;
      embers(time);
      hangX.forEach((x, k) => {
        const a = Math.sin(time * 0.9 + k * 1.7) * 0.07;
        hang.setMatrixAt(k, m4.compose(v.set(x + Math.sin(a) * 1.4, 6.6 - Math.cos(a) * 1.4 - 0.15, -4), q.setFromEuler(e.set(0, 0, a)), s));
        ropes.setMatrixAt(k, m4.compose(v.set(x, 6.4, -4), q, s.set(1, 1.15, 1)));
        s.set(1, 1, 1);
      });
      hang.instanceMatrix.needsUpdate = true;
      ropes.instanceMatrix.needsUpdate = true;
      smoke.forEach((m, k) => {
        const u = (time * 0.05 + k / 5) % 1;
        m.position.set(-20 + k * 10 + u * 4 + camX * 0.6, 7 + u * 12, -28);
        m.scale.setScalar(4 + u * 10);
        (m.material as THREE.MeshBasicMaterial).opacity = Math.sin(u * Math.PI) * 0.45;
      });
    },
  };
}

function rooftops(b: Builder): Built {
  const r = rng(23);
  const sky = b.backdrop(tex(b.bin, 8, 256, (g, w, h) => { g.fillStyle = vgrad(g, h, [[0, '#3f86d6'], [0.6, '#9fd0f2'], [1, '#fdf0d6']]); g.fillRect(0, 0, w, h); }), 260, 80, 0, 26, -75);
  const sun = b.glowCard(tex(b.bin, 64, 64, roundGlow), '#fff4d0', 16, 16, 18, 20, -72, 1.2);
  const cloudT = tex(b.bin, 256, 128, (g, w, h) => {
    for (let k = 0; k < 9; k++) {
      const x = w * (0.2 + (k / 9) * 0.6), y = h * (0.55 + Math.sin(k * 2.3) * 0.12), rr = h * (0.22 + (k % 3) * 0.08);
      const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
  });
  const clouds: THREE.Mesh[] = [];
  for (let k = 0; k < 6; k++) clouds.push(b.backdrop(cloudT, 22 + r() * 14, 9 + r() * 4, -60 + k * 24, 14 + r() * 10, -66, true));
  const far = b.backdrop(tex(b.bin, 1024, 128, skyline('#9db3c9', 41, 30, 0.5, false)), 200, 12, 0, 3, -55, true);
  // Rows of tiled roofs below and behind the terrace.
  const tile = b.mat({ color: '#c0603a', roughness: 0.8 });
  const wallM = b.mat({ color: '#efe0c4', roughness: 0.9 });
  const roofs: T9[] = [], walls: T9[] = [], chim: T9[] = [];
  for (let row = 0; row < 3; row++) {
    const z = -9 - row * 7, y = -1.5 + row * 0.8;
    for (let x = -34; x < 34; x += 5.5 + r() * 2) {
      const w = 4 + r() * 2.5, h = 2.5 + r() * 2;
      walls.push([x, y + h / 2 - 3, z, 0, 0, 0, w, h + 6, 4]);
      roofs.push([x, y + h, z, 0, 0, 0, w * 0.72, 1.6 + r(), 2.9]);
      if (r() < 0.5) chim.push([x + w * 0.25, y + h + 1, z - 0.6, 0, 0, 0, 0.5, 1.6, 0.5]);
    }
  }
  b.inst(new THREE.BoxGeometry(1, 1, 1), wallM, walls);
  b.inst(new THREE.CylinderGeometry(0.7, 0.7, 1, 3).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).rotateZ(-Math.PI / 2).translate(0, 0.35, 0), tile, roofs);
  b.inst(new THREE.BoxGeometry(1, 1, 1), b.mat({ color: '#8b5a44', roughness: 0.9 }), chim);
  // Terrace: back parapet, poles, lantern strings, bunting.
  const stone = b.mat({ color: '#e2cfae', roughness: 0.9 });
  b.mesh(new THREE.BoxGeometry(70, 1.1, 0.5), stone, 0, 0.55, -3.4);
  b.mesh(new THREE.BoxGeometry(70, 0.15, 0.7), b.mat({ color: '#b89a74', roughness: 0.8 }), 0, 1.15, -3.4);
  const poleX = [-24, -12, 0, 12, 24];
  b.inst(new THREE.CylinderGeometry(0.08, 0.1, 6, 6).translate(0, 3, 0), b.mat({ color: '#6b4a2f', roughness: 0.8 }), poleX.map((x) => [x, 0, -3.3] as T9));
  const lanterns: T9[] = [], flagsT: T9[] = [];
  for (let k = 0; k < poleX.length - 1; k++) {
    for (let j = 1; j < 8; j++) {
      const u = j / 8, x = poleX[k] + (poleX[k + 1] - poleX[k]) * u, sag = Math.sin(u * Math.PI);
      lanterns.push([x, 5.6 - sag * 1.3, -3.3, 0, 0, 0, 0.32, 0.4, 0.32]);
    }
    for (let j = 1; j < 14; j++) {
      const u = j / 14, x = poleX[k] + (poleX[k + 1] - poleX[k]) * u, sag = Math.sin(u * Math.PI);
      flagsT.push([x, 4.2 - sag * 0.9, -3.0, 0, 0, Math.PI, 0.28, 0.4, 1]);
    }
  }
  const lanternM = b.mat({ color: '#ffffff', roughness: 0.6, emissive: '#ff9a4a', emissiveIntensity: 0.5 });
  const lantern = b.inst(new THREE.SphereGeometry(1, 10, 8), lanternM, lanterns, ['#e8483f', '#f4c430', '#ff7b54', '#e8483f']);
  const flagM = b.mat({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide });
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0, 1, 0], 3));
  triangle.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  triangle.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  const bunting = b.inst(triangle, flagM, flagsT, ['#e8483f', '#f4c430', '#2a9d8f', '#ffffff', '#3d7fd6']);
  // Ribbon kites drifting in the sky.
  const kiteM = b.mat({ color: '#ffffff', roughness: 0.8, side: THREE.DoubleSide, flat: true });
  const diamond = new THREE.BufferGeometry();
  diamond.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.7, 0, -0.4, 0, 0, 0, -0.3, 0, 0, 0.7, 0, 0, -0.3, 0, 0.4, 0, 0], 3));
  diamond.computeVertexNormals();
  diamond.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0), 2));
  const kiteN = 9;
  const kiteBase: [number, number, number, number][] = [];
  for (let k = 0; k < kiteN; k++) kiteBase.push([-40 + k * 10 + r() * 4, 9 + r() * 8, -18 - r() * 22, r() * 6]);
  const kites = b.inst(diamond, kiteM, kiteBase.map((k) => [k[0], k[1], k[2], 0, 0, 0, 1.2] as T9), ['#e8483f', '#2a9d8f', '#f4c430', '#7b5cd6', '#ff7b54']);
  const tails = b.inst(new THREE.PlaneGeometry(0.12, 3).translate(0, -1.5, 0), b.mat({ color: '#ffffff', side: THREE.DoubleSide }), kiteBase.map((k) => [k[0], k[1], k[2]] as T9), ['#f4c430', '#e8483f', '#ffffff']);
  // Foreground parapet with flower pots.
  b.mesh(new THREE.BoxGeometry(70, 0.24, 0.5), stone, 0, 0.12, 4.1);
  const pots: T9[] = [];
  for (let x = -30; x < 30; x += 3 + r() * 3) pots.push([x, 0.32, 4.1, 0, 0, 0, 0.14, 0.14, 0.14]);
  b.inst(new THREE.CylinderGeometry(1, 0.75, 1, 8), b.mat({ color: '#b5582f', roughness: 0.9 }), pots);
  b.inst(new THREE.IcosahedronGeometry(1, 0), b.mat({ color: '#4f8f3a', roughness: 0.9 }), pots.map((p) => [p[0], 0.5, p[2], 0, p[0], 0, 0.18] as T9));
  b.floor(tex(b.bin, 256, 256, flags('#c98a5c', '#8a5a3a', 6, 8), [18, 5]), '#ffffff', 0.8);
  const petals = motes(b, 70, '#fff3c8', [0, 0, -1], [30, 8, 8], -0.5, 0.07, false);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  return {
    look: {
      keyDir: new THREE.Vector3(-0.4, -0.8, -0.45), keyColor: '#fff1d6', keyIntensity: 3.0,
      sky: '#bfe0ff', ground: '#8a6a4a', hemiIntensity: 1.15,
      rimDir: new THREE.Vector3(0.3, -0.3, 1), rimColor: '#ffffff', rimIntensity: 1.3,
      edge: '#fff6dc', edgeStrength: 0.4,
      fog: '#cfe3f2', fogNear: 45, fogFar: 160, background: '#9fd0f2',
      env: ['#4f9ae0', '#fdf1d8', '#8a6a4a'],
      finish: { saturation: 1.12, contrast: 1.04, warmth: 0.05, vignette: 0.3, grain: 0.01, motionBlur: 0, bloom: 0.4 },
      exposure: 1.0, dust: '#c9a582', spark: '#fff2b0',
    },
    update(_dt, time, camX) {
      sky.position.x = camX * 0.95; sun.position.x = 18 + camX * 0.95; far.position.x = camX * 0.55;
      clouds.forEach((c, k) => { c.position.x = ((-60 + k * 24 + time * 0.6 + 80) % 160) - 80 + camX * 0.9; });
      petals(time);
      kiteBase.forEach((k, j) => {
        const sway = Math.sin(time * 0.6 + k[3]);
        v.set(k[0] + Math.sin(time * 0.15 + k[3]) * 3, k[1] + Math.sin(time * 0.8 + k[3]) * 0.6, k[2]);
        kites.setMatrixAt(j, m4.compose(v, q.setFromEuler(e.set(0, 0, sway * 0.25)), s.set(1.2, 1.2, 1.2)));
        tails.setMatrixAt(j, m4.compose(v.setY(v.y - 0.3), q.setFromEuler(e.set(0, 0, sway * 0.4 + 0.3)), s.set(1, 1, 1)));
      });
      kites.instanceMatrix.needsUpdate = true; tails.instanceMatrix.needsUpdate = true;
      flagsT.forEach((f, j) => {
        bunting.setMatrixAt(j, m4.compose(v.set(f[0], f[1], f[2]), q.setFromEuler(e.set(Math.sin(time * 2.2 + j * 0.7) * 0.35, 0, Math.PI)), s.set(0.28, 0.4, 1)));
      });
      bunting.instanceMatrix.needsUpdate = true;
      lanterns.forEach((l, j) => {
        lantern.setMatrixAt(j, m4.compose(v.set(l[0] + Math.sin(time * 1.3 + j) * 0.04, l[1], l[2]), q.setFromEuler(e.set(0, 0, Math.sin(time * 1.3 + j) * 0.1)), s.set(0.32, 0.4, 0.32)));
      });
      lantern.instanceMatrix.needsUpdate = true;
    },
  };
}

function glassworks(b: Builder): Built {
  const r = rng(37);
  const wallT = tex(b.bin, 256, 256, bricks('#4a3a36', '#1e1614', 8), [12, 4]);
  const wall = b.mesh(new THREE.BoxGeometry(70, 14, 1), b.mat({ color: '#a89490', roughness: 0.95 }), 0, 7, -10);
  (wall.material as THREE.MeshStandardMaterial).map = wallT;
  // High windows with cool light falling in.
  const winT = tex(b.bin, 64, 128, (g, w, h) => { g.fillStyle = '#9fd8ff'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b2a3a'; g.fillRect(w / 2 - 2, 0, 4, h); g.fillRect(0, h / 2 - 2, w, 4); g.fillRect(0, h / 3 - 2, w, 4); });
  const shaftT = tex(b.bin, 64, 128, shaft);
  for (const x of [-16, -8, 8, 16]) {
    b.mesh(new THREE.PlaneGeometry(2, 3.6), b.basic({ map: winT, fog: false }), x, 9.5, -9.45);
    b.glowCard(shaftT, '#7fc8ff', 3.2, 10, x + 1.2, 5, -6.5, 0.35).rotation.z = 0.18;
  }
  // The great furnace: a round glowing glory hole in a brick dome.
  const dome = b.mat({ color: '#4a2f28', roughness: 0.9 });
  b.mesh(new THREE.SphereGeometry(3.4, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), dome, 0, 0, -8.2);
  b.mesh(new THREE.CylinderGeometry(0.6, 0.8, 6, 10), dome, 0, 5, -8.6);
  const glow = tex(b.bin, 64, 64, roundGlow);
  const mouth = b.glowCard(glow, '#ffb24a', 2.6, 2.6, 0, 1.8, -4.85, 2.2);
  b.glowCard(glow, '#ff7a2a', 9, 4, 0, 0.02, -3.5, 0.6, -Math.PI / 2);
  for (const x of [-11, 11]) {
    b.mesh(new THREE.BoxGeometry(3, 3, 2), dome, x, 1.5, -7.5);
    b.glowCard(glow, '#ff9a3a', 1.6, 1.6, x, 1.6, -6.45, 1.8);
  }
  // Racks of coloured glass.
  const rack = b.mat({ color: '#2a201c', roughness: 0.8 });
  const shelves: T9[] = [], ware: T9[] = [], wareC: string[] = [];
  const palette = ['#2fb3a3', '#e8483f', '#f4c430', '#3d7fd6', '#b85cd6', '#7df0d6', '#ff8c42'];
  for (const side of [-1, 1]) for (let s = 0; s < 3; s++) {
    const cx = side * 23 - side * s * 0, y = 0.9 + s * 1.3;
    for (let u = 0; u < 2; u++) {
      const x0 = side * (6 + u * 9);
      shelves.push([x0, y, -6.6, 0, 0, 0, 7, 0.08, 1.2]);
      for (let k = 0; k < 9; k++) {
        const x = x0 - 3.1 + k * 0.78 + r() * 0.2;
        const tall = 0.25 + r() * 0.35;
        ware.push([x, y + 0.04 + tall / 2, -6.6 + (r() - 0.5) * 0.5, 0, 0, 0, 0.13 + r() * 0.08, tall, 0.13 + r() * 0.08]);
        wareC.push(palette[Math.floor(r() * palette.length)]);
      }
    }
    void cx;
  }
  b.inst(new THREE.BoxGeometry(1, 1, 1), rack, shelves);
  for (const x of [-12.5, -3.5, 3.5, 12.5, -15.5, 15.5]) b.mesh(new THREE.BoxGeometry(0.12, 4.4, 1.2), rack, x, 2.2, -6.6);
  b.inst(new THREE.SphereGeometry(1, 10, 8).scale(1, 0.5, 1), b.mat({ color: '#ffffff', roughness: 0.1, metalness: 0.1, emissive: '#ffffff', emissiveIntensity: 0.15 }), ware, wareC);
  // Workbench, pipes rack and a cooling trough as midground.
  const wood = b.mat({ color: '#5a3d2a', roughness: 0.8 });
  b.mesh(new THREE.BoxGeometry(3, 0.15, 1.2), wood, -6.5, 1, -4.2);
  b.inst(new THREE.BoxGeometry(0.12, 1, 0.12), wood, [[-7.8, 0.5, -3.7], [-5.2, 0.5, -3.7], [-7.8, 0.5, -4.7], [-5.2, 0.5, -4.7]]);
  b.inst(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 5), b.mat({ color: '#a9b2bc', roughness: 0.3, metalness: 0.9 }), [0, 1, 2, 3, 4].map((k) => [6 + k * 0.18, 0.85, -4.3, 0.25, 0, 0] as T9));
  b.mesh(new THREE.BoxGeometry(3, 0.7, 1), b.mat({ color: '#3a3f44', roughness: 0.5, metalness: 0.6 }), 7, 0.35, -4.4);
  // Ceiling beams.
  b.inst(new THREE.BoxGeometry(70, 0.5, 0.5), rack, [[0, 12, -6], [0, 12.5, -2]]);
  // Foreground: low bench silhouettes and cullet (broken glass) glinting.
  b.mesh(new THREE.BoxGeometry(70, 0.22, 0.6), b.mat({ color: '#1a1412', roughness: 0.9 }), 0, 0.11, 4.1);
  const cullet: T9[] = [];
  for (let k = 0; k < 40; k++) cullet.push([(r() - 0.5) * 60, 0.25, 4.0 + r() * 0.3, r() * 3, r() * 3, 0, 0.05 + r() * 0.04]);
  b.inst(new THREE.TetrahedronGeometry(1, 0), b.mat({ color: '#ffffff', roughness: 0.1, emissive: '#2fb3a3', emissiveIntensity: 0.3 }), cullet, palette);
  b.floor(tex(b.bin, 256, 256, flags('#4a4340', '#1d1917', 12, 5), [16, 4]), '#bfb2a8', 0.75);
  const sparks = motes(b, 90, '#ffb24a', [0, 0, -4], [24, 6, 5], 1.4, 0.06);
  const dust = motes(b, 60, '#9fd8ff', [0, 0, -5], [36, 10, 4], 0.15, 0.06);
  return {
    look: {
      keyDir: new THREE.Vector3(0.35, -0.75, -0.55), keyColor: '#ffd2a0', keyIntensity: 2.3,
      sky: '#4a5d73', ground: '#2a1d16', hemiIntensity: 0.95,
      rimDir: new THREE.Vector3(-0.35, -0.4, 1), rimColor: '#5fd0ff', rimIntensity: 2.4,
      edge: '#6fd8ff', edgeStrength: 0.55,
      fog: '#1c1a22', fogNear: 24, fogFar: 70, background: '#151319',
      env: ['#2a3240', '#ff9a3a', '#1a1410'],
      finish: { saturation: 1.12, contrast: 1.1, warmth: 0.06, vignette: 0.55, grain: 0.02, motionBlur: 0, bloom: 0.75 },
      exposure: 1.08, dust: '#6e625a', spark: '#ffcf8a',
    },
    update(_dt, time) {
      sparks(time); dust(time);
      mouth.scale.setScalar(1 + Math.sin(time * 7) * 0.04 + Math.sin(time * 13) * 0.03);
    },
  };
}

function crownHall(b: Builder): Built {
  const r = rng(53);
  const wallT = tex(b.bin, 256, 256, flags('#3a3446', '#1e1a26', 21, 4), [14, 4]);
  const wall = b.mesh(new THREE.BoxGeometry(80, 18, 1), b.mat({ color: '#a8a0b8', roughness: 0.9 }), 0, 9, -14);
  (wall.material as THREE.MeshStandardMaterial).map = wallT;
  // Tall windows with cold light.
  const winT = tex(b.bin, 64, 192, (g, w, h) => {
    g.fillStyle = vgrad(g, h, [[0, '#cfe4ff'], [1, '#7fa6d8']]); g.fillRect(0, 0, w, h);
    g.fillStyle = '#1a1a26';
    for (let y = 0; y < h; y += h / 6) g.fillRect(0, y, w, 3);
    g.fillRect(w / 2 - 2, 0, 4, h);
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, w / 2); g.arc(w / 2, w / 2, w / 2, Math.PI, 0); g.lineTo(w, 0); g.closePath(); g.fill();
  });
  const shaftT = tex(b.bin, 64, 128, shaft);
  const winX = [-21, -14, -7, 7, 14, 21];
  for (const x of winX) {
    b.mesh(new THREE.PlaneGeometry(2.4, 7), b.basic({ map: winT, transparent: true, fog: false }), x, 7.5, -13.45);
    b.glowCard(shaftT, '#a8c8ff', 3.6, 13, x + 1.5, 6, -9, 0.28).rotation.z = 0.22;
  }
  // Pillars between the windows.
  const marble = b.mat({ color: '#d9d2c6', roughness: 0.45 });
  const pill: T9[] = [];
  for (const x of [-24.5, -17.5, -10.5, -3.5, 3.5, 10.5, 17.5, 24.5]) pill.push([x, 6, -10]);
  b.inst(new THREE.CylinderGeometry(0.55, 0.65, 12, 12), marble, pill);
  b.inst(new THREE.BoxGeometry(1.7, 0.5, 1.7), marble, pill.map((p) => [p[0], 0.25, p[2]] as T9));
  b.inst(new THREE.BoxGeometry(1.7, 0.5, 1.7), marble, pill.map((p) => [p[0], 11.9, p[2]] as T9));
  // Banners with an original emblem: a crown split by a crack.
  const bannerT = tex(b.bin, 64, 192, (g, w, h) => {
    g.fillStyle = '#6a1f2b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d9a441'; g.fillRect(4, 4, w - 8, 3); g.fillRect(4, h - 30, w - 8, 3);
    g.beginPath(); g.moveTo(w * 0.2, 90); g.lineTo(w * 0.2, 60); g.lineTo(w * 0.35, 75); g.lineTo(w * 0.5, 52); g.lineTo(w * 0.65, 75); g.lineTo(w * 0.8, 60); g.lineTo(w * 0.8, 90); g.closePath(); g.fill();
    g.strokeStyle = '#6a1f2b'; g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.52, 50); g.lineTo(w * 0.45, 70); g.lineTo(w * 0.55, 78); g.lineTo(w * 0.48, 92); g.stroke();
    g.fillStyle = '#6a1f2b'; g.beginPath(); g.moveTo(0, h); g.lineTo(w / 2, h - 24); g.lineTo(w, h); g.fill();
  });
  const bannerM = b.mat({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide });
  (bannerM as THREE.MeshStandardMaterial).map = bannerT;
  for (const x of [-14, -7, 7, 14]) b.mesh(new THREE.PlaneGeometry(1.4, 4.4), bannerM, x, 8.2, -9.4);
  // The plinth, the empty throne and the cracked crown.
  const stone = b.mat({ color: '#6c6478', roughness: 0.7 });
  for (let s = 0; s < 3; s++) b.mesh(new THREE.BoxGeometry(9 - s * 2, 0.35, 4 - s * 0.8), stone, 0, 0.17 + s * 0.35, -11 + s * 0.3);
  const gold = b.mat({ color: '#d9a441', roughness: 0.3, metalness: 0.85 });
  const velvet = b.mat({ color: '#6a1f2b', roughness: 0.9 });
  b.mesh(new THREE.BoxGeometry(1.8, 0.5, 1.4), gold, 0, 1.3, -11.4);
  b.mesh(new THREE.BoxGeometry(1.5, 0.25, 1.2), velvet, 0, 1.6, -11.3);
  b.mesh(new THREE.BoxGeometry(1.9, 3.6, 0.3), gold, 0, 3.0, -12.1);
  b.mesh(new THREE.BoxGeometry(1.5, 3.0, 0.1), velvet, 0, 2.8, -11.92);
  b.mesh(new THREE.ConeGeometry(0.3, 0.6, 4), gold, 0, 5.1, -12.1);
  b.mesh(new THREE.CylinderGeometry(0.35, 0.45, 1.6, 10), marble, 0, 1.85, -9.4);
  const crown = new THREE.Group();
  crown.position.set(0, 2.85, -9.4);
  b.group.add(crown);
  for (const side of [-1, 1]) {
    const half = new THREE.Group();
    half.position.x = side * 0.06;
    half.rotation.z = -side * 0.12;
    crown.add(half);
    const band = new THREE.Mesh(b.geo(new THREE.CylinderGeometry(0.4, 0.38, 0.22, 14, 1, true, side > 0 ? 0 : Math.PI, Math.PI)), b.mat({ color: '#e0b04a', roughness: 0.25, metalness: 0.9, side: THREE.DoubleSide, emissive: '#5a3a10', emissiveIntensity: 0.4 }));
    half.add(band);
    for (let k = 0; k < 3; k++) {
      const a = (side > 0 ? 0 : Math.PI) + ((k + 0.5) / 3) * Math.PI;
      const sp = new THREE.Mesh(b.geo(new THREE.ConeGeometry(0.07, 0.32, 4)), gold);
      sp.position.set(Math.sin(a) * 0.39, 0.25, Math.cos(a) * 0.39);
      half.add(sp);
    }
  }
  const crownGlow = b.glowCard(tex(b.bin, 64, 64, roundGlow), '#ffd27a', 2.6, 2.6, 0, 2.9, -9.2, 0.7);
  // Carpet runner towards the throne.
  const carpetT = tex(b.bin, 64, 256, (g, w, h) => { g.fillStyle = '#7a1f2b'; g.fillRect(0, 0, w, h); g.fillStyle = '#d9a441'; g.fillRect(4, 0, 4, h); g.fillRect(w - 8, 0, 4, h); });
  const carpet = b.mesh(new THREE.PlaneGeometry(3, 16).rotateX(-Math.PI / 2), b.mat({ color: '#ffffff', roughness: 0.95 }), 0, 0.012, -1.5);
  (carpet.material as THREE.MeshStandardMaterial).map = carpetT;
  carpet.receiveShadow = true;
  // Candle stands either side.
  const stands: T9[] = [];
  for (const x of [-5, 5, -12, 12]) stands.push([x, 0.9, -7]);
  b.inst(new THREE.CylinderGeometry(0.06, 0.18, 1.8, 6), gold, stands);
  const flame = tex(b.bin, 64, 64, roundGlow);
  const flames = stands.map((s) => b.glowCard(flame, '#ffb85a', 0.7, 0.9, s[0], 2.0, s[2] + 0.1, 1.8));
  // Foreground: a rope barrier on gold posts.
  b.inst(new THREE.CylinderGeometry(0.04, 0.06, 0.5, 8), gold, [-27, -18, -9, 0, 9, 18, 27].map((x) => [x, 0.25, 4.2] as T9));
  const rope = b.inst(new THREE.TorusGeometry(4.5, 0.035, 5, 20, Math.PI), velvet, [-22.5, -13.5, -4.5, 4.5, 13.5, 22.5].map((x) => [x, 0.48, 4.2, 0, 0, Math.PI, 1, 0.06, 1] as T9));
  void rope;
  // Polished marble floor.
  const checker: (g: CanvasRenderingContext2D, w: number, h: number) => void = (g, w, h) => {
    const n = 4, s = w / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = (x + y) % 2 ? '#2a2632' : '#d8d0c4'; g.fillRect(x * s, y * s, s, s);
      g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(x * s, y * s, s, s);
    }
    for (let k = 0; k < 40; k++) { g.strokeStyle = `rgba(120,110,130,${0.1 + r() * 0.15})`; g.beginPath(); g.moveTo(r() * w, r() * h); g.lineTo(r() * w, r() * h); g.stroke(); }
  };
  b.floor(tex(b.bin, 256, 256, checker, [20, 6]), '#ffffff', 0.35, 0.1, 80, 9, -14);
  const motesUp = motes(b, 80, '#cfe0ff', [0, 0, -7], [40, 11, 5], 0.12, 0.05);
  return {
    look: {
      keyDir: new THREE.Vector3(0.5, -0.75, -0.45), keyColor: '#fff0d8', keyIntensity: 2.4,
      sky: '#8090b8', ground: '#30261e', hemiIntensity: 0.9,
      rimDir: new THREE.Vector3(-0.25, -0.3, 1), rimColor: '#9ab8ff', rimIntensity: 2.4,
      edge: '#a8c4ff', edgeStrength: 0.55,
      fog: '#1b1d2b', fogNear: 30, fogFar: 85, background: '#14151f',
      env: ['#2a2e44', '#a8c8ff', '#241c18'],
      finish: { saturation: 1.05, contrast: 1.1, warmth: -0.02, vignette: 0.55, grain: 0.02, motionBlur: 0, bloom: 0.6 },
      exposure: 1.05, dust: '#8c8496', spark: '#ffe2a8',
    },
    update(_dt, time) {
      motesUp(time);
      crown.rotation.y = Math.sin(time * 0.3) * 0.15;
      crownGlow.scale.setScalar(1 + Math.sin(time * 1.5) * 0.05);
      flames.forEach((f, k) => f.scale.set(1 + Math.sin(time * 9 + k) * 0.08, 1 + Math.sin(time * 11 + k * 2) * 0.12, 1));
    },
  };
}

/** A bell profile (outside down, inside back up), mouth along -Y. */
function bellGeometry(scale: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const outer = [[0.001, 0.06], [0.05, 0.06], [0.085, 0.03], [0.1, -0.06], [0.115, -0.15], [0.15, -0.23], [0.185, -0.27], [0.19, -0.285]];
  for (const [r, y] of outer) pts.push(new THREE.Vector2(r * scale, y * scale));
  const inner = [[0.165, -0.28], [0.13, -0.22], [0.095, -0.14], [0.08, -0.05], [0.04, 0.02], [0.001, 0.03]];
  for (const [r, y] of inner) pts.push(new THREE.Vector2(r * scale, y * scale));
  return new THREE.LatheGeometry(pts, 14);
}
