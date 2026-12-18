/**
 * World renderer for a racing map:
 *  - gradient sky dome + distance fog
 *  - road ribbons (main + shortcuts) split into pieces for frustum culling
 *  - terrain streamed in 256 m chunks with 3 levels of detail (+ skirts to
 *    hide cracks), and one coarse "far" terrain mesh out to the horizon
 *  - scenery as instanced meshes per chunk, with LOD + quality-based density
 *  - water, start gantry, guard rails, boost pads, item boxes
 *
 * Chunk building is spread over frames with a time budget so streaming never
 * causes big hitches.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import { CHUNK_SIZE, Track, emptyHit, type Path, type SceneryInstance } from '../sim/track';
import type { SceneryKind } from '../sim/mapTypes';
import { BIG_KINDS, itemBoxTexture, sceneryGeometry } from './models';
import { clamp, hash01, smoothstep } from '../sim/math';

interface Chunk {
  cx: number;
  cz: number;
  lod: number;
  terrain: THREE.Mesh | null;
  scenery: THREE.InstancedMesh[];
  sceneryLod: number;
}

const LOD_RES = [
  [16, 8, 4], // terrainDetail 0 (Low)
  [32, 16, 8], // 1 (Medium)
  [48, 24, 12], // 2 (High/Ultra)
];

export class World {
  readonly group = new THREE.Group();
  private chunks = new Map<string, Chunk>();
  private terrainMat: THREE.Material;
  private sceneryMat: THREE.Material;
  private sceneryGeo = new Map<SceneryKind, [THREE.BufferGeometry, THREE.BufferGeometry]>();
  private radius: number;
  private sceneryRadius: number;
  private sky: THREE.Mesh;
  private farUniform = { value: new THREE.Vector3() };
  private sinkUniform = { value: 600 };
  private itemBoxes: THREE.InstancedMesh;
  private padMats: THREE.MeshBasicMaterial[] = [];
  private time = 0;
  private colors: { ground: THREE.Color[]; cliff: THREE.Color; peak: THREE.Color | null; water: THREE.Color };
  private buildQueue: string[] = [];
  private tmpHit = emptyHit();

  constructor(private core: RenderCore, private track: Track, scene: THREE.Scene) {
    const def = track.def;
    const preset = core.preset;
    this.radius = Math.min(preset.viewDistance * 0.75, 1100);
    this.sceneryRadius = Math.min(this.radius, 300 + preset.sceneryDensity * 450);
    this.colors = {
      ground: def.colors.ground.map((c) => new THREE.Color(c)),
      cliff: new THREE.Color(def.colors.cliff),
      peak: def.colors.peak ? new THREE.Color(def.colors.peak) : null,
      water: new THREE.Color(def.colors.water),
    };
    this.terrainMat = core.material({ vertexColors: true, flat: true, roughness: 0.95 });
    this.sceneryMat = core.material({ vertexColors: true, flat: true, roughness: 0.8 });

    scene.fog = new THREE.Fog(def.sky.fog, preset.viewDistance * 0.35, preset.viewDistance);
    scene.background = new THREE.Color(def.sky.horizon);
    this.sky = this.buildSky();
    this.group.add(this.sky);
    this.buildRoads();
    this.buildStartGantry();
    this.buildBarriers();
    this.buildPads();
    this.itemBoxes = this.buildItemBoxes();
    if (track.def.world.water !== undefined) this.buildWater();
    this.buildFarTerrain();
    scene.add(this.group);
  }

  // ------------------------------------------------------------------ sky

  private buildSky() {
    const s = this.track.def.sky;
    const sun = new THREE.Vector3(...s.sunDir).normalize().negate();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(s.top) },
        horizon: { value: new THREE.Color(s.horizon) },
        ground: { value: new THREE.Color(s.fog) },
        sunDir: { value: sun },
        sunColor: { value: new THREE.Color(s.sunColor) },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunColor;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 1.0, h), 0.55)) : mix(horizon, ground, smoothstep(0.0, -0.08, h));
          float sd = max(dot(d, sunDir), 0.0);
          col += sunColor * (pow(sd, 900.0) * 3.0 + pow(sd, 12.0) * 0.25);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    return sky;
  }

  // ------------------------------------------------------------------ roads

  private buildRoads() {
    const def = this.track.def;
    const roadMat = this.core.material({ vertexColors: true, flat: false, roughness: 0.9 });
    const road = new THREE.Color(def.colors.road);
    const edge = new THREE.Color(def.colors.roadEdge);
    const line = new THREE.Color(def.colors.line);
    const red = new THREE.Color('#d83a3a');
    const dirt = new THREE.Color(def.colors.cliff).multiplyScalar(0.8);
    const castShadow = false;
    for (const p of this.track.paths) {
      const isMain = p.index === 0;
      const surface = isMain ? road : road.clone().lerp(new THREE.Color(def.colors.ground[0]), 0.35);
      const pieceLen = 48;
      const segs = p.closed ? p.n : p.n - 1;
      for (let start = 0; start < segs; start += pieceLen) {
        const end = Math.min(segs, start + pieceLen);
        const pos: number[] = [];
        const col: number[] = [];
        const quad = (i: number, l0: number, l1: number, h0: number, h1: number, c: THREE.Color) => {
          const j = p.closed ? (i + 1) % p.n : i + 1;
          const a = vtx(p, i, l0, h0), b = vtx(p, i, l1, h1), cc = vtx(p, j, l1, h1), d = vtx(p, j, l0, h0);
          pos.push(...a, ...b, ...cc, ...a, ...cc, ...d);
          for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
        };
        const hw = p.width / 2;
        for (let i = start; i < end; i++) {
          const v = 0.96 + hash01(i, p.index) * 0.06;
          const sc = surface.clone().multiplyScalar(v);
          const stripe = Math.floor(i / 2) % 2 === 0;
          const curb = isMain ? (stripe ? edge : red) : dirt;
          quad(i, -hw, -0.25, 0.02, 0.02, sc);
          quad(i, 0.25, hw, 0.02, 0.02, sc);
          const dash = isMain && Math.floor(i / 3) % 2 === 0;
          quad(i, -0.25, 0.25, 0.03, 0.03, dash ? line : sc);
          quad(i, -hw - 1.1, -hw, 0.08, 0.06, curb);
          quad(i, hw, hw + 1.1, 0.06, 0.08, curb);
          // Skirts down to the terrain so the road never looks like it floats.
          quad(i, -hw - 2.2, -hw - 1.1, -1.6, 0.08, dirt);
          quad(i, hw + 1.1, hw + 2.2, 0.08, -1.6, dirt);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, roadMat);
        m.receiveShadow = this.core.preset.shadows !== 'none';
        m.castShadow = castShadow;
        this.group.add(m);
      }
    }
  }

  private buildStartGantry() {
    const p = this.track.main;
    const hw = p.width / 2 + 2;
    const mat = this.core.material({ vertexColors: false, color: '#2a2d36', roughness: 0.6, metalness: 0.3 });
    const g = new THREE.Group();
    const post = new THREE.BoxGeometry(0.8, 8, 0.8);
    const l = new THREE.Mesh(post, mat);
    l.position.set(-hw, 4, 0);
    const r = new THREE.Mesh(post, mat);
    r.position.set(hw, 4, 0);
    // Checkered banner.
    const c = document.createElement('canvas');
    c.width = 256; c.height = 32;
    const ctx = c.getContext('2d')!;
    for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) {
      ctx.fillStyle = (x + y) % 2 ? '#111' : '#fff';
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const banner = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 1, 1.6, 0.5), new THREE.MeshBasicMaterial({ map: tex }));
    banner.position.set(0, 8, 0);
    // Checkered line on the road.
    const lineTex = tex.clone();
    lineTex.wrapS = lineTex.wrapT = THREE.RepeatWrapping;
    lineTex.repeat.set(1, 1);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(p.width, 2.5), new THREE.MeshBasicMaterial({ map: lineTex, polygonOffset: true, polygonOffsetFactor: -2 }));
    line.rotation.x = -Math.PI / 2;
    line.position.y = 0.06;
    g.add(l, r, banner, line);
    l.castShadow = r.castShadow = banner.castShadow = true;
    g.position.set(p.x[0], p.y[0], p.z[0]);
    g.rotation.y = Math.atan2(p.tx[0], p.tz[0]);
    this.group.add(g);
  }

  private buildBarriers() {
    const p = this.track.main;
    const pos: number[] = [];
    const col: number[] = [];
    const a = new THREE.Color('#c8ccd4');
    const b = new THREE.Color('#d83a3a');
    for (let i = 0; i < p.n; i++) {
      if (!p.barrier[i]) continue;
      const j = (i + 1) % p.n;
      for (const side of [-1, 1]) {
        const lat = side * (p.width / 2 + 1.3);
        const c = Math.floor(i / 2) % 2 ? a : b;
        const v0 = vtx(p, i, lat, 0.1), v1 = vtx(p, j, lat, 0.1), v2 = vtx(p, j, lat, 1.1), v3 = vtx(p, i, lat, 1.1);
        if (side < 0) pos.push(...v0, ...v1, ...v2, ...v0, ...v2, ...v3);
        else pos.push(...v0, ...v2, ...v1, ...v0, ...v3, ...v2);
        for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.core.material({ vertexColors: true, flat: true, side: THREE.DoubleSide, roughness: 0.5 }));
    m.castShadow = true;
    this.group.add(m);
  }

  private buildPads() {
    const shape = new THREE.Shape();
    shape.moveTo(-2.4, -2.5); shape.lineTo(0, 0.5); shape.lineTo(2.4, -2.5); shape.lineTo(2.4, -1.2); shape.lineTo(0, 1.8); shape.lineTo(-2.4, -1.2);
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    for (const pad of this.track.boostPads) {
      for (let k = 0; k < 3; k++) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -3, fog: true });
        this.padMats.push(mat);
        const m = new THREE.Mesh(geo, mat);
        m.position.set(pad.x + Math.sin(pad.yaw) * (k * 2.4 - 2.4), pad.y + 0.07, pad.z + Math.cos(pad.yaw) * (k * 2.4 - 2.4));
        // The arrow shape points toward local -z after rotateX; flip to face driving direction.
        m.rotation.y = pad.yaw + Math.PI;
        this.group.add(m);
      }
    }
  }

  private buildItemBoxes() {
    const tex = itemBoxTexture();
    const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, transparent: true, opacity: 0.88, roughness: 0.3 });
    const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1.8, 1.8), mat, Math.max(1, this.track.itemBoxes.length));
    boxes.count = this.track.itemBoxes.length;
    boxes.frustumCulled = false;
    this.group.add(boxes);
    return boxes;
  }

  private buildWater() {
    const level = this.track.def.world.water ?? 0;
    const size = this.track.def.world.size * 4;
    const mat = this.core.preset.pbr
      ? new THREE.MeshStandardMaterial({ color: this.colors.water, roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.88 })
      : new THREE.MeshLambertMaterial({ color: this.colors.water, transparent: true, opacity: 0.9 });
    const env = this.core.skyEnvironment(this.track.def.sky.top, this.track.def.sky.horizon, this.track.def.sky.fog);
    if (env && mat instanceof THREE.MeshStandardMaterial) {
      mat.envMap = env;
      mat.envMapIntensity = 1.2;
    }
    const w = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), mat);
    w.rotation.x = -Math.PI / 2;
    w.position.y = level;
    w.receiveShadow = this.core.preset.shadows !== 'none';
    this.group.add(w);
  }

  // ------------------------------------------------------------------ terrain

  /** Colour for a terrain vertex: altitude bands, cliffs, snow caps, fake AO. */
  private groundColor(x: number, y: number, z: number, slope: number, out: THREE.Color) {
    const g = this.colors.ground;
    const water = this.track.def.world.water;
    const base = water !== undefined ? water : 0;
    const n = this.track.noise.noise(x * 0.02, z * 0.02) * 0.5 + 0.5;
    const hNorm = clamp((y - base) / 60 + (n - 0.5) * 0.3, 0, 1);
    if (water !== undefined && y < water + 2.2) out.copy(g[0]); // beach/sand
    else if (hNorm < 0.5) out.copy(g[1]).lerp(g[2], smoothstep(0.2, 0.5, hNorm) * 0.6);
    else out.copy(g[1]).lerp(g[2], smoothstep(0.3, 1, hNorm));
    if (water !== undefined && y < water + 3.5 && y >= water + 2.2) out.lerp(g[1], (y - water - 2.2) / 1.3);
    out.lerp(this.colors.cliff, smoothstep(0.45, 0.85, slope));
    const peakH = this.track.def.colors.peakHeight;
    if (this.colors.peak && peakH !== undefined) out.lerp(this.colors.peak, smoothstep(peakH - 25, peakH + 15, y + n * 30) * (1 - smoothstep(0.7, 0.95, slope)));
    // Baked brightness variation (cheap "ambient occlusion" + noise).
    out.multiplyScalar(0.88 + n * 0.18);
  }

  private buildTerrainGeometry(cx: number, cz: number, res: number): THREE.BufferGeometry {
    const n = res + 1;
    const step = CHUNK_SIZE / res;
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    // Heights with a 1-vertex border for slope estimation.
    const hb = new Float32Array((n + 2) * (n + 2));
    for (let j = -1; j <= n; j++) {
      for (let i = -1; i <= n; i++) {
        hb[(j + 1) * (n + 2) + i + 1] = this.track.terrainHeight(x0 + i * step, z0 + j * step, this.tmpHit);
      }
    }
    const H = (i: number, j: number) => hb[(j + 1) * (n + 2) + i + 1];
    const vcount = n * n + 4 * n;
    const pos = new Float32Array(vcount * 3);
    const col = new Float32Array(vcount * 3);
    const c = new THREE.Color();
    let v = 0;
    const put = (x: number, y: number, z: number, slope: number) => {
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
      this.groundColor(x, y, z, slope, c);
      col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
      v++;
    };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * step);
        const dz = (H(i, j + 1) - H(i, j - 1)) / (2 * step);
        const slope = Math.min(1, Math.hypot(dx, dz));
        put(x0 + i * step, H(i, j), z0 + j * step, slope);
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
        // Alternate the diagonal for a less regular look.
        if ((i + j) % 2) idx.push(a, cc, b, b, cc, d);
        else idx.push(a, cc, d, a, d, b);
      }
    }
    // Skirts: hang the edges down to hide cracks between LOD levels.
    const skirt = (getIdx: (k: number) => number, flip: boolean) => {
      const startV = v;
      for (let k = 0; k < n; k++) {
        const src = getIdx(k);
        put(pos[src * 3], pos[src * 3 + 1] - step * 0.6, pos[src * 3 + 2], 1);
        col[(v - 1) * 3] = col[src * 3]; col[(v - 1) * 3 + 1] = col[src * 3 + 1]; col[(v - 1) * 3 + 2] = col[src * 3 + 2];
      }
      for (let k = 0; k < n - 1; k++) {
        const a = getIdx(k), b = getIdx(k + 1), sa = startV + k, sb = startV + k + 1;
        if (flip) idx.push(a, b, sa, b, sb, sa);
        else idx.push(a, sa, b, b, sa, sb);
      }
    };
    skirt((k) => k, true); // z0 edge (faces -z)
    skirt((k) => res * n + k, false); // far z edge (faces +z)
    skirt((k) => k * n, false); // x0 edge (faces -x)
    skirt((k) => k * n + res, true); // far x edge (faces +x)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  /** One coarse mesh to the horizon. Sinks out of sight near the camera, where detailed chunks are. */
  private buildFarTerrain() {
    const size = this.track.def.world.size * 1.6;
    const res = 96;
    const step = (size * 2) / res;
    const n = res + 1;
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const c = new THREE.Color();
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = -size + i * step;
        const z = -size + j * step;
        const y = this.track.terrainHeight(x, z, this.tmpHit);
        const k = (j * n + i) * 3;
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
        const yx = this.track.terrainRaw(x + 20, z);
        const yz = this.track.terrainRaw(x, z + 20);
        this.groundColor(x, y, z, Math.min(1, Math.hypot(yx - y, yz - y) / 20), c);
        col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const a = j * n + i;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat = this.core.material({ vertexColors: true, flat: true, roughness: 1 });
    const prev = mat.onBeforeCompile;
    const cam = this.farUniform;
    const sink = this.sinkUniform;
    mat.onBeforeCompile = (shader, r) => {
      prev.call(mat, shader, r);
      shader.uniforms.uCam = cam;
      shader.uniforms.uSink = sink;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uCam;\nuniform float uSink;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 farWp = modelMatrix * vec4(position, 1.0);
          float farD = distance(farWp.xz, uCam.xz);
          transformed.y -= (1.0 - smoothstep(uSink * 0.8, uSink, farD)) * 400.0;`);
    };
    mat.customProgramCacheKey = () => 'far-terrain';
    const far = new THREE.Mesh(g, mat);
    far.frustumCulled = false;
    far.receiveShadow = false;
    this.group.add(far);
  }

  // ------------------------------------------------------------------ chunks

  private lodFor(dist: number) {
    return dist < 320 ? 0 : dist < 650 ? 1 : 2;
  }

  /** Build everything near a position immediately (loading screen). */
  async prebuild(x: number, z: number, onProgress: (f: number) => void) {
    this.update(new THREE.Vector3(x, 0, z), 0, false);
    const total = this.buildQueue.length;
    let done = 0;
    while (this.buildQueue.length) {
      const t0 = performance.now();
      while (this.buildQueue.length && performance.now() - t0 < 30) {
        this.buildNext();
        done++;
      }
      onProgress(total ? done / total : 1);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  private buildNext() {
    const key = this.buildQueue.shift();
    if (!key) return;
    const ch = this.chunks.get(key);
    if (!ch) return;
    this.buildChunk(ch);
  }

  private buildChunk(ch: Chunk) {
    const detail = this.core.preset.terrainDetail;
    const res = LOD_RES[Math.min(2, detail)][ch.lod];
    if (ch.terrain) {
      this.group.remove(ch.terrain);
      ch.terrain.geometry.dispose();
    }
    const t = new THREE.Mesh(this.buildTerrainGeometry(ch.cx, ch.cz, res), this.terrainMat);
    t.receiveShadow = this.core.preset.shadows !== 'none';
    t.userData.lod = ch.lod;
    ch.terrain = t;
    this.group.add(t);
    this.buildScenery(ch);
  }

  private buildScenery(ch: Chunk) {
    for (const m of ch.scenery) {
      this.group.remove(m);
      m.dispose();
    }
    ch.scenery = [];
    const center = new THREE.Vector3((ch.cx + 0.5) * CHUNK_SIZE, 0, (ch.cz + 0.5) * CHUNK_SIZE);
    const dist = center.distanceTo(this.lastCam.clone().setY(0));
    const all = this.track.scenery(ch.cx, ch.cz);
    const density = this.core.preset.sceneryDensity;
    const byKind = new Map<SceneryKind, SceneryInstance[]>();
    const farAway = dist > this.sceneryRadius;
    for (const s of all) {
      // Colliding objects are always shown (so you never hit something invisible).
      if (s.r <= 0 && s.keep > density) continue;
      if (farAway && !BIG_KINDS.has(s.kind)) continue;
      let list = byKind.get(s.kind);
      if (!list) byKind.set(s.kind, (list = []));
      list.push(s);
    }
    const useLow = ch.lod >= 1;
    ch.sceneryLod = ch.lod;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const color = new THREE.Color();
    const shadows = this.core.preset.shadows !== 'none';
    for (const [kind, list] of byKind) {
      let geos = this.sceneryGeo.get(kind);
      if (!geos) this.sceneryGeo.set(kind, (geos = sceneryGeometry(kind)));
      const mesh = new THREE.InstancedMesh(useLow ? geos[1] : geos[0], this.sceneryMat, list.length);
      list.forEach((s, i) => {
        q.setFromAxisAngle(up, s.rot);
        const sy = kind === 'building' || kind === 'tower' ? s.scale * (0.8 + s.keep * 0.9) : s.scale;
        m4.compose(new THREE.Vector3(s.x, s.y - 0.1, s.z), q, new THREE.Vector3(s.scale, sy, s.scale));
        mesh.setMatrixAt(i, m4);
        // Per-instance tint: buildings get pastel colours, nature small variation.
        if (kind === 'building' || kind === 'tower' || kind === 'house') color.setHSL(hash01(Math.round(s.x), Math.round(s.z)), 0.35, 0.72);
        else color.setScalar(0.85 + s.keep * 0.25);
        mesh.setColorAt(i, color);
      });
      mesh.castShadow = shadows && !useLow;
      mesh.receiveShadow = false;
      mesh.computeBoundingSphere();
      ch.scenery.push(mesh);
      this.group.add(mesh);
    }
  }

  private lastCam = new THREE.Vector3();

  /** Stream chunks around the camera. Call every frame. */
  update(cam: THREE.Vector3, dt: number, budget = true) {
    this.time += dt;
    this.lastCam.copy(cam);
    this.sky.position.copy(cam);
    this.farUniform.value.copy(cam);
    this.sinkUniform.value = this.radius;
    const R = this.radius;
    const ccx = Math.floor(cam.x / CHUNK_SIZE);
    const ccz = Math.floor(cam.z / CHUNK_SIZE);
    const cr = Math.ceil(R / CHUNK_SIZE) + 1;
    const wanted = new Set<string>();
    const limit = this.track.def.world.size * 1.6;
    for (let dz = -cr; dz <= cr; dz++) {
      for (let dx = -cr; dx <= cr; dx++) {
        const cx = ccx + dx;
        const cz = ccz + dz;
        if (Math.abs(cx * CHUNK_SIZE) > limit || Math.abs(cz * CHUNK_SIZE) > limit) continue;
        // Distance from camera to the nearest point of the chunk.
        const nx = clamp(cam.x, cx * CHUNK_SIZE, (cx + 1) * CHUNK_SIZE);
        const nz = clamp(cam.z, cz * CHUNK_SIZE, (cz + 1) * CHUNK_SIZE);
        const d = Math.hypot(nx - cam.x, nz - cam.z);
        if (d > R) continue;
        const key = `${cx},${cz}`;
        wanted.add(key);
        const lod = this.lodFor(d);
        const ch = this.chunks.get(key);
        if (!ch) {
          this.chunks.set(key, { cx, cz, lod, terrain: null, scenery: [], sceneryLod: -1 });
          this.queue(key, d);
        } else if (ch.lod !== lod && ch.terrain) {
          ch.lod = lod;
          this.queue(key, d);
        }
      }
    }
    // Drop chunks that are out of range.
    for (const [key, ch] of this.chunks) {
      if (wanted.has(key)) continue;
      if (ch.terrain) {
        this.group.remove(ch.terrain);
        ch.terrain.geometry.dispose();
      }
      for (const m of ch.scenery) {
        this.group.remove(m);
        m.dispose();
      }
      this.chunks.delete(key);
    }
    if (budget) {
      const t0 = performance.now();
      const ms = this.core.preset.name === 'low' ? 3 : 5;
      while (this.buildQueue.length && performance.now() - t0 < ms) this.buildNext();
    }
    // Animate boost pads + item boxes.
    for (let i = 0; i < this.padMats.length; i++) {
      const phase = (this.time * 3 - (i % 3) * 0.6) % 1;
      this.padMats[i].color.setHSL(0.08 + phase * 0.06, 1, 0.45 + phase * 0.25);
    }
  }

  private queue(key: string, dist: number) {
    if (!this.buildQueue.includes(key)) this.buildQueue.push(key);
    // Nearest chunks first.
    const cam = this.lastCam;
    const d = (k: string) => {
      const [cx, cz] = k.split(',').map(Number);
      return Math.hypot((cx + 0.5) * CHUNK_SIZE - cam.x, (cz + 0.5) * CHUNK_SIZE - cam.z);
    };
    void dist;
    this.buildQueue.sort((a, b) => d(a) - d(b));
  }

  /** Update item box visibility/animation from the sim's box timers. */
  updateBoxes(active: (i: number) => boolean) {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    this.track.itemBoxes.forEach((b, i) => {
      const on = active(i);
      e.set(this.time * 0.7 + i, this.time * 1.1 + i * 0.5, 0);
      q.setFromEuler(e);
      const s = on ? 1 : 0.0001;
      m4.compose(new THREE.Vector3(b.x, b.y + Math.sin(this.time * 2 + i) * 0.25, b.z), q, new THREE.Vector3(s, s, s));
      this.itemBoxes.setMatrixAt(i, m4);
    });
    this.itemBoxes.instanceMatrix.needsUpdate = true;
  }

  get chunkCount() { return this.chunks.size; }
  get pending() { return this.buildQueue.length; }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    for (const [hi, lo] of this.sceneryGeo.values()) {
      hi.dispose();
      lo.dispose();
    }
    this.group.removeFromParent();
  }
}

/** World position of a point on a path at lateral offset `lat` and height offset `h`. */
function vtx(p: Path, i: number, lat: number, h: number): [number, number, number] {
  return [p.x[i] - p.tz[i] * lat, p.y[i] + h, p.z[i] + p.tx[i] * lat];
}
