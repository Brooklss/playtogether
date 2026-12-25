/**
 * Makes the cars that are entirely our own, from formulas (see lib/sculpt.mjs):
 * public/racing/cars/{muscle,pickup,formula}.glb. Nothing is downloaded.
 *
 * Run: node scripts/build-own-racing-cars.mjs [name]
 */
import * as THREE from 'three';
import { KIND, S, Soup, bakeAO, simplify, simplifyCut, writeCar } from './lib/carMesh.mjs';
import { Bolts, aerofoil, barrel, box, capsule, curve, cut, ellipsoid, lining, mix, outline, partition, smax, smin, smooth, surface, wheel } from './lib/sculpt.mjs';

const PI = Math.PI;
const PAINT = S('paint', [1, 1, 1], 0.3, 0.6), GLASS = S('glass', [0.012, 0.014, 0.016], 0.02, 0);
const BLACK = S('trim', [0.014, 0.014, 0.016], 0.5, 0.05), GLOSS = S('trim', [0.012, 0.012, 0.014], 0.18, 0.1), DEEP = S('trim', [0.006, 0.006, 0.007], 0.95, 0), RUBBER = S('trim', [0.012, 0.012, 0.013], 0.7, 0);
const CHROME = S('trim', [0.66, 0.67, 0.69], 0.1, 1), STEEL = S('trim', [0.42, 0.42, 0.44], 0.36, 0.95), CAST = S('trim', [0.2, 0.2, 0.21], 0.5, 0.85), CARBON = S('trim', [0.022, 0.022, 0.024], 0.3, 0.25), LINER = S('trim', [0.05, 0.051, 0.055], 0.95, 0);
const HEAD = S('trim', [0.95, 0.97, 1], 0.08, 0.6, KIND.head), TAIL = S('trim', [0.42, 0.006, 0.01], 0.1, 0, KIND.tail), TURN = S('trim', [0.6, 0.2, 0.01], 0.15, 0, KIND.turn);
const RED = S('trim', [0.5, 0.02, 0.015], 0.4, 0.2);
const ALONG = [PI / 2, 0, 0];

// ---------------------------------------------------------------- muscle car

