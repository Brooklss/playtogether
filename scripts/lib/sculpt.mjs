/**
 * Sculpts smooth bodies from formulas. A shape is a function that gives, for
 * any point, how far it is from the surface (negative = inside). Shapes are
 * blended with soft edges, turned into triangles, then cut along exact lines
 * into paint, glass and trim.
 *
 * Axes: x to the left of the car, y up, z forward. Everything is symmetrical.
 */
import * as THREE from 'three';
import { Soup } from './carMesh.mjs';

// ------------------------------------------------------------ curves

/** Smooth curve through [x, y] points (natural cubic spline, straight beyond the ends). */
export function curve(pts) {
  const n = pts.length, x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  const h = [], a = new Array(n).fill(0), l = new Array(n).fill(1), mu = new Array(n).fill(0), z = new Array(n).fill(0), c = new Array(n).fill(0), b = [], d = [];
  for (let i = 0; i < n - 1; i++) h[i] = x[i + 1] - x[i];
  for (let i = 1; i < n - 1; i++) {
    a[i] = (3 / h[i]) * (y[i + 1] - y[i]) - (3 / h[i - 1]) * (y[i] - y[i - 1]);
    l[i] = 2 * (x[i + 1] - x[i - 1]) - h[i - 1] * mu[i - 1];
    mu[i] = h[i] / l[i];
    z[i] = (a[i] - h[i - 1] * z[i - 1]) / l[i];
  }
  for (let j = n - 2; j >= 0; j--) {
    c[j] = z[j] - mu[j] * c[j + 1];
    b[j] = (y[j + 1] - y[j]) / h[j] - (h[j] * (c[j + 1] + 2 * c[j])) / 3;
    d[j] = (c[j + 1] - c[j]) / (3 * h[j]);
  }
  const end = b[n - 2] + h[n - 2] * (2 * c[n - 2] + 3 * d[n - 2] * h[n - 2]);
  return (v) => {
    if (v <= x[0]) return y[0] + (v - x[0]) * b[0];
    if (v >= x[n - 1]) return y[n - 1] + (v - x[n - 1]) * end;
    let i = 0;
    while (v > x[i + 1]) i++;
    const t = v - x[i];
    return y[i] + t * (b[i] + t * (c[i] + t * d[i]));
  };
}
export const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * t * (t * (t * 6 - 15) + 10); };
export const mix = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------ solids

/** Union / intersection with a rounded edge about `k` wide. */
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - (h * h * h * k) / 6; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const cut = (a, b, k = 0.012) => smax(a, -b, k);

export function box(x, y, z, cx, cy, cz, hx, hy, hz, r = 0.02) {
  const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
}
export function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k = Math.hypot(a, b, c), g = Math.hypot(a / rx, b / ry, c / rz);
  return g < 1e-9 ? -Math.min(rx, ry, rz) : (k * (k - 1)) / g;
}
/** Cylinder across the car. */
export const barrel = (x, y, z, cy, cz, r, x0, x1, e = 0.02) => smax(Math.hypot(y - cy, z - cz) - r, Math.max(x0 - x, x - x1), e);
export function capsule(x, y, z, a, b, r) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - r;
}
/** Distance to a flat outline (list of [u, v]), corners rounded by `r`. */
export function outline(pts, r = 0) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  // Shrink first, so that rounding brings it back to the drawn size.
  let q = pts;
  if (r > 0) q = pts.map((p, i) => {
    const o = pts[(i + pts.length - 1) % pts.length], n = pts[(i + 1) % pts.length], s = area > 0 ? 1 : -1;
    const e1 = [p[0] - o[0], p[1] - o[1]], e2 = [n[0] - p[0], n[1] - p[1]], l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
    const n1 = [(-e1[1] / l1) * s, (e1[0] / l1) * s], n2 = [(-e2[1] / l2) * s, (e2[0] / l2) * s], d = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return [p[0] + ((n1[0] + n2[0]) / d) * r, p[1] + ((n1[1] + n2[1]) / d) * r];
  });
  return (u, v) => {
    let d = 1e9, inside = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      const [ax, ay] = q[i], [bx, by] = q[j], ex = bx - ax, ey = by - ay, wx = u - ax, wy = v - ay;
      const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))), dx = wx - ex * t, dy = wy - ey * t;
      d = Math.min(d, dx * dx + dy * dy);
      if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;
    }
    return (inside ? -1 : 1) * Math.sqrt(d) - r;
  };
}

