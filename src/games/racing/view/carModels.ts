/**
 * Procedural cars: four retro sports-car body styles built by "lofting" a
 * cross-section along the car (like a boat hull), plus a glass cabin, wings,
 * glowing lights, detailed wheels, twin exhaust flames and a neon underglow.
 * No model files: each car is a few hundred triangles generated at load.
 *
 * Paint is baked into vertex colours (primary + accent livery), so every car
 * can have its own two-tone colours while sharing materials.
 */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];

/** One cross-section of the lower body. */
interface Station { z: number; yb: number; yt: number; w: number; crown?: number }
/** One cross-section of the cabin (glasshouse). */
interface CabinStation { z: number; belt: number; roof: number; w: number; wt: number }

interface StyleDef {
  name: string;
  hull: Station[];
  cabin: CabinStation[];
  /** Hood/roof racing stripe in the accent colour. */
  stripe: boolean;
  /** Rear-window louvres (80s wedge look). */
  louvres: boolean;
  flares: boolean;
  wing: 'none' | 'ducktail' | 'struts' | 'big' | 'swan';
  tail: 'bar' | 'quad' | 'strip';
  rims: 'accent' | 'chrome' | 'dark';
}

export const CAR_STYLES: StyleDef[] = [
  {
    name: 'Vector',
    hull: [
      { z: -2.32, yb: 0.34, yt: 0.98, w: 0.96 },
      { z: -2.1, yb: 0.27, yt: 1.0, w: 1.02 },
      { z: -1.2, yb: 0.24, yt: 0.98, w: 1.05 },
      { z: 0.0, yb: 0.24, yt: 0.9, w: 1.02 },
      { z: 1.2, yb: 0.24, yt: 0.76, w: 1.0 },
      { z: 2.0, yb: 0.26, yt: 0.62, w: 0.96 },
      { z: 2.42, yb: 0.32, yt: 0.5, w: 0.86 },
    ],
    cabin: [
      { z: -1.7, belt: 0.99, roof: 1.01, w: 0.86, wt: 0.82 },
      { z: -0.7, belt: 0.95, roof: 1.42, w: 0.88, wt: 0.66 },
      { z: 0.25, belt: 0.89, roof: 1.45, w: 0.88, wt: 0.66 },
      { z: 1.2, belt: 0.77, roof: 0.8, w: 0.86, wt: 0.82 },
    ],
    stripe: false, louvres: true, flares: false, wing: 'ducktail', tail: 'bar', rims: 'chrome',
  },
  {
    name: 'Rally',
    hull: [
      { z: -2.18, yb: 0.36, yt: 0.96, w: 0.98 },
      { z: -1.95, yb: 0.28, yt: 1.0, w: 1.04 },
      { z: -1.2, yb: 0.26, yt: 1.0, w: 1.08 },
      { z: 0.0, yb: 0.26, yt: 0.98, w: 1.04 },
      { z: 1.2, yb: 0.26, yt: 0.9, w: 1.06 },
      { z: 1.95, yb: 0.28, yt: 0.78, w: 1.0 },
      { z: 2.3, yb: 0.36, yt: 0.62, w: 0.9 },
    ],
    cabin: [
      { z: -2.0, belt: 0.99, roof: 1.5, w: 0.9, wt: 0.74 },
      { z: -1.75, belt: 0.99, roof: 1.62, w: 0.9, wt: 0.72 },
      { z: 0.3, belt: 0.97, roof: 1.62, w: 0.9, wt: 0.72 },
      { z: 1.15, belt: 0.9, roof: 0.93, w: 0.9, wt: 0.86 },
    ],
    stripe: true, louvres: false, flares: true, wing: 'struts', tail: 'quad', rims: 'accent',
  },
  {
    name: 'Turbo',
    hull: [
      { z: -2.35, yb: 0.34, yt: 0.92, w: 1.0 },
      { z: -2.12, yb: 0.26, yt: 0.96, w: 1.1 },
      { z: -1.2, yb: 0.24, yt: 0.96, w: 1.12 },
      { z: 0.0, yb: 0.24, yt: 0.88, w: 1.04 },
      { z: 1.2, yb: 0.24, yt: 0.82, w: 1.1 },
      { z: 2.05, yb: 0.26, yt: 0.72, w: 1.04 },
      { z: 2.45, yb: 0.3, yt: 0.56, w: 0.94 },
    ],
    cabin: [
      { z: -1.9, belt: 0.95, roof: 0.98, w: 0.9, wt: 0.86 },
      { z: -0.95, belt: 0.93, roof: 1.38, w: 0.9, wt: 0.66 },
      { z: -0.05, belt: 0.88, roof: 1.4, w: 0.9, wt: 0.66 },
      { z: 0.85, belt: 0.84, roof: 0.86, w: 0.88, wt: 0.84 },
    ],
    stripe: true, louvres: true, flares: true, wing: 'big', tail: 'quad', rims: 'accent',
  },
  {
    name: 'Hyper',
    hull: [
      { z: -2.38, yb: 0.32, yt: 0.82, w: 0.98 },
      { z: -2.15, yb: 0.22, yt: 0.88, w: 1.08 },
      { z: -1.2, yb: 0.2, yt: 0.9, w: 1.12 },
      { z: -0.2, yb: 0.2, yt: 0.76, w: 1.0 },
      { z: 1.2, yb: 0.2, yt: 0.74, w: 1.08 },
      { z: 2.05, yb: 0.22, yt: 0.56, w: 1.0 },
      { z: 2.5, yb: 0.26, yt: 0.4, w: 0.86 },
    ],
    cabin: [
      { z: -1.95, belt: 0.87, roof: 0.9, w: 0.84, wt: 0.8 },
      { z: -0.8, belt: 0.82, roof: 1.3, w: 0.86, wt: 0.62 },
      { z: 0.35, belt: 0.75, roof: 1.3, w: 0.86, wt: 0.6 },
      { z: 1.45, belt: 0.72, roof: 0.75, w: 0.84, wt: 0.8 },
    ],
    stripe: false, louvres: false, flares: false, wing: 'swan', tail: 'strip', rims: 'dark',
  },
];