function muscle() {
  const wz = 1.4, wy = 0.35, arch = 0.415;
  const W = curve([[-2.45, 0.875], [-2.1, 0.925], [-1.4, 0.975], [-0.75, 0.94], [0, 0.915], [0.7, 0.918], [1.4, 0.95], [2.0, 0.935], [2.45, 0.885]]);
  const belly = curve([[0.12, -0.13], [0.28, -0.045], [0.45, -0.008], [0.6, 0.0], [0.72, 0.002], [0.82, -0.026], [0.95, -0.1], [1.1, -0.22]]);
  const top = curve([[-2.45, 1.0], [-2.2, 0.985], [-1.8, 0.985], [-1.3, 0.995], [-0.7, 0.955], [0, 0.93], [0.6, 0.93], [1.0, 0.94], [1.6, 0.915], [2.1, 0.875], [2.45, 0.83]]);
  const roof = curve([[-2.2, 0.9], [-1.9, 0.975], [-1.5, 1.1], [-1.05, 1.235], [-0.6, 1.318], [-0.2, 1.338], [0.1, 1.318], [0.32, 1.245], [0.62, 1.085], [0.95, 0.9], [1.2, 0.76]]);
  const cabW = (y, z) => 0.775 - 0.24 * (y - 0.93) - 0.85 * (y - 0.93) ** 2 - 0.13 * smooth(-0.6, -2.0, z);
  const cabin = (x, y, z) => smax(y - roof(z + 0.22 * x * x * smooth(-0.1, 0.5, z)) + 0.1 * x * x, x - cabW(y, z), 0.16);
  const nose = (x, y) => 2.43 - 0.17 * (x / 0.9) ** 4 - 0.05 * (x / 0.9) ** 2 + 0.09 * (y - 0.7);
  const f = (x, y, z) => {
    const fender = 0.028 * smooth(0.5, 0.74, x) * smooth(0.7, 1.2, z), bulge = 0.03 * (1 - smooth(0.24, 0.36, x)) * smooth(0.85, 1.05, z) * (1 - smooth(2.0, 2.3, z));
    const tail = 0.045 * smooth(-2.12, -2.4, z);
    const crease = 0.007 * Math.exp(-(((y - 0.705) / 0.03) ** 2)) * smooth(-2.2, -1.9, z) * (1 - smooth(1.9, 2.2, z));
    let d = smax(x - W(z) - belly(y) - crease, y - top(z) - fender - bulge - tail + 0.045 * x * x, 0.13);
    d = smax(d, mix(0.19, 0.27, smooth(1.9, 2.4, Math.abs(z))) - y, 0.07);
    d = smax(d, z - nose(x, y), 0.07);
    d = smax(d, -2.42 + 0.06 * x * x + 0.12 * Math.abs(y - 0.85) - z, 0.05);
    d = smin(d, Math.max(cabin(x, y, z), 0.8 - y, -2.2 - z, z - 1.2), 0.05);
    for (const s of [1, -1]) {
      // A lip around the wheel, then the hole for it.
      const q = Math.hypot(y - wy, z - s * wz);
      d = smin(d, Math.max(Math.abs(q - arch - 0.005) - 0.02, x - W(z) - belly(y) - 0.012, 0.75 - x, 0.3 - y), 0.035);
      d = cut(d, barrel(x, y, z, wy, s * wz, arch, 0.5, 2, 0.05), 0.014);
    }
    d = cut(d, box(x, y, z, 0, 0.665, 2.47, 0.815, 0.1, 0.17, 0.035), 0.016); // grille
    d = cut(d, box(x, y, z, 0, 0.335, 2.45, 0.5, 0.05, 0.13, 0.03), 0.014);
    d = cut(d, box(x, y, z, 0, 0.775, -2.49, 0.79, 0.085, 0.115, 0.03), 0.014); // tail panel
    return d;
  };
  const m = surface(f, [1.1, 0.1, 1.45, -2.6, 2.65], 0.0115);
  const side = outline([[0.6, 0.965], [0.18, 1.222], [-0.18, 1.262], [-0.56, 1.24], [-0.66, 0.99]], 0.035), quarter = outline([[-0.73, 1.0], [-0.64, 1.2], [-0.86, 1.15], [-1.16, 1.025]], 0.02);
  const pane = (x, y, z) => Math.max(Math.min(side(z, y), quarter(z, y)), 0.45 - x);
  const screen = (x, y, z) => smax(smax(x - cabW(y, z) + 0.085, y - 1.238 + 0.05 * x * x, 0.05), Math.max(0.972 - y, 0.2 - z), 0.03);
  const rear = (x, y, z) => smax(smax(x - cabW(y, z) + 0.13, y - 1.262 + 0.05 * x * x, 0.05), Math.max(1.045 - y, z + 0.72), 0.03);
  const glass = (x, y, z) => Math.min(pane(x, y, z), screen(x, y, z), rear(x, y, z));
  const inArch = (x, y, z) => Math.max(Math.min(...[1, -1].map((s) => Math.hypot(y - wy, z - s * wz))) - arch - 0.004, 0.45 - x);
  const body = partition(m, [
    { surf: DEEP, in: (x, y, z, nx, ny) => Math.min(inArch(x, y, z), Math.max(ny + 0.75, y - 0.32)) },
    { surf: GLASS, in: glass },
    { surf: CHROME, in: (x, y, z) => glass(x, y, z) - 0.013 },
    { surf: DEEP, in: (x, y, z) => Math.min(box(x, y, z, 0, 0.665, 2.47, 0.815, 0.1, 0.17, 0.035), box(x, y, z, 0, 0.335, 2.45, 0.5, 0.05, 0.13, 0.03)) - 0.008 },
    { surf: GLOSS, in: (x, y, z) => box(x, y, z, 0, 0.775, -2.49, 0.79, 0.085, 0.115, 0.03) - 0.008 },
  ], PAINT);
  const b = new Bolts();
  // Grille: thin bars across, a frame, and two round lamps at each end.
  for (let i = 0; i < 6; i++) b.add(new THREE.BoxGeometry(0.76, 0.006, 0.02), STEEL, [0, 0.592 + i * 0.029, 2.355]);
  for (const x of [-0.2, 0, 0.2]) b.add(new THREE.BoxGeometry(0.008, 0.17, 0.02), STEEL, [x, 0.665, 2.352]);
  b.pair((s) => {
    for (const [x, z] of [[0.485, 2.375], [0.68, 2.345]]) {
      b.add(new THREE.CylinderGeometry(0.088, 0.088, 0.09, 28, 1, true), CHROME, [s * x, 0.665, z - 0.03], ALONG);
      b.add(new THREE.TorusGeometry(0.086, 0.008, 8, 28), CHROME, [s * x, 0.665, z + 0.014]);
      b.add(new THREE.SphereGeometry(0.17, 24, 8, 0, PI * 2, 0, 0.5), HEAD, [s * x, 0.665, z - 0.155], ALONG);
    }
    // Tail lamps: three upright bars each side.
    for (let i = 0; i < 3; i++) {
      b.block(0.115, 0.1, 0.03, TAIL, [s * (0.36 + i * 0.145), 0.775, -2.385], [0, 0, 0], 0.012);
      b.block(0.13, 0.115, 0.016, CHROME, [s * (0.36 + i * 0.145), 0.775, -2.376], [0, 0, 0], 0.006);
    }
    b.block(0.11, 0.032, 0.02, TURN, [s * 0.66, 0.435, 2.4], [0, s * 0.12, 0], 0.008);
    // Bullet mirrors, door handles, side pipes with their outlets.
    b.add(new THREE.SphereGeometry(1, 24, 14).scale(0.085, 0.056, 0.075), PAINT, [s * 1.0, 1.0, 0.56]);
    b.add(new THREE.CircleGeometry(1, 24).scale(0.074, 0.046, 1), CHROME, [s * 1.0, 1.0, 0.4845], [0, PI, 0]);
    b.rod([s * 0.86, 0.945, 0.54], [s * 0.97, 0.985, 0.56], 0.011, CHROME);
    b.block(0.02, 0.022, 0.13, CHROME, [s * 0.925, 0.835, -0.4], [0, 0, 0], 0.007);
    b.tube([[s * 0.8, 0.27, 0.92], [s * 0.9, 0.215, 0.8], [s * 0.925, 0.195, 0.55], [s * 0.925, 0.19, -0.72], [s * 0.945, 0.185, -0.92]], 0.044, CHROME, 40, 14);
    b.add(new THREE.CylinderGeometry(0.036, 0.036, 0.01, 14), DEEP, [s * 0.9465, 0.185, -0.924], ALONG);
    for (const z of [0.55, 0, -0.6]) b.add(new THREE.TorusGeometry(0.047, 0.006, 6, 18), STEEL, [s * 0.925, 0.19, z]);
    // Hood pins.
    b.add(new THREE.CylinderGeometry(0.02, 0.022, 0.012, 14), CHROME, [s * 0.5, 0.897, 2.1]);
  });
  // Chrome bumpers that follow the nose and the tail.
  const bumper = (z0, bow, y, dir) => {
    const g = surface((x, yy, z) => { const c = z0 - dir * bow * (x / 0.9) ** 2 - dir * 0.09 * (x / 0.9) ** 8; return smax(smax(Math.abs(yy - y) - 0.052, Math.abs(z - c) - 0.034, 0.04), x - 0.92, 0.04); }, [1.0, y - 0.1, y + 0.1, Math.min(z0, z0 - dir * 0.36) - 0.08, Math.max(z0, z0 - dir * 0.36) + 0.08], 0.011);
    b.soups.trim.add(g.p, g.n, g.idx, CHROME);
  };
  bumper(2.445, 0.05, 0.49, 1);
  bumper(-2.435, 0.05, 0.56, -1);
  b.add(new THREE.BoxGeometry(0.36, 0.09, 0.012), S('trim', [0.6, 0.6, 0.6], 0.5, 0.1), [0, 0.42, -2.39]);
  b.block(1.5, 0.05, 0.12, BLACK, [0, 0.245, 2.32], [0.15, 0, 0]);
  // Supercharger standing through the bonnet: case, belt drive, and a hat with three throttles.
  const by = 0.93, bz = 1.32;
  b.block(0.4, 0.06, 0.62, CAST, [0, by + 0.02, bz], [0, 0, 0], 0.012);
  b.block(0.3, 0.13, 0.5, S('trim', [0.5, 0.5, 0.52], 0.3, 1), [0, by + 0.11, bz], [0, 0, 0], 0.03);
  for (let i = 0; i < 9; i++) b.add(new THREE.BoxGeometry(0.318, 0.115, 0.012), CAST, [0, by + 0.11, bz - 0.2 + i * 0.05]);
  b.add(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 28), CHROME, [0, by + 0.11, bz + 0.29], ALONG);
  b.add(new THREE.CylinderGeometry(0.062, 0.062, 0.054, 24), DEEP, [0, by + 0.11, bz + 0.291], ALONG);
  b.block(0.34, 0.03, 0.34, CAST, [0, by + 0.19, bz - 0.04], [0, 0, 0], 0.008);
  const hat = surface((x, y, z) => {
    let d = smax(smax(x - 0.185, Math.abs(y - (by + 0.27) + 0.09 * smooth(0.05, -0.32, z - bz)) - mix(0.075, 0.03, smooth(0.0, -0.32, z - bz)), 0.05), Math.abs(z - (bz - 0.08)) - 0.24, 0.05);
    return cut(d, box(x, y, z, 0, by + 0.275, bz + 0.19, 0.155, 0.047, 0.1, 0.02), 0.012);
  }, [0.25, by + 0.1, by + 0.42, bz - 0.4, bz + 0.25], 0.009);
  b.soups.trim.add(hat.p, hat.n, hat.idx, RED);
  b.add(new THREE.BoxGeometry(0.31, 0.095, 0.004), DEEP, [0, by + 0.275, bz + 0.1]);
  for (const x of [-0.098, 0, 0.098]) { b.add(new THREE.CylinderGeometry(0.043, 0.043, 0.012, 22), CHROME, [x, by + 0.275, bz + 0.108], ALONG); b.add(new THREE.BoxGeometry(0.084, 0.004, 0.02), CAST, [x, by + 0.275, bz + 0.116]); }
  // Wipers and the back window's louvres stay simple.
  b.pair((s) => b.rod([s * 0.1 - 0.1, 0.965, 0.8], [s * 0.1 + 0.36 - 0.1, 1.02, 0.7], 0.006, BLACK, 6));
  const w = wheel({ r: 0.352, w: 0.27, rim: 0.225, spokes: 5, spokeW: [0.062, 0.085], dish: 0.055, tread: 'road', band: [[0.55, 0.02, 0.02], 0.52, 0.6] }, S, KIND);
  return { body, lining: lining(body, (x, y, z) => y > 0.99 && z > -1.9 && z < 0.9, 0.028, LINER), bolts: b, wheel: w, radius: 0.352, wheels: [[0.85, 0.352, wz], [-0.85, 0.352, wz], [0.85, 0.352, -wz], [-0.85, 0.352, -wz]], tall: 50, disc: [0.112, 0.2] };
}

