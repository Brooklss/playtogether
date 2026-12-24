/**
 * Everything built along the track itself: the road surface, kerbs, guard
 * rails, start gantry, light arches, boost pads and pick-ups.
 */
import * as THREE from 'three';
import type { RenderCore } from '../../../platform/render/renderCore';
import type { Path, Track } from '../sim/track';
import type { Atmosphere } from './atmosphere';
import { flareTexture } from './cars';
import { GATE_OUT } from '../sim/track';
import { kerbMaterial, metalMaterial, propMaterial, type Surfaces } from './ground';
import { torii } from './rocks';
import { REFLECT_LAYER, type Look } from './shading';
import { merge } from './structures';

type V3 = [number, number, number];
/** World position at road sample i, `lat` metres right of centre, `h` above the road. */
const at = (p: Path, i: number, lat: number, h: number): V3 => {
  const k = p.closed ? ((i % p.n) + p.n) % p.n : Math.min(p.n - 1, i);
  return [p.x[k] - p.tz[k] * lat, p.y[k] + h, p.z[k] + p.tx[k] * lat];
};

/** Which parts of the main road have kerbs: samples in or next to a corner. */
export function kerbSamples(track: Track): Uint8Array {
  const n = track.main.n, on = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (Math.abs(track.curvature(i, 5)) > 0.0062) for (let k = -5; k <= 5; k++) on[(i + k + n) % n] = 1;
  return on;
}

export class Trackside {
  readonly group = new THREE.Group();
  private mats: THREE.Material[] = [];
  private pads: { mat: THREE.ShaderMaterial }[] = [];
  private boxes: THREE.InstancedMesh | null = null;
  private halos: THREE.InstancedMesh | null = null;
  private textures: THREE.Texture[] = [];

  constructor(private core: RenderCore, private track: Track, private look: Look, private atmo: Atmosphere, private sf: Surfaces, road: THREE.Material) {
    this.mats.push(road);
    this.buildRoad(road);
    this.buildKerbs();
    this.buildRails();
    this.buildGantry();
    if (track.def.arches) this.buildArches(track.def.arches);
    if (track.def.gates) this.buildGates(track.def.gates);
    this.buildPads();
    this.buildRamps();
    this.buildBoxes();
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, o: { cast?: boolean; receive?: boolean; reflect?: boolean; order?: number } = {}) {
    const m = new THREE.Mesh(geo, mat);
    const s = this.core.preset.shadows !== 'none';
    m.castShadow = s && !!o.cast;
    m.receiveShadow = s && o.receive !== false;
    if (o.reflect) m.layers.enable(REFLECT_LAYER);
    if (o.order) m.renderOrder = o.order;
    this.group.add(m);
    return m;
  }