// ------------------------------------------------------------ surface

/**
 * Triangles of the surface where `f` is zero. `f(x, y, z)` only gets x ≥ 0.
 * `box` = [xMax, yMin, yMax, zMin, zMax], `h` = size of the detail in metres.
 */
export function surface(f, [xm, y0, y1, z0, z1], h) {
  if (process.env.ROUGH) h *= 1.8; // quick look while drawing
  const nx = Math.ceil(xm / h) + 1, NX = nx * 2 + 1, NY = Math.ceil((y1 - y0) / h) + 1, NZ = Math.ceil((z1 - z0) / h) + 1;
  const F = new Float32Array(NX * NY * NZ).fill(NaN), at = (i, j, k) => (k * NY + j) * NX + i;
  const X = (i) => (i - nx) * h, Y = (j) => y0 + j * h, Z = (k) => z0 + k * h;
  // Only look closely where the surface can be.
  const B = 8, reach = 1.45 * (B / 2 + 1) * h * Math.sqrt(3), blocks = [];
  for (let k = 0; k < NZ - 1; k += B) for (let j = 0; j < NY - 1; j += B) for (let i = nx; i < NX - 1; i += B) {
    if (Math.abs(f(X(i + B / 2), Y(j + B / 2), Z(k + B / 2))) < reach) blocks.push([i, j, k]);
  }
  for (const [bi, bj, bk] of blocks) for (let k = bk; k <= Math.min(NZ - 1, bk + B); k++) for (let j = bj; j <= Math.min(NY - 1, bj + B); j++) for (let i = bi; i <= Math.min(NX - 1, bi + B); i++) {
    const q = at(i, j, k);
    if (F[q] === F[q]) continue;
    F[at(2 * nx - i, j, k)] = F[q] = f(X(i), Y(j), Z(k));
  }
  const fx = (x, y, z) => f(Math.abs(x), y, z);
  const E = 0.0015;
  const grad = (x, y, z) => [(fx(x + E, y, z) - fx(x - E, y, z)) / (2 * E), (fx(x, y + E, z) - fx(x, y - E, z)) / (2 * E), (fx(x, y, z + E) - fx(x, y, z - E)) / (2 * E)];
  const id = new Int32Array(NX * NY * NZ).fill(-1), p = [], n = [], idx = [];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float64Array(8);
  const cells = [];
  for (const [bi, bj, bk] of blocks) for (let k = bk; k < Math.min(NZ - 1, bk + B); k++) for (let j = bj; j < Math.min(NY - 1, bj + B); j++) for (let i = bi; i < Math.min(NX - 1, bi + B); i++) {
    cells.push([i, j, k]);
    if (i >= nx) cells.push([2 * nx - i - 1, j, k]);
  }
  for (const [i, j, k] of cells) {
    let inside = 0;
    for (let c = 0; c < 8; c++) { v[c] = F[at(i + C[c][0], j + C[c][1], k + C[c][2])]; if (v[c] < 0) inside++; }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (const [a, b] of EDGES) if (v[a] < 0 !== v[b] < 0) {
      const t = v[a] / (v[a] - v[b]);
      sx += C[a][0] + (C[b][0] - C[a][0]) * t; sy += C[a][1] + (C[b][1] - C[a][1]) * t; sz += C[a][2] + (C[b][2] - C[a][2]) * t; m++;
    }
    let x = X(i) + (sx / m) * h, y = Y(j) + (sy / m) * h, z = Z(k) + (sz / m) * h;
    const ox = x, oy = y, oz = z;
    let g = [0, 1, 0];
    // Slide onto the exact surface.
    for (let s = 0; s < 3; s++) {
      const d = fx(x, y, z);
      g = grad(x, y, z);
      const l = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
      if (l < 0.02) break;
      x -= (d * g[0]) / l; y -= (d * g[1]) / l; z -= (d * g[2]) / l;
    }
    if (Math.hypot(x - ox, y - oy, z - oz) > h) { x = ox; y = oy; z = oz; }
    g = grad(x, y, z);
    const l = Math.hypot(...g) || 1;
    id[at(i, j, k)] = p.length / 3;
    p.push(x, y, z);
    n.push(g[0] / l, g[1] / l, g[2] / l);
  }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const D = (q, r) => (p[q * 3] - p[r * 3]) ** 2 + (p[q * 3 + 1] - p[r * 3 + 1]) ** 2 + (p[q * 3 + 2] - p[r * 3 + 2]) ** 2;
    const t = D(a, c) < D(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    if (flip) for (let i = 0; i < 6; i += 3) idx.push(t[i], t[i + 2], t[i + 1]); else idx.push(...t);
  };
  for (const [i, j, k] of cells) {
    const a = F[at(i, j, k)] < 0;
    if (i > 0 && j > 0 && k > 0) {
      if (F[at(i + 1, j, k)] < 0 !== a) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !a);
      if (F[at(i, j + 1, k)] < 0 !== a) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !a);
      if (F[at(i, j, k + 1)] < 0 !== a) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !a);
    }
  }
  return { p, n, idx };
}