/** Accent colour for each player colour (two-tone livery). */
const ACCENTS: Record<string, string> = {
  '#ff4d4d': '#18161f', '#ff9f1c': '#18161f', '#ffd23f': '#2b5cff', '#3ddc84': '#18161f',
  '#2ec4b6': '#ffd23f', '#3a86ff': '#ffd23f', '#8338ec': '#7cff4f', '#ff5fa2': '#22102a',
  '#f2f2f2': '#ff3d9a', '#6b705c': '#ff9f1c',
};

export function accentFor(color: string): string {
  const a = ACCENTS[color.toLowerCase()];
  if (a) return a;
  const c = new THREE.Color(color);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return '#' + new THREE.Color().setHSL((hsl.h + 0.5) % 1, 0.9, 0.55).getHexString();
}

// ------------------------------------------------------------------ builders

class Builder {
  pos: number[] = [];
  col: number[] = [];
  tri(a: V3, b: V3, c: V3, color: THREE.Color) {
    this.pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) this.col.push(color.r, color.g, color.b);
  }
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.Color) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }
  geometry(crease: number | null) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const out = crease === null ? g : toCreasedNormals(g, crease);
    if (crease === null) out.computeVertexNormals();
    return out;
  }
}

/** Right-half ring of the body cross-section, bottom-centre → top-centre. */
function hullHalf(s: Station): [number, number][] {
  const h = s.yt - s.yb;
  const c = s.crown ?? 0.03;
  return [
    [0, s.yb], [s.w * 0.86, s.yb], [s.w, s.yb + h * 0.42], [s.w * 0.97, s.yt - h * 0.1],
    [s.w * 0.84, s.yt], [s.w * 0.22, s.yt + c], [0, s.yt + c],
  ];
}
/** Region of every edge of the full hull ring: 0 under, 1 lower side, 2 upper side, 3 shoulder, 4 top, 5 centre top. */
const HULL_REGIONS = [0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0];
/** Cabin ring edges: 0 side glass, 1 roof edge, 2 roof centre, -1 = hidden bottom (skipped). */
const CABIN_REGIONS = [0, 1, 2, 2, 1, 0, -1];