// ---------------------------------------------------------------- off-road pickup

function pickup() {
  const wz = 1.52, r = 0.47, arch = 0.575, lift = 0.0;
  const W = curve([[-2.45, 0.86], [-1.5, 0.9], [-0.6, 0.905], [0.5, 0.905], [1.5, 0.895], [2.1, 0.865], [2.4, 0.8]]);
  const belly = curve([[0.55, -0.06], [0.7, -0.012], [0.9, 0.0], [1.05, -0.004], [1.2, -0.035], [1.35, -0.09]]);
  const top = curve([[-2.45, 1.305], [-0.8, 1.295], [0, 1.28], [0.85, 1.3], [1.4, 1.31], [2.0, 1.26], [2.4, 1.19]]);
  const roof = curve([[-0.9, 1.72], [-0.6, 1.835], [-0.3, 1.875], [0.1, 1.88], [0.36, 1.845], [0.58, 1.74], [0.85, 1.52], [1.12, 1.28], [1.35, 1.08]]);
  const cabW = (y) => 0.83 - 0.17 * (y - 1.28) - 0.28 * (y - 1.28) ** 2;
  const cabin = (x, y, z) => smax(smax(y - roof(z + 0.13 * x * x * smooth(0, 0.6, z)) + 0.05 * x * x, x - cabW(y), 0.13), -0.74 + 0.1 * (y - 1.3) - z, 0.09);
  const nose = (x, y) => 2.36 - 0.13 * (x / 0.86) ** 4 - 0.03 * (x / 0.86) ** 2 - 0.1 * smooth(1.0, 1.3, y);
  const f = (x, y, z) => {
    const power = 0.045 * (1 - smooth(0.36, 0.5, x)) * smooth(0.9, 1.15, z);
    let d = smax(x - W(z) - belly(y), y - top(z) - power + 0.05 * x * x, 0.1);
    d = smax(d, mix(0.56, 0.7, smooth(1.7, 2.35, z)) - y, 0.05);
    d = smax(d, z - nose(x, y), 0.08);
    d = smax(d, -2.42 - z, 0.045);
    // Load bed.
    d = cut(d, box(x, y, z, 0, 1.4, -1.58, 0.735, 0.5, 0.76, 0.05), 0.02);
    d = smin(d, Math.max(cabin(x, y, z), 1.05 - y, z - 1.4), 0.03);
    for (const s of [1, -1]) {
      const q = Math.hypot(y - r, z - s * wz);
      d = cut(d, barrel(x, y, z, r, s * wz, arch, 0.52, 2, 0.05), 0.016);
      // Wide plastic flares.
      d = smin(d, Math.max(smax(q - arch - 0.085, x - 1.015 + 0.35 * Math.max(0, q - arch), 0.03), arch + 0.004 - q, 0.82 - x, 0.6 - y), 0.012);
    }
    d = cut(d, box(x, y, z, 0, 1.03, 2.42, 0.8, 0.115, 0.17, 0.05), 0.016);
    return d;
  };
  const m = surface(f, [1.15, 0.45, 2.0, -2.55, 2.55], 0.0125);
  const door = outline([[0.86, 1.33], [0.42, 1.745], [0.06, 1.765], [0.06, 1.33]], 0.03), back = outline([[-0.01, 1.33], [-0.01, 1.765], [-0.5, 1.745], [-0.57, 1.34]], 0.035);
  const pane = (x, y, z) => Math.max(Math.min(door(z, y), back(z, y)), 0.45 - x);
  const screen = (x, y, z) => smax(smax(x - cabW(y) + 0.075, y - 1.775 + 0.04 * x * x, 0.05), Math.max(1.35 - y, 0.3 - z), 0.03);
  const rear = (x, y, z) => smax(smax(x - 0.6, y - 1.735, 0.05), Math.max(1.39 - y, z + 0.6), 0.04);
  const glass = (x, y, z) => Math.min(pane(x, y, z), screen(x, y, z), rear(x, y, z));
  const bed = (x, y, z) => box(x, y, z, 0, 1.4, -1.58, 0.735, 0.5, 0.76, 0.05) - 0.01;
  const wheelAt = (y, z) => Math.min(...[1, -1].map((s) => Math.hypot(y - r, z - s * wz)));
  const body = partition(m, [
    { surf: DEEP, in: (x, y, z, nx, ny) => Math.min(Math.max(wheelAt(y, z) - arch - 0.002, 0.48 - x), Math.max(ny + 0.75, y - 0.78)) },
    { surf: S('trim', [0.02, 0.02, 0.021], 0.72, 0), in: (x, y, z) => Math.max(wheelAt(y, z) - arch - 0.092, W(z) + belly(y) + 0.004 - x, 0.6 - y) },
    { surf: GLASS, in: glass },
    { surf: RUBBER, in: (x, y, z) => glass(x, y, z) - 0.016 },
    { surf: S('trim', [0.017, 0.017, 0.018], 0.85, 0), in: bed },
    { surf: DEEP, in: (x, y, z) => box(x, y, z, 0, 1.03, 2.42, 0.8, 0.115, 0.17, 0.05) - 0.009 },
  ], PAINT);
  const b = new Bolts(), TUBE = S('trim', [0.018, 0.018, 0.02], 0.35, 0.5), SPRING = S('trim', [0.55, 0.02, 0.015], 0.35, 0.3), LED = S('trim', [0.9, 0.93, 1], 0.1, 0.4, KIND.head);
  // Honeycomb-like grille behind a thick frame, square lamps at the ends.
  for (let i = 0; i < 4; i++) b.block(0.98, 0.022, 0.03, GLOSS, [0, 0.95 + i * 0.053, 2.3], [0, 0, 0], 0.006);
  for (let i = -5; i <= 5; i++) b.add(new THREE.BoxGeometry(0.014, 0.2, 0.02), BLACK, [i * 0.09, 1.03, 2.285]);
  b.pair((s) => {
    b.block(0.24, 0.17, 0.05, CHROME, [s * 0.645, 1.03, 2.262], [0, s * 0.1, 0], 0.012);
    for (const [x, y] of [[0.59, 1.068], [0.7, 1.068], [0.59, 0.992], [0.7, 0.992]]) b.block(0.09, 0.06, 0.02, HEAD, [s * x, y, 2.294 - (x - 0.59) * 0.1], [0, s * 0.1, 0], 0.01);
    b.block(0.045, 0.22, 0.05, TAIL, [s * 0.812, 1.06, -2.405], [0, 0, 0], 0.014);
    b.block(0.055, 0.075, 0.052, TURN, [s * 0.812, 0.9, -2.404], [0, 0, 0], 0.014);
    // Mirrors on two arms, door handles.
    b.block(0.19, 0.24, 0.09, BLACK, [s * 1.045, 1.43, 0.78], [0, s * -0.12, 0], 0.035);
    b.add(new THREE.PlaneGeometry(0.15, 0.2), CHROME, [s * 1.045, 1.43, 0.734], [0, PI - s * 0.12, 0]);
    b.rod([s * 0.83, 1.37, 0.8], [s * 1.0, 1.39, 0.79], 0.014, BLACK);
    b.rod([s * 0.83, 1.33, 0.8], [s * 1.0, 1.36, 0.79], 0.012, BLACK);
    b.block(0.026, 0.028, 0.15, BLACK, [s * 0.905, 1.13, 0.17], [0, 0, 0], 0.008);
    b.block(0.026, 0.028, 0.15, BLACK, [s * 0.905, 1.13, -0.42], [0, 0, 0], 0.008);
    // Rock sliders, bed bar, exhaust stacks.
    b.tube([[s * 0.8, 0.56, 0.86], [s * 0.985, 0.53, 0.76], [s * 0.985, 0.53, -0.76], [s * 0.8, 0.56, -0.86]], 0.035, TUBE, 40, 12);
    for (const z of [0.5, -0.5]) b.rod([s * 0.7, 0.58, z], [s * 0.985, 0.53, z], 0.024, TUBE);
    b.tube([[s * 0.66, 0.92, -0.9], [s * 0.655, 1.6, -0.94], [s * 0.58, 1.86, -0.96], [s * 0.3, 1.9, -0.96], [0, 1.9, -0.96]], 0.033, TUBE, 40, 12);
    b.tube([[s * 0.62, 1.78, -0.96], [s * 0.66, 1.5, -1.5], [s * 0.67, 1.27, -2.05]], 0.028, TUBE, 24, 10);
    b.rod([s * 0.5, 0.95, -0.84], [s * 0.5, 1.98, -0.86], 0.048, CHROME, 18);
    b.tube([[s * 0.5, 1.96, -0.86], [s * 0.5, 2.04, -0.88], [s * 0.5, 2.09, -0.95]], 0.048, CHROME, 10, 18);
    b.add(new THREE.CylinderGeometry(0.041, 0.041, 0.006, 16), DEEP, [s * 0.5, 2.092, -0.953], [-0.9, 0, 0]);
    // Lamps on the bar and in the bumper.
    b.add(new THREE.CylinderGeometry(0.075, 0.06, 0.08, 20), BLACK, [s * 0.34, 2.0, -0.95], ALONG);
    b.add(new THREE.CircleGeometry(0.066, 20), LED, [s * 0.34, 2.0, -0.908]);
    b.block(0.13, 0.05, 0.03, LED, [s * 0.58, 0.79, 2.425], [0, s * 0.18, 0], 0.01);
    // Suspension: axles, coil springs around dampers, links.
    for (const e of [1, -1]) {
      const z = e * wz;
      b.rod([0, r, z], [s * 0.78, r, z], 0.055, CAST, 14);
      b.rod([s * 0.56, r + 0.02, z - 0.02], [s * 0.5, 1.02, z - 0.1 * e], 0.03, STEEL, 12);
      const coil = Array.from({ length: 61 }, (_, i) => { const t = i / 60, a = t * PI * 2 * 6; return [s * mix(0.56, 0.5, t) + Math.cos(a) * 0.062, mix(r + 0.1, 0.98, t), mix(z - 0.02, z - 0.1 * e, t) + Math.sin(a) * 0.062]; });
      b.tube(coil, 0.0125, SPRING, 150, 6);
      b.rod([s * 0.5, r - 0.05, z], [s * 0.36, 0.6, z - e * 0.72], 0.03, CAST, 10);
    }
  });
  for (const e of [1, -1]) b.add(new THREE.SphereGeometry(0.135, 18, 12).scale(1, 1, 1.15), CAST, [0.12, r, e * wz]);
  b.rod([0.12, r + 0.02, wz], [0.05, 0.66, 0.3], 0.032, STEEL);
  b.rod([0.12, r + 0.02, -wz], [0.05, 0.66, -0.3], 0.032, STEEL);
  // Steel bumper with winch, hoop, skid plate and tow hooks.
  b.block(1.56, 0.17, 0.14, TUBE, [0, 0.79, 2.4], [0, 0, 0], 0.03);
  b.pair((s) => {
    b.block(0.22, 0.15, 0.14, TUBE, [s * 0.83, 0.8, 2.3], [0, s * 0.75, 0], 0.03);
    b.tube([[s * 0.5, 0.86, 2.46], [s * 0.49, 1.08, 2.5], [s * 0.4, 1.17, 2.48], [0, 1.18, 2.48]], 0.028, TUBE, 30, 12);
    b.add(new THREE.TorusGeometry(0.045, 0.014, 8, 18), RED, [s * 0.36, 0.72, 2.475], [0, PI / 2, 0]);
  });
  b.add(new THREE.CylinderGeometry(0.055, 0.055, 0.32, 18), CAST, [0, 0.86, 2.42], [0, 0, PI / 2]);
  b.block(0.42, 0.06, 0.06, BLACK, [0, 0.79, 2.48], [0, 0, 0], 0.012);
  b.add(new THREE.BoxGeometry(1.0, 0.012, 0.42), STEEL, [0, 0.62, 2.22], [-0.62, 0, 0]);
  b.block(1.62, 0.13, 0.1, TUBE, [0, 0.74, -2.44], [0, 0, 0], 0.025);
  b.add(new THREE.BoxGeometry(0.4, 0.1, 0.012), S('trim', [0.6, 0.6, 0.6], 0.5, 0.1), [0, 0.92, -2.428]);
  // Light bar over the windscreen.
  b.block(1.06, 0.075, 0.075, BLACK, [0, 1.955, 0.34], [0, 0, 0], 0.02);
  for (let i = -5; i <= 5; i++) b.block(0.08, 0.05, 0.012, LED, [i * 0.093, 1.955, 0.38], [0, 0, 0], 0.005);
  b.pair((s) => b.rod([s * 0.48, 1.84, 0.32], [s * 0.48, 1.93, 0.34], 0.016, BLACK));
  // Spare wheel lying in the bed.
  const w = wheel({ r, w: 0.32, rim: 0.245, spokes: 8, spokeW: [0.05, 0.06], dish: 0.05, tread: 'mud', seg: 52 }, S, KIND);
  const spare = simplify(w, 2600, 0.03, true);
  b.soups.trim.add(spare.p.map((_, i, a) => { const j = Math.floor(i / 3) * 3; return i % 3 === 0 ? -a[j + 1] * 0.94 : i % 3 === 1 ? a[j] + 1.09 : a[j + 2] * 0.94 - 1.62; }), spare.n.map((_, i, a) => { const j = Math.floor(i / 3) * 3; return i % 3 === 0 ? -a[j + 1] : i % 3 === 1 ? a[j] : a[j + 2]; }), spare.idx, RUBBER);
  { const t = b.soups.trim, n = spare.p.length / 3, o = t.p.length / 3 - n; for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) t.c[(o + i) * 3 + a] = spare.c[i * 3 + a]; for (let a = 0; a < 4; a++) t.s[(o + i) * 4 + a] = spare.s[i * 4 + a]; } }
  return { body, lining: lining(body, (x, y, z) => y > 1.32 && z > -0.75 && z < 1.1 && x < 0.86, 0.03, LINER), bolts: b, wheel: w, radius: r, wheels: [[0.9, r, wz], [-0.9, r, wz], [0.9, r, -wz], [-0.9, r, -wz]], tall: 64, disc: [0.128, 0.225] };
}