  private buildRoad(mat: THREE.Material) {
    for (const p of this.track.paths) {
      const main = p.index === 0, hw = p.width / 2;
      const segs = p.closed ? p.n : p.n - 1, step = p.length / segs;
      // Flat across the lanes, then a soft shoulder that dips under the grass.
      const cols: [number, number][] = [[-hw - 4.2, -0.75], [-hw - 2.2, -0.2], [-hw - 0.9, -0.035], [-hw, 0.012], [-hw / 2, 0.016], [0, 0.018], [hw / 2, 0.016], [hw, 0.012], [hw + 0.9, -0.035], [hw + 2.2, -0.2], [hw + 4.2, -0.75]];
      const C = cols.length, piece = 64;
      for (let start = 0; start < segs; start += piece) {
        const end = Math.min(segs, start + piece);
        const pos: number[] = [], nor: number[] = [], rd: number[] = [], idx: number[] = [];
        for (let i = start; i <= end; i++) {
          const curve = main ? this.track.curvature(i % p.n, 6) : -1;
          const a = at(p, i - 1, 0, 0), b = at(p, i + 1, 0, 0);
          const slope = (b[1] - a[1]) / Math.max(0.5, Math.hypot(b[0] - a[0], b[2] - a[2]));
          const k = p.closed ? i % p.n : Math.min(i, p.n - 1);
          for (const [lat, h] of cols) {
            const v = at(p, i, lat, h);
            if (!main && (i < 60 || i > segs - 60)) this.tuck(v);
            pos.push(...v);
            const tilt = Math.abs(lat) > hw ? Math.sign(lat) * 0.12 : 0;
            const nx = -p.tx[k] * slope - p.tz[k] * tilt, nz = -p.tz[k] * slope + p.tx[k] * tilt, l = Math.hypot(nx, 1, nz);
            nor.push(nx / l, 1 / l, nz / l);
            rd.push(lat, i * step, hw, main ? Math.abs(curve) : -1);
          }
        }
        for (let j = 0; j < end - start; j++) for (let q = 0; q < C - 1; q++) {
          const v = j * C + q;
          idx.push(v, v + 1, v + C, v + 1, v + C + 1, v + C);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('road', new THREE.Float32BufferAttribute(rd, 4));
        g.setIndex(idx);
        // The road itself is left out of the wet-road mirror (it is the mirror).
        this.add(g, mat, { reflect: !this.sf.wet });
      }
    }
  }

  /** Where a shortcut joins the main road, its surface dives below it. */
  private tuck(v: V3) {
    const m = this.track.main;
    let k = 0, best = Infinity;
    for (let i = 0; i < m.n; i++) {
      const d = (m.x[i] - v[0]) ** 2 + (m.z[i] - v[2]) ** 2;
      if (d < best) { best = d; k = i; }
    }
    const inside = m.width / 2 - Math.abs((v[0] - m.x[k]) * -m.tz[k] + (v[2] - m.z[k]) * m.tx[k]);
    if (inside > 0 && best < (m.width / 2 + 4) ** 2) v[1] = Math.min(v[1], m.y[k] - 0.03 - 0.3 * Math.min(1, inside / 1.5));
  }

  private buildKerbs() {
    const p = this.track.main, hw = p.width / 2, step = p.length / p.n;
    const on = kerbSamples(this.track);
    const pos: number[] = [], nor: number[] = [], kb: number[] = [], idx: number[] = [];
    // Profile: ramps up from the asphalt, drops off behind.
    const prof: [number, number, number][] = [[-0.28, 0.02, 0], [0.12, 0.055, 0.35], [0.62, 0.085, 0.75], [0.78, 0.05, 1], [0.86, -0.08, 1]];
    for (const side of [-1, 1]) {
      let open = false;
      for (let i = 0; i <= p.n; i++) {
        const k = i % p.n;
        if (!on[k]) { open = false; continue; }
        const edge = !on[(k - 1 + p.n) % p.n] || !on[(k + 1) % p.n] ? 0.1 : 1;
        const s = pos.length / 3;
        for (const [l, h, u] of prof) {
          pos.push(...at(p, k, side * (hw + l), 0.018 + (h - 0.02) * edge));
          const n = u < 0.8 ? -0.09 : 0.8, len = Math.hypot(n, 1);
          nor.push((-p.tz[k] * side * n) / len, 1 / len, (p.tx[k] * side * n) / len);
          kb.push(u, i * step, 0);
        }
        if (open) for (let q = 0; q < prof.length - 1; q++) {
          const a = s - prof.length + q, b = s + q;
          if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b);
          else idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
        open = true;
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('kerb', new THREE.Float32BufferAttribute(kb, 3));
    g.setIndex(idx);
    const mat = kerbMaterial(this.core, this.sf, this.atmo, this.sf.wet);
    this.mats.push(mat);
    this.add(g, mat);
  }

  /** Extrude a cross-section (offset outwards, height) along barrier stretches. */
  private extrude(profile: [number, number][], base: number): THREE.BufferGeometry | null {
    const p = this.track.main, hw = p.width / 2;
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    const C = profile.length;
    for (const side of [-1, 1]) {
      let open = false;
      for (let i = 0; i <= p.n; i++) {
        const k = i % p.n;
        if (!p.barrier[k]) { open = false; continue; }
        const s = pos.length / 3;
        // Two vertices per corner so edges stay crisp.
        for (let q = 0; q < C - 1; q++) {
          const [o0, h0] = profile[q], [o1, h1] = profile[q + 1];
          const no = -(h1 - h0), nh = o1 - o0, l = Math.hypot(no, nh) || 1;
          for (const [o, h] of [[o0, h0], [o1, h1]]) {
            pos.push(...at(p, k, side * (hw + base + o), h));
            nor.push((-p.tz[k] * side * no) / l, nh / l, (p.tx[k] * side * no) / l);
          }
        }
        const W = (C - 1) * 2;
        if (open) for (let q = 0; q < C - 1; q++) {
          const a = s - W + q * 2, b = s + q * 2;
          if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b);
          else idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
        open = true;
      }
    }
    if (!idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
  }

  private buildRails() {
    const night = !!this.track.def.sky.night;
    const p = this.track.main, hw = p.width / 2;
    if (night) {
      // Cast concrete wall with a sloped foot.
      const g = this.extrude([[-0.02, -0.4], [-0.02, 0.09], [0.16, 0.34], [0.23, 1.0], [0.46, 1.0], [0.52, 0.34], [0.7, 0.09], [0.7, -0.6]], 0.13);
      const mat = metalMaterial(this.core, this.atmo, 'concrete');
      this.mats.push(mat);
      if (g) this.add(g, mat, { cast: true, reflect: true });
      const neon = this.track.def.colors.neon;
      if (neon) for (const side of [-1, 1]) {
        // A thin light line let into the top edge.
        const pos: number[] = [], idx: number[] = [];
        let open = false;
        for (let i = 0; i <= p.n; i++) {
          const k = i % p.n;
          if (!p.barrier[k]) { open = false; continue; }
          const s = pos.length / 3;
          pos.push(...at(p, k, side * (hw + 0.355), 0.93), ...at(p, k, side * (hw + 0.36), 0.985));
          if (open) idx.push(s - 2, s, s - 1, s - 1, s, s + 1);
          open = true;
        }
        if (!idx.length) continue;
        const lg = new THREE.BufferGeometry();
        lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        lg.setIndex(idx);
        lg.computeBoundingSphere();
        const lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(neon[side < 0 ? 0 : 1]).lerp(new THREE.Color('#ffffff'), 0.08).multiplyScalar(5), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
        this.mats.push(lm);
        this.add(lg, lm, { receive: false, reflect: true });
      }
      return;
    }
    // Steel W-beam on posts.
    const g = this.extrude([[0.07, 0.46], [0.0, 0.5], [0.0, 0.56], [0.075, 0.61], [0.075, 0.65], [0.0, 0.7], [0.0, 0.76], [0.07, 0.8]], 0.12);
    if (!g) return;
    const steel = metalMaterial(this.core, this.atmo, 'steel');
    this.mats.push(steel);
    this.add(g, steel, { cast: true, reflect: true });
    const spots: THREE.Matrix4[] = [];
    for (let i = 0; i < p.n; i++) if (p.barrier[i] && i % 2 === 0) for (const side of [-1, 1]) {
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(p.tx[i], p.tz[i]));
      m.setPosition(...at(p, i, side * (hw + 0.27), 0));
      spots.push(m);
    }
    const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 1.5, 0.14).translate(0, 0.03, 0), steel, spots.length);
    spots.forEach((m, i) => post.setMatrixAt(i, m));
    post.castShadow = this.core.preset.shadows !== 'none';
    post.receiveShadow = true;
    this.group.add(post);
  }

  /** Square lattice beam along x, `len` long, as merged boxes. */
  private truss(len: number, size: number): THREE.BufferGeometry[] {
    const out: THREE.BufferGeometry[] = [];
    const bar = 0.07;
    for (const y of [-1, 1]) for (const z of [-1, 1]) out.push(new THREE.CylinderGeometry(bar, bar, len, 8).rotateZ(Math.PI / 2).translate(0, (y * size) / 2, (z * size) / 2));
    const n = Math.round(len / size);
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + (i + 0.5) * (len / n), L = Math.hypot(size, len / n), a = Math.atan2(size, len / n) * (i % 2 ? 1 : -1);
      for (const s of [-1, 1]) {
        out.push(new THREE.CylinderGeometry(0.03, 0.03, L, 6).rotateZ(Math.PI / 2 + a).translate(x, 0, (s * size) / 2));
        out.push(new THREE.CylinderGeometry(0.03, 0.03, L, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 2 + a).translate(x, (s * size) / 2, 0));
      }
    }
    return out;
  }