/** Mirror a right-half ring that starts and ends on the centre line. */
function fullRing(half: [number, number][]): [number, number][] {
  const ring = [...half];
  for (let i = half.length - 2; i >= 1; i--) ring.push([-half[i][0], half[i][1]]);
  return ring; // closed implicitly back to half[0]
}

function loft(b: Builder, stations: { z: number; ring: [number, number][] }[], color: (region: number, seg: number) => THREE.Color, regions: number[], caps: boolean) {
  const n = stations[0].ring.length;
  for (let k = 0; k < stations.length - 1; k++) {
    const s0 = stations[k], s1 = stations[k + 1];
    for (let i = 0; i < n; i++) {
      if (regions[i] < 0) continue;
      const j = (i + 1) % n;
      const a: V3 = [s0.ring[i][0], s0.ring[i][1], s0.z];
      const bb: V3 = [s0.ring[j][0], s0.ring[j][1], s0.z];
      const c: V3 = [s1.ring[j][0], s1.ring[j][1], s1.z];
      const d: V3 = [s1.ring[i][0], s1.ring[i][1], s1.z];
      b.quad(a, bb, c, d, color(regions[i], k));
    }
  }
  if (!caps) return;
  for (const [idx, front] of [[0, false], [stations.length - 1, true]] as const) {
    const s = stations[idx];
    let cx = 0, cy = 0;
    for (const p of s.ring) { cx += p[0]; cy += p[1]; }
    const center: V3 = [cx / n, cy / n, s.z];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p: V3 = [s.ring[i][0], s.ring[i][1], s.z];
      const q: V3 = [s.ring[j][0], s.ring[j][1], s.z];
      const col = color(front ? 100 : 101, idx);
      if (front) b.tri(center, p, q, col);
      else b.tri(center, q, p, col);
    }
  }
}

/** Interpolate the hull at z (for placing parts on the surface). */
function hullAt(st: Station[], z: number): Station {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    if (z >= a.z && z <= b.z) {
      const t = (z - a.z) / (b.z - a.z);
      return { z, yb: a.yb + (b.yb - a.yb) * t, yt: a.yt + (b.yt - a.yt) * t, w: a.w + (b.w - a.w) * t };
    }
  }
  return z < st[0].z ? st[0] : st[st.length - 1];
}

/** A box with a flat colour, transformed (for wings, lights, mirrors...). */
function box(b: Builder, size: V3, at: V3, color: THREE.Color, rot: V3 = [0, 0, 0]) {
  const g = new THREE.BoxGeometry(...size).toNonIndexed();
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
  const p = g.attributes.position.array;
  for (let i = 0; i < p.length; i += 9) b.tri([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]], color);
  g.dispose();
}

export interface CarGeometry {
  /** Painted body + glass (clear-coat material). */
  paint: THREE.BufferGeometry;
  /** Black trim, grilles, tyres-side parts (matte). */
  trim: THREE.BufferGeometry;
  /** Lights (unlit, glow with bloom). */
  glow: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  /** Exhaust tip positions (for flames). */
  exhausts: V3[];
  rearZ: number;
}