/**
 * Cut a surface into regions. Each region is { surf, in(x, y, z, nx, ny, nz) }
 * with x ≥ 0, negative inside; earlier ones win. What is left gets `rest`.
 * Returns one soup whose `g` says which group (paint, glass, trim) a vertex is in.
 */
export function partition(m, regions, rest) {
  const p = [...m.p], n = [...m.n], out = new Soup();
  out.g = [];
  let tris = m.idx;
  const emit = (list, surf) => {
    const map = new Map(), index = [];
    for (const i of list) {
      let k = map.get(i);
      if (k === undefined) {
        map.set(i, (k = out.p.length / 3));
        out.p.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); out.n.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
        out.c.push(...surf.color); out.s.push(surf.rough, surf.metal, surf.kind / 8, 1); out.g.push(surf.group);
      }
      index.push(k);
    }
    for (const i of index) out.idx.push(i);
  };
  for (const r of regions) {
    const val = new Float64Array(p.length / 3).fill(NaN);
    const V = (i) => (val[i] === val[i] ? val[i] : (val[i] = r.in(Math.abs(p[i * 3]), p[i * 3 + 1], p[i * 3 + 2], Math.sign(p[i * 3] || 1) * n[i * 3], n[i * 3 + 1], n[i * 3 + 2])));
    const cutAt = new Map(), kept = [], got = [];
    const mid = (a, b) => {
      const key = a < b ? a * 4194304 + b : b * 4194304 + a;
      let k = cutAt.get(key);
      if (k === undefined) {
        const t = V(a) / (V(a) - V(b));
        k = p.length / 3;
        const q = [0, 1, 2].map((e) => p[a * 3 + e] + (p[b * 3 + e] - p[a * 3 + e]) * t), w = [0, 1, 2].map((e) => n[a * 3 + e] + (n[b * 3 + e] - n[a * 3 + e]) * t), l = Math.hypot(...w) || 1;
        p.push(...q); n.push(...w.map((e) => e / l));
        cutAt.set(key, k);
      }
      return k;
    };
    for (let i = 0; i < tris.length; i += 3) {
      const t = [tris[i], tris[i + 1], tris[i + 2]], s = t.map((q) => V(q) < 0), c = s.filter(Boolean).length;
      if (c === 0) { kept.push(...t); continue; }
      if (c === 3) { got.push(...t); continue; }
      // Turn it so that the corner that differs comes first.
      const o = s.findIndex((q) => q === (c === 1)), [A, B, D] = [t[o], t[(o + 1) % 3], t[(o + 2) % 3]], ab = mid(A, B), ad = mid(A, D);
      (c === 1 ? got : kept).push(A, ab, ad);
      (c === 1 ? kept : got).push(ab, B, D, ab, D, ad);
    }
    emit(got, r.surf);
    tris = kept;
  }
  emit(tris, rest);
  return out;
}