// ---------------------------------------------------------------- single-seater

function formula() {
  const wz = 1.56, r = 0.352;
  const w0 = curve([[-2.2, 0.06], [-1.6, 0.13], [-1.0, 0.24], [-0.4, 0.34], [0.1, 0.365], [0.6, 0.33], [1.1, 0.255], [1.6, 0.185], [2.1, 0.12], [2.45, 0.085]]);
  const t0 = curve([[-2.2, 0.4], [-1.5, 0.5], [-0.8, 0.62], [-0.1, 0.665], [0.4, 0.66], [0.9, 0.615], [1.5, 0.51], [2.0, 0.395], [2.45, 0.27]]);
  const b0 = curve([[-2.2, 0.27], [-1.4, 0.12], [-0.4, 0.07], [0.8, 0.08], [1.4, 0.15], [2.0, 0.19], [2.45, 0.16]]);
  const spineT = curve([[-2.1, 0.46], [-1.6, 0.6], [-1.1, 0.79], [-0.7, 0.945], [-0.45, 1.01], [-0.28, 1.02]]), spineW = curve([[-2.1, 0.02], [-1.5, 0.045], [-1.0, 0.085], [-0.6, 0.12], [-0.28, 0.13]]);
  const podW = curve([[-1.75, 0.2], [-1.3, 0.38], [-0.8, 0.6], [-0.3, 0.71], [0.1, 0.725], [0.42, 0.7]]), podT = curve([[-1.75, 0.28], [-1.2, 0.38], [-0.6, 0.52], [0, 0.585], [0.42, 0.6]]);
  const f = (x, y, z) => {
    let d = smax(smax(x - w0(z) + 0.55 * Math.max(0, y - 0.36) ** 2, y - t0(z) + 0.35 * x * x, 0.13), b0(z) - y + 0.4 * x * x, 0.1);
    d = smax(d, z - 2.44, 0.07); d = smax(d, -2.18 - z, 0.03);
    // Engine cover with the air intake above the driver's head.
    let c = smax(x - spineW(z) - 0.35 * Math.max(0, 0.8 - y) ** 1.6, y - spineT(z) + 1.6 * x * x, 0.07);
    c = smax(smax(c, z + 0.29 + 0.25 * (y - 0.9), 0.03), 0.4 - y, 0.05); c = smax(c, -2.15 - z, 0.03);
    c = cut(c, box(x, y, z, 0, 0.94, -0.3, 0.082, 0.05, 0.12, 0.04), 0.012);
    d = smin(d, c, 0.08);
    // Sidepods, hollowed underneath and pinched towards the back.
    let p = smax(smax(x - podW(z) + 0.5 * Math.max(0, 0.34 - y) ** 1.2 * smooth(-1.2, 0.2, z), y - podT(z) + 0.12 * Math.max(0, x - 0.3) ** 2, 0.12), 0.13 - y, 0.06);
    p = smax(smax(p, z - 0.44 - 0.1 * (y - 0.4), 0.04), -1.72 - z, 0.05);
    p = cut(p, box(x, y, z, 0.545, 0.455, 0.42, 0.125, 0.095, 0.2, 0.05), 0.014);
    d = smin(d, p, 0.07);
    // Cockpit opening.
    d = cut(d, smax(smax(x - 0.235 + 0.25 * Math.max(0, z) ** 2, Math.abs(z - 0.13) - 0.45, 0.16), 0.24 - y, 0.05), 0.022);
    return d;
  };
  const m = surface(f, [0.85, 0.02, 1.1, -2.3, 2.55], 0.0095);
  const inlet = (x, y, z) => box(x, y, z, 0.545, 0.455, 0.42, 0.125, 0.095, 0.2, 0.05) - 0.007, scoop = (x, y, z) => box(x, y, z, 0, 0.94, -0.3, 0.082, 0.05, 0.12, 0.04) - 0.007;
  const body = partition(m, [
    { surf: DEEP, in: (x, y, z) => Math.min(inlet(x, y, z), scoop(x, y, z)) },
    { surf: S('trim', [0.02, 0.02, 0.022], 0.85, 0), in: (x, y, z) => Math.max(x - 0.232 + 0.25 * Math.max(0, z) ** 2, Math.abs(z - 0.13) - 0.447, 0.24 - y, y - 0.66 + 0.1 * z, z - 2) },
    // The lower edge is bare carbon.
    { surf: CARBON, in: (x, y, z) => y - 0.155 - 0.02 * z },
  ], PAINT);
  const b = new Bolts();
  // Floor and diffuser.
  const plate = new THREE.Shape([[0.3, 0.75], [0.72, 0.5], [0.74, -0.9], [0.62, -1.3], [0.45, -1.4], [0.45, -1.95], [-0.45, -1.95], [-0.45, -1.4], [-0.62, -1.3], [-0.74, -0.9], [-0.72, 0.5], [-0.3, 0.75]].map(([x, z]) => new THREE.Vector2(x, z)));
  b.add(new THREE.ExtrudeGeometry(plate, { depth: 0.018, bevelEnabled: false }).rotateX(PI / 2).scale(1, 1, 1), CARBON, [0, 0.085, 0]);
  for (const x of [-0.42, -0.21, 0, 0.21, 0.42]) b.add(new THREE.BoxGeometry(0.012, 0.16, 0.5), CARBON, [x, 0.15, -1.95], [0.2, 0, 0]);
  b.add(new THREE.BoxGeometry(0.88, 0.012, 0.5), CARBON, [0, 0.19, -1.95], [0.32, 0, 0]);
  // Front wing: three elements between end plates, painted like the car so that it can break off.
  const bow = (g, sweep, rise) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = Math.abs(p.getX(i)) / 0.88; p.setZ(i, p.getZ(i) - sweep * t * t); p.setY(i, p.getY(i) + rise * t ** 3); }
    g.computeVertexNormals();
    return g;
  };
  for (const [c, y, z, a, surf] of [[0.3, 0.1, 2.44, 0.05, PAINT], [0.17, 0.142, 2.27, 0.28, CARBON], [0.13, 0.19, 2.16, 0.46, CARBON], [0.1, 0.24, 2.08, 0.62, PAINT]]) b.add(bow(aerofoil(1.76, c, 0.1, 0.42), 0.16, 0.035), surf, [0, y, z], [a, 0, 0]);
  b.pair((s) => {
    b.add(new THREE.ExtrudeGeometry(new THREE.Shape([[-0.27, -0.07], [0.24, -0.07], [0.27, -0.02], [0.1, 0.09], [-0.2, 0.17], [-0.27, 0.15]].map((q) => new THREE.Vector2(-q[0], q[1]))), { depth: 0.012, bevelEnabled: false }).rotateY(PI / 2), PAINT, [s * 0.882 - 0.006, 0.155, 2.13]);
    b.block(0.02, 0.1, 0.14, PAINT, [s * 0.1, 0.17, 2.36], [0, 0, 0], 0.006);
    // Rear wing end plates and supports.
    b.add(new THREE.ExtrudeGeometry(new THREE.Shape([[-0.27, -0.29], [0.02, -0.29], [0.1, -0.02], [0.23, 0.1], [0.23, 0.29], [0.18, 0.33], [-0.23, 0.33], [-0.27, 0.29]].map((q) => new THREE.Vector2(-q[0], q[1]))), { depth: 0.014, bevelEnabled: false }).rotateY(PI / 2), PAINT, [s * 0.5 - 0.007, 0.66, -2.12]);
    b.rod([s * 0.06, 0.42, -1.95], [s * 0.06, 0.88, -2.1], 0.014, CARBON, 8);
    // Wishbones, push rods, steering arm.
    for (const [z, hub, inner, up] of [[wz, 0.66, 0.2, 0.44], [-wz, 0.64, 0.16, 0.42]]) {
      for (const dz of [0.26, -0.26]) {
        b.rod([s * inner, up, z + dz * (z > 0 ? 0.9 : 1.1)], [s * hub, r + 0.12, z], 0.014, CARBON, 8);
        b.rod([s * inner, up - 0.22, z + dz * 1.2], [s * hub, r - 0.12, z], 0.015, CARBON, 8);
      }
      b.rod([s * inner, up + 0.05, z - Math.sign(z) * 0.1], [s * hub, r - 0.1, z], 0.012, CARBON, 8);
      b.rod([s * (hub - 0.02), r, z], [s * (hub + 0.1), r, z], 0.075, CAST, 16);
      b.add(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 24), CARBON, [s * (hub + 0.01), r, z], [0, 0, PI / 2]);
    }
    // Mirrors.
    b.add(new THREE.SphereGeometry(1, 20, 12).scale(0.075, 0.035, 0.05), PAINT, [s * 0.52, 0.735, 0.44]);
    b.add(new THREE.PlaneGeometry(0.115, 0.045), CHROME, [s * 0.52, 0.735, 0.395], [0, PI, 0]);
    b.rod([s * 0.3, 0.63, 0.42], [s * 0.48, 0.725, 0.44], 0.009, CARBON, 8);
    b.rod([s * 0.52, 0.58, 0.36], [s * 0.52, 0.71, 0.43], 0.008, CARBON, 8);
    // Small lamps for night races: nose and side.
    b.block(0.05, 0.02, 0.05, HEAD, [s * 0.115, 0.375, 1.98], [0.32, s * 0.25, s * -0.5], 0.006);
    b.block(0.012, 0.055, 0.03, HEAD, [s * 0.7, 0.545, 0.455], [0, 0, 0], 0.005);
    // Protective hoop around the driver's head.
    b.tube([[0, 0.915, 0.47], [s * 0.1, 0.93, 0.42], [s * 0.22, 0.925, 0.22], [s * 0.265, 0.9, -0.02], [s * 0.255, 0.85, -0.24], [s * 0.2, 0.72, -0.38]], 0.025, CARBON, 40, 12);
  });
  b.tube([[0, 0.62, 0.66], [0, 0.78, 0.565], [0, 0.915, 0.47]], 0.022, CARBON, 14, 12);
  // Rear wing: two elements and a low beam.
  b.add(aerofoil(0.98, 0.3, 0.13, 0.5), PAINT, [0, 0.89, -2.1], [0.16, 0, 0]);
  b.add(aerofoil(0.98, 0.16, 0.1, 0.5), PAINT, [0, 0.965, -2.3], [0.62, 0, 0]);
  b.add(aerofoil(0.98, 0.16, 0.1, 0.5), CARBON, [0, 0.43, -2.12], [0.25, 0, 0]);
  // Tail lamp, exhaust, camera pod, aerials.
  b.block(0.07, 0.1, 0.03, TAIL, [0, 0.33, -2.2], [0, 0, 0], 0.008);
  b.rod([0, 0.5, -1.95], [0, 0.53, -2.22], 0.052, STEEL, 20);
  b.add(new THREE.CylinderGeometry(0.044, 0.044, 0.006, 18), DEEP, [0, 0.531, -2.222], [PI / 2 - 0.11, 0, 0]);
  b.block(0.13, 0.04, 0.06, RED, [0, 1.055, -0.42], [0, 0, 0], 0.014);
  b.rod([0, 0.6, 0.86], [0, 0.78, 0.84], 0.004, BLACK, 5);
  // Clear deflector in front of the driver.
  b.add(new THREE.CylinderGeometry(0.2, 0.235, 0.075, 22, 1, true, -1.15, 2.3), GLASS, [0, 0.685, 0.36], [-0.3, 0, 0]);
  // Head rest.
  b.block(0.42, 0.13, 0.14, S('trim', [0.02, 0.02, 0.022], 0.9, 0), [0, 0.655, -0.29], [0, 0, 0], 0.04);
  const w = wheel({ r, w: 0.31, rim: 0.225, dish: 0.03, tread: 'slick', cover: [0.028, 0.028, 0.032], band: [[0.72, 0.55, 0.04], 0.5, 0.6] }, S, KIND);
  return { body, lining: null, bolts: b, wheel: w, radius: r, wheels: [[0.8, r, wz], [-0.8, r, wz], [0.79, r, -wz], [-0.79, r, -wz]], wide: [0.92, 1.18], tall: 50, disc: [0.13, 0.205] };
}