export function buildCarGeometry(styleIndex: number, primary: string, accentHex: string): CarGeometry {
  const st = CAR_STYLES[((styleIndex % CAR_STYLES.length) + CAR_STYLES.length) % CAR_STYLES.length];
  const P = new THREE.Color(primary);
  const A = new THREE.Color(accentHex);
  const dark = new THREE.Color('#141419');
  const glass = new THREE.Color('#0c1020');
  const chrome = new THREE.Color('#c9ccd6');
  const paint = new Builder();
  const trim = new Builder();
  const glow = new Builder();

  // ---- lower body
  const hullStations = st.hull.map((s) => ({ z: s.z, ring: fullRing(hullHalf(s)) }));
  loft(paint, hullStations, (region) => {
    if (region === 0) return dark;
    if (region === 1) return A;
    if (region === 5 && st.stripe) return A;
    if (region >= 100) return region === 100 ? P : A; // nose paint, tail in accent
    return P;
  }, HULL_REGIONS, true);

  // ---- cabin: windscreen + rear window are glass, sides glass, roof paint
  const cabinStations = st.cabin.map((c) => ({
    z: c.z,
    ring: [[c.w, c.belt], [c.wt, c.roof - 0.05], [c.wt * 0.72, c.roof], [0, c.roof + 0.015], [-c.wt * 0.72, c.roof], [-c.wt, c.roof - 0.05], [-c.w, c.belt]] as [number, number][],
  }));
  const lastSeg = st.cabin.length - 2;
  loft(paint, cabinStations, (region, seg) => {
    if (seg === 0 || seg === lastSeg) return region === 2 && seg === 0 && st.stripe ? A : glass;
    if (region === 0) return glass;
    if (region === 2 && st.stripe) return A;
    return P;
  }, CABIN_REGIONS, false);

  const rear = st.hull[0];
  const front = st.hull[st.hull.length - 1];
  const rz = rear.z - 0.005;

  // ---- louvres over the rear window
  if (st.louvres) {
    const c0 = st.cabin[0], c1 = st.cabin[1];
    for (let k = 1; k <= 5; k++) {
      const t = k / 6.2;
      const z = c0.z + (c1.z - c0.z) * t;
      const y = c0.roof + (c1.roof - c0.roof) * t + 0.03;
      const w = (c0.wt + (c1.wt - c0.wt) * t) * 1.9;
      box(trim, [w, 0.035, 0.07], [0, y, z], dark, [Math.atan2(c1.roof - c0.roof, c1.z - c0.z) * -1, 0, 0]);
    }
  }

  // ---- wings
  const deckZ = rear.z + 0.3;
  const deck = hullAt(st.hull, deckZ);
  if (st.wing === 'ducktail') {
    box(paint, [rear.w * 1.85, 0.08, 0.42], [0, rear.yt + 0.06, rear.z + 0.18], P, [0.25, 0, 0]);
  } else if (st.wing === 'struts') {
    const cz = st.cabin[0].z + 0.15;
    box(paint, [1.86, 0.07, 0.46], [0, st.cabin[0].roof + 0.04, cz - 0.05], A, [0.12, 0, 0]);
    box(paint, [0.07, 0.3, 0.07], [0.88, st.cabin[0].roof - 0.06, cz], A);
    box(paint, [0.07, 0.3, 0.07], [-0.88, st.cabin[0].roof - 0.06, cz], A);
  } else if (st.wing === 'big') {
    const y = deck.yt + 0.5;
    box(paint, [2.15, 0.08, 0.55], [0, y, deckZ - 0.05], A, [0.1, 0, 0]);
    box(paint, [0.06, 0.32, 0.5], [1.07, y + 0.08, deckZ - 0.05], A);
    box(paint, [0.06, 0.32, 0.5], [-1.07, y + 0.08, deckZ - 0.05], A);
    box(trim, [0.08, 0.5, 0.12], [0.55, deck.yt + 0.25, deckZ], dark);
    box(trim, [0.08, 0.5, 0.12], [-0.55, deck.yt + 0.25, deckZ], dark);
  } else if (st.wing === 'swan') {
    const y = deck.yt + 0.42;
    box(paint, [2.05, 0.06, 0.5], [0, y, deckZ - 0.12], A, [0.06, 0, 0]);
    box(trim, [0.06, 0.48, 0.16], [0.45, y - 0.2, deckZ - 0.02], dark, [-0.35, 0, 0]);
    box(trim, [0.06, 0.48, 0.16], [-0.45, y - 0.2, deckZ - 0.02], dark, [-0.35, 0, 0]);
  }

  // ---- fender flares over the wheels
  if (st.flares) {
    for (const z of [1.25, -1.2]) {
      const hs = hullAt(st.hull, z);
      for (const sx of [1, -1]) box(paint, [0.24, 0.12, 1.15], [sx * (hs.w + 0.06), 0.84, z], A);
    }
  }

  // ---- rear: diffuser, plate recess, tail lights, exhausts
  box(trim, [rear.w * 1.6, 0.16, 0.12], [0, rear.yb + 0.08, rz + 0.02], dark);
  const tailY = rear.yb + (rear.yt - rear.yb) * 0.62;
  const red = new THREE.Color('#ff2238');
  const amber = new THREE.Color('#ff8a2a');
  const white = new THREE.Color('#fff4dc');
  if (st.tail === 'bar') {
    box(trim, [rear.w * 1.9, 0.2, 0.04], [0, tailY, rz], dark);
    box(glow, [rear.w * 0.7, 0.12, 0.05], [rear.w * 0.56, tailY, rz - 0.01], red);
    box(glow, [rear.w * 0.7, 0.12, 0.05], [-rear.w * 0.56, tailY, rz - 0.01], red);
    box(glow, [0.32, 0.08, 0.05], [0, tailY, rz - 0.01], amber);
  } else if (st.tail === 'quad') {
    for (const sx of [1, -1]) {
      box(glow, [0.28, 0.16, 0.05], [sx * rear.w * 0.72, tailY, rz - 0.01], red);
      box(glow, [0.24, 0.16, 0.05], [sx * rear.w * 0.4, tailY, rz - 0.01], red);
    }
    box(trim, [0.5, 0.2, 0.04], [0, tailY - 0.02, rz], dark);
  } else {
    box(glow, [rear.w * 1.8, 0.05, 0.05], [0, tailY + 0.08, rz - 0.01], red);
    for (const sx of [1, -1]) box(glow, [0.05, 0.22, 0.05], [sx * rear.w * 0.88, tailY, rz - 0.01], red);
  }
  const exhausts: V3[] = [[0.42, rear.yb + 0.1, rz - 0.05], [-0.42, rear.yb + 0.1, rz - 0.05]];
  for (const e of exhausts) {
    const pipe = new THREE.CylinderGeometry(0.075, 0.085, 0.3, 8).toNonIndexed();
    pipe.rotateX(Math.PI / 2);
    pipe.translate(e[0], e[1], e[2] + 0.1);
    const p = pipe.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) trim.tri([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]], chrome);
    pipe.dispose();
  }

  // ---- front: grille, splitter, headlights
  const fz = front.z + 0.005;
  const headY = front.yb + (front.yt - front.yb) * 0.6;
  box(trim, [front.w * 1.2, 0.12, 0.05], [0, front.yb + 0.08, fz], dark);
  box(trim, [front.w * 2.1, 0.04, 0.32], [0, front.yb - 0.02, fz - 0.1], dark);
  for (const sx of [1, -1]) {
    box(glow, [0.34, st.name === 'Hyper' ? 0.05 : 0.09, 0.05], [sx * front.w * 0.6, headY, fz], white);
  }
  // side mirrors
  const mz = st.cabin[st.cabin.length - 1].z - 0.2;
  const mh = hullAt(st.hull, mz);
  for (const sx of [1, -1]) box(paint, [0.22, 0.1, 0.12], [sx * (mh.w + 0.04), mh.yt + 0.12, mz], P);

  // ---- wheel (shared by all four; rims in accent, chrome or dark)
  const rimCol = st.rims === 'accent' ? A : st.rims === 'chrome' ? chrome : new THREE.Color('#2a2a33');
  const wb = new Builder();
  const addGeo = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const q = g.index ? g.toNonIndexed() : g;
    const p = q.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) wb.tri([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]], c);
    q.dispose();
  };
  const tyre = new THREE.CylinderGeometry(0.42, 0.42, 0.36, 18, 1, true);
  tyre.rotateZ(Math.PI / 2);
  addGeo(tyre, new THREE.Color('#17171b'));
  for (const sx of [1, -1]) {
    const side = new THREE.RingGeometry(0.27, 0.42, 18);
    side.rotateY((sx * Math.PI) / 2);
    side.translate(sx * 0.18, 0, 0);
    addGeo(side, new THREE.Color('#1d1d22'));
    const rim = new THREE.CircleGeometry(0.27, 14);
    rim.rotateY((sx * Math.PI) / 2);
    rim.translate(sx * 0.15, 0, 0);
    addGeo(rim, new THREE.Color('#0e0e12'));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const spoke = new THREE.BoxGeometry(0.05, 0.26, 0.07);
      spoke.translate(0, 0.13, 0);
      spoke.rotateX(a);
      spoke.translate(sx * 0.165, 0, 0);
      addGeo(spoke, rimCol);
    }
    const hub = new THREE.CylinderGeometry(0.07, 0.07, 0.06, 8);
    hub.rotateZ(Math.PI / 2);
    hub.translate(sx * 0.17, 0, 0);
    addGeo(hub, rimCol);
    const lip = new THREE.RingGeometry(0.25, 0.28, 18);
    lip.rotateY((sx * Math.PI) / 2);
    lip.translate(sx * 0.181, 0, 0);
    addGeo(lip, rimCol);
  }

  return {
    paint: paint.geometry(Math.PI / 4.5),
    trim: trim.geometry(null),
    glow: glow.geometry(null),
    wheel: wb.geometry(Math.PI / 3),
    exhausts,
    rearZ: rear.z,
  };
}