/** The inside of the roof: a copy of part of the shell, moved in and turned round. */
export function lining(m, where, thick, surf) {
  const out = new Soup(), keep = [];
  for (let i = 0; i < m.idx.length; i += 3) if ([0, 1, 2].every((k) => { const q = m.idx[i + k]; return m.g[q] !== 'glass' && where(Math.abs(m.p[q * 3]), m.p[q * 3 + 1], m.p[q * 3 + 2]); })) keep.push(m.idx[i], m.idx[i + 2], m.idx[i + 1]);
  const used = [...new Set(keep)], map = new Map(used.map((q, i) => [q, i]));
  out.add(used.flatMap((q) => [0, 1, 2].map((a) => m.p[q * 3 + a] - m.n[q * 3 + a] * thick)), used.flatMap((q) => [0, 1, 2].map((a) => -m.n[q * 3 + a])), keep.map((q) => map.get(q)), surf);
  return out;
}

// ------------------------------------------------------------ bolted-on details

/** Collects ordinary shapes (three.js geometry) into soups by group. */
export class Bolts {
  soups = { paint: new Soup(), glass: new Soup(), trim: new Soup() };
  add(geo, surf, at = [0, 0, 0], rot = [0, 0, 0]) {
    const g = geo.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    const index = g.index ? [...g.index.array] : [...Array(g.attributes.position.count).keys()];
    this.soups[surf.group].add([...g.attributes.position.array], [...g.attributes.normal.array], index, surf);
    return this;
  }
  /** On both sides of the car. `make(s)` gets +1 (left) and −1 (right). */
  pair(make) { make(1); make(-1); return this; }
  tube(points, r, surf, seg = 24, sides = 10) {
    const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.35);
    return this.add(new THREE.TubeGeometry(c, seg, r, sides), surf);
  }
  rod(a, b, r, surf, sides = 10, r2 = r) {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length();
    return this.add(new THREE.CylinderGeometry(r2, r, l, sides).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())), surf, a);
  }
  /** Rounded block. */
  block(w, h, d, surf, at, rot, r = 0.01) {
    const s = new THREE.Shape(), x = w / 2 - r, y = h / 2 - r;
    s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 4 });
    return this.add(g.translate(0, 0, -Math.max(0.001, d - 2 * r) / 2), surf, at, rot);
  }
}

/** Wing profile `w` wide, `c` deep. */
export function aerofoil(w, c, camber = 0.09, thick = 0.6) {
  const up = [], lo = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, th = thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4), bow = -camber * 4 * t * (1 - t) + t * t * 0.14;
    up.push([(0.5 - t) * c, (bow + th) * c]); lo.push([(0.5 - t) * c, (bow - th) * c]);
  }
  const s = new THREE.Shape([...up, ...lo.reverse()].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -w / 2).rotateY(-Math.PI / 2);
}

// ------------------------------------------------------------ wheels