  /** Wooden gates standing over the road. */
  private buildGates(where: number[]) {
    const p = this.track.main, geo = torii(p.width / 2 + GATE_OUT), mat = propMaterial(this.core, this.atmo);
    this.mats.push(mat);
    for (const f of where) {
      const i = Math.round(f * p.n) % p.n, m = this.add(geo, mat, { cast: true });
      m.position.set(p.x[i], p.y[i] - 0.1, p.z[i]);
      m.rotation.y = Math.atan2(p.tx[i], p.tz[i]);
    }
  }

  private buildGantry() {
    const p = this.track.main, hw = p.width / 2, night = !!this.track.def.sky.night;
    const g = new THREE.Group();
    const steel = metalMaterial(this.core, this.atmo, 'dark');
    this.mats.push(steel);
    const W = hw + 2.6, H = 6.9;
    const parts = this.truss(W * 2 + 0.9, 0.9).map((q) => q.translate(0, H, 0));
    for (const s of [-1, 1]) {
      parts.push(...this.truss(H + 0.5, 0.9).map((q) => q.rotateZ(Math.PI / 2).translate(s * W, H / 2, 0)));
      parts.push(new THREE.BoxGeometry(2, 0.5, 2.4).translate(s * W, 0.05, 0));
    }
    const frame = new THREE.Mesh(merge(parts), steel);
    frame.castShadow = this.core.preset.shadows !== 'none';
    frame.receiveShadow = true;
    frame.layers.enable(REFLECT_LAYER);
    g.add(frame);

    // LED board, seen by drivers coming towards the line.
    const c = document.createElement('canvas');
    c.width = 1536; c.height = 160;
    const x = c.getContext('2d')!;
    x.fillStyle = '#050608';
    x.fillRect(0, 0, 1536, 160);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 8; j++) for (const o of [0, 1536 - 160]) {
      x.fillStyle = (i + j) % 2 ? '#0a0b0d' : '#f4f4f0';
      x.fillRect(o + i * 40, j * 20, 40, 20);
    }
    x.fillStyle = '#ffffff';
    x.font = '800 104px "Inter", "Segoe UI", system-ui, sans-serif';
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(this.track.def.name.toUpperCase(), 768, 85, 1120);
    // Visible pixels of the LED wall.
    x.globalAlpha = 0.35;
    x.fillStyle = '#000';
    for (let i = 0; i < 1536; i += 4) x.fillRect(i, 0, 1, 160);
    for (let j = 0; j < 160; j += 4) x.fillRect(0, j, 1536, 1);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.textures.push(tex);
    const led = new THREE.MeshBasicMaterial({ map: tex });
    led.color.setScalar(night ? 2.2 : 1.1);
    this.mats.push(led);
    const bw = hw * 2 - 1, bh = bw * (160 / 1536);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), led);
    board.position.set(0, H, -0.56);
    board.rotation.y = Math.PI;
    board.layers.enable(REFLECT_LAYER);
    const back = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.16, bh + 0.16, 0.1), steel);
    back.position.set(0, H, -0.49);
    back.castShadow = true;
    g.add(board, back);

    // Painted start line and grid boxes.
    const gc = document.createElement('canvas');
    gc.width = 512; gc.height = 1024;
    const y = gc.getContext('2d')!;
    const mx = 512 / p.width, L = 44, my = 1024 / L;
    y.fillStyle = 'rgba(235,235,230,0.92)';
    for (let i = 0; i < 20; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) y.fillRect((i * 512) / 20, j * 0.9 * my, 512 / 20, 0.9 * my);
    for (let k = 0; k < 8; k++) {
      const back1 = 10 + Math.floor(k / 2) * 8 + (k % 2) * 3 - 2.6, lat = (k % 2 === 0 ? -1 : 1) * p.width * 0.22;
      const cx = 256 - lat * mx, cy = back1 * my;
      y.fillRect(cx - 1.35 * mx, cy, 2.7 * mx, 0.16 * my);
      for (const s of [-1.35, 1.2]) y.fillRect(cx + s * mx, cy, 0.15 * mx, 1.5 * my);
    }
    // Wear from thousands of launches.
    y.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) { y.globalAlpha = Math.random() * 0.5; y.fillRect(Math.random() * 512, Math.random() * 1024, 1 + Math.random() * 5, 1 + Math.random() * 9); }
    const gt = new THREE.CanvasTexture(gc);
    gt.colorSpace = THREE.SRGBColorSpace;
    gt.anisotropy = 8;
    this.textures.push(gt);
    const gm = new THREE.MeshStandardMaterial({ map: gt, transparent: true, roughness: night ? 0.35 : 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.core.patchMaterial(gm);
    this.mats.push(gm);
    // Follow the road's height so the paint never floats.
    const rows = 22, pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
    const step = p.length / p.n;
    for (let j = 0; j <= rows; j++) {
      const back1 = (j / rows) * L, f = p.n - back1 / step, i0 = Math.floor(f) % p.n, t = f - Math.floor(f);
      for (const s of [-1, 1]) {
        const a = at(p, i0, s * hw, 0.026), b = at(p, i0 + 1, s * hw, 0.026);
        pos.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
        nor.push(0, 1, 0);
        uv.push(s < 0 ? 1 : 0, 1 - j / rows);
      }
      if (j) idx.push(j * 2 - 2, j * 2, j * 2 - 1, j * 2 - 1, j * 2, j * 2 + 1);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    lg.setIndex(idx);
    gm.side = THREE.DoubleSide;
    this.add(lg, gm, { order: 1 });

    g.position.set(p.x[0], p.y[0], p.z[0]);
    g.rotation.y = Math.atan2(p.tx[0], p.tz[0]);
    this.group.add(g);
  }

  /** Steel hoops over the road with a light tube on the inside. */
  private buildArches(o: { every: number; colors: string[] }) {
    const p = this.track.main, L = p.length, count = Math.max(1, Math.floor(L / (o.every * 2)));
    const R = p.width / 2 + 3.2, squash = 0.72;
    const steel = metalMaterial(this.core, this.atmo, 'dark');
    this.mats.push(steel);
    const spots: THREE.Matrix4[] = [], cols: THREE.Color[] = [];
    for (let k = 0; k < count; k++) {
      const along = (k + 0.5) * (L / count);
      if (along < 40 || along > L - 40) continue;
      const q = this.track.pointAt(along);
      spots.push(new THREE.Matrix4().compose(new THREE.Vector3(q.x, q.y - 0.4, q.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(q.tx, q.tz)), new THREE.Vector3(1, squash, 1)));
      cols.push(new THREE.Color(o.colors[k % o.colors.length]).lerp(new THREE.Color('#ffffff'), 0.1).multiplyScalar(6));
    }
    if (!spots.length) return;
    const hoop = merge([new THREE.TorusGeometry(R + 0.25, 0.17, 8, 56, Math.PI).translate(0, 0, 0.42), new THREE.TorusGeometry(R + 0.25, 0.17, 8, 56, Math.PI).translate(0, 0, -0.42),
      ...Array.from({ length: 15 }, (_, i) => { const a = ((i + 0.5) / 15) * Math.PI; return new THREE.BoxGeometry(0.1, 0.1, 0.84).translate(Math.cos(a) * (R + 0.25), Math.sin(a) * (R + 0.25), 0); }),
      new THREE.BoxGeometry(1, 1.6, 1.6).translate(R + 0.25, 0.2, 0), new THREE.BoxGeometry(1, 1.6, 1.6).translate(-R - 0.25, 0.2, 0)]);
    const tube = new THREE.TorusGeometry(R, 0.055, 6, 64, Math.PI);
    const lm = new THREE.MeshBasicMaterial();
    this.mats.push(lm);
    const a = new THREE.InstancedMesh(hoop, steel, spots.length), b = new THREE.InstancedMesh(tube, lm, spots.length);
    spots.forEach((m, i) => { a.setMatrixAt(i, m); b.setMatrixAt(i, m); b.setColorAt(i, cols[i]); });
    a.castShadow = this.core.preset.shadows !== 'none';
    a.receiveShadow = true;
    for (const m of [a, b]) { m.layers.enable(REFLECT_LAYER); m.frustumCulled = false; this.group.add(m); }
  }

  private buildPads() {
    const night = !!this.track.def.sky.night;
    const p = this.track.main;
    for (const pad of this.track.boostPads) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide,
        uniforms: { uTime: this.look.time, uK: { value: night ? 3.2 : 2.2 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform float uTime, uK;
          void main() {
            vec2 p = vec2((vUv.x - 0.5) * 6.0, vUv.y * 9.0);
            // LED strips let into dark glass, running forwards.
            float ch = fract((p.y - abs(p.x) * 0.75) / 1.8 - uTime * 1.9);
            float bar = smoothstep(0.0, 0.06, ch) * (1.0 - smoothstep(0.3, 0.42, ch));
            float dots = smoothstep(0.75, 0.35, length(fract(p * 9.0) - 0.5) * 1.6);
            float inside = smoothstep(3.0, 2.92, abs(p.x)) * smoothstep(0.0, 0.08, p.y) * smoothstep(9.0, 8.92, p.y);
            float rim = inside * (1.0 - smoothstep(2.84, 2.9, abs(p.x)) * 0.0) * step(2.82, abs(p.x));
            vec3 col = vec3(0.008) + vec3(1.0, 0.36, 0.05) * (bar * dots * (1.0 - smoothstep(2.3, 2.7, abs(p.x))) + rim * 0.5) * uK;
            gl_FragColor = vec4(col, inside * 0.94);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      this.mats.push(mat);
      this.pads.push({ mat });
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let j = 0; j <= 5; j++) for (const s of [-1, 1]) {
        pos.push(...at(p, pad.i - 2 + j, s * 3, 0.03));
        uv.push(s * 0.5 + 0.5, j / 5);
      }
      for (let j = 0; j < 5; j++) { const v = j * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      this.add(g, mat, { receive: false, reflect: true, order: 1 });
    }
  }

  /** Stunt ramps: a steel deck with arrows, striped sides, and light strips along the edges. */
  private buildRamps() {
    const t = this.track;
    if (!t.ramps.length) return;
    const night = !!t.def.sky.night;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 512;
    const g = c.getContext('2d')!;
    g.fillStyle = '#26282d';
    g.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 512; y += 16) for (let x = (y / 16) % 2 ? 8 : 0; x < 256; x += 16) { // tread plate
      g.fillStyle = 'rgba(255,255,255,.09)';
      g.fillRect(x + 2, y + 6, 9, 3);
    }
    g.fillStyle = '#ff8a12';
    for (let k = 0; k < 4; k++) {
      const y = 480 - k * 122;
      g.beginPath();
      g.moveTo(40, y); g.lineTo(128, y - 62); g.lineTo(216, y); g.lineTo(216, y - 38); g.lineTo(128, y - 100); g.lineTo(40, y - 38);
      g.fill();
    }
    const deck = new THREE.CanvasTexture(c);
    deck.colorSpace = THREE.SRGBColorSpace;
    deck.anisotropy = 8;
    const h = document.createElement('canvas');
    h.width = h.height = 64;
    const q = h.getContext('2d')!;
    q.fillStyle = '#f2b705'; q.fillRect(0, 0, 64, 64);
    q.fillStyle = '#141416';
    for (const x of [-32, 32]) { q.beginPath(); q.moveTo(x, 64); q.lineTo(x + 32, 64); q.lineTo(x + 96, 0); q.lineTo(x + 64, 0); q.fill(); }
    const stripes = new THREE.CanvasTexture(h);
    stripes.colorSpace = THREE.SRGBColorSpace;
    stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping;
    this.textures.push(deck, stripes);
    const glow = (map: THREE.Texture, k: number) => {
      const m = new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.25, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: k, envMap: this.atmo.env, side: THREE.DoubleSide });
      this.core.patchMaterial(m);
      this.mats.push(m);
      return m;
    };
    const top = glow(deck, night ? 0.7 : 0.12), flank = glow(stripes, night ? 0.25 : 0.04);
    const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.42, 0.06).multiplyScalar(night ? 4 : 3), side: THREE.DoubleSide });
    this.mats.push(light);
    const point = (along: number, lat: number, up: number): V3 => {
      const a = t.pointAt(along), l = Math.hypot(a.tx, a.tz) || 1;
      return [a.x - (a.tz / l) * lat, a.y + up, a.z + (a.tx / l) * lat];
    };
    for (const r of t.ramps) {
      const N = 14, deckAt = (i: number, k: number) => t.rampHeight(r, r.start + (i / N) * r.length, r.lat + k * r.half);
      const sheet = (row: (i: number) => [V3, V3], uv: (i: number) => [number, number, number, number], mat: THREE.Material, n = N, cast = false) => {
        const pos: number[] = [], u: number[] = [], idx: number[] = [];
        for (let i = 0; i <= n; i++) {
          const [a, b] = row(i);
          pos.push(...a, ...b);
          u.push(...uv(i));
          if (i < n) { const v = i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        this.add(geo, mat, { cast, reflect: true });
      };
      const s = (i: number) => r.start + (i / N) * r.length;
      sheet((i) => [point(s(i), r.lat - r.half, deckAt(i, -1) + 0.03), point(s(i), r.lat + r.half, deckAt(i, 1) + 0.03)], (i) => [0, i / N, 1, i / N], top, N, true);
      for (const k of [-1, 1]) {
        const lat = r.lat + k * r.half;
        sheet((i) => [point(s(i), lat, -0.1), point(s(i), lat, deckAt(i, k) + 0.02)], (i) => [(i / N) * r.length / 1.2, 0, (i / N) * r.length / 1.2, (deckAt(i, k) + 0.1) / 1.2], flank);
        sheet((i) => [point(s(i), lat - k * 0.13, deckAt(i, k) + 0.05), point(s(i), lat, deckAt(i, k) + 0.05)], () => [0, 0, 1, 0], light);
      }
      // The high end, closed off with the same stripes, and a light bar on the lip.
      const end = r.start + r.length;
      sheet((i) => [point(end, r.lat - r.half + i * r.half * 2, -0.1), point(end, r.lat - r.half + i * r.half * 2, deckAt(N, i * 2 - 1) + 0.02)], (i) => [i * r.half * 2 / 1.2, 0, i * r.half * 2 / 1.2, deckAt(N, i * 2 - 1) / 1.2], flank, 1, true);
      sheet((i) => [point(end - 0.14, r.lat - r.half + i * r.half * 2, deckAt(N, i * 2 - 1) + 0.05), point(end, r.lat - r.half + i * r.half * 2, deckAt(N, i * 2 - 1) + 0.05)], () => [0, 0, 1, 0], light, 1);
    }
  }

  /** Pick-ups: a glowing core in a glass capsule. */
  private buildBoxes() {
    const n = this.track.itemBoxes.length;
    if (!n) return;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: this.look.time, uPano: { value: this.atmo.panorama }, ...this.atmo.uniforms },
      vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() { vP = position; vec4 w = instanceMatrix * vec4(position, 1.0); vN = mat3(instanceMatrix) * normal; vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `varying vec3 vN; varying vec3 vV; varying vec3 vP; uniform float uTime; uniform vec3 aHorizon, aZenith;
        void main() {
          vec3 N = normalize(vN), V = normalize(vV); float nv = abs(dot(N, V));
          float F = 0.05 + 0.95 * pow(1.0 - nv, 4.0);
          vec3 R = reflect(-V, N);
          vec3 sky = mix(aHorizon, aZenith, smoothstep(-0.1, 0.7, R.y)) * smoothstep(-0.5, 0.1, R.y);
          // Light source hanging in the middle, seen through the glass.
          float core = exp(-pow(length(vP - V * dot(vP, V)) * 3.1, 2.0));
          float pulse = 0.85 + 0.15 * sin(uTime * 4.0);
          vec3 col = sky * F + vec3(1.0, 0.62, 0.16) * core * 5.0 * pulse + vec3(1.0, 0.5, 0.12) * pow(1.0 - nv, 2.0) * 0.8;
          vec3 e = abs(vP) / 0.62; float edge = smoothstep(0.86, 0.95, max(min(e.x, e.y), max(min(e.y, e.z), min(e.x, e.z))));
          col = mix(col, vec3(0.05) + sky * 0.7, edge * 0.9);
          gl_FragColor = vec4(col, clamp(0.16 + F * 0.7 + core * 1.2 + edge, 0.0, 1.0));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const hm = new THREE.MeshBasicMaterial({ map: flareTexture(), color: new THREE.Color(1, 0.55, 0.16).multiplyScalar(0.8), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 });
    this.mats.push(mat, hm);
    this.boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.24, 1.24, 1.24, 1, 1, 1), mat, n);
    this.halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2), hm, n);
    for (const m of [this.boxes, this.halos]) { m.frustumCulled = false; m.layers.enable(REFLECT_LAYER); m.renderOrder = 4; this.group.add(m); }
  }

  updateBoxes(active: (i: number) => boolean) {
    if (!this.boxes || !this.halos) return;
    const t = this.look.time.value;
    this.track.itemBoxes.forEach((b, i) => {
      const s = active(i) ? 1 : 0;
      E.set(0.62 + Math.sin(t * 0.8 + i) * 0.1, t * 1.1 + i * 0.7, 0.62);
      M.compose(P.set(b.x, b.y - 0.05 + Math.sin(t * 2 + i) * 0.1, b.z), Q.setFromEuler(E), S.setScalar(Math.max(0.0001, s)));
      this.boxes!.setMatrixAt(i, M);
      M.compose(P.set(b.x, b.y - 1.16, b.z), Q.identity(), S);
      this.halos!.setMatrixAt(i, M);
    });
    this.boxes.instanceMatrix.needsUpdate = true;
    this.halos.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.group.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose(); });
    for (const m of this.mats) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const M = new THREE.Matrix4();