// ------------------------------------------------------------------ assembled car

export interface CarModel {
  root: THREE.Group;
  /** Pivot groups for the wheels: [FL, FR, RL, RR]. */
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  shield: THREE.Mesh;
  /** Boost flames (one per exhaust). */
  flame: THREE.Object3D;
  blob: THREE.Mesh;
  underglow: THREE.Mesh;
  /** Things that tilt with the chassis. */
  chassis: THREE.Group;
}

let glowTex: THREE.Texture | null = null;
/** Soft radial gradient used for the underglow and light halos. */
export function radialTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

const flameGeo = new THREE.ConeGeometry(0.16, 1.2, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.6);
const flameCoreGeo = new THREE.ConeGeometry(0.08, 0.7, 8, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.35);

export interface CarMaterials {
  paint: THREE.Material;
  trim: THREE.Material;
  glow: THREE.Material;
}

export function buildCar(geo: CarGeometry, mats: CarMaterials, color: string, castShadow: boolean, underglowStrength: number): CarModel {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);
  const body = new THREE.Mesh(geo.paint, mats.paint);
  const trim = new THREE.Mesh(geo.trim, mats.trim);
  const lights = new THREE.Mesh(geo.glow, mats.glow);
  body.castShadow = trim.castShadow = castShadow;
  chassis.add(body, trim, lights);

  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  const positions: V3[] = [[0.98, 0.42, 1.25], [-0.98, 0.42, 1.25], [1.0, 0.42, -1.2], [-1.0, 0.42, -1.2]];
  positions.forEach((p, i) => {
    const pivot = new THREE.Object3D();
    pivot.position.set(...p);
    const w = new THREE.Mesh(geo.wheel, mats.trim);
    w.castShadow = castShadow;
    if (i >= 2) w.scale.set(1.12, 1.06, 1.06);
    const spin = new THREE.Object3D();
    spin.add(w);
    pivot.add(spin);
    chassis.add(pivot);
    wheels.push(spin);
    if (i < 2) frontPivots.push(pivot);
  });

  const shield = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.7, 2),
    new THREE.MeshBasicMaterial({ color: 0x55c8ff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, wireframe: false }),
  );
  shield.scale.set(0.95, 0.62, 1.15);
  shield.position.y = 0.8;
  shield.visible = false;
  root.add(shield);

  const flame = new THREE.Group();
  const outer = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff7a2a').multiplyScalar(2.2), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
  const inner = new THREE.MeshBasicMaterial({ color: new THREE.Color('#8fd8ff').multiplyScalar(2.5), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  for (const e of geo.exhausts) {
    const f = new THREE.Group();
    f.position.set(e[0], e[1], e[2] - 0.05);
    f.add(new THREE.Mesh(flameGeo, outer), new THREE.Mesh(flameCoreGeo, inner));
    flame.add(f);
  }
  flame.visible = false;
  chassis.add(flame);

  // Neon underglow in the player's colour (soft additive decal under the car).
  const ug = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 6.2),
    new THREE.MeshBasicMaterial({ map: radialTexture(), color: new THREE.Color(color).multiplyScalar(underglowStrength), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  ug.rotation.x = -Math.PI / 2;
  ug.position.y = 0.06;
  ug.renderOrder = 2;
  ug.visible = underglowStrength > 0;
  root.add(ug);

  // Blob shadow (used when real-time shadows are off).
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2), new THREE.MeshBasicMaterial({ map: radialTexture(), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2;
  blob.renderOrder = 1;
  root.add(blob);
  return { root, wheels, frontPivots, shield, flame, blob, underglow: ug, chassis };
}