/** Spin a profile [[x, r], …] around the axle. Creases stay sharp where the profile bends hard. */
function spun(profile, seg = 48, sharp = 0.75) {
  const pos = [], nor = [], idx = [];
  const dir = profile.slice(1).map((q, i) => { const p = profile[i], dx = q[0] - p[0], dr = q[1] - p[1], l = Math.hypot(dx, dr) || 1; return [-dr / l, dx / l]; });
  const row = (x, r, n) => { const b = pos.length / 3; for (let s = 0; s <= seg; s++) { const a = (s / seg) * Math.PI * 2, c = Math.cos(a), t = Math.sin(a); pos.push(x, r * c, r * t); nor.push(n[0], n[1] * c, n[1] * t); } return b; };
  for (let i = 0; i < dir.length; i++) {
    const n = dir[i], blend = (o) => { if (!o || o[0] * n[0] + o[1] * n[1] < sharp) return n; const m = [n[0] + o[0], n[1] + o[1]], l = Math.hypot(...m); return [m[0] / l, m[1] / l]; };
    const a = row(profile[i][0], profile[i][1], blend(dir[i - 1])), b = row(profile[i + 1][0], profile[i + 1][1], blend(dir[i + 1]));
    for (let s = 0; s < seg; s++) idx.push(a + s, a + s + 1, b + s, b + s, a + s + 1, b + s + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

/**
 * One wheel around the origin, outer side towards +x.
 * { r, w: tyre radius and width, rim: rim radius, spokes, spokeW, dish, tread: 'road' | 'slick' | 'mud', band }
 */
export function wheel(o, S, KIND) {
  const k = new Bolts(), { r, w, rim } = o, h = w / 2;
  const RUBBER = S('trim', [0.012, 0.012, 0.013], 0.84, 0, KIND.rubber), RIM = S('trim', [0.5, 0.5, 0.52], 0.24, 0.95, KIND.rim), DARK = S('trim', [0.02, 0.02, 0.022], 0.5, 0.4), DISC = S('trim', [0.32, 0.32, 0.33], 0.34, 0.95);
  const flat = o.tread === 'slick' ? 0.94 : o.tread === 'mud' ? 0.86 : 0.88, sh = o.tread === 'slick' ? 0.035 : o.tread === 'mud' ? 0.05 : 0.028;
  // Tyre: bead, bulging sidewall, shoulder, tread with grooves.
  const tread = [];
  const grooves = o.tread === 'road' ? [-0.52, -0.17, 0.17, 0.52] : [];
  tread.push([-h * flat, r - sh * 0.35]);
  for (const g of grooves) tread.push([g * h - 0.007, r - 0.0015 * Math.abs(g)], [g * h - 0.005, r - 0.011], [g * h + 0.005, r - 0.011], [g * h + 0.007, r - 0.0015 * Math.abs(g)]);
  if (!grooves.length) tread.push([-h * 0.5, r], [h * 0.5, r]);
  tread.push([h * flat, r - sh * 0.35]);
  const side = (s) => [[s * h * 0.86, rim - 0.012], [s * h * 0.93, rim + 0.008], [s * h * 1.0, mix(rim, r, 0.36)], [s * h * 1.015, mix(rim, r, 0.55)], [s * h * 0.995, mix(rim, r, 0.76)], [s * h * (flat + 0.055), r - sh]];
  k.add(spun([...side(-1), ...tread, ...side(1).reverse()], o.seg ?? 56), RUBBER);
  if (o.band) k.add(spun([[h * 1.0185, mix(rim, r, o.band[1])], [h * 1.0195, mix(rim, r, (o.band[1] + o.band[2]) / 2)], [h * 1.0185, mix(rim, r, o.band[2])]].reverse(), o.seg ?? 56), S('trim', o.band[0], 0.7, 0, 0));
  if (o.tread === 'mud') {
    // Staggered lugs across the tread and onto the shoulder.
    const N = 26;
    for (let i = 0; i < N; i++) for (const s of [1, -1]) {
      const a = ((i + (s > 0 ? 0 : 0.5)) / N) * Math.PI * 2, put = (bw, bh, bd, x, rr, yaw) => {
        const g = new THREE.BoxGeometry(bw, bh, bd).rotateY(yaw).translate(x, rr, 0).rotateX(a);
        k.add(g, RUBBER);
      };
      put(h * 0.62, 0.02, 0.05, s * h * 0.6, r + 0.004, s * 0.22);
      put(h * 0.3, 0.02, 0.042, s * h * 0.17, r + 0.004, -s * 0.5);
      if (i % 2 === 0) put(0.02, 0.05, 0.045, s * h * 0.985, r - 0.03, 0);
    }
  }
  // Rim: barrel, outer lip.
  const lip = h * 0.9;
  k.add(spun([[lip - 0.012, rim - 0.03], [lip, rim - 0.022], [lip + 0.004, rim + 0.004], [lip - 0.016, rim + 0.01]].reverse(), 48), RIM);
  k.add(spun([[-lip, rim - 0.006], [-h * 0.2, rim - 0.036], [lip - 0.012, rim - 0.03]], 48), S('trim', [0.2, 0.2, 0.21], 0.4, 0.9)); // the inside, seen between the spokes
  k.add(spun([[lip - 0.012, rim - 0.031], [-h * 0.2, rim - 0.038], [-lip, rim - 0.01]], 48), S('trim', [0.2, 0.2, 0.21], 0.4, 0.9));
  const face = lip - o.dish;
  if (o.cover) {
    // Smooth aero cover with a few slots.
    k.add(spun([[face + 0.01, 0.001], [face + 0.012, 0.05], [face + 0.004, rim * 0.6], [face - 0.004, rim - 0.022]].reverse(), 48), S('trim', o.cover, 0.35, 0.3));
    for (let i = 0; i < 12; i++) k.add(new THREE.BoxGeometry(0.006, 0.055, 0.012).translate(face + 0.006, rim * 0.78, 0).rotateX((i / 12) * Math.PI * 2), DARK);
    k.add(new THREE.CylinderGeometry(0.026, 0.03, 0.05, 6).rotateZ(-Math.PI / 2), S('trim', [0.6, 0.04, 0.03], 0.3, 0.8), [face + 0.03, 0, 0]);
  } else {
    // Spokes: tapered blades with bevelled edges.
    const n = o.spokes, w0 = o.spokeW[0] / 2, w1 = o.spokeW[1] / 2, r0 = 0.045, r1 = rim - 0.02;
    const blade = new THREE.Shape();
    blade.moveTo(-w0, r0); blade.lineTo(w0, r0); blade.quadraticCurveTo(w1 * 0.86, (r0 + r1) / 2, w1, r1); blade.lineTo(-w1, r1); blade.quadraticCurveTo(-w1 * 0.86, (r0 + r1) / 2, -w0, r0);
    const g = new THREE.ExtrudeGeometry(blade, { depth: 0.026, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.006, bevelSegments: 2, curveSegments: 5 }).rotateY(Math.PI / 2);
    for (let i = 0; i < n; i++) k.add(g.clone().rotateX((i / n) * Math.PI * 2), RIM, [face - 0.036, 0, 0]);
    k.add(spun([[face + 0.004, 0.001], [face + 0.004, 0.032], [face - 0.002, 0.056], [face - 0.04, 0.064]].reverse(), 32), RIM);
    k.add(spun([[face + 0.02, 0.001], [face + 0.019, 0.022], [face + 0.002, 0.026]].reverse(), 24), DARK);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; k.add(new THREE.CylinderGeometry(0.008, 0.009, 0.018, 6).rotateZ(-Math.PI / 2), S('trim', [0.4, 0.4, 0.42], 0.3, 1), [face + 0.006, Math.cos(a) * 0.042, Math.sin(a) * 0.042]); }
    // Brake disc behind the spokes.
    const R = rim * 0.8;
    k.add(spun([[face - 0.075, 0.05], [face - 0.075, R], [face - 0.098, R], [face - 0.098, 0.05]].reverse(), 40), DISC);
    k.add(spun([[face - 0.05, 0.001], [face - 0.05, 0.07], [face - 0.076, 0.075]].reverse(), 24), DARK);
  }
  return k.soups.trim;
}