// ---------------------------------------------------------------- build

/** Triangles per level of detail: [body surface, bolted-on paint, bolted-on trim, wheel] and the largest error. */
const LEVELS = [
  [30000, 3000, 21000, 4600, 0.0035],
  [6200, 700, 4200, 800, 0.018],
  [1300, 160, 420, 130, 0.09],
];
const CARS = { muscle, pickup, formula };
const only = process.argv[2];
const join = (...list) => { const out = new Soup(); for (const m of list) { if (!m) continue; const b = out.p.length / 3; for (const k of ['p', 'n', 'c', 's']) for (const v of m[k]) out[k].push(v); for (const i of m.idx) out.idx.push(b + i); } return out; };

await Promise.all(Object.entries(CARS).filter(([n]) => !only || n === only).map(async ([name, make]) => {
  const t0 = Date.now(), car = make(), t = car.bolts.soups;
  const wheelIn = car.wheels.map((h, i) => { const w = new Soup(); w.idx = car.wheel.idx; w.p = car.wheel.p.map((v, j) => (j % 3 === 0 ? (i % 2 ? -v : v) : v) + h[j % 3]); return w; });
  const solid = [car.body, t.paint, t.trim, ...wheelIn];
  const levels = LEVELS.map(([tb, few, tt, tw, err], lod) => {
    // Wings that carry the car's colour must not melt away in the distance.
    const tp = few * (name === 'formula' ? [1, 2, 3.4][lod] : 1);
    const b = simplifyCut(car.body, tb, err), loose = [0.004, 0.03, 0.12][lod];
    const out = {
      paint: join(b.paint, simplify(t.paint, tp, name === 'formula' ? loose * 0.4 : loose, false)),
      glass: join(b.glass, t.glass),
      trim: join(b.trim, lod < 2 ? car.lining && simplify(car.lining, tt * 0.12, loose * 3, false) : null, simplify(t.trim, tt, loose, true)),
      wheel: simplify(car.wheel, tw, [0.004, 0.03, 0.15][lod], true),
    };
    bakeAO([out.paint, out.glass, out.trim], solid, car.tall);
    // Between the spokes it is always dim.
    for (let i = 0; i < out.wheel.p.length / 3; i++) if (out.wheel.p[i * 3] < 0.03 && Math.hypot(out.wheel.p[i * 3 + 1], out.wheel.p[i * 3 + 2]) < car.radius * 0.72) out.wheel.s[i * 4 + 3] = 0.5;
    return out;
  });
  const extras = { wheels: car.wheels, radius: car.radius, disc: car.disc, ...(car.wide ? { wide: car.wide } : {}) };
  console.log(await writeCar(name, levels, extras), `(${car.body.idx.length / 3} triangles before, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}));
